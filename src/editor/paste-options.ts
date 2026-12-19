import { delimitedTex } from '../shared/markdown-math'
import { Fragment, Slice, type Mark, type Node as PMNode, type Schema } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import { branchOffset, headBase, isList, isMovableHead, itemOffset, type ListKind } from './list-depth'
import { defaultPasteOptions, type PasteOptions } from './paste-settings'
import { findInlineLinks } from './plain-web-links'
import { safeLink, videoURL } from './schema'
import { inlineLineBreaks } from './text-lines'

// Read one URL per anchor, even when formatting splits its label. The source
// of an attachment is not a hyperlink. A linked image, however, has one.
function linksOnly(content: Fragment, schema: Schema) {
  const lines: PMNode[] = []
  function add(href: string) {
    if (!safeLink(href)) return
    const url = schema.text(href, [schema.marks.link.create({ href })])
    lines.push(schema.nodes.paragraph.create(null, url))
  }
  function visit(fragment: Fragment) {
    if (fragment.firstChild?.isInline) {
      const plain = findInlineLinks(fragment)
      let index = 0, previous: string | undefined
      fragment.forEach((node, pos) => {
        const href = schema.marks.link.isInSet(node.marks)?.attrs.href
        if (href && previous !== href) add(href)
        previous = href
        while (index < plain.length && plain[index].from < pos + node.nodeSize) add(plain[index++].href)
      })
      return
    }
    fragment.forEach(node => {
      if (node.type.spec.tableRole || node.type.spec.code) return
      if (node.type.name === 'youtubeCard') add(videoURL(node.attrs.videoId, node.attrs.start))
      else if (node.type.name === 'websiteCard') add(node.attrs.src)
      else if (!node.isLeaf) visit(node.content)
    })
  }
  visit(content)
  return lines.length ? new Slice(Fragment.fromArray(lines), 0, 0) : Slice.empty
}

function filterMarks(marks: readonly Mark[], options: PasteOptions) {
  const kept: Mark[] = []
  for (const mark of marks) {
    switch (mark.type.name) {
      case 'noAutoLink':
        kept.push(mark)
        break
      case 'link':
        if (options.links) kept.push(mark)
        break
      case 'highlight':
        if (options.highlight) kept.push(mark)
        break
      case 'textStyle': {
        const attrs = { ...mark.attrs }
        if (!options.colors) attrs.color = null
        if (!options.typography) attrs.fontFamily = attrs.fontSize = null
        if (Object.values(attrs).some(Boolean)) kept.push(mark.type.create(attrs))
        break
      }
      default:
        if (options.emphasis) kept.push(mark)
    }
  }
  return kept
}

// Keep the original hard/soft separator after each surviving line.
function withoutBlankLines(node: PMNode) {
  const text = node.textBetween(0, node.content.size, '', '\ufffc')
  const kept: PMNode[] = []
  let from = 0, separator: Fragment | undefined
  function line(end: number, width: number) {
    if (text.slice(from, end).trim()) {
      if (separator) kept.push(...separator.content)
      kept.push(...node.content.cut(from, end).content)
      separator = node.content.cut(end, end + width)
    }
    from = end + width
  }
  for (const br of inlineLineBreaks(node)) line(br.offset, br.width)
  line(node.content.size, 0)
  return Fragment.fromArray(kept)
}

function withMargin(node: PMNode, indent: number): PMNode {
  const line = node.type.name === 'paragraph' || node.type.name === 'heading'
  if (line && indent >= 0)
    return node.attrs.indent === indent ? node : node.type.create({ ...node.attrs, indent }, node.content)
  if (!indent) return node
  const { unmarkedItem, paragraph } = node.type.schema.nodes
  return unmarkedItem.create({ itemIndent: indent }, line ? withMargin(node, 0) : [paragraph.create(), node])
}

/** A one-shot transformation of the clipboard. Repositioning the resulting
 * outline at the destination is the responsibility of the insertion command. */
