import { t } from '../i18n'
import { getSchema, type JSONContent } from '@tiptap/core'
import { Node as PMNode, Slice, type Schema } from '@tiptap/pm/model'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { toMarkdown } from 'mdast-util-to-markdown'
import { gfmToMarkdown } from 'mdast-util-gfm'
import { graphComment, markdownSyntax } from '../shared/math-markdown-syntax'
import { delimitedTex, validMathOptions, validTex } from '../shared/markdown-math'
import type { Nodes, PhrasingContent, RootContent, BlockContent, ListItem, FootnoteDefinition } from 'mdast'
import {
  canonicalImage,
  editorExtensions,
  safeImage,
  safeLink,
  thumbnailURL,
  videoURL,
  youtubeCardAttrs,
  youtubeId,
} from './schema'
import { ListEditing } from './lists'
import { resolvePastedFootnotes, validFootnoteId, type FootnoteData } from './footnote-reference'
import { frontMatterEnd } from '../shared/markdown-frontmatter'
import { inlineTagPrefix, inlineTagPrefixes, readInlineTagLink } from '../shared/inline-tag'
import { validTableSize } from '../shared/table'
import { elementMark, inlineHTML, parseRichBlock, unsupported, writeRich, wrapMark, type Mark } from './rich-html'

const parseOptions = markdownSyntax()
const schema = getSchema([...editorExtensions(), ListEditing])
const boundary = '<!-- notarium:list-boundary -->'
const taskWithBullet = '<!--notarium:bullet-->'
const paragraph = (): JSONContent => ({ type: 'paragraph' })

export function markdownBlocks(source: string) {
  return fromMarkdown(source, parseOptions).children
}

