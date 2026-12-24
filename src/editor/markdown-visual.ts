import { Editor, Extension, type JSONContent, type MarkConfig, type NodeConfig } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { AllSelection, EditorState, NodeSelection, Plugin, Selection, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { ReplaceStep } from '@tiptap/pm/transform'
import { Fragment, Slice, type Node as PMNode, type Schema } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import type { ListItem, Nodes, RootContent } from 'mdast'
import { toMarkdown } from 'mdast-util-to-markdown'
import { t } from '../i18n'
import { frontMatterEnd } from '../shared/markdown-frontmatter'
import { webAddress } from '../shared/web-links'
import { documentFromMarkdownBlocks, markdownBlocks, serializeMarkdown } from './codec'
import { editorExtensions } from './schema'
import { SearchHighlights } from './search'
import { followMarkdownAnchor, MarkdownSections, markdownReturn, pastedSectionLink } from './markdown-anchors'

export function markdownAddress(value: string, image = false): boolean {
  if (!value || value !== value.trim() || /[\x00-\x1f\x7f<>\\]/.test(value) || value.startsWith('//')) return false
  if (/^https?:\/\//i.test(value)) return URL.canParse(value)
  if (!image && /^mailto:[^\s]+$/i.test(value)) return true
  return !/^[^/?#]*:/.test(value)
}

// Keep the familiar formatting commands but exclude note views, heading IDs,
// folding, attachment handling and library navigation. No source URL enters the DOM
// as a resource to load, even in clipboard HTML.
const formatting = new Set([
  'listItem', 'taskList', 'taskItem', 'highlight', 'rawMarkdown',
  'table', 'tableRow', 'tableHeader', 'tableCell',
])
const visualKit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map(ext => {
      // A code span can be the label of a Markdown link.
      if (ext.name === 'code') return ext.extend<unknown, unknown, MarkConfig>({
        excludes: 'bold italic underline strike highlight code',
      })
      if (ext.name === 'link') return ext.extend<unknown, unknown, MarkConfig>({
        renderHTML: ({ mark }) => ['span', { class: 'markdown-link', title: mark.attrs.href }, 0],
      })
      return ext
    })
  },
}).configure({
  trailingNode: false, listItem: false,
  link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: url => markdownAddress(url) },
})
const visualImage = Image.extend({
  addAttributes() { return { ...this.parent?.(), alt: { default: '' } } },
  renderHTML: ({ node }) => ['span', { class: 'markdown-image', role: 'img', title: node.attrs.src },
    node.attrs.alt || t('Imagem')],
}).configure({ inline: true })

// Widgets are excluded from the document, clipboard and undo stack.
function sectionDecorations(doc: PMNode) {
  const sections = new MarkdownSections<number>()
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const name = sections.heading(node.textContent, pos + node.nodeSize - 1)
      if (name) decorations.push(Decoration.node(pos, pos + node.nodeSize, { 'data-markdown-section': name }))
    }
    for (const mark of node.marks) if (mark.type.name === 'link') sections.link(mark.attrs.href)
  })
  for (const [name, pos] of sections.destinations()) {
    decorations.push(Decoration.widget(pos, view => markdownReturn(view.dom, name), {
      key: 'markdown-return-' + name, side: 1, marks: [], ignoreSelection: true, stopEvent: () => true,
    }))
  }
  return DecorationSet.create(doc, decorations)
}

const MarkdownAnchors = Extension.create({
  name: 'markdownAnchors',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      state: {
        init: (_, state) => sectionDecorations(state.doc),
        apply(tr, old) {
          if (!tr.docChanged) return old
          // Ordinary typing away from a heading or link only shifts the buttons.
          const step = tr.steps[0]
          if (tr.steps.length === 1 && step instanceof ReplaceStep) {
            const start = tr.before.resolve(step.from)
            const content = step.slice.content
            if (start.parent.type.name === 'paragraph' && start.sameParent(tr.before.resolve(step.to)) &&
              (!content.size || content.childCount === 1 && content.firstChild!.isText && !content.firstChild!.marks.length) &&
              !tr.before.rangeHasMark(step.from, step.to, tr.before.type.schema.marks.link))
              return old.map(tr.mapping, tr.doc)
          }
          return sectionDecorations(tr.doc)
        },
      },
      props: { decorations(state) { return this.getState(state) } },
    })]
  },
})

