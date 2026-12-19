import { Extension, type Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { entryMatches, entrySnippet, locationCandidate, type SearchKind } from '../shared/search-content'
import type { FileLocation } from '../shared/file-location'
import { searchMatches } from '../shared/search-text'
import { revealHeadingPosition } from './heading-fold'
import { leafLabel, locatedEntries, proseLabel } from './search-content'
export { editorSearchEntries, editorSearchText } from './search-content'

export type SearchMatch = { from: number; to: number; card?: boolean; imageSrc?: string; snippet?: string }

// Inline objects occupy one ProseMirror position, however long their labels.
// Map both ends of each match back to the source, including matches across
// formatting marks or between a formula and the text that follows it.
function blockMatches(node: PMNode, start: number, term: string, hits: SearchMatch[], label = leafLabel) {
  const atoms: { from: number; to: number; pos: number }[] = []
  let text = ''
  node.forEach((child, offset) => {
    if (child.isText) text += child.text
    else {
      const from = text.length
      text += label(child) || ' '
      atoms.push({ from, to: text.length, pos: start + offset })
    }
  })
  let index = 0, extra = 0
  function position(offset: number) {
    while (index < atoms.length && atoms[index].to <= offset) {
      const atom = atoms[index++]
      extra += atom.to - atom.from - 1
    }
    const atom = atoms[index]
    return atom && atom.from <= offset ? atom.pos : start + offset - extra
  }
  for (const match of searchMatches(text, term)) {
    const from = position(match.from)
    const to = position(match.to - 1) + 1
    const atom = atoms[index]
    if (to === from + 1 && atom?.pos === from) {
      // A formula containing the same letter several times is still one object.
      if (hits.at(-1)?.from !== from)
        hits.push({ from, to, card: true, snippet: entrySnippet({ kinds: [], text: text.slice(atom.from, atom.to) }, term) })
    } else hits.push({ from, to })
  }
}

function contentMatches(container: PMNode, first: number, term: string, hits: SearchMatch[]) {
  container.descendants((node, pos) => {
    const from = first + pos
    if (node.isTextblock) {
      blockMatches(node, from + 1, term, hits)
      return false
    }
    if (node.isLeaf) {
      const text = leafLabel(node)
      if (text && searchMatches(text, term).next().value)
        hits.push({ from, to: from + node.nodeSize, card: true, snippet: entrySnippet({ kinds: [], text }, term) })
    }
  })
}

// The library lists one row per filtered object. The note can highlight
// several occurrences of the same word inside one paragraph or table.
export function editorMatches(doc: PMNode, term: string, kinds: readonly SearchKind[] = [], occurrence?: number,
  location?: Exclude<FileLocation, 'missing'>): SearchMatch[] {
  const hits: SearchMatch[] = []
  if (!kinds.length) {
    if (term) contentMatches(doc, 0, term, hits)
    return hits
  }
  let index = 0
  for (const { entry, from, to, node } of locatedEntries(doc)) {
    if (!entryMatches(entry, kinds, term)) continue
    if (occurrence !== undefined && index++ !== occurrence) continue
    if (!locationCandidate(entry.fileSrc ?? entry.href, location)) continue
    if (node?.isTextblock && term) blockMatches(node, from + 1, term, hits, proseLabel)
    else if (node?.type.name === 'table' && term) contentMatches(node, from + 1, term, hits)
    else {
      const snippet = entrySnippet(entry, term)
      if (node?.isTextblock) hits.push({ from: from + 1, to: to - 1, snippet })
      else hits.push({ from, to, card: !!node, snippet })
    }
    if (occurrence !== undefined) break
  }
  if (kinds.length > 1 && term) {
    // A cell can contain a link or formula matching another active filter.
    hits.sort((a, b) => a.from - b.from || a.to - b.to)
    return hits.filter((hit, i) => hit.from !== hits[i - 1]?.from || hit.to !== hits[i - 1]?.to)
  }
  return hits
}

const highlights = new PluginKey<DecorationSet>('folioSearchMatches')
export const SearchHighlights = Extension.create({
  name: 'folioSearchHighlights',
  addProseMirrorPlugins: () => [new Plugin({
    key: highlights,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, previous) => tr.getMeta(highlights) ??
        (tr.docChanged ? previous.map(tr.mapping, tr.doc) : previous),
    },
    props: { decorations: state => highlights.getState(state) },
  })],
})

export function showSearchMatches(editor: Editor, hits: SearchMatch[], activeIndex: number, select = true, kind = 'search-hit') {
  if (editor.isDestroyed) return
  const hit = hits[activeIndex]
  if (hit && select) revealHeadingPosition(editor.view, hit.from)
  const { state, view } = editor
  const ranges = hits.map(({ from, to, card, imageSrc }, index) => {
    const attrs = { class: index === activeIndex ? kind + ' ' + kind + '-current' : kind }
    return card || imageSrc ? Decoration.node(from, to, attrs) : Decoration.inline(from, to, attrs)
  })
  const tr = state.tr.setMeta(highlights, DecorationSet.create(state.doc, ranges))
  if (hit && select) tr.setSelection(hit.card || hit.imageSrc ? NodeSelection.create(state.doc, hit.from) :
    TextSelection.create(state.doc, hit.from, hit.to)).scrollIntoView()
  view.dispatch(tr.setMeta('addToHistory', false))
}

export function clearSearchMatches(editor: Editor) {
  if (editor.isDestroyed) return
  const current = highlights.getState(editor.state)
  if (current && current !== DecorationSet.empty) editor.view.dispatch(editor.state.tr.setMeta(highlights, DecorationSet.empty))
}