function readInline(children: PhrasingContent[], definitions: Map<string, FootnoteData>, inherited: Mark[] = []): JSONContent[] {
  const result: JSONContent[] = []
  const tags: string[] = []
  const marks = [...inherited]
  for (let i = 0; i < children.length; i++) {
    const n = children[i]
    if (n.type === 'html') {
      const close = /^<\/(\w+)\s*>$/i.exec(n.value)
      if (close) {
        if (tags.pop() !== close[1].toLowerCase()) unsupported()
        marks.pop()
        continue
      }
      if (/^<br\s*\/?\s*>$/i.test(n.value)) {
        result.push({ type: 'hardBreak', marks: [...marks] })
        continue
      }
      const template = document.createElement('template')
      template.innerHTML = n.value
      const el = template.content.firstElementChild
      if (!el || template.content.childNodes.length !== 1 || el.childNodes.length) unsupported()
      if (el.hasAttribute('data-notarium-tag') || el.hasAttribute('data-notarium-math')) {
        // GFM splits inline HTML into an opening tag, text and closing tag.
        const label = children[i + 1], end = children[i + 2]
        if (el.tagName !== 'SPAN' || label?.type !== 'text' || end?.type !== 'html' ||
            !/^<\/span\s*>$/i.test(end.value)) return unsupported()
        el.textContent = label.value
        result.push(...inlineHTML(el, [...marks]))
        i += 2
        continue
      }
      if (el.tagName === 'IMG') {
        result.push(...inlineHTML(el, [...marks]))
        continue
      }
      const m = elementMark(el)
      if (marks.some((prev) => prev.type === m.type)) unsupported()
      tags.push(el.tagName.toLowerCase())
      marks.push(m)
      continue
    }
    if (n.type === 'text') result.push({ type: 'text', text: n.value, marks: [...marks] })
    else if (n.type === 'inlineMath') {
      if (marks.some(m => m.type === 'code'))
        result.push({ type: 'text', text: delimitedTex(n.value, false), marks: [...marks] })
      else if (validTex(n.value, false)) result.push({ type: 'inlineMath', attrs: { tex: n.value }, marks: [...marks] })
      else return unsupported()
    }
    else if (n.type === 'link' && inlineTagPrefixes.some(prefix => n.url.startsWith(prefix))) {
      const data = readInlineTagLink(n)
      if (!data) return unsupported()
      result.push({ type: 'inlineTag', attrs: { ...data }, marks: [...marks] })
    }
    else if (n.type === 'footnoteReference') {
      const data = definitions.get(n.identifier)
      if (!data) return unsupported()
      result.push({ type: 'footnoteReference', attrs: { ...data }, marks: [...marks] })
    }
    else if (n.type === 'inlineCode')
      result.push({ type: 'text', text: n.value, marks: [...marks, { type: 'code' }] })
    else if (n.type === 'break') result.push({ type: 'hardBreak', marks: [...marks] })
    else if (n.type === 'image' && safeImage(n.url))
      result.push({
        type: 'image',
        attrs: { src: canonicalImage(n.url), alt: n.alt ?? null, title: n.title ?? null },
        marks: [...marks],
      })
    else {
      let mark: Mark
      if (n.type === 'strong') mark = { type: 'bold' }
      else if (n.type === 'emphasis') mark = { type: 'italic' }
      else if (n.type === 'delete') mark = { type: 'strike' }
      else if (n.type === 'link' && safeLink(n.url))
        mark = { type: 'link', attrs: { href: n.url, title: n.title ?? null } }
      else return unsupported()
      if (!('children' in n)) return unsupported()
      result.push(...readInline(n.children as PhrasingContent[], definitions, [...marks, mark]))
    }
  }
  if (tags.length) unsupported()
  return result
}
function readBlocks(n: Nodes, definitions: Map<string, FootnoteData>): JSONContent[] {
  if (n.type !== 'list') return [readBlock(n, definitions)]
  const runs: JSONContent[] = []
  for (const item of n.children) {
    const head = item.children[0]
    const prefix = head?.type === 'paragraph' ? head.children[0] : undefined
    const combined = !n.ordered && item.checked != null && prefix?.type === 'html' && prefix.value === taskWithBullet
    const plainTask = !n.ordered && item.checked != null && !combined
    const type = n.ordered ? 'orderedList' : plainTask ? 'taskList' : 'bulletList'
    let run = runs.at(-1)
    if (run?.type !== type) {
      run = { type, attrs: n.ordered ? { start: n.start ?? 1 } : {}, content: [] }
      runs.push(run)
    }
    const content = item.children.flatMap((block, i) => readBlocks(combined && i === 0 && block.type === 'paragraph'
      ? { ...block, children: block.children.slice(1) } : block, definitions))
    if (content[0]?.type !== 'paragraph' && content[0]?.type !== 'heading') content.unshift(paragraph())
    run.content!.push({
      type: plainTask ? 'taskItem' : 'listItem',
      attrs: plainTask ? { checked: item.checked } : { taskChecked: item.checked ?? null },
      content,
    })
  }
  return runs
}