function conversionError() {
  return new Error(t('Não foi possível preservar o Markdown. Use o modo fonte para editar este trecho.'))
}

// The note codec admits only library assets and approved schemes. Map Markdown
// destinations to inert tokens while calling it, without relaxing its policy.
class Destinations {
  private values = new Map<string, string>()
  private tokens = new Map<string, string>()

  encode(value: string, image: boolean) {
    if (!markdownAddress(value, image)) throw conversionError()
    let token = this.tokens.get(value)
    if (!token) {
      token = 'https://markdown.invalid/' + this.values.size + '/'
      this.tokens.set(value, token)
      this.values.set(token, value)
    }
    return token
  }

  read(node: Nodes, source: string) {
    // Tiptap would silently drop attributes outside this schema. Keep HTML
    // with metadata, external resources or custom syntax as opaque source.
    if (node.type === 'html' && /<!--|<\s*(?:img|a)\b|\s(?:data-[\w-]+|id)\s*=/i.test(node.value))
      throw conversionError()
    // CommonMark sees wiki links and template expressions as plain text.
    // Re-escaping that text could change its meaning in the originating app.
    if (node.type === 'text' && node.position &&
        /\[\[[^\[\]\n]+\]\]|\{\{[^{}\n]+\}\}/.test(source.slice(node.position.start.offset, node.position.end.offset)))
      throw conversionError()
    if (node.type === 'link' && !node.children.length) throw conversionError()
    if (node.type === 'link' || node.type === 'image') node.url = this.encode(node.url, node.type === 'image')
    if ('children' in node) for (const child of node.children) this.read(child, source)
  }

  map(node: PMNode, encode: boolean) {
    if (!encode && !this.values.size) return node
    const visit = (part: JSONContent) => {
      const key = part.type === 'link' ? 'href' : part.type === 'image' ? 'src' : undefined
      if (key) {
        const value = part.attrs![key]
        part.attrs = { ...part.attrs, [key]: encode ? this.encode(value, key === 'src') : this.values.get(value) ?? value }
      }
      part.marks?.forEach(visit)
      part.content?.forEach(visit)
    }
    const json = node.toJSON()
    visit(json)
    return this.values.size ? node.type.schema.nodeFromJSON(json) : node
  }

  write(node: PMNode) {
    const doc = node.type.schema.topNodeType.create(null, this.map(node, true))
    const text = serializeMarkdown(doc).replace(/\n$/, '')
    if (!this.values.size) return text
    return text.replace(/(?<=\]\()https:\/\/markdown\.invalid\/\d+\//g, token => {
      const url = this.values.get(token)
      if (!url) return token
      // Let the CommonMark writer escape parentheses, spaces and entities.
      return toMarkdown({ type: 'link', url, children: [{ type: 'text', value: 'x' }] }).slice(4, -2)
    })
  }
}

function readBlock(body: string, block: RootContent, raw: string, schema: Schema) {
  // Standalone HTML, references and other extensions can carry information
  // absent from the visual schema. Keep such blocks intact as plain source.
  try {
    const urls = new Destinations()
    urls.read(block, body)
    const doc = documentFromMarkdownBlocks(body, [block], schema)
    if (doc.childCount === 1) return urls.map(doc.firstChild!, false)
  } catch { /* preserve unrepresentable input below */ }
  return schema.node('rawMarkdown', { source: raw })
}

// GFM permits ordinary items and checkboxes in one list. ProseMirror uses a
// separate list type for each run, so retain a source range for each of them.
function splitLists(block: RootContent): RootContent[] {
  if (block.type !== 'list' || block.ordered) return [block]
  const runs: RootContent[] = []
  const items = block.children
  let start = 0
  for (let i = 1; i <= items.length; i++) {
    if (i < items.length && (items[i].checked == null) === (items[start].checked == null)) continue
    if (!start && i === items.length) return [block]
    runs.push({ ...block, children: items.slice(start, i), position: {
      start: items[start].position!.start, end: items[i - 1].position!.end,
    } })
    start = i
  }
  return runs
}

