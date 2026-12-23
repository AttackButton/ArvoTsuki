import {
  InputRule, textblockTypeInputRule, type AnyExtension, type Editor, type ExtensionConfig,
} from '@tiptap/core'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import {
  defaultMarkdownTrimSpaces, defaultMarkdownTyping, markdownShortcuts, type MarkdownInlineMark,
  type MarkdownShortcut, type MarkdownTrimSpaces, type MarkdownTyping,
} from '../shared/markdown-typing'
import {
  autoRenumberFollowing, changeListInTransaction, continueNumberingAfterInsertion, getListFormat, listKindAt, listMarkersByLevel,
  typedNumberSequence, replaceTypedMarker, setTypedNumberStyle,
} from './lists'
import { markerLineBreaks, splitMarkerLines } from './marker-lines'
import { readHeadingFolds, remapClosedFolds } from './heading-fold'
import { indentExceedsLimit, type ListKind } from './list-depth'
import type { NumberStyle } from '../shared/list-format'
import { parseRomanOrdinal } from './number-marker'
import { taskReplacesMarker } from './list-task-checkbox'
import { rememberTaskPrefix, restoreTaskPrefix } from './typed-task-prefix'
import { suggestedPrefix } from './suggested-prefix'
import { inlineTypingRules, rememberStarBullet } from './inline-markdown'

export type TypingPreferences = () => (MarkdownTyping & { trimSpaces?: MarkdownTrimSpaces }) | undefined

function ifEnabled(rule: InputRule, key: MarkdownShortcut, preferences?: TypingPreferences) {
  return new InputRule({
    find: rule.find,
    undoable: rule.undoable,
    handler: (props) => {
      const flags = preferences?.() ?? defaultMarkdownTyping
      return flags.enabled && flags[key] ? rule.handler(props) : null
    },
  })
}

type RuleInput = Parameters<InputRule['handler']>[0]

// Removing the typed prefix and wrapping the line replaces the heading
// twice. Record its new position explicitly so undo and redo follow it.
function markerRule({ find, handler }: Pick<InputRule, 'find' | 'handler'>) {
  return new InputRule({
    find,
    handler: input => {
      const { state } = input
      const { $from } = state.selection
      const closed = $from.parent.type.name === 'heading' && readHeadingFolds(state).includes($from.before())
      const result = handler(input)
      if (closed && result !== null) {
        const tr = state.tr
        const head = tr.selection.$from
        if (head.parent.type.name === 'heading') remapClosedFolds(tr, [$from.before()], [head.before()])
      }
      return result
    },
  })
}

/** Resolve the prefix against document positions. The input-rule matcher sees
 * only a suffix of the block and also renders inline atoms as strings. */
function typedListLine({ state, range, match }: RuleInput) {
  const tr = state.tr
  const { doc, storedMarks } = tr
  const selection = TextSelection.create(doc, range.from)
  const { $from } = selection
  if ($from.parent.type.name !== 'paragraph' && $from.parent.type.name !== 'heading') return null
  const { breaks, hasContinuation } = markerLineBreaks({ doc, selection })
  const marked = !hasContinuation && listKindAt($from)
  if (marked && /^\s/.test(match[0])) return null
  const map = splitMarkerLines(tr, marked ? [] : breaks)
  const from = map.map(range.from)
  if (tr.doc.resolve(from).parentOffset !== 0) return null
  tr.delete(from, map.map(range.to))
  tr.setSelection(TextSelection.create(tr.doc, from))
  if (storedMarks) tr.setStoredMarks(storedMarks)
  return tr
}

function applyTypedList(tr: Transaction, kind: ListKind, options: { checked?: boolean; orderedStart?: number } = {}) {
  const before = tr.doc
  return changeListInTransaction(tr, kind, {
    ...options, keepChildIndent: true, continuationAttrs: kind === 'taskList' ? undefined : { listFormat: null },
  }) && !indentExceedsLimit(before, tr.doc)
}

function typedBullet(input: RuleInput) {
  const tr = typedListLine(input)
  if (!tr) return null
  const { $from } = tr.selection
  const source = listKindAt($from)
  if (source) {
    const prefix = suggestedPrefix.getState(input.state)
    if (source === 'bulletList' && $from.node(-1).attrs.taskChecked == null && !prefix) return null
    const firstMarkerStep = tr.steps.length
    if (prefix) for (const step of prefix.undoNumbering) tr.step(step)
    if (!replaceTypedMarker(tr, { kind: 'bulletList' })) return null
    if (/^[-+*]/.test(input.match[0])) rememberTaskPrefix(tr, firstMarkerStep, $from.pos)
  } else if (!applyTypedList(tr, 'bulletList')) return null
  if (/\*[ \u00a0]$/.test(input.match[0])) rememberStarBullet(tr, input.range.to)
}