function readBlock(n: Nodes, definitions: Map<string, FootnoteData>): JSONContent {
  switch (n.type) {
    case 'paragraph': {
      const link = n.children[0]
      if (n.children.length === 1 && link.type === 'link' && !link.title && link.children.length === 1) {
        const image = link.children[0]
        const id = youtubeId(link.url)
        if (id && image.type === 'image' && image.url === thumbnailURL(id) && !image.title)
          return { type: 'youtubeCard', attrs: youtubeCardAttrs(id, link.url, image.alt ?? 'Vídeo do YouTube') }
      }
      return { type: 'paragraph', content: readInline(n.children, definitions) }
    }
    case 'heading':
      return { type: 'heading', attrs: { level: n.depth }, content: readInline(n.children, definitions) }
    case 'blockquote':
      return {
        type: 'blockquote',
        content: n.children.length ? n.children.flatMap(child => readBlocks(child, definitions)) : [paragraph()],
      }
    case 'thematicBreak':
      return { type: 'horizontalRule' }
    case 'blockMath':
      if (!validTex(n.value, true)) return unsupported()
      return { type: 'blockMath', attrs: {
        tex: n.value, graph: n.graph ?? null, size: n.size ?? null, align: n.align ?? null, background: n.background ?? null,
      } }
    case 'code':
      if (n.meta) return unsupported()
      return {
        type: 'codeBlock',
        attrs: { language: n.lang ?? null },
        content: n.value ? [{ type: 'text', text: n.value }] : [],
      }
    case 'html':
      return parseRichBlock(n.value)
    case 'table': {
      const columns = n.children[0]?.children.length ?? 0
      if (!validTableSize(n.children.length, columns)) return unsupported()
      return {
        type: 'table',
        content: n.children.map((row, rowIndex) => {
          // GFM displays missing trailing cells as empty. Keep an overlong row
          // as source rather than silently discarding its extra cells.
          if (row.children.length > columns) return unsupported()
          return { type: 'tableRow', content: Array.from({ length: columns }, (_, col) => ({
            type: rowIndex === 0 ? 'tableHeader' : 'tableCell',
            attrs: { align: n.align?.[col] ?? null },
            content: [{ type: 'paragraph', content: readInline(row.children[col]?.children ?? [], definitions) }],
          })) }
        }),
      }
    }
    default:
      return unsupported()
  }
}

/** Unknown structures keep their original source in an inert selectable block. */
export function parseDocument(source: string, target: Schema = schema): PMNode {
  // A leading metadata fence would otherwise be read as a rule and a heading.
  const metadataEnd = frontMatterEnd(source)
  const content = metadataEnd ? [target.node('rawMarkdown', { source: source.slice(0, metadataEnd) })] : []
  const body = source.slice(metadataEnd)
  return documentFromMarkdownBlocks(body, markdownBlocks(body), target, content)
}

function footnoteText(definition: FootnoteDefinition, source: string) {
  const paragraphs: string[] = []
  for (const block of definition.children) {
    if (block.type !== 'paragraph') return null
    let text = ''
    for (const part of block.children) {
      if (part.type === 'text') text += part.value
      else if (part.type === 'break') text += '\n'
      // GFM can infer a link from a literal URL or email within plain text.
      else if (part.type === 'link' && !part.title && !['<', '['].includes(source[part.position?.start.offset ?? -1]) &&
        part.children.length === 1 && part.children[0].type === 'text' &&
        (part.url === part.children[0].value || part.url === 'mailto:' + part.children[0].value || part.url === 'http://' + part.children[0].value))
        text += part.children[0].value
      else return null
    }
    paragraphs.push(text)
  }
  return paragraphs.join('\n\n')
}

function footnoteDefinitions(source: string, nodes: RootContent[]) {
  const definitions = new Map<string, FootnoteData>()
  const seen = new Set<string>()
  function visit(node: Nodes, top: boolean) {
    if (node.type === 'footnoteDefinition') {
      const id = node.label ?? node.identifier
      const text = top && !seen.has(node.identifier) && validFootnoteId(id) ? footnoteText(node, source) : null
      if (text !== null) definitions.set(node.identifier, { id, text })
      else definitions.delete(node.identifier)
      seen.add(node.identifier)
    }
    if ('children' in node) for (const child of node.children) visit(child, false)
  }
  for (const node of nodes) visit(node, true)
  return definitions
}

function collectPreservedReferences(node: Nodes, definitions: Map<string, FootnoteData>, preserved: Set<string>) {
  if (node.type === 'footnoteReference' && definitions.has(node.identifier)) preserved.add(node.identifier)
  if ('children' in node) for (const child of node.children) collectPreservedReferences(child, definitions, preserved)
}

