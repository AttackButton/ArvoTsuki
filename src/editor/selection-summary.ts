import { t } from '../i18n'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, type EditorState } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { avKind } from '../shared/av-media'
import { hasPickedMarkers, pickedLinePositions } from './line-selection'
import { isMovableHead } from './list-depth'
import { selectedMedia, type MediaOccurrence } from './media-actions'
import { isBlockMedia, lastMediaPick } from './media-range-selection'
import { inlineLineBreaks } from './text-lines'
import { TableGroupSelection } from './table-group-selection'

export interface SelectionSummary {
  kind: 'objects' | 'lines' | 'tables'
  label: string
  count: number
  objects: MediaOccurrence[]
  /** Positions in the document for revealing the first, final and active item. */
  start: number
  end: number
  last: number
}

function groupLabel({ node }: MediaOccurrence) {
  switch (node.type.name) {
    case 'image': return t('imagens selecionadas')
    case 'mediaFile': return avKind(node.attrs.src) === 'audio' ? t('áudios selecionados') : t('vídeos selecionados')
    case 'youtubeCard': return t('vídeos selecionados')
    case 'documentFile': return t('documentos selecionados')
    case 'websiteCard': return t('sites selecionados')
    default: return t('objetos selecionados')
  }
}

/** Count exactly the occurrences used by the media commands. Intervening
 * prose remains in the editor selection but does not add to a media count. */
export function selectionSummary(state: EditorState): SelectionSummary | undefined {
  const { selection, doc } = state
  if (selection instanceof TableGroupSelection) {
    const { positions } = selection
    return { kind: 'tables', label: positions.length + ' ' + t('tabelas selecionadas'), count: positions.length, objects: [],
      start: Math.min(...positions), end: Math.max(...positions), last: positions.at(-1)! }
  }
  const picked = pickedLinePositions(state)
  if ((selection.empty && !picked.length) || selection instanceof NodeSelection || selection instanceof CellSelection) return
  const objects = selectedMedia(state)
  if (objects.length >= 2) {
    const first = groupLabel(objects[0])
    const label = objects.every(item => groupLabel(item) === first) ? first : t('objetos selecionados')
    // The active range ends just after the object when selected forwards.
    const at = selection.head - Number(selection.anchor < selection.head)
    const recent = lastMediaPick.getState(state)
    // A picked marker leaves the caret on its line, possibly far from an
    // image at the other end. Prefer that line over a nearer sibling.
    const { $head } = selection
    const inLine = picked.length ? objects.filter(item => $head.parent.content.size
      ? item.pos >= $head.start() && item.pos < $head.end() : item.pos === $head.end() + 1) : []
    const active = inLine.length ? inLine : objects
    const last = objects.find(item => item.pos === recent) ??
      active.reduce((a, b) => Math.abs(b.pos - at) < Math.abs(a.pos - at) ? b : a)
    return { kind: 'objects', count: objects.length, label: objects.length + ' ' + label, objects,
      start: objects[0].pos, end: objects.at(-1)!.pos, last: last.pos }
  }

  // Several Ctrl-picked words can share a logical line. Use its start as the
  // identity while keeping the selected endpoints for long, wrapped lines.
  const lines = new Set<number>()
  let start = Infinity, end = -1, last = Infinity
  function line(pos: number, left = pos, right = pos) {
    lines.add(pos)
    start = Math.min(start, left)
    end = Math.max(end, right)
    const nearest = Math.min(right, Math.max(left, selection.head))
    if (Math.abs(nearest - selection.head) < Math.abs(last - selection.head)) last = nearest
  }
  function inspect(node: PMNode, pos: number, from: number, to: number) {
    const content = pos + 1
    let left = content
    function include(right: number) {
      // Ending at column zero excludes the line immediately after the break.
      if (from <= right && to > left) line(left, Math.max(from, left), Math.min(to, right))
    }
    for (const { offset, width } of inlineLineBreaks(node)) {
      include(content + offset)
      left = content + offset + width
      if (left >= to) return
    }
    include(content + node.content.size)
  }
  if (picked.length) {
    const markers = hasPickedMarkers(state)
    for (const pos of picked) {
      const node = doc.nodeAt(pos)
      if (!node) continue
      if (markers) line(pos + 1, pos + 1, pos + 1 + node.content.size)
      else inspect(node, pos, pos, pos + node.nodeSize)
    }
  } else {
    for (const { $from, $to } of selection.ranges) {
      doc.nodesBetween($from.pos, $to.pos, (node, pos, parent, index) => {
        if (isBlockMedia(node)) line(pos)
        if (!node.isTextblock) return true
        // An indented card can have a required empty paragraph on the same
        // row. A final empty editor paragraph is only a place for the caret.
        if (!node.content.size && parent &&
          ((index === 0 && isMovableHead(parent, 1)) || (parent === doc && index === doc.childCount - 1))) return false
        inspect(node, pos, $from.pos, $to.pos)
        return false
      })
    }
  }
  if (lines.size >= 2) return { kind: 'lines', label: lines.size + ' ' + t('linhas selecionadas'),
    count: lines.size, objects: [], start, end, last }
}
