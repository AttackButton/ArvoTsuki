import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import type { OcrListMode } from '../shared/ocr'
import type { OcrListMarker } from '../shared/ocr-list'
import { imageReviewLines, type ImageSpacing } from './image-text-lines'

function continues(first: OcrListMarker, count: number, next?: OcrListMarker) {
  if (next?.kind !== first.kind) return false
  // A skipped number, a restart or a new alphabet gets its own list.
  // Otherwise the editor would silently renumber the transcription.
  return first.kind !== 'orderedList' || next.kind === 'orderedList' &&
    next.style === first.style && next.start === first.start + count
}

interface BlockOptions extends ImageSpacing {
  lists?: OcrListMode
  bullets?: { listFormat: string | null }
}

// A second, empty paragraph inside an item keeps the list continuous and
// survives a native copy/paste without adding an empty marker or task.
export function imageListBlocks(schema: Schema, text: string, render: (value: string, lineIndex: number, color: string) => PMNode,
  options: BlockOptions = {}): PMNode[] {
  const { paragraph, hardBreak, taskItem, listItem, bulletList } = schema.nodes
  const lines = imageReviewLines(text, options)
  const blocks: PMNode[] = []
  const { lists = 'native', bullets } = options
  const generated = (i: number) => lines[i]?.bullet ? bullets : undefined
  const itemBody = (body: PMNode, gap: boolean) => gap ? [body, paragraph.create()] : [body]
  let i = 0
  while (i < lines.length) {
    const first = lines[i].marker
    if (first && lists === 'native') {
      const items: PMNode[] = []
      do {
        const marker = lines[i].marker!
        const { line, index, color, gapAfter } = lines[i++]
        const body = paragraph.create(null, render(line.slice(marker.prefix.length), index, color))
        const content = itemBody(body, gapAfter)
        items.push(marker.kind === 'taskList' ? taskItem.create({ checked: marker.checked }, content)
          : listItem.create({ markerStyle: marker.style, taskChecked: marker.checked ?? null }, content))
      } while (continues(first, items.length, lines[i]?.marker))
      const attrs = first.kind === 'orderedList' ? { start: first.start } : null
      blocks.push(schema.nodes[first.kind].create(attrs, items))
      continue
    }

    // Keep soft breaks in the current paragraph. If bullets are disabled,
    // ordinary paragraphs share a text block, separated by one or two breaks.
    const auto = generated(i)
    const items: PMNode[] = []
    do {
      const inline: PMNode[] = []
      let gap = false
      for (;;) {
        const { line, index, color, marker, gapAfter } = lines[i++]
        const body = lists === 'remove' ? line.slice(marker?.prefix.length ?? 0) : line
        if (body) inline.push(render(body, index, color))
        gap = gapAfter
        if (i === lines.length || generated(i) || (lines[i].marker && (auto || lists === 'native'))) break
        inline.push(hardBreak.create())
        if (gap) inline.push(hardBreak.create())
      }
      const body = paragraph.create(null, inline)
      if (auto) items.push(listItem.create(null, itemBody(body, gap)))
      else blocks.push(...itemBody(body, gap))
    } while (auto && generated(i))
    if (auto) blocks.push(bulletList.create({ listFormat: auto.listFormat }, items))
  }
  return blocks
}