export function documentFromMarkdownBlocks(source: string, nodes: RootContent[], target: Schema, prefix: PMNode[] = []): PMNode {
  const definitions = nodes.some(node => node.type === 'footnoteDefinition') ? footnoteDefinitions(source, nodes) : new Map<string, FootnoteData>()
  for (;;) {
    const result = readDocumentBlocks(source, nodes, target, prefix, definitions)
    if (result instanceof PMNode) {
      // Rich HTML from another editor can reuse a label with different bodies.
      if (!source.includes('data-footnote-id')) return result
      const incoming = new Slice(result.content, 0, 0)
      const resolved = resolvePastedFootnotes(incoming, target.topNodeType.create())
      return resolved === incoming ? result : result.copy(resolved.content)
    }
    for (const id of result) definitions.delete(id)
  }
}

function readDocumentBlocks(source: string, nodes: RootContent[], target: Schema, prefix: PMNode[], definitions: Map<string, FootnoteData>): PMNode | Set<string> {
  const content = [...prefix]
  const preserved = new Set<string>()
  const placeholders = new Map<PMNode, FootnoteData>()
  const used = new Set<FootnoteData>()
  for (let index = 0; index < nodes.length; index++) {
    const n = nodes[index]
    if (
      n.type === 'html' &&
      n.value === boundary &&
      nodes[index - 1]?.type === 'list' &&
      nodes[index + 1]?.type === 'list'
    )
      continue
    try {
      const parsed = readBlocks(n, definitions).map(block => target.nodeFromJSON(block))
      for (const node of parsed) node.check()
      for (const node of parsed) {
        content.push(node)
        if (definitions.size) node.descendants(child => {
          if (child.type.name !== 'footnoteReference') return
          const definition = definitions.get(child.attrs.id.toLowerCase())
          if (definition && definition.id === child.attrs.id && definition.text === child.attrs.text) used.add(definition)
        })
      }
    } catch {
      // A reference inside preserved source still depends on its original definition.
      if (definitions.size) collectPreservedReferences(n, definitions, preserved)
      const raw = target.node('rawMarkdown', { source: source.slice(n.position!.start.offset!, n.position!.end.offset!) })
      content.push(raw)
      const definition = n.type === 'footnoteDefinition' && definitions.get(n.identifier)
      if (definition) placeholders.set(raw, definition)
    }
  }
  if (preserved.size) return preserved
  const body = placeholders.size ? content.filter(node => {
    const data = placeholders.get(node)
    return !data || !used.has(data)
  }) : content
  return target.topNodeType.create(null, body.length ? body : target.node('paragraph'))
}

export function parseMarkdown(source: string): JSONContent {
  return parseDocument(source, schema).toJSON()
}