type SourcePart = { before: string; raw: string; items?: SourcePart[]; continuation?: string }

function readSource(source: string, schema: Schema) {
  const header = source.slice(0, frontMatterEnd(source, source.startsWith('\ufeff') ? 1 : 0))
  const body = source.slice(header.length)
  const nodes: PMNode[] = []
  let end = 0
  function part(block: RootContent | ListItem): SourcePart {
    const offset = block.position!.start.offset!
    const start = Math.max(end, body.lastIndexOf('\n', offset - 1) + 1)
    const before = body.slice(end, start)
    end = start
    const items = block.type === 'list' || block.type === 'blockquote' ||
      block.type === 'listItem' && block.children.some(n => n.type === 'list')
      ? block.children.map(part) : undefined
    end = block.position!.end.offset!
    const continuation = block.type === 'listItem' && block.children.length > 1
      ? body.slice(block.children[0].position!.end.offset, end) : undefined
    return { before, raw: body.slice(start, end), items, continuation }
  }
  const parts = markdownBlocks(body).flatMap(splitLists).map(block => {
    const range = part(block)
    nodes.push(readBlock(body, block, range.raw, schema))
    return range
  })
  if (!nodes.length) nodes.push(schema.node('paragraph'))
  const doc = schema.topNodeType.create(null, nodes)
  return { doc, source, header, parts, tail: body.slice(end) }
}

const originals = new WeakMap<Editor, ReturnType<typeof readSource>>()
const latest = new WeakMap<Editor, { doc: PMNode; text: string }>()

// A second ProseMirror view can be mounted inside a non-editable figure.
// Bubble only as far as the inner view, after its handlers have run. Keep
// mousemove/up and focus events available for drag selection and toolbars.
function isolateInput(editor: Editor) {
  const stop = (event: Event) => event.stopPropagation()
  const events = ['keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'copy', 'cut', 'paste',
    'compositionstart', 'compositionupdate', 'compositionend', 'dragstart', 'dragover', 'drop', 'dragend',
    'pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu']
  const root = editor.view.dom
  for (const type of events) root.addEventListener(type, stop)
  editor.on('destroy', () => {
    for (const type of events) root.removeEventListener(type, stop)
  })
}

type WebLinks = { base?: string; openLink(url: string): void }

function markdownDestination(event: MouseEvent, web?: WebLinks) {
  const link = event.target instanceof Element && event.target.closest<HTMLElement>('.markdown-link')
  if (!link || !link.title) return
  if (link.title.startsWith('#')) return link.title
  if (!web) return
  try { return webAddress(new URL(link.title, web.base || undefined).href)?.href }
  catch { /* Local paths are labels only. */ }
}

function followsLink(event: MouseEvent | KeyboardEvent, readOnly = false) {
  return !event.shiftKey && !event.altKey && (readOnly || event.ctrlKey || event.metaKey)
}

function bindMarkdownLinks(editor: Editor, web?: WebLinks) {
  const root = editor.view.dom
  const win = root.ownerDocument.defaultView!
  // Focus may still be in the outer note. Listen for modifiers only while
  // the pointer is over a link, including entry with Ctrl already held.
  function cursor(event: MouseEvent | KeyboardEvent) {
    root.classList.toggle('follow-markdown-link', followsLink(event))
  }
  function reset() {
    root.classList.remove('follow-markdown-link')
  }
  function leave() {
    reset()
    root.onpointerout = null
    win.removeEventListener('keydown', cursor, true)
    win.removeEventListener('keyup', cursor, true)
    win.removeEventListener('blur', reset)
  }
  root.onpointerover = event => {
    if (!markdownDestination(event, web)) return
    cursor(event)
    root.onpointerout = leave
    win.addEventListener('keydown', cursor, true)
    win.addEventListener('keyup', cursor, true)
    win.addEventListener('blur', reset)
  }
  editor.on('destroy', leave)
  root.onclick = event => {
    if (!followsLink(event, !editor.isEditable)) return
    const href = markdownDestination(event, web)
    if (href?.startsWith('#')) followMarkdownAnchor(event)
    else if (href) web?.openLink(href)
  }
}

