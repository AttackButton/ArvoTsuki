import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { cellAround, CellSelection } from '@tiptap/pm/tables'
import type { Step } from '@tiptap/pm/transform'
import { encodeListFormat } from '../shared/list-format'
import { DisjointTextSelection } from './disjoint-text-selection'
import { hasPickedMarkers, inlineLineBreaks, pickedLinePositions } from './line-selection'
import { branchOffset } from './list-depth'
import { getListFormat, listMarkersByLevel } from './lists'
import { markerLineBreaks, splitMarkerLines } from './marker-lines'
import { MediaRangeSelection } from './media-range-selection'
import { absolutePosition, replaceOutline, rowEnd, textRangeRows, type OutlineRow } from './moved-outline-blocks'
import { blankLine, outlineAt, type OutlineLine } from './outline-movement'
import { analyzeTableLines, previewOutlineTable, tableBranchEnd, tableSeparator, type OutlineTableContent, type OutlineTableOptions } from './outline-table-grid'
import { dispatchTableInsertion, selectInsertedCell } from './table-structure'

export { defaultOutlineTableOptions, previewOutlineTable, type OutlineTableOptions } from './outline-table-grid'

type Outline = NonNullable<ReturnType<typeof outlineAt>>
export type OutlineTableSource = OutlineTableContent & {
  original: PMNode
  steps: readonly Step[]
  outline: Outline
  copyAt: number
}

const selectLines = t('Posicione o cursor em uma linha com subitens ou selecione as linhas a converter.')
const nestedTable = t('Selecione linhas fora de tabelas. Uma tabela não pode conter outra.')

function selectedLines(doc: PMNode, selection: Selection) {
  const picks = pickedLinePositions({ selection })
  let range = selection
  if (picks.length) {
    const ordered = picks.toSorted((a, b) => a - b)
    const last = ordered.at(-1)!
    range = MediaRangeSelection.create(doc, ordered[0] + 1, last + doc.nodeAt(last)!.nodeSize - 1)
  } else if (selection instanceof NodeSelection && selection.node.isBlock) {
    // Inspect the whole block, including a table hidden inside a quotation.
    range = MediaRangeSelection.create(doc, selection.from, selection.to)
  }
  const outline = outlineAt(range, undefined, 'sort')
  if (!outline) return
  const { lines, a, b } = outline
  const chosen = new Set<OutlineLine>()
  let individual = false
  if (picks.length) {
    const positions = new Set(picks)
    for (const line of lines) {
      if (positions.has(line.pos + Number(line.headCount > 0))) chosen.add(line)
    }
    individual = true
  } else if (selection.empty) {
    if (blankLine(lines[a])) return
    const last = tableBranchEnd(lines, a, outline.extend)
    if (last === a) return
    for (let i = a; i <= last; i++) chosen.add(lines[i])
  } else if (selection instanceof DisjointTextSelection) {
    individual = true
    for (const { first, last } of textRangeRows(lines, selection)) {
      if (first < 0 || last < first) return
      if (first !== last) individual = false
      for (let i = first; i <= last; i++) chosen.add(lines[i])
    }
  } else {
    for (let i = a; i <= b; i++) chosen.add(lines[i])
  }
  if (!chosen.size) return
  if (individual && (chosen.size > 1 || hasPickedMarkers({ selection }))) {
    // Each independently picked line sets its own reference level. Stop at
    // the next explicit title even when it is nested under this one.
    const titles = [...chosen].filter(line => !tableSeparator(line))
    const expanded = new Set<OutlineLine>()
    for (const [index, title] of titles.entries()) {
      const end = tableBranchEnd(lines, title.order, outline.extend, titles[index + 1]?.order)
      for (let i = title.order; i <= end; i++) expanded.add(lines[i])
    }
    return { outline, chosen: expanded, titles: new Set(titles) }
  }
  return { outline, chosen }
}

function containsTable(node: PMNode): boolean {
  return !!node.type.spec.tableRole || !node.isTextblock && node.content.content.some(containsTable)
}

function rowContainsTable(line: OutlineLine) {
  // Only the head moves with this line. Its children have their own rows.
  if (!line.headCount) return containsTable(line.node)
  for (let i = 0; i < line.headCount; i++) if (containsTable(line.node.child(i))) return true
  return false
}

function conversionBreaks(doc: PMNode, selection: Selection, rows: OutlineLine[], titles?: ReadonlySet<OutlineLine>) {
  const plain = rows.filter(line => !line.headCount && ['paragraph', 'heading'].includes(line.node.type.name))
  if (!plain.length) return []
  // Whole paragraphs picked as titles retain their inline breaks. For a
  // partial text pick only the logical line containing the selection moves.
  const positions = new Set(plain.map(line => line.pos))
  const breaks = titles && pickedLinePositions({ selection }).length ? [] :
    markerLineBreaks({ doc, selection }).breaks.filter(at => positions.has(doc.resolve(at).before()))
  if (!titles) return breaks
  // Automatic descendants are outside the original selection. Splitting
  // their plain text creates body rows and must never add more titles.
  for (const line of plain) {
    if (titles.has(line)) continue
    for (const { offset } of inlineLineBreaks(line.node)) breaks.push(line.pos + 1 + offset)
  }
  return breaks.sort((a, b) => a - b)
}