function writeInline(nodes: JSONContent[], depth = 0): PhrasingContent[] {
  const out: PhrasingContent[] = []
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const mark = n.marks?.[depth]
    if (!mark) {
      if (n.type === 'text') out.push({ type: 'text', value: n.text ?? '' })
      else if (n.type === 'inlineMath') {
        const tex = n.attrs?.tex
        if (!validTex(tex, false)) return unsupported()
        const custom = n.attrs?.graph != null || n.attrs?.size != null || n.attrs?.align != null || n.attrs?.background != null
        out.push({ type: 'html', value: custom ? writeRich({ ...n, marks: [] }) : delimitedTex(tex, false) })
      }
      else if (n.type === 'inlineTag')
        out.push({ type: 'link', url: inlineTagPrefix + n.attrs!.id,
          children: [{ type: 'text', value: '#' + n.attrs!.path }] })
      else if (n.type === 'footnoteReference' && validFootnoteId(n.attrs?.id) && typeof n.attrs?.text === 'string')
        out.push({ type: 'footnoteReference', identifier: n.attrs.id.toLowerCase(), label: n.attrs.id })
      else if (n.type === 'hardBreak') out.push({ type: 'break' })
      else if (n.type === 'image' && (n.attrs?.width != null || n.attrs?.height != null || n.attrs?.widthPercent != null ||
          n.attrs?.documentId != null || n.attrs?.sourceUrl != null || n.attrs?.playbackMode != null))
        out.push({ type: 'html', value: writeRich({ ...n, marks: [] }) })
      else if (n.type === 'image' && safeImage(n.attrs?.src))
        out.push({
          type: 'image',
          url: n.attrs!.src,
          alt: n.attrs!.alt ?? '',
          title: n.attrs!.title ?? null,
        })
      else unsupported()
      continue
    }
    const start = i
    while (i + 1 < nodes.length && JSON.stringify(nodes[i + 1].marks?.[depth]) === JSON.stringify(mark))
      i++
    const members = nodes.slice(start, i + 1)
    // Markdown code spans are literal and a link cannot contain a second link.
    if ((mark.type === 'code' || mark.type === 'link') &&
        members.some(m => m.type === 'inlineTag' || m.type === 'inlineMath' && mark.type === 'code')) {
      out.push({ type: 'html', value: members.map(m => writeRich({ ...m, marks: m.marks?.slice(depth) })).join('') })
      continue
    }
    if (mark.type === 'code') {
      if (members.some((m) => m.type !== 'text' || (m.marks?.length ?? 0) !== depth + 1)) unsupported()
      out.push({ type: 'inlineCode', value: members.map((m) => m.text).join('') })
      continue
    }
    const children = writeInline(members, depth + 1)
    if (mark.type === 'bold') out.push({ type: 'strong', children })
    else if (mark.type === 'italic') out.push({ type: 'emphasis', children })
    else if (mark.type === 'strike') out.push({ type: 'delete', children })
    else if (mark.type === 'link' && safeLink(mark.attrs?.href))
      out.push({ type: 'link', url: mark.attrs!.href, title: mark.attrs!.title ?? null, children })
    else {
      const [open, close] = wrapMark('\u0000', mark).split('\u0000')
      out.push({ type: 'html', value: open }, ...children, { type: 'html', value: close })
    }
  }
  return out
}

// GFM needs a paragraph for the checkbox. Keep HTML local to the list with
// a formatted task head so the parent list can still use Markdown.
function taskNeedsHTML(item: JSONContent) {
  if (item.type !== 'taskItem' && item.attrs?.taskChecked == null) return false
  const head = item.content?.[0]
  return head?.type !== 'paragraph' || !!head.attrs?.indent || !!head.attrs?.textAlign
}