export function createMarkdownVisual(element: HTMLElement, source: string, web?: WebLinks): Editor {
  const extensions = editorExtensions().filter(ext => formatting.has(ext.name))
    .map(ext => ext.name === 'table'
      // GFM tables have no library IDs, resize controls or stored dimensions.
      ? ext.extend<unknown, unknown, NodeConfig>({ addNodeView: () => null, addAttributes: () => ({}) })
      : ext)
  const editor = new Editor({
    element, injectCSS: false,
    extensions: [visualKit, visualImage, SearchHighlights, MarkdownAnchors, ...extensions],
    enablePasteRules: false,
    editorProps: {
      attributes: { 'data-markdown-visual': 'true' },
      handleDOMEvents: {
        mousedown(_view, event) {
          // Intercept before ProseMirror turns Ctrl+click into a node selection.
          if (event.button !== 0 || !followsLink(event) || !markdownDestination(event, web)) return false
          event.preventDefault()
          return true
        },
        paste(view, event) {
          const data = event.clipboardData
          if (!data?.types.includes('text/html')) return false
          event.preventDefault()
          const text = data.getData('text/plain')
          if (text) view.pasteText(text, event)
          return true
        },
        drop(view, event) {
          if (view.dragging || !event.dataTransfer?.files.length) return false
          event.preventDefault()
          return true
        },
      },
      transformPasted(slice, view, plain) {
        // Respect paste-as-text (Ctrl+Shift+V), code and multi-line pastes.
        const { state } = view
        const { $from, $to } = state.selection
        const line = slice.content.firstChild
        if (plain || view.dragging || !view.editable || !(state.selection instanceof TextSelection) ||
          !$from.sameParent($to) || !$from.parent.type.allowsMarkType(state.schema.marks.link) ||
          (state.storedMarks ?? $from.marks()).some(mark => mark.type.spec.code) ||
          slice.content.childCount !== 1 || line?.type.name !== 'paragraph' ||
          line.childCount !== 1 || !line.firstChild?.isText) return slice
        const link = pastedSectionLink(view.dom, line.textContent)
        if (!link) return slice
        const marks = [state.schema.marks.link.create({ href: link.url })]
        if (link.code) marks.push(state.schema.marks.code.create())
        return new Slice(Fragment.from(state.schema.text(link.label, marks)), 0, 0)
      },
      transformPastedHTML: () => '',
    },
  })
  try {
    const original = readSource(source, editor.schema)
    const tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, original.doc.content)
    const start = Selection.findFrom(tr.doc.resolve(0), 1, true) ?? Selection.atStart(tr.doc)
    editor.view.dispatch(tr.setSelection(start).setMeta('addToHistory', false))
    originals.set(editor, { ...original, doc: editor.state.doc })
    isolateInput(editor)
    bindMarkdownLinks(editor, web)
    return editor
  } catch {
    editor.destroy()
    throw conversionError()
  }
}

// Follow an unchanged line even when a single save edits both sides of it.
// Repeated lines are ambiguous, so fall back to the unchanged prefix/suffix.
export function mapMarkdownOffset(before: string, after: string, pos: number): number {
  if (before === after) return pos
  const start = pos ? before.lastIndexOf('\n', pos - 1) + 1 : 0
  const end = before.indexOf('\n', pos)
  const line = before.slice(start, end < 0 ? before.length : end)
  if (line && before.indexOf(line) === start && before.indexOf(line, start + 1) < 0) {
    const at = after.indexOf(line)
    if (at >= 0 && after.indexOf(line, at + 1) < 0) return at + pos - start
  }
  if (pos === start && line && after.endsWith(before.slice(pos))) return after.length - before.length + pos
  if (before.slice(0, pos) === after.slice(0, pos)) return pos
  let oldEnd = before.length, newEnd = after.length
  while (oldEnd && newEnd && before[oldEnd - 1] === after[newEnd - 1]) { oldEnd--; newEnd-- }
  if (pos >= oldEnd) return newEnd + pos - oldEnd
  const offset = Math.min(pos, newEnd)
  return offset > 0 && /[\uDC00-\uDFFF]/.test(after[offset]) ? offset - 1 : offset
}

