import { Node } from '@tiptap/core'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'

export interface FootnoteData { id: string; text: string }

export function validFootnoteId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,999}$/.test(id)
}

export function readFootnoteElement(el: Element): FootnoteData | null {
  if (el.tagName !== 'SUP' || el.childNodes.length) return null
  const id = el.getAttribute('data-footnote-id')
  const text = el.getAttribute('data-footnote-text')
  return validFootnoteId(id) && text !== null ? { id, text } : null
}

/** Different documents may both call their first footnote "1". */
export function resolvePastedFootnotes(slice: Slice, document: PMNode): Slice {
  const incoming: PMNode[] = []
  slice.content.descendants(node => {
    if (node.type.name === 'footnoteReference') incoming.push(node)
  })
  if (!incoming.length) return slice
  const occupied = new Map<string, PMNode | null>()
  document.descendants(node => {
    if (node.type.name === 'footnoteReference') occupied.set(node.attrs.id.toLowerCase(), node)
    if (node.type.name === 'rawMarkdown') {
      for (const match of String(node.attrs.source).matchAll(/^\s*\[\^([A-Za-z0-9_-]+)\]:/gm)) {
        const key = match[1].toLowerCase()
        if (!occupied.has(key)) occupied.set(key, null)
      }
    }
  })
  const replacements = new Map<PMNode, PMNode>()
  const remapped = new Map<string, Map<string, string>>()
  for (const node of incoming) {
    const key = node.attrs.id.toLowerCase()
    const existing = occupied.get(key)
    if (existing === undefined) { occupied.set(key, node); continue }
    let id = existing?.attrs.id
    if (!existing || existing.attrs.text !== node.attrs.text) {
      const variants = remapped.get(key) ?? new Map<string, string>()
      id = variants.get(node.attrs.text) ?? 'fn-' + crypto.randomUUID()
      variants.set(node.attrs.text, id)
      remapped.set(key, variants)
    }
    if (id !== node.attrs.id)
      replacements.set(node, node.type.create({ ...node.attrs, id }, null, node.marks))
  }
  if (!replacements.size) return slice
  function replace(node: PMNode): PMNode {
    if (node.isLeaf) return replacements.get(node) ?? node
    return node.copy(Fragment.fromArray(node.content.content.map(replace)))
  }
  return new Slice(Fragment.fromArray(slice.content.content.map(replace)), slice.openStart, slice.openEnd)
}

export const FootnoteReference = Node.create({
  name: 'footnoteReference',
  inline: true,
  group: 'inline',
  atom: true,
  addAttributes: () => ({
    id: { default: null, rendered: false, parseHTML: el => el.getAttribute('data-footnote-id') },
    text: { default: '', rendered: false, parseHTML: el => el.getAttribute('data-footnote-text') },
  }),
  parseHTML: () => [{ tag: 'sup[data-footnote-id][data-footnote-text]', getAttrs: el => readFootnoteElement(el) ?? false }],
  renderHTML({ node }) {
    return ['sup', { 'data-footnote-id': node.attrs.id, 'data-footnote-text': node.attrs.text }]
  },
  renderText: ({ node }) => '[^' + node.attrs.id + ']',
  addProseMirrorPlugins: () => [new Plugin({ props: {
    transformPasted: (slice, view) => resolvePastedFootnotes(slice, view.state.doc),
  } })],
})