function writeBlock(n: JSONContent): RootContent {
  const a = n.attrs ?? {}
  const children = n.content ?? []
  switch (n.type) {
    case 'table': {
      const first = children[0]?.content ?? []
      const align = first.map(cell => cell.attrs?.align ?? null)
      const simple = a.tableId == null && a.tableWidth == null && !a.tableIndent && a.hiddenDividers == null &&
        children.every((row, r) => row.attrs?.rowHeight == null && row.content?.length === first.length &&
          row.content.every((cell, c) => {
            const paragraph = cell.content?.[0]
            return cell.type === (r === 0 ? 'tableHeader' : 'tableCell') &&
              cell.attrs?.colspan === 1 && cell.attrs?.rowspan === 1 && !cell.attrs?.colwidth && cell.attrs?.backgroundColor == null &&
              cell.attrs.verticalAlign == null && cell.attrs.rotation == null && !cell.attrs.hiddenBorders && cell.attrs.visualGroup == null &&
              cell.attrs?.align === align[c] && cell.content?.length === 1 && paragraph?.type === 'paragraph' &&
              !paragraph.attrs?.indent && !paragraph.attrs?.textAlign && paragraph.attrs?.foldGroup == null
          }))
      if (!simple) return { type: 'html', value: writeRich(n) }
      return { type: 'table', align, children: children.map(row => ({
        type: 'tableRow', children: row.content!.map(cell => ({
          type: 'tableCell', children: writeInline(cell.content![0].content ?? []).map(inline =>
            inline.type === 'break' ? { type: 'html', value: '<br>' } : inline),
        })),
      })) }
    }
    case 'paragraph':
    case 'heading': {
      if (a.indent || a.textAlign || a.headingId || a.foldGroup != null || !children.length)
        return { type: 'html', value: writeRich(n) }
      const inline = writeInline(children)
      return n.type === 'heading'
        ? { type: 'heading', depth: a.level, children: inline }
        : { type: 'paragraph', children: inline }
    }
    case 'blockquote':
      return { type: 'blockquote', children: children.map(writeBlock) as BlockContent[] }
    case 'horizontalRule':
      return { type: 'thematicBreak' }
    case 'blockMath': {
      if (!validTex(a.tex, true) || !validMathOptions(a)) return unsupported()
      const graph = a.graph == null ? '' : '\n' + graphComment(a.graph)
      const size = a.size == null ? '' : '\n<!-- notarium:math-size=' + a.size + ' -->'
      const align = a.align == null ? '' : '\n<!-- notarium:math-align=' + a.align + ' -->'
      const background = a.background == null ? '' : '\n<!-- notarium:math-background=' + a.background + ' -->'
      return { type: 'html', value: delimitedTex(a.tex, true) + graph + size + align + background }
    }
    case 'codeBlock':
      return {
        type: 'code',
        lang: a.language ?? null,
        value: children.map((c) => c.text ?? '').join(''),
      }
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      if (a.markerWidth != null || a.listFormat ||
        children.some((item) => item.attrs?.itemIndent || item.attrs?.lineIndent || item.attrs?.markerStyle ||
          item.attrs?.numberPrefix != null || taskNeedsHTML(item) ||
          item.content?.some(block => block.attrs?.foldGroup != null)))
        return { type: 'html', value: writeRich(n) }
      return {
        type: 'list',
        ordered: n.type === 'orderedList',
        start: a.start ?? null,
        spread: false,
        children: children.map((item): ListItem => {
          const checked = n.type === 'taskList' ? !!item.attrs?.checked : item.attrs?.taskChecked ?? null
          const blocks = (item.content ?? []).map((block, i) => {
            if (checked == null || i !== 0) return writeBlock(block)
            const inline = writeInline(block.content ?? [])
            if (n.type === 'bulletList') inline.unshift({ type: 'html', value: taskWithBullet })
            // GFM only recognizes a task marker followed by paragraph content.
            else if (!inline.length) inline.push({ type: 'html', value: '<span></span>' })
            return { type: 'paragraph', children: inline } satisfies BlockContent
          })
          return { type: 'listItem', checked, spread: false, children: blocks as BlockContent[] }
        }),
      }
    case 'youtubeCard': {
      if (!/^[\w-]{11}$/.test(a.videoId)) return unsupported()
      if (a.resume !== true || a.width != null || a.height != null || a.widthPercent != null)
        return { type: 'html', value: writeRich(n) }
      return {
        type: 'paragraph',
        children: [
          {
            type: 'link',
            url: videoURL(a.videoId, a.start),
            children: [{ type: 'image', url: thumbnailURL(a.videoId), alt: a.title }],
          },
        ],
      }
    }
    case 'websiteCard':
    case 'documentFile':
    case 'mediaFile':
    case 'unmarkedItem':
      return { type: 'html', value: writeRich(n) }
    case 'rawMarkdown':
      return { type: 'html', value: a.source }
    default:
      return unsupported()
  }
}
function renderMarkdown(tree: RootContent) {
  return toMarkdown(
    { type: 'root', children: [tree] },
    {
      extensions: [gfmToMarkdown({ tablePipeAlign: false })],
      // A literal $$ can pair with a later paragraph, even when each
      // paragraph would round-trip in isolation. Escape text only.
      unsafe: [{
        character: '$', after: '\\$|(?=\\S)[^\\r\\n$]*[^\\s$]\\$(?!\\d)', inConstruct: 'phrasing',
        notInConstruct: ['autolink', 'destinationLiteral', 'destinationRaw', 'reference', 'titleQuote', 'titleApostrophe'],
      }],
      bullet: '-',
      rule: '-',
      listItemIndent: 'one',
      incrementListMarker: true,
    },
  ).replace(/\n$/, '')
}
function renderBlock(n: JSONContent) {
  return n.type === 'rawMarkdown' ? String(n.attrs?.source ?? '') : renderMarkdown(writeBlock(n))
}