// One UTF-16 unit per ProseMirror position. Opening and closing a node each
// consume a position, while an inline atom consumes just one.
function positionText(node: PMNode): string {
  if (node.isText) return node.text!
  if (node.isLeaf) return node.type.name === 'hardBreak' ? '\n' : '\ufffc'
  return '\n' + node.content.content.map(positionText).join('') + '\n'
}

function remapSelection(state: EditorState, doc: PMNode) {
  const { selection } = state
  if (selection instanceof AllSelection) return new AllSelection(doc)
  const before = state.doc.content.content.map(positionText).join('')
  const after = doc.content.content.map(positionText).join('')
  const anchor = mapMarkdownOffset(before, after, selection.anchor)
  if (selection instanceof NodeSelection && doc.nodeAt(anchor)?.eq(selection.node))
    return NodeSelection.create(doc, anchor)
  const head = selection.empty ? anchor : mapMarkdownOffset(before, after, selection.head)
  return TextSelection.between(doc.resolve(anchor), doc.resolve(head))
}

// A disk revision is a fresh undo baseline. Updating the existing view (not
// dispatching a change) keeps its focus and avoids feeding the autosave loop.
export function reloadMarkdownVisual(editor: Editor, source: string): void {
  const previous = editor.state
  try {
    const original = readSource(source, editor.schema)
    const selection = remapSelection(previous, original.doc)
    const state = EditorState.create({ doc: original.doc, selection, plugins: previous.plugins })
    editor.view.updateState(state)
    originals.set(editor, original)
    latest.delete(editor)
  } catch {
    if (editor.state !== previous) editor.view.updateState(previous)
    throw conversionError()
  }
  // Refresh toolbar marks and undo availability just as setEditable does.
  editor.emit('update', { editor, transaction: editor.state.tr, appendedTransactions: [] })
}

function preserved(doc: PMNode) {
  return doc.content.content.filter(node => node.type.name === 'rawMarkdown')
}

// Within a paragraph, ProseMirror can join adjacent text nodes on every
// move. Recover unambiguous lines by their text, keeping the spelling of
// emphasis, links and line separators. The full reparse checks the marks.
function movedLines(previous: PMNode, next: PMNode, raw: string) {
  if (previous.type.name === 'codeBlock') {
    const body = previous.textContent
    const start = raw.indexOf(body)
    if (body && start >= 0 && start === raw.lastIndexOf(body))
      return raw.slice(0, start) + next.textContent + raw.slice(start + body.length)
    return
  }
  if (previous.type.name !== 'paragraph' || !raw.includes('\n')) return
  const lines = (node: PMNode) => node.textBetween(0, node.content.size, '', '\n').split('\n')
  const before = lines(previous), after = lines(next)
  if (before.length !== after.length || before.every((line, i) => line === after[i]) ||
      new Set(before).size !== before.length) return
  const parts = raw.split(/(\r?\n)/)
  if (parts.length !== before.length * 2 - 1) return
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const line = parts[i]
    let end = line.length
    if (line.endsWith('\\')) end--
    else if (line.endsWith('  ')) while (line[end - 1] === ' ') end--
    parts[i] = line.slice(0, end)
    parts[i + 1] = line.slice(end) + parts[i + 1]
  }
  const source = new Map(before.map((line, i) => [line, parts[i * 2]]))
  for (const [i, line] of after.entries()) {
    const saved = source.get(line)
    if (saved === undefined) return
    parts[i * 2] = saved
    source.delete(line)
  }
  return parts.join('')
}