function numberedListRule(editor: Editor, preferences?: TypingPreferences) {
  return markerRule({
    find: /(\d{1,9}|[IVXLCDM]{1,15}|[A-Z])([.)])[ \u00a0]$/i,
    handler: input => {
      const flags = preferences?.() ?? defaultMarkdownTyping
      if (!flags.enabled) return null
      const [, label, suffix] = input.match
      const tr = typedListLine(input)
      if (!tr) return null
      const source = listKindAt(tr.selection.$from)
      const prefix = suggestedPrefix.getState(input.state)
      const format = getListFormat(editor, editor.state.doc.resolve(0))
      const byLevel = listMarkersByLevel(editor.state)
      const sequence = suffix === '.' && ((source === 'taskList' && label === '1') || /^[ivxlcdm]$/i.test(label))
        ? typedNumberSequence(tr, format, byLevel) : undefined
      let value: number
      let style: NumberStyle | undefined
      if (/^\d/.test(label)) {
        if (suffix !== '.' || !flags.orderedList) return null
        value = Number(label)
      } else {
        const roman = suffix === '.' ? parseRomanOrdinal(label) : null
        const alpha = label.length === 1 && (suffix === '.' || label === label.toLowerCase())
        const alphaValue = label.toUpperCase().charCodeAt(0) - 64
        const alphaStyle = suffix === ')' ? 'alpha-paren' : label === label.toUpperCase() ? 'upper-alpha' : 'lower-alpha'
        const { $from } = tr.selection
        const suggestedLetter = prefix?.marker === label + suffix && source === 'orderedList' &&
          $from.node(-2).attrs.start + $from.index(-2) === alphaValue
        if (alpha && (!roman || suggestedLetter || (sequence?.next === alphaValue && sequence.style === alphaStyle))) {
          if (!flags.alphaOrderedList) return null
          value = alphaValue
          style = alphaStyle
        } else {
          if (!roman || !flags.romanOrderedList) return null
          value = roman.value
          style = roman.style
        }
      }
      if (source) {
        if (prefix) for (const step of prefix.undoNumbering) tr.step(step)
        const continuation = label === '1' && source === 'taskList' ? sequence : undefined
        return replaceTypedMarker(tr, {
          kind: 'orderedList', start: continuation?.next ?? value, style: style ?? continuation?.style ?? 'decimal',
        }, format, autoRenumberFollowing(editor.state), byLevel) ? undefined : null
      }
      if (!applyTypedList(tr, 'orderedList', { orderedStart: value })) return null
      setTypedNumberStyle(tr, style ?? 'decimal', format, byLevel)
      continueNumberingAfterInsertion(editor, tr, tr.selection.$from.before())
    },
  })
}

/** Keep Tiptap's input-rule matching, IME and undo behavior. Consult preferences
 * at dispatch time so open tabs retain their selections and edit history. */
export function withTypingRules(extension: AnyExtension, preferences?: TypingPreferences,
  getHighlightColor?: () => string | undefined): AnyExtension {
  if (!Object.hasOwn(markdownShortcuts, extension.name)) return extension
  const key = extension.name as MarkdownShortcut
  return extension.extend<unknown, unknown, ExtensionConfig>({
    addInputRules() {
      let rules: InputRule[]
      if (Object.hasOwn(defaultMarkdownTrimSpaces, key)) {
        rules = inlineTypingRules(key as MarkdownInlineMark, this.editor.schema.marks[key], preferences, getHighlightColor)
      } else if (key === 'orderedList') {
        return [numberedListRule(this.editor, preferences)]
      } else if (key === 'bulletList') {
        return [
          ifEnabled(markerRule({ find: /[^\S\r\n]*[-+*]\s$/, handler: typedBullet }), key, preferences),
          ifEnabled(markerRule({ find: /\.[ \u00a0]$/, handler: typedBullet }), 'dotBullet', preferences),
        ]
      } else if (key === 'taskItem') {
        rules = [markerRule({
          find: /(?:[-+*][ \u00a0])?\[([ \u00a0xX]?)\][ \u00a0]$/,
          handler: input => {
            const tr = typedListLine(input)
            if (!tr) return null
            // The short form "- [] " can arrive as "[] " after the bullet rule has run.
            if (input.match[0].startsWith('[]') && listKindAt(tr.selection.$from) !== 'bulletList') return null
            const checked = input.match[1].toLowerCase() === 'x'
            restoreTaskPrefix(this.editor.state, tr)
            if (listKindAt(tr.selection.$from)) {
              const replaceBullets = taskReplacesMarker(this.editor.view.dom, true)
              return replaceTypedMarker(tr, { kind: 'taskList', checked, replaceBullets }) ? undefined : null
            }
            return applyTypedList(tr, 'taskList', { checked }) ? undefined : null
          },
        })]
      } else if (key === 'codeBlock') {
        // Accept the same language names as the HTML clipboard filter, including C++ and C#.
        rules = [textblockTypeInputRule({
          find: /^(?:```|~~~)([\w+#.-]+)?\s$/,
          type: this.editor.schema.nodes.codeBlock,
          getAttributes: match => ({ language: match[1] }),
        })]
      } else if (key === 'heading') {
        rules = [textblockTypeInputRule({
          find: /^(#{1,6})[ \u00a0]$/,
          type: this.editor.schema.nodes.heading,
          getAttributes: (match) => ({
            ...this.editor.state.selection.$from.parent.attrs,
            level: match[1].length,
          }),
        })]
      } else {
        rules = this.parent?.() ?? []
      }
      return rules.map(rule => ifEnabled(rule, key, preferences))
    },
  })
}