export function transformPaste(slice: Slice, settings: PasteOptions, state: EditorState): Slice {
  if (!slice.content.size) return Slice.empty
  const { schema } = state
  if (settings.linksOnly) return linksOnly(slice.content, schema)
  if ((Object.keys(defaultPasteOptions) as (keyof PasteOptions)[]).every(key =>
    key === 'adapt' || key === 'subtopic' || settings[key] === defaultPasteOptions[key])) return slice
  const { textOnly, mediaOnly } = settings
  const options = textOnly ? { ...settings, indent: false, bullets: false, numbers: false, tasks: false,
    images: false, videos: false, documents: false } : mediaOnly ?
    { ...settings, text: false, bullets: false, numbers: false, tasks: false, blankLines: false } : settings
  const destination = options.destinationStyle &&
    (state.storedMarks ?? state.selection.$from.marks()).filter(mark => mark.type.name !== 'link' && !mark.type.spec.code)

  function inline(fragment: Fragment) {
    const children: PMNode[] = []
    fragment.forEach(child => {
      if (child.type.name === 'image' ? !options.images : !options.text && child.type.name !== 'hardBreak') return
      if (textOnly && child.type.name === 'inlineTag') {
        children.push(schema.text('#' + child.attrs.path))
        return
      }
      if (textOnly && child.type.name === 'inlineMath') {
        children.push(schema.text(delimitedTex(child.attrs.tex, false)))
        return
      }
      if (textOnly && !child.isText && child.type.name !== 'hardBreak') return
      let marks = child.marks
      if (destination && child.isText) {
        const link = schema.marks.link.isInSet(marks)
        marks = link ? link.addToSet(destination) : destination
      }
      children.push(child.mark(textOnly ? [] : filterMarks(marks, options)))
    })
    return Fragment.fromArray(children)
  }

  function leaf(node: PMNode, marked = false): PMNode | undefined {
    // A table is one indivisible object. In particular, removing highlights,
    // blank lines or indentation must not traverse its cells.
    if (node.type.spec.tableRole) return textOnly ? undefined : node
    if (node.type.name === 'mediaFile' || node.type.name === 'youtubeCard') return options.videos ? node : undefined
    if (node.type.name === 'documentFile' || node.type.name === 'websiteCard') return options.documents ? node : undefined
    if (node.type.name === 'rawMarkdown' && textOnly && node.attrs.source)
      return schema.nodes.paragraph.create(null, schema.text(node.attrs.source))
    if (node.type.name === 'blockMath' && textOnly)
      return schema.nodes.paragraph.create(null, schema.text(delimitedTex(node.attrs.tex, true)))
    if (!node.isTextblock) return options.text && !textOnly ? node : undefined
    if (node.type.spec.code && !textOnly) return options.text ? node : undefined
    let content = inline(node.content)
    if (!content.size && node.content.size) return // The only object was filtered out.
    if (!options.blankLines || !options.text) content = withoutBlankLines(node.copy(content))
    // A marker or checkbox can occupy a row on its own.
    if (!content.size && (!options.text || (!options.blankLines && !marked))) return
    return textOnly ? schema.nodes.paragraph.create(null, content) : node.copy(content)
  }

  // Source and target depths differ when a list loses its marker, when
  // filtering out an owning line, or when flattening the whole outline.
  function blocks(nodes: readonly PMNode[], source: number, target: number, model?: string): PMNode[] {
    const result: PMNode[] = []
    let top = Infinity
    function include(margin: number) {
      if (!options.topOnly) return true
      top = Math.min(top, margin)
      return margin <= top
    }
    for (const node of nodes) {
      const name = node.type.name
      if (name === 'blockquote') {
        const children = blocks(node.content.content, source, target, model)
        if (textOnly) result.push(...children)
        else if (children.length) result.push(node.copy(Fragment.fromArray(children)))
        continue
      }
      const list = isList(name) ? name : undefined
      if (!list && name !== 'unmarkedItem') {
        const block = leaf(node)
        if (!block) continue
        const table = !!node.type.spec.tableRole
        const margin = source + Number(node.attrs.indent ?? 0)
        if (include(margin)) result.push(withMargin(block, (options.indent || table) ? margin - target : 0))
        continue
      }

      const oldBase = source + Number(!!list)
      const format = node.attrs.listFormat ?? model
      const items = list ? node.content.content : [node]
      let run: PMNode[] = [], kind: ListKind | undefined, start = 0
      function flush() {
        if (!run.length || !kind) return
        const attrs = { ...node.attrs, listFormat: format ?? null,
          ...(kind === 'orderedList' && { start: node.attrs.start + start }) }
        result.push(schema.nodes[kind].create(attrs, run))
        run = []
      }
      items.forEach((item, index) => {
        const margin = Math.max(0, headBase(item, oldBase) + Number(item.attrs.lineIndent ?? 0))
        if (!include(margin)) return
        const task = options.tasks ? item.attrs.taskChecked ?? item.attrs.checked : undefined
        const checked = typeof task === 'boolean' ? !options.uncheck && task : null
        const type = list === 'bulletList' && options.bullets || list === 'orderedList' && options.numbers
          ? list : checked !== null ? 'taskList' : undefined
        const media = isMovableHead(item, 1)
        const content = item.child(media ? 1 : 0)
        const table = !!content.type.spec.tableRole
        const tail = options.topOnly ? [] : item.content.content.slice(media ? 2 : 1)
        const childDepth = oldBase + branchOffset(item, oldBase)
        if (textOnly && content.type.name === 'blockquote') {
          flush()
          result.push(...blocks([...content.content.content, ...tail], childDepth, target, format))
          return
        }
        const head = content.type.name === 'blockquote' ? blocks([content], 0, 0)[0] : leaf(content, !!type)
        const keepItem = !!head && (!!type || (!list && (options.indent || table)))
        const nested = keepItem && options.indent
        // Only a promoted list needs the model previously inherited from
        // its dropped owner. Untouched nested lists retain their attributes.
        const children = blocks(tail, childDepth, nested ? childDepth : target, nested && type === list ? undefined : format)
        if (!keepItem) {
          flush()
          if (head) result.push(withMargin(head, options.indent || table ? margin - target : 0))
          result.push(...children)
          return
        }
        const keepIndent = options.indent || table
        const itemIndent = source === target ? item.attrs.itemIndent : source - target + itemOffset(item, oldBase)
        const attrs = { ...item.attrs, checked, taskChecked: checked, itemIndent: keepIndent ? itemIndent : 0,
          lineIndent: keepIndent ? item.attrs.lineIndent : 0 }
        const line = media ? item.firstChild! : head
        const prefix = [keepIndent ? line : withMargin(line, 0)]
        if (media) prefix.push(head)
        const itemType = type === 'taskList' ? schema.nodes.taskItem : item.type
        const next = itemType.create(attrs, nested ? [...prefix, ...children] : prefix)
        if (!type) result.push(next)
        else {
          if (type !== kind || start + run.length !== index) flush()
          if (!run.length) { start = index; kind = type }
          run.push(next)
        }
        if (!nested && children.length) {
          flush()
          result.push(...children)
        }
      })
      flush()
    }
    return result
  }

  const fragment = slice.content.firstChild?.isInline ? inline(slice.content) :
    Fragment.fromArray(blocks(slice.content.content, 0, 0))
  if (!fragment.size) return Slice.empty
  if (fragment.eq(slice.content)) return slice
  const open = fragment.content.every(node => node.type.name === 'paragraph' || node.type.name === 'heading')
  return new Slice(fragment, open ? Math.min(slice.openStart, 1) : 0, open ? Math.min(slice.openEnd, 1) : 0)
}