// For an edit to a single, unambiguous text run, splice just that run.
// This keeps setext headings, emphasis delimiters, link syntax and indentation.
// As with all other paths the complete result must parse back to the new doc.
function editText(previous: PMNode, next: PMNode, raw: string): string | undefined {
  if (!previous.sameMarkup(next)) return
  if (previous.isTextblock) {
    const moved = movedLines(previous, next, raw)
    if (moved !== undefined) return moved
  }
  if (previous.childCount !== next.childCount) return
  if (previous.isText) {
    const old = previous.text!, text = next.text!
    if (!/[\p{L}\p{N}]/u.test(text) || !old.includes('\n') && text.trim() !== text) return
    let from = 0, oldEnd = old.length, end = text.length
    while (from < oldEnd && old[from] === text[from]) from++
    while (oldEnd > from && end > from && old[oldEnd - 1] === text[end - 1]) { oldEnd--; end-- }
    if (/[^\p{L}\p{M}\p{N} .,:;!?\r\n-]/u.test(old.slice(from, oldEnd) + text.slice(from, end))) return
    const start = raw.indexOf(old)
    if (start < 0 || start !== raw.lastIndexOf(old)) return
    return raw.slice(0, start) + text + raw.slice(start + old.length)
  }
  let changed = -1
  for (let i = 0; i < previous.childCount; i++) {
    if (previous.child(i).eq(next.child(i))) continue
    if (changed !== -1) return
    changed = i
  }
  if (changed !== -1) return editText(previous.child(changed), next.child(changed), raw)
}

function moveOrderedItem(raw: string, slot: string) {
  const marker = /^([ \t]*)(\d+[.)])/
  const from = marker.exec(raw), to = marker.exec(slot)
  if (!from || !to) return raw
  const moved = from[1] + to[2] + raw.slice(from[0].length)
  // A continuation must still reach the text column when 9. becomes 10.
  const delta = to[2].length - from[2].length
  return !delta ? moved : moved.replace(/\n( +)(?=\S)/g, (line, spaces: string) =>
    spaces.length > from[0].length ? '\n' + ' '.repeat(spaces.length + delta) : line)
}

function writeList(list: PMNode, previous: PMNode, parts: SourcePart[], eol: string, splice: boolean): string {
  const old = previous.content.content
  const indexes = new Map(old.map((item, i) => [item, i]))
  const ordered = list.type.name === 'orderedList'
  const sameLength = old.length === list.childCount
  const marker = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)/
  return list.content.content.map((item, i) => {
    const index = indexes.get(item) ?? i
    const part = parts[index] ?? parts.at(-1)!
    // Gaps and ordinal numbers belong to positions. The spelling, checked
    // state and descendants of an item travel with its ProseMirror node.
    const slot = sameLength ? parts[i] : part
    const before = i ? slot.before || parts[1]?.before || eol : ''
    const original = old[index]
    if (ordered && index !== i && sameLength) return before + moveOrderedItem(part.raw, slot.raw)
    if (part.items && original !== item && original?.sameMarkup(item) &&
        original.childCount === item.childCount && item.childCount === part.items.length) {
      const nested = part.items.findIndex((child, j) => child.items && original.child(j) !== item.child(j))
      if (nested >= 0 && item.child(nested).sameMarkup(original.child(nested)) &&
          part.items.every((_, j) => j === nested || original.child(j).eq(item.child(j)))) {
        return before + part.items.map((child, j) => child.before + (j === nested
          ? writeList(item.child(j), original.child(j), child.items!, eol, splice) : child.raw)).join('')
      }
    }
    if (original?.eq(item)) return before + part.raw
    if (original) {
      const toggled = item.type.name === 'taskItem' && original.attrs.checked !== item.attrs.checked
      const raw = toggled ? part.raw.replace(/\[[ xX]\]/, item.attrs.checked ? '[x]' : '[ ]') : part.raw
      if (toggled && original.content.eq(item.content)) return before + raw
      const text = splice && editText(original, toggled ? item.type.create(original.attrs, item.content) : item, raw)
      if (text) return before + text
    }
    // Formatting the head of a task must not regenerate its sublist.
    const continuation = part.continuation && original?.childCount === item.childCount &&
      original.content.content.every((child, j) => !j || child.eq(item.child(j))) ? part.continuation : ''
    const attrs = ordered ? { ...list.attrs, start: list.attrs.start + i } : list.attrs
    const one = list.type.create(attrs, continuation ? item.type.create(item.attrs, item.firstChild) : item)
    const rendered = new Destinations().write(one).replace(/\r?\n/g, eol) + continuation
    const match = marker.exec(part.raw)
    if (!match) return before + rendered
    const bullet = ordered ? attrs.start + match[2].slice(-1) : match[2]
    return before + rendered.replace(marker, match[1] + bullet + match[3])
  }).join('')
}

