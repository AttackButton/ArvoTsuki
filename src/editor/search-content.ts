import type { Node as PMNode } from '@tiptap/pm/model'
import { frontMatterEnd } from '../shared/markdown-frontmatter'
import { linkKinds, type SearchEntry, type SearchKind } from '../shared/search-content'
import { documentLinks } from './link-occurrences'
import { isBlockMedia } from './media-range-selection'
import { videoURL } from './schema'

// Search local labels, never the live player, a remote document or hidden
// link destinations. A type-specific search can additionally match the URL.
export function leafLabel(node: PMNode) {
  switch (node.type.name) {
    case 'hardBreak': return '\n'
    case 'inlineTag': return '#' + node.attrs.path
    case 'inlineMath':
    case 'blockMath': return String(node.attrs.tex)
    case 'image': return String(node.attrs.alt ?? '')
    case 'youtubeCard': return String(node.attrs.title)
    case 'footnoteReference': return String(node.attrs.text)
    case 'rawMarkdown': {
      const source = String(node.attrs.source)
      return source.slice(frontMatterEnd(source))
    }
    default: return String(node.attrs.name ?? '')
  }
}

export function editorSearchText(doc: PMNode) {
  return doc.textBetween(0, doc.content.size, '\n', leafLabel).trim()
}

export function proseLabel(node: PMNode) {
  return node.type.name === 'inlineTag' || node.type.name === 'hardBreak' ? leafLabel(node) : ' '
}

interface LocatedEntry {
  entry: SearchEntry
  from: number
  to: number
  node?: PMNode
}

const indexed = new WeakMap<PMNode, LocatedEntry[]>()

// Keep the same document order as the Markdown reader. A table or paragraph
// comes before its objects. Only the serializable entries go to the Main.
export function locatedEntries(doc: PMNode) {
  const cached = indexed.get(doc)
  if (cached) return cached
  const entries: LocatedEntry[] = []
  const links = new Map(documentLinks(doc).map(link => [link.from, link]))
  let tableEnd = 0
  doc.descendants((node, from) => {
    if (node.isText) return
    const to = from + node.nodeSize
    if (node.type.name === 'table') {
      tableEnd = Math.max(tableEnd, to)
      const text = node.textBetween(0, node.content.size, '\n', leafLabel)
      entries.push({ entry: { kinds: ['table'], text }, from, to, node })
    } else if (node.isTextblock && from >= tableEnd) {
      const text = node.textBetween(0, node.content.size, '', proseLabel)
      if (text.trim()) entries.push({ entry: { kinds: ['text'], text }, from, to, node })
    } else if (isBlockMedia(node)) {
      const href = node.type.name === 'youtubeCard' ? videoURL(node.attrs.videoId, node.attrs.start) : node.attrs.src
      const kinds = linkKinds(href)
      if (kinds.length) entries.push({ entry: { kinds, text: leafLabel(node), href }, from, to, node })
      links.delete(from)
    } else if (node.type.name === 'image' || node.type.name === 'inlineMath' || node.type.name === 'blockMath') {
      const link = links.get(from)
      const kinds: SearchKind[] = [node.type.name === 'image' ? 'image' : 'formula']
      const entry: SearchEntry = { kinds, text: leafLabel(node) }
      if (link?.to === to) {
        entry.href = link.href
        if (node.type.name === 'image') entry.fileSrc = node.attrs.src
        entry.kinds = [...new Set([...linkKinds(link.href), ...kinds])]
        links.delete(from)
      } else if (node.type.name === 'image') {
        kinds.push('file')
        entry.href = node.attrs.src
      }
      entries.push({ entry, from, to, node })
    }
  })
  // The link index already joins ranges broken by bold/italic and skips URLs
  // in code. Local file cards need their own entries even without a web URL.
  for (const { from, to, href, label } of links.values()) {
    const kinds = linkKinds(href)
    if (kinds.length) entries.push({ entry: { kinds, text: label, href }, from, to })
  }
  if (links.size) entries.sort((a, b) => a.from - b.from)
  indexed.set(doc, entries)
  return entries
}

export function editorSearchEntries(doc: PMNode): SearchEntry[] {
  return locatedEntries(doc).map(item => item.entry)
}
