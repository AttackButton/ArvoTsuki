import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { isMedia } from './media-range-selection'

// A list edit can rebuild an entire branch and sorting a table can replace
// every row. Count only content that disappears, regardless of its new order,
// marks or indentation. A multi-step edit still needs just two range scans.
export function largeRemoval(tr: Transaction, pasted: boolean) {
  if (isHistoryTransaction(tr)) return false
  const range = tr.changedRange()
  if (!range) return false
  const { before, doc } = tr
  const { from, to } = range
  // changedRange is in the new document. Both versions share the same
  // prefix and suffix outside it.
  const size = before.content.size
  const end = to + size - doc.content.size
  const margin = before.childCount === 1 && before.firstChild!.isTextblock ? 1 : 0
  const whole = from <= margin && end >= size - margin
  // Ordinary typing and backspace never need a document traversal.
  if (end <= from || (!whole && end - from < 2)) return false
  // Separate insertions can span the whole note without replacing anything.
  let replaced = 0
  for (const map of tr.mapping.maps) map.forEach((a, b) => { replaced += b - a })
  if (!replaced) return false
  const all = whole && replaced >= size - 2 * margin
  if (all && pasted) return true // A plain paste can also strip every mark.

  const lines = new Map<string, number>()
  const media = new Map<string, number>()
  let cells = 0
  function count(source: PMNode, until: number, delta: number) {
    let text = ''
    function finishLine() {
      if (!text) return
      for (const line of text.split(/\r\n?|\n/)) {
        if (line.length) lines.set(line, (lines.get(line) ?? 0) + delta)
      }
      text = ''
    }
    if (until <= from) return
    source.nodesBetween(from, until, (node, pos) => {
      if (node.isText) text += node.text!.slice(Math.max(0, from - pos), until - pos)
      else if (node.isTextblock || node.type.name === 'hardBreak') finishLine()
      else if (isMedia(node)) {
        const key = node.type.name + ':' + (node.attrs.src ?? node.attrs.videoId)
        media.set(key, (media.get(key) ?? 0) + delta)
      } else if (node.type.name === 'rawMarkdown') {
        finishLine()
        text = node.attrs.source
        finishLine()
      } else if ((node.type.spec.tableRole === 'cell' || node.type.spec.tableRole === 'header_cell') &&
          pos >= from && pos + node.nodeSize <= until) cells += delta
    })
    finishLine()
  }
  count(before, end, 1)
  count(doc, to, -1)
  let characters = 0, removedLines = 0, objects = 0
  for (const [line, lost] of lines) {
    if (lost <= 0) continue
    characters += line.length * lost
    removedLines += lost
  }
  for (const lost of media.values()) objects += Math.max(0, lost)
  return (all && (characters > 0 || objects > 0 || cells > 0)) ||
    (replaced >= (size - 2 * margin) * 0.75 && characters >= 16) ||
    (replaced >= 256 && characters >= 256) ||
    removedLines >= 4 || cells >= 6 || objects >= 2 || (objects > 0 && characters > 0)
}