function writeSource(doc: PMNode, original: ReturnType<typeof readSource>, splice: boolean) {
  const { source, header, parts, tail } = original
  if (doc.childCount === 1 && doc.firstChild!.eq(doc.type.schema.node('paragraph')))
    return header + (parts[0]?.before ?? '') + tail
  const eol = source.match(/\r?\n/)?.[0] ?? '\n'
  const previous = original.doc.content.content
  const indexes = new Map(previous.map((node, i) => [node, i]))
  previous.forEach((node, i) => {
    if (parts[i]?.items) node.forEach(item => indexes.set(item, i))
  })
  const sameLength = previous.length === doc.childCount
  let output = header + (parts[0]?.before ?? (header.length > 1 ? eol + eol : ''))
  let last: number | undefined
  doc.forEach((node, _offset, i) => {
    // Unedited nodes survive splits, insertions and reordering by identity.
    let index = indexes.get(node)
    if (index == null && node.type.name.endsWith('List')) {
      for (const item of node.content.content) {
        index = indexes.get(item)
        if (index != null) break
      }
    }
    if (index == null && sameLength) index = i
    const part = index == null ? undefined : parts[index]
    if (i) {
      // A single newline between a heading and a paragraph would merge
      // them if that heading became another paragraph.
      const gap = sameLength ? parts[i]?.before : part && last != null && index === last + 1 ? part.before : undefined
      const keep = gap && (splice || /\n[ \t\r]*\n/.test(gap) ||
        index != null && last != null && index === last + 1 &&
        previous[index].type === node.type && previous[last].type === doc.child(i - 1).type)
      output += keep ? gap : eol + eol
    }
    const old = index == null ? undefined : previous[index]
    if (part && old === node) output += part.raw
    else if (part?.items && old?.sameMarkup(node) && old.childCount === part.items.length &&
      (node.type.name !== 'blockquote' || node.childCount === old.childCount &&
        node.content.content.every(child => indexes.get(child) === index)))
      output += writeList(node, old, part.items, eol, splice)
    else if (part && old?.eq(node)) output += part.raw
    else output += (splice && part && old ? editText(old, node, part.raw) : undefined) ??
      new Destinations().write(node).replace(/\r?\n/g, eol)
    last = index
  })
  return output + tail
}

export function visualMarkdown(editor: Editor): string {
  const original = originals.get(editor)
  if (!original) throw conversionError()
  const { doc } = editor.state
  const saved = latest.get(editor)
  if (saved?.doc === doc) return saved.text
  if (original.doc === doc) return original.source
  try {
    const opaque = preserved(original.doc)
    const current = preserved(doc)
    if (opaque.length !== current.length || opaque.some((node, i) => !node.eq(current[i]))) throw conversionError()

    // A block can parse correctly alone yet alter a neighbouring list,
    // reference or heading. If the text splice introduced Markdown syntax
    // (e.g. a literal "1. " prefix), retry with normal escaping.
    for (const splice of [true, false]) {
      const text = writeSource(doc, original, splice)
      if (doc.eq(readSource(text, editor.schema).doc)) {
        latest.set(editor, { doc, text })
        return text
      }
    }
    throw conversionError()
  } catch {
    throw conversionError()
  }
}