export function prepareOutlineTable(editor: Editor): { source?: OutlineTableSource; error?: string } {
  const { state } = editor
  const { doc, selection } = state
  const picks = pickedLinePositions(state)
  const currentBranch = selection.empty && !picks.length
  if (selection instanceof CellSelection || selection.ranges.some(({ $from, $to }) => cellAround($from) || cellAround($to)))
    return { error: nestedTable }
  let scope = selectedLines(doc, selection)
  if (!scope) return { error: selectLines }
  const rows = [...scope.chosen]
  if (scope.outline.container.type.spec.tableRole || rows.some(rowContainsTable)) return { error: nestedTable }

  // Split explicit line breaks in ordinary text on a private transaction.
  // A list item's continuation stays with its marker. Cancelling or making
  // a copy never changes the original paragraph boundaries.
  const tr = state.tr
  // Include breaks in the descendants without changing the user's caret.
  const inspected = currentBranch ? MediaRangeSelection.create(doc, selection.from, rowEnd(rows.at(-1)!)) : selection
  const breaks = conversionBreaks(doc, inspected, rows, scope.titles)
  const mapping = splitMarkerLines(tr, breaks, scope.titles ? [] : picks)
  if (breaks.length) {
    if (scope.titles && picks.length) tr.setSelection(selection.getBookmark().map(mapping).resolve(tr.doc))
    scope = selectedLines(tr.doc, tr.selection)
    if (!scope) return { error: selectLines }
  }
  const defaults = encodeListFormat(getListFormat(editor, doc.resolve(0)))
  const content = analyzeTableLines([...scope.chosen], defaults, listMarkersByLevel(state), currentBranch, scope.titles)
  if (!content.lineCount) return { error: t('Selecione ao menos uma linha com conteúdo.') }
  // Keep the original list or quotation intact when inserting a copy.
  const last = doc.resolve(mapping.invert().map(content.lines.at(-1)!.pos))
  const copyAt = last.posAtIndex(last.index(0) + 1, 0)
  return { source: { ...content, original: doc, steps: tr.steps, outline: scope.outline, copyAt } }
}

function replaceLines(tr: Transaction, source: OutlineTableSource, table: PMNode) {
  for (const step of source.steps) tr.step(step)
  const { outline, defaults } = source
  // The grid excludes blank lines at either end, so they stay in the note.
  const chosen = new Set(source.lines)
  const roots: OutlineRow[] = []
  const owners = new Map<OutlineLine, OutlineRow | null>()
  let inserted: OutlineRow | undefined
  for (const line of outline.lines) {
    const parent = line.owner ? owners.get(line.owner) ?? null : null
    const siblings = parent?.children ?? roots
    if (chosen.has(line)) {
      // Leave unselected descendants with their nearest surviving parent.
      owners.set(line, parent)
      if (!inserted) {
        const base = parent ? parent.base + branchOffset(parent.node, parent.base) : outline.base
        inserted = { ...line, node: table, parent, owner: parent, children: [], headCount: 0,
          base, level: base, list: null, listPos: -1, quotes: parent?.quotes ?? [] }
        siblings.push(inserted)
      }
      continue
    }
    const row: OutlineRow = { ...line, parent, children: [] }
    const previous = siblings.at(-1)
    // Disjoint selections can leave gaps in the middle of a numbered run.
    if (row.list?.type.name === 'orderedList' && previous?.list === row.list)
      row.listPos = previous.index + 1 === row.index ? previous.listPos : -row.pos - 1
    siblings.push(row)
    owners.set(line, row)
  }
  if (!inserted || !replaceOutline(tr, outline, roots, defaults)) return
  return absolutePosition(inserted, outline.start)
}

export function applyOutlineTable(editor: Editor, source: OutlineTableSource, options: OutlineTableOptions, copy: boolean) {
  if (editor.isDestroyed || !editor.isEditable || editor.state.doc !== source.original) return false
  const { table } = previewOutlineTable(source, options)
  if (!table) return false
  const tr = editor.state.tr
  const tablePos = copy ? source.copyAt : replaceLines(tr, source, table)
  if (tablePos === undefined) return false
  if (copy) tr.insert(tablePos, table)
  if (tr.doc.nodeAt(tablePos) !== table) return false
  const cell = selectInsertedCell(tr, { tablePos, row: 0, column: 0 })
  return dispatchTableInsertion(editor.view, tr, cell)
}
