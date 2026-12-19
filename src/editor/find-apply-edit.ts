import { t } from '../i18n'
import { Fragment, Mark, Slice, type Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { closeHistory } from '@tiptap/pm/history'
import { applyInlineBatch, type InlineEdit } from './find-apply-inline'
import { FIND_LIMITS, type FindAction, type FindApplyQuery, type FindOccurrence } from '../shared/find-apply'

type Interval = Pick<FindOccurrence, 'from' | 'to'>

// Both a hard break and a paragraph boundary occupy one line in the find
// field. Keep the actual separators out of the per-line replacements.
function textParts(doc: PMNode, hit: Interval) {
  const parts: Interval[] = []
  doc.nodesBetween(hit.from, hit.to, (node, pos) => {
    if (!node.isTextblock) return
    const start = Math.max(pos + 1, hit.from)
    const end = Math.min(pos + 1 + node.content.size, hit.to)
    const text = node.textBetween(start - pos - 1, end - pos - 1, '', child =>
      child.type.name === 'hardBreak' ? '\n' : '\uFFFC')
    let from = start
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
      parts.push({ from, to: start + i })
      from = start + i + 1
    }
    parts.push({ from, to: end })
    return false
  })
  return parts
}

function marksFor(doc: PMNode, action: Extract<FindAction, { kind: 'format' }>) {
  const marks = doc.type.schema.marks
  const chosen: Mark[] = []
  if (action.color) chosen.push(marks.textStyle.create({ color: action.color }))
  if (action.bold) chosen.push(marks.bold.create())
  if (action.underline) chosen.push(marks.underline.create())
  if (action.strike) chosen.push(marks.strike.create())
  if (action.highlight) chosen.push(marks.highlight.create({ color: action.highlight }))
  return chosen
}

function marksOnText(marks: readonly Mark[], additions: Mark[]) {
  let result = marks
  for (let mark of additions) {
    if (mark.type.name === 'textStyle') {
      const old = mark.type.isInSet(result)
      if (old) mark = mark.type.create({ ...old.attrs, color: mark.attrs.color })
    }
    result = mark.addToSet(result)
  }
  return result
}

function replacementMarks(doc: PMNode, { from, to }: Interval): readonly Mark[] {
  if (from === to) return doc.resolve(from).marks()
  let common: readonly Mark[] | undefined
  doc.nodesBetween(from, to, node => {
    if (node.isText) common = common ? common.filter(mark => mark.isInSet(node.marks)) : node.marks
  })
  return common ?? Mark.none
}

function structuralChange(doc: PMNode, hit: Interval) {
  const a = doc.resolve(hit.from), b = doc.resolve(hit.to)
  if (a.sameParent(b) && a.parent.type.name === 'codeBlock') return 'code'
  if (a.sameParent(b) && a.parent.textBetween(a.parentOffset, b.parentOffset, '', '\n').includes('\n'))
    return 'breaks'
  // All affected sibling blocks/items must have identical markup, including
  // indentation, task state, and the local marker. Never consume child lists.
  const depth = a.depth
  if (depth !== b.depth || depth < 1) return
  if (a.parent.type.name === 'paragraph' && a.start(depth - 1) === b.start(depth - 1) &&
      ['doc', 'blockquote'].includes(a.node(depth - 1).type.name)) {
    for (let i = a.index(depth - 1); i <= b.index(depth - 1); i++)
      if (!a.parent.sameMarkup(a.node(depth - 1).child(i))) return
    return 'paragraphs'
  }
  if (depth < 3 || !['listItem', 'taskItem'].includes(a.node(depth - 1).type.name) ||
      a.start(depth - 2) !== b.start(depth - 2)) return
  const list = a.node(depth - 2), item = a.node(depth - 1)
  for (let i = a.index(depth - 2); i <= b.index(depth - 2); i++) {
    const sibling = list.child(i)
    if (sibling.childCount !== 1 || !item.sameMarkup(sibling) || !a.parent.sameMarkup(sibling.firstChild!)) return
  }
  return 'items'
}

export function manualReason(doc: PMNode, query: FindApplyQuery, hit: FindOccurrence) {
  if (query.action.kind === 'format') {
    const marks = marksFor(doc, query.action)
    let hasText = false, supports = true
    doc.nodesBetween(hit.from, hit.to, (node, _pos, parent) => {
      if (!node.isText) return
      hasText = true
      if (marks.some(mark => !parent!.type.allowsMarkType(mark.type) ||
          node.marks.some(old => old.type !== mark.type && (old.type.excludes(mark.type) || mark.type.excludes(old.type))))) supports = false
    })
    if (!hasText) return t('A ocorrência contém apenas quebras de linha.')
    if (!supports) return t('Este trecho contém texto que não aceita a formatação escolhida.')
    return
  }
  const value = query.terms[hit.termIndex].replace
  if (value === hit.before) return
  const lines = value.split('\n'), original = hit.before.split('\n')
  const aligned = lines.length === original.length
  if (!aligned && !structuralChange(doc, hit))
    return t('A substituição mudaria a hierarquia, o recuo ou o marcador destas linhas.')
  // A replacement inside one link inherits its address. Across different
  // destinations there is no unambiguous address to give the new text.
  const link = doc.type.schema.marks.link
  if (!value || !doc.rangeHasMark(hit.from, hit.to, link)) return
  const spans = aligned && original.length > 1 ? textParts(doc, hit) : [hit]
  for (const [i, span] of spans.entries()) {
    if (aligned && (!lines[i] || lines[i] === original[i])) continue
    if (doc.rangeHasMark(span.from, span.to, link) && !link.isInSet(replacementMarks(doc, span)))
      return t('A substituição atravessa os limites de um link. Edite a ocorrência para conservar os destinos.')
  }
}

