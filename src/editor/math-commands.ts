import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Mark, type Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type EditorState } from '@tiptap/pm/state'
import { validMathAlign, validMathBackground, validMathGraph, validMathSize, validTex, type MathAlign } from '../shared/markdown-math'

export interface MathDraft {
  doc: PMNode
  from: number
  to: number
  tex: string
  block: boolean
  allowBlock: boolean
  graph: string | null
  size: number | null
  align: MathAlign | null
  background: string | null
  editing: boolean
}

// Only join the fragments we split ourselves, and only while both are
// untouched. A standalone block must never swallow adjacent paragraphs.
interface SplitParagraph {
  template: PMNode
  marks: readonly Mark[]
  left?: PMNode
  right?: PMNode
}
const splits = new WeakMap<PMNode, SplitParagraph>()

export function keepMathSplit(before: PMNode, after: PMNode) {
  const split = splits.get(before)
  if (split) splits.set(after, split)
}

export function isMath(node?: PMNode | null) {
  return node?.type.name === 'inlineMath' || node?.type.name === 'blockMath'
}

export function mathDraft(state: EditorState, target?: number): MathDraft | undefined {
  const { selection, doc } = state
  const pos = target ?? (selection instanceof NodeSelection ? selection.from : undefined)
  if (pos !== undefined) {
    const node = doc.nodeAt(pos)
    if (!node || !isMath(node)) return
    const at = doc.resolve(pos)
    return { doc, from: pos, to: pos + node.nodeSize, tex: node.attrs.tex, editing: true,
      block: node.isBlock, graph: node.attrs.graph, size: node.attrs.size, align: node.attrs.align,
      background: node.attrs.background, allowBlock: node.isBlock ||
        (at.depth === 1 && at.parent.type.name === 'paragraph' && !node.marks.some(m => m.type.name === 'link')) }
  }
  const { $from, $to, from, to } = selection
  if (!(selection instanceof TextSelection) || !$from.sameParent($to) || !$from.parent.inlineContent ||
    $from.parent.type.spec.code || (state.storedMarks ?? $from.marks()).some(mark => mark.type.spec.code || mark.type.name === 'link')) return
  const tex = doc.textBetween(from, to, '', '\uFFFC')
  if (tex.includes('\uFFFC') || tex.length > 32768) return
  return { doc, from, to, tex, editing: false, graph: null, size: null, align: null, background: null, block: false,
    allowBlock: $from.depth === 1 && $from.parent.type.name === 'paragraph' }
}

export function typedMathDraft(state: EditorState, from: number, to: number, tex: string, block: boolean) {
  const draft = mathDraft(state)
  if (!draft || draft.editing || !state.selection.empty || draft.to !== to ||
      from < state.selection.$from.start() || from > to || (block && !draft.allowBlock)) return
  return { ...draft, from, tex, block }
}

function checkDraft(editor: Editor, draft: MathDraft) {
  if (editor.isDestroyed || !editor.isEditable || editor.state.doc !== draft.doc) throw Error(t('A nota mudou. Abra a fórmula novamente.'))
}

export type MathFormat = Partial<Pick<MathDraft, 'size' | 'align' | 'background'>>

export function formatMath(editor: Editor, draft: MathDraft, options: MathFormat) {
  checkDraft(editor, draft)
  const node = draft.doc.nodeAt(draft.from)
  const { size: percent = draft.size, align = draft.align, background = draft.background } = options
  if (!draft.editing || !node || !isMath(node) || (!node.isBlock && ('size' in options || 'align' in options)) ||
      (percent !== null && !validMathSize(percent)) || (align !== null && !validMathAlign(align)) ||
      (background !== null && !validMathBackground(background))) throw Error(t('Confira a formatação da fórmula.'))
  const size = percent === 100 ? null : percent
  if (node.attrs.size === size && node.attrs.align === align && node.attrs.background === background) return draft
  const tr = closeHistory(editor.state.tr).setNodeMarkup(draft.from, undefined, { ...node.attrs, size, align, background })
  keepMathSplit(node, tr.doc.nodeAt(draft.from)!)
  editor.view.dispatch(tr)
  editor.view.dispatch(closeHistory(editor.state.tr))
  return mathDraft(editor.state, draft.from)!
}

export function saveMath(editor: Editor, draft: MathDraft, tex: string, block: boolean, graph: string | null,
  { align, background }: Pick<MathDraft, 'align' | 'background'> = draft) {
  checkDraft(editor, draft)
  if (!validTex(tex, block) || (block && !draft.allowBlock) || (graph !== null && !validMathGraph(graph)) ||
      (align !== null && !validMathAlign(align)) || (background !== null && !validMathBackground(background)))
    throw Error(t('Confira o código e o formato da fórmula.'))
  const { from, to, editing } = draft
  const { state, view } = editor
  const { schema, doc } = state
  const old = editing ? doc.nodeAt(from) : null
  const source = old?.isBlock ? splits.get(old) : undefined
  const marks = source?.marks ?? old?.marks ?? state.storedMarks ?? doc.resolve(from).marks()
  const math = (block ? schema.nodes.blockMath : schema.nodes.inlineMath).create(
    { tex, graph, size: draft.size, align, background }, null, block ? [] : marks)
  if (old?.eq(math)) return
  const tr = closeHistory(state.tr)
  let at = from
  let split: SplitParagraph | undefined
  if (old?.isBlock && !block) {
    if (source && (!source.left || doc.resolve(from).nodeBefore === source.left) &&
        (!source.right || doc.resolve(to).nodeAfter === source.right)) {
      const { left, right, template } = source
      const start = from - (left?.nodeSize ?? 0)
      const content = (left?.content ?? Fragment.empty).append(Fragment.from(math)).append(right?.content ?? Fragment.empty)
      tr.replaceWith(start, to + (right?.nodeSize ?? 0), template.copy(content))
      at = start + 1 + (left?.content.size ?? 0)
    } else {
      tr.replaceWith(from, to, schema.nodes.paragraph.create(null, math))
      at++
    }
  } else if (block && !old?.isBlock) {
    const start = doc.resolve(from)
    const line = start.parent
    const left = start.parentOffset ? line.copy(line.content.cut(0, start.parentOffset)) : undefined
    const right = to < start.end() ? line.copy(line.content.cut(to - start.start())) : undefined
    const pieces = [math]
    if (left) pieces.unshift(left)
    if (right) pieces.push(right)
    if (old) split = { template: line.copy(), marks, left, right }
    at = start.before() + (left?.nodeSize ?? 0)
    tr.replaceWith(start.before(), start.after(), pieces)
  } else tr.replaceWith(from, to, math)

  // An atom at the end of a document needs a place to type after it. Keep
  // the insertion, any split paragraph and this exit in one undo step.
  if (!tr.doc.nodeAt(at)?.eq(math)) throw Error(t('Este trecho não aceita uma fórmula.'))
  let end = at + math.nodeSize
  if (block) {
    const next = tr.doc.nodeAt(end)
    if (!next?.isTextblock) {
      const exit = schema.nodes.paragraph.create()
      tr.insert(end, exit)
      if (split) split.right = exit
    }
    if (split) splits.set(math, split)
    else if (old) keepMathSplit(old, math)
    end++
  }
  tr.setSelection(TextSelection.create(tr.doc, end))
  view.dispatch(tr.scrollIntoView())
  view.dispatch(closeHistory(editor.state.tr))
}
