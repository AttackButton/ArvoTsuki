import { Extension, getChangedRanges } from '@tiptap/core'
import type { Fragment, Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { findTextLinks, type TextLink, type TextLinkMode } from '../shared/web-links'
import { libraryDestination } from '../shared/note-link'

/** Find addresses even when a word inside the URL has its own text formatting. */
export function findInlineLinks(content: Fragment, mode: TextLinkMode = 'all'): TextLink[] {
  const links: TextLink[] = []
  let run = '', start = 0
  const flush = () => {
    if (!run) return
    for (const { from, to, href } of findTextLinks(run, mode)) {
      links.push({ from: start + from, to: start + to, href })
    }
    run = ''
  }
  content.forEach((node, offset) => {
    if (node.isText && !node.marks.some(mark => mark.type.name === 'link' || mark.type.name === 'noAutoLink' || mark.type.spec.code)) {
      if (!run) start = offset
      run += node.text
    } else flush()
  })
  flush()
  return links
}

const plainLinks = new PluginKey<{ enabled: boolean; decorations: DecorationSet }>('folioPlainWebLinks')

export function webAutoLinkEnabled(state: EditorState, tr?: Transaction): boolean {
  return tr?.getMeta(plainLinks) ?? plainLinks.getState(state)?.enabled ?? true
}

export function setWebAutoLinkEnabled(view: EditorView, enabled: boolean) {
  if (!view.isDestroyed && webAutoLinkEnabled(view.state) !== enabled)
    view.dispatch(view.state.tr.setMeta(plainLinks, enabled).setMeta('addToHistory', false))
}

function decorate(doc: PMNode, from: number, to: number, enabled: boolean, previous = DecorationSet.empty) {
  const added: Decoration[] = []
  let first = doc.content.size, last = 0
  doc.nodesBetween(from, to, (block, pos) => {
    if (!block.isTextblock) return true
    const start = pos + 1
    first = Math.min(first, start)
    last = start + block.content.size
    if (!block.type.spec.code) {
      // Bare text uses only explicit protocols. A pasted www. address already
      // carries an HTTPS link mark when automatic conversion was enabled.
      for (const link of findInlineLinks(block.content, enabled ? 'protocol' : 'internal')) {
        const attrs: Record<string, string> = { nodeName: 'a', href: link.href, 'data-plain-web-link': '' }
        const target = libraryDestination(link.href)
        if (target) attrs['data-library-link'] = target.kind
        added.push(Decoration.inline(start + link.from, start + link.to, attrs, { href: link.href }))
      }
    }
    return false
  })
  if (last < first) return previous
  return previous.remove(previous.find(first, last)).add(doc, added)
}

export function plainLinkAt(state: EditorState, from: number, to = from): TextLink | undefined {
  const link = plainLinks.getState(state)?.decorations.find(from, to).find(link => link.from <= from && link.to >= to)
  if (link) return { from: link.from, to: link.to, href: link.spec.href }
}

export function plainLinksInRange(state: EditorState, from: number, to: number): TextLink[] {
  return (plainLinks.getState(state)?.decorations.find(from, to) ?? [])
    .filter(link => link.from < to && link.to > from)
    .map(link => ({ from: link.from, to: link.to, href: link.spec.href }))
    .sort((a, b) => a.from - b.from)
}

// Decorate literal addresses without changing their Markdown, including source
// saved by earlier versions and text explicitly pasted without formatting.
export const PlainWebLinks = Extension.create<{ enabled: boolean }>({
  name: 'plainWebLinks',
  addOptions: () => ({ enabled: true }),
  addProseMirrorPlugins() {
    const initial = this.options.enabled
    return [new Plugin({
      key: plainLinks,
      state: {
        init: (_, state) => ({ enabled: initial, decorations: decorate(state.doc, 0, state.doc.content.size, initial) }),
        apply(tr, previous) {
          const enabled = tr.getMeta(plainLinks) ?? previous.enabled
          if (enabled !== previous.enabled)
            return { enabled, decorations: decorate(tr.doc, 0, tr.doc.content.size, enabled) }
          if (!tr.docChanged) return previous
          const mapped = previous.decorations.map(tr.mapping, tr.doc)
          // A bulk edit can replace an entire subtree even when some of its
          // text is identical. Rescan the replaced ranges as well as mark edits.
          let from = tr.doc.content.size, to = 0
          for (const { newRange } of getChangedRanges(tr)) {
            from = Math.min(from, Math.max(0, newRange.from - 1))
            to = Math.max(to, Math.min(tr.doc.content.size, newRange.to + 1))
          }
          return { enabled, decorations: to >= from ? decorate(tr.doc, from, to, enabled, mapped) : mapped }
        },
      },
      props: { decorations: state => plainLinks.getState(state)?.decorations },
    })]
  },
})