function definitionSuffix(document: PMNode, permitted?: ReadonlyMap<string, string | null>) {
  const notes = new Map<string, string | null>()
  const reserved = new Set<string>()
  document.descendants(node => {
    if (node.type.name === 'footnoteReference') {
      const { id, text } = node.attrs
      if (!validFootnoteId(id) || typeof text !== 'string') return unsupported()
      const key = id.toLowerCase()
      const markdown = renderMarkdown({ type: 'footnoteDefinition', identifier: key, label: id,
        children: text ? [{ type: 'paragraph', children: [{ type: 'text', value: text }] }] : [] })
      if (permitted && permitted.get(key) !== markdown) return
      notes.set(key, !notes.has(key) || notes.get(key) === markdown ? markdown : null)
    } else if (node.type.name === 'rawMarkdown' && String(node.attrs.source).includes('[^')) {
      function collect(block: Nodes) {
        if (block.type === 'footnoteDefinition') reserved.add(block.identifier)
        if ('children' in block) for (const child of block.children) collect(child)
      }
      for (const block of markdownBlocks(node.attrs.source)) collect(block)
    }
  })
  for (const key of reserved) notes.delete(key)
  const markdown = Array.from(notes.values()).filter(value => value !== null).join('\n\n')
  return { notes, suffix: markdown ? '\n\n' + markdown : '' }
}
// ProseMirror shares unchanged, immutable node objects between transactions.
const blockMarkdown = new WeakMap<PMNode, string>()
function cachedBlock(node: PMNode) {
  const cached = blockMarkdown.get(node)
  if (cached !== undefined) return cached
  const markdown = renderBlock(node.toJSON())
  blockMarkdown.set(node, markdown)
  return markdown
}
function sameDoc(expected: PMNode, text: string) {
  return expected.eq(parseDocument(text, expected.type.schema))
}

/** Check the final representation before passing it to storage. Some boundaries
 * between inline marks cannot be represented by Markdown emphasis delimiters. */
export function serializeMarkdown(doc: JSONContent | PMNode): string {
  const original = doc instanceof PMNode ? doc : schema.nodeFromJSON(doc)
  original.check()
  if (original.type.name !== 'doc') unsupported()
  const blocks = original.content.content
  const pieces = blocks.map(cachedBlock)
  const definitions = definitionSuffix(original)
  const join = () =>
    pieces
      .map((text, i) => {
        const list = (n: PMNode) => ['bulletList', 'orderedList', 'taskList'].includes(n.type.name)
        return i &&
          list(blocks[i - 1]) &&
          list(blocks[i]) &&
          !text.startsWith('<') &&
          !pieces[i - 1].startsWith('<')
          ? boundary + '\n\n' + text
          : text
      })
      .join('\n\n') + definitions.suffix + '\n'
  let result = join()
  if (sameDoc(original, result)) return result
  for (let i = 0; i < blocks.length; i++) {
    const n = blocks[i]
    // An explicit source block can contain syntax that a newer editor now
    // recognizes, such as a table saved literally by an earlier version.
    const block = original.type.create(null, n)
    if (!sameDoc(block, pieces[i] + definitionSuffix(block, definitions.notes).suffix)) {
      pieces[i] = writeRich(n.toJSON())
      blockMarkdown.set(n, pieces[i])
    }
  }
  result = join()
  if (!sameDoc(original, result))
    throw new Error(t('O Markdown gerado alteraria o conteúdo. A gravação foi interrompida.'))
  return result
}
