import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { readingKey } from '../shared/link-occurrences'
import { countButton, labelCount, type AttachmentCounts } from './attachment-counts'
import { documentReferences } from './link-occurrences'
import { pageImageElement } from './sized-image-view'

const images = new PluginKey<{ counts?: AttachmentCounts; decorations: DecorationSet }>('imageOccurrences')

// A separate widget leaves the image node, inline marks, selection and clipboard intact.
function badges(doc: PMNode, counts: AttachmentCounts) {
  const decorations: Decoration[] = []
  let ordinal = 0
  for (const card of documentReferences(doc).mediaCards) {
    if (card.kind !== 'image') continue
    const key = 'image/' + readingKey(card)
    const count = counts.get(key)
    if (!count) continue
    const anchor = '--counted-image-' + ++ordinal
    decorations.push(Decoration.node(card.pos, card.pos + 1, {
      class: 'counted-image', style: '--occurrence-anchor: ' + anchor,
    }))
    let resize: ResizeObserver | undefined
    decorations.push(Decoration.widget(card.pos + 1, (view, getPos) => {
      const button = countButton(view, key, () => {
        const end = getPos()
        return end === undefined ? undefined : end - 1
      })
      labelCount(button, count)
      button.style.setProperty('position-anchor', anchor)
      // Once the view is mounted, keep tiny icons and collapsed animation
      // controls clickable by placing their count alongside them.
      queueMicrotask(() => {
        if (!button.isConnected || view.isDestroyed) return
        const end = getPos()
        const image = end !== undefined && pageImageElement(view.nodeDOM(end - 1))
        if (!image) return
        resize = new ResizeObserver(([{ contentRect }]) => {
          button.toggleAttribute('data-compact', contentRect.width < 52 || contentRect.height < 32)
        })
        resize.observe(image)
      })
      return button
    }, { side: -1, marks: [], ignoreSelection: true, stopEvent: () => true,
      destroy: () => resize?.disconnect(),
      key: [key, anchor, count.total, count.notes].join(':') }))
  }
  return DecorationSet.create(doc, decorations)
}

export function setImageCounts(view: EditorView, counts?: AttachmentCounts) {
  const next = counts && [...counts.values()].some(count => count.kind === 'image') ? counts : undefined
  if (images.getState(view.state)?.counts !== next)
    view.dispatch(view.state.tr.setMeta(images, next ?? null).setMeta('addToHistory', false))
}

export const ImageCountBadges = Extension.create({
  name: 'imageCountBadges',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: images,
      state: {
        init: () => ({ counts: undefined, decorations: DecorationSet.empty }),
        apply(tr, old) {
          const change = tr.getMeta(images)
          const counts = change === undefined ? old.counts : change ?? undefined
          if (counts === old.counts && (!counts || !tr.docChanged)) return old
          return { counts, decorations: counts ? badges(tr.doc, counts) : DecorationSet.empty }
        },
      },
      props: { decorations: state => images.getState(state)?.decorations },
    })]
  },
})