function replaceHit(tr: Transaction, hit: FindOccurrence, replacement: string) {
  if (hit.before === replacement) return
  const parts = textParts(tr.doc, hit)
  const lines = replacement.split('\n')
  const { schema } = tr.doc.type
  function text(value: string, marks: readonly Mark[]) {
    return value ? schema.text(value, marks) : null
  }
  if (parts.length === lines.length) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]
      if (tr.doc.textBetween(part.from, part.to) === lines[i]) continue
      const content = text(lines[i], replacementMarks(tr.doc, part))
      tr.replaceWith(part.from, part.to, content ?? Fragment.empty)
    }
    return
  }
  const kind = structuralChange(tr.doc, hit)
  if (!kind) throw Error(t('A substituição requer edição manual.'))
  const from = tr.doc.resolve(hit.from)
  const marks = replacementMarks(tr.doc, hit)
  if (kind === 'code') {
    tr.replaceWith(hit.from, hit.to, text(replacement, marks) ?? Fragment.empty)
    return
  }
  if (kind === 'breaks') {
    const content: PMNode[] = []
    lines.forEach((line, i) => {
      if (i) content.push(schema.nodes.hardBreak.create())
      if (line) content.push(schema.text(line, marks))
    })
    tr.replaceWith(hit.from, hit.to, content)
    return
  }
  const item = kind === 'items'
  const blocks = lines.map(line => {
    const paragraph = from.parent.copy(Fragment.from(text(line, marks)))
    return item ? from.node(-1).copy(Fragment.from(paragraph)) : paragraph
  })
  // Open at the endpoints, preserving unselected prefixes/suffixes and range
  // mappings for earlier matches in these very same paragraphs.
  const depth = item ? 2 : 1
  tr.step(new ReplaceStep(hit.from, hit.to, new Slice(Fragment.fromArray(blocks), depth, depth)))
}

function prepareInline(doc: PMNode, hit: FindOccurrence, query: FindApplyQuery, marks: Mark[], edits: InlineEdit[]) {
  const value = query.terms[hit.termIndex].replace
  if (query.action.kind === 'replace' && value === hit.before) return
  const parts = hit.before.includes('\n') ? textParts(doc, hit) : [hit]
  const lines = value.split('\n')
  for (const [i, { from, to }] of parts.entries()) {
    if (query.action.kind === 'replace') {
      if (doc.textBetween(from, to) === lines[i]) continue
      const content = lines[i] ? Fragment.from(doc.type.schema.text(lines[i], replacementMarks(doc, { from, to }))) : Fragment.empty
      edits.push({ from, to, content, changesText: true })
    } else if (from < to) {
      const original = doc.slice(from, to).content
      const content = Fragment.fromArray(original.content.map(node => node.isText ? node.mark(marksOnText(node.marks, marks)) : node))
      if (!content.eq(original)) edits.push({ from, to, content, changesText: false })
    }
  }
}

export function applyOccurrences(state: EditorState, query: FindApplyQuery, hits: readonly FindOccurrence[]): Transaction {
  if (hits.length > FIND_LIMITS.pageHits) throw Error(t('Selecione até 1.000 ocorrências por nota.'))
  const tr = state.tr
  const marks = query.action.kind === 'format' ? marksFor(state.doc, query.action) : []
  const ordered = hits.filter(hit => !hit.manual).toSorted((a, b) => a.from - b.from)
  let steps = 0, inserted = 0, newBlocks = 0, potentialMarks = 0, structural = false
  for (const hit of ordered) {
    const lines = hit.before.split('\n').length
    if (query.action.kind === 'replace') {
      const value = query.terms[hit.termIndex].replace
      const change = value.split('\n').length - lines
      structural ||= change !== 0
      newBlocks += Math.max(0, change)
      inserted += value.length
      steps += change === 0 ? lines : 1
    } else {
      steps += lines * marks.length
      potentialMarks += hit.before.length * marks.length
    }
  }
  // Retained history and copied strings depend on the size of the input
  // *and* its growing output. Linear inline edits can be grouped even when
  // this estimate exceeds the budget for ordinary individual PM steps.
  const retained = (state.doc.content.size + inserted) * steps * 2
  if (!structural && (steps > 256 || potentialMarks > 512 || retained > FIND_LIMITS.pageBytes * 2)) {
    const edits: InlineEdit[] = []
    for (const hit of ordered) prepareInline(state.doc, hit, query, marks, edits)
    applyInlineBatch(state, tr, edits)
  } else {
    if (structural && ordered.length > 1 && (newBlocks > 4096 || retained > FIND_LIMITS.batchBytes * 2))
      throw Error(t('Esta combinação de mudanças de estrutura é muito grande. Selecione menos ocorrências na nota.'))
    for (let i = ordered.length - 1; i >= 0; i--) {
      const hit = ordered[i]
      if (query.action.kind === 'replace') {
        replaceHit(tr, hit, query.terms[hit.termIndex].replace)
      } else {
        tr.doc.nodesBetween(hit.from, hit.to, (node, pos) => {
          if (!node.isText) return
          const result = marksOnText(node.marks, marks)
          for (const mark of result) {
            if (!mark.isInSet(node.marks))
              tr.addMark(Math.max(hit.from, pos), Math.min(hit.to, pos + node.nodeSize), mark)
          }
        })
      }
    }
  }
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  return closeHistory(tr)
}
