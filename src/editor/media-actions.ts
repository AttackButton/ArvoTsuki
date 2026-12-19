import { t } from '../i18n'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, Selection } from '@tiptap/pm/state'
import type { EditorState } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import type { PlaybackMode } from '../shared/api'
import { hasImagePlaybackMode } from '../shared/playback-mode'
import { pickedLinePositions } from './line-selection'
import { isMediaHead } from './list-depth'
import { isMedia, mediaAtTarget } from './media-range-selection'
import { focusSelection } from './selection-focus'
export { mediaAtTarget }

export const selectMediaTooltip = t('Selecionar este item para copiar ou mover na nota')
export const removeMediaTooltip = t('Remover apenas este item da nota. Use Desfazer para recuperá-lo.')

export type MediaOccurrence = { node: PMNode; pos: number }

export function selectedMedia(state: EditorState): MediaOccurrence[] {
  const { doc, selection } = state
  const result = new Map<number, PMNode>()
  function collect(from: number, to: number) {
    if (from >= to) return
    doc.nodesBetween(from, to, (node, pos) => {
      if (isMedia(node) && pos >= from && pos + node.nodeSize <= to) result.set(pos, node)
    })
  }
  const picked = pickedLinePositions(state)
  if (picked.length) {
    for (const pos of picked) {
      const line = doc.nodeAt(pos)
      if (!line) continue
      const end = pos + line.nodeSize
      collect(pos, end)
      // A list item can have a required empty paragraph and the media on the same marked line.
      const after = doc.resolve(end)
      if (isMediaHead(after.parent, after.index()) && isMedia(after.nodeAfter))
        result.set(end, after.nodeAfter!)
    }
  } else for (const { $from, $to } of selection.ranges) collect($from.pos, $to.pos)
  return [...result].map(([pos, node]) => ({ pos, node })).sort((a, b) => a.pos - b.pos)
}

// A right click outside the selection still acts on the specific occurrence.
export function contextMediaOccurrences(view: EditorView, target?: Element): MediaOccurrence[] {
  const selected = selectedMedia(view.state)
  if (!target) return selected
  const clicked = mediaAtTarget(view, target)
  if (!clicked) return []
  return selected.some(media => media.pos === clicked.from) ? selected : [{ node: clicked.node, pos: clicked.from }]
}

export function selectedMediaUnderPointer(view: EditorView, event: MouseEvent) {
  const { state } = view
  const { selection } = state
  const picks = pickedLinePositions(state)
  if (selection instanceof NodeSelection || selection.empty && !picks.length ||
      !(event.target instanceof Element) || !view.dom.contains(event.target)) return false
  const selected = selectedMedia(state)
  if (!selected.length) return false
  const clicked = mediaAtTarget(view, event.target)
  if (clicked) return selected.some(media => media.pos === clicked.from)
  const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
  if (!hit) return false
  const at = state.doc.resolve(hit.pos)
  if (picks.length) return at.parent.isTextblock && picks.includes(at.before())
  return selection.ranges.some(({ $from, $to }) => $from.pos <= hit.pos && hit.pos <= $to.pos)
}

export function supportsDisplayMode({ node }: MediaOccurrence) {
  return node.type.name === 'mediaFile' || node.type.name === 'image' && hasImagePlaybackMode(node.attrs.src)
}

export type MediaChange = { type: 'loop'; enabled: boolean } | { type: 'display'; mode: PlaybackMode | null } |
  { type: 'remove' }

export function changeContextMedia(view: EditorView, target: Element | undefined, change: MediaChange) {
  if (view.isDestroyed || !view.editable) return
  const media = contextMediaOccurrences(view, target)
  const { state } = view
  const tr = state.tr
  for (const item of media.toReversed()) {
    const { node, pos } = item
    switch (change.type) {
      case 'loop':
        if (node.type.name === 'mediaFile' && node.attrs.loop !== change.enabled)
          tr.setNodeAttribute(pos, 'loop', change.enabled)
        break
      case 'display':
        if (supportsDisplayMode(item) && node.attrs.playbackMode !== change.mode)
          tr.setNodeAttribute(pos, 'playbackMode', change.mode)
        break
      case 'remove':
        tr.delete(pos, pos + node.nodeSize)
        break
    }
  }
  if (tr.docChanged) {
    if (change.type === 'remove') tr.setMeta('removeMedia', true)
    if (change.type === 'remove' && media.length === 1)
      tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(media[0].pos))))
    else tr.setSelection(state.selection.getBookmark().map(tr.mapping).resolve(tr.doc))
    view.dispatch(closeHistory(tr).scrollIntoView())
  }
  view.focus()
}

// Resolve the card again when the menu action runs. Pending imports can move
// its position, and several occurrences can refer to the same attachment.
export function changeNoteMedia(view: EditorView, target: Element, action: 'select' | 'remove') {
  if (view.isDestroyed || (action === 'remove' && !view.editable)) return
  const media = mediaAtTarget(view, target)
  if (!media) return
  if (action === 'select') {
    view.dispatch(view.state.tr.setSelection(media).scrollIntoView())
    focusSelection(view)
    return
  }
  changeContextMedia(view, target, { type: 'remove' })
}
