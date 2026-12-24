import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import type { Preferences } from '../shared/api'
import type { BlockLevel } from './headings'
import { moveMarkdownBlocks } from './lists'
import { keyboardAction, type EditorAction } from './shortcut-map'

type Action = EditorAction | 'image' | 'table'
type Level = Exclude<BlockLevel, 0>
type Span = { from: number; to: number }
const marks = {
  bold: ['**', '**'], italic: ['*', '*'], strike: ['~~', '~~'], inlineCode: ['`', '`'],
  highlight: ['<mark>', '</mark>'],
} as const
type Inline = keyof typeof marks
const inline = (action: Action): action is Inline => Object.hasOwn(marks, action)
const heading = (action: Action) => action === 'paragraph' ? 0 :
  /^heading[1-6]$/.test(action) ? Number(action.at(-1)) as Level : null
const listMarker = /^([-+*]|\d+[.)])[ \t]+(?:\[([ xX])\][ \t]+)?/
const headingMarker = /^#{1,6}(?:[ \t]+|$)/
const blockPrefix = /^(?:(?:>[ \t]?|[-+*][ \t]+|\d+[.)][ \t]+)(?:\[[ xX]\][ \t]+)?)*/
const quoteMarker = /^>[ \t]?/

function linesAt(value: string, start: number, end: number) {
  const from = start ? value.lastIndexOf('\n', start - 1) + 1 : 0
  const last = value.indexOf('\n', end > start ? end - 1 : end)
  const to = last < 0 ? value.length : last
  return { from, to }
}

function currentLines(field: HTMLTextAreaElement) {
  const { value, selectionStart, selectionEnd } = field
  const { from, to } = linesAt(value, selectionStart, selectionEnd)
  return { from, to, lines: value.slice(from, to).split('\n') }
}

// A single native edit keeps the textarea's undo stack and produces the same
// input event as typing. The fallback covers hosts without editing commands.
function replace(field: HTMLTextAreaElement, { from, to }: Span, text: string, start: number, end = start) {
  const doc = field.ownerDocument
  const direction = field.selectionDirection
  const scroll = field.scrollTop
  field.focus({ preventScroll: true })
  if (field.value.slice(from, to) !== text) {
    field.setSelectionRange(from, to)
    if (!doc.execCommand?.(text ? 'insertText' : 'delete', false, text)) {
      field.setRangeText(text, from, to, 'end')
      field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
    }
  }
  field.setSelectionRange(from + start, from + end, direction)
  field.scrollTop = scroll
  return true
}

// Keep the separator between the runs. The same offsets work for raw text
// and for inline ProseMirror content where a hard break occupies one unit.
function lineSwap(text: string, start: number, end: number, direction: -1 | 1) {
  const { from, to } = linesAt(text, start, end)
  if (direction < 0) {
    if (!from) return
    const previous = from < 2 ? 0 : text.lastIndexOf('\n', from - 2) + 1
    return { from: previous, cut: from - 1, to, offset: previous - from }
  }
  if (to === text.length) return
  const next = text.indexOf('\n', to + 1)
  const limit = next < 0 ? text.length : next
  return { from, cut: to, to: limit, offset: limit - to }
}

function moveSourceLines(field: HTMLTextAreaElement, direction: -1 | 1) {
  const { value, selectionStart, selectionEnd } = field
  const swap = lineSwap(value, selectionStart, selectionEnd, direction)
  if (!swap) return
  const { from, cut, to, offset } = swap
  const text = value.slice(cut + 1, to) + '\n' + value.slice(from, cut)
  replace(field, swap, text, selectionStart + offset - from, selectionEnd + offset - from)
}

function moveVisualLines(editor: Editor, direction: -1 | 1) {
  const { state } = editor
  const { selection, tr } = state
  if (!(selection instanceof TextSelection)) return
  const { $from, $to } = selection
  const block = $from.parent
  const text = $from.sameParent($to) && block.isTextblock
    ? block.textBetween(0, block.content.size, '', node => node.type.name === 'hardBreak' ? '\n' : '\ufffc')
    : ''
  if (block.type.name === 'codeBlock' || text.includes('\n')) {
    // Code fences stay in place. Cut the actual fragment so moving a line
    // preserves marks, links, hard breaks and inline images.
    if (!$from.sameParent($to)) return
    const swap = lineSwap(text, $from.parentOffset, $to.parentOffset, direction)
    if (!swap) return
    const { from, cut, to, offset } = swap
    const content = block.content
    const moved = content.cut(cut + 1, to).append(content.cut(cut, cut + 1)).append(content.cut(from, cut))
    const base = $from.start()
    tr.replaceWith(base + from, base + to, moved)
    const adjust = (pos: number) => Math.min(base + content.size, pos + offset)
    tr.setSelection(TextSelection.create(tr.doc, adjust(selection.anchor), adjust(selection.head)))
  } else if (!moveMarkdownBlocks(tr, direction)) return
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  editor.view.dispatch(closeHistory(tr).scrollIntoView())
}

function markdownArrow(event: KeyboardEvent) {
  return event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.getModifierState('AltGraph') &&
    event.key.startsWith('Arrow')
}

export function markdownSaveShortcut(event: KeyboardEvent, bindings?: Preferences['shortcuts']) {
  return !markdownArrow(event) && (keyboardAction(event, bindings) === 'save' ||
    (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's')
}

function ticks(text: string, minimum: number) {
  let length = minimum
  for (const run of text.matchAll(/`+/g)) length = Math.max(length, run[0].length + 1)
  return '`'.repeat(length)
}

function wrapper(field: HTMLTextAreaElement, action: Inline) {
  const { value, selectionStart: from, selectionEnd: to } = field
  let [open, close]: readonly [string, string] = marks[action]
  if (action === 'inlineCode') {
    const fence = ticks(value.slice(from, to), 1)
    const pad = value[from] === '`' || value[to - 1] === '`' ? ' ' : ''
    open = fence + pad
    close = pad + fence
  }
  const around = (a: number, b: number) => {
    if (a < 0 || !value.startsWith(open, a) || !value.startsWith(close, b)) return false
    // A single asterisk inside **bold** is not an italic delimiter.
    return action !== 'italic' || value[a - 1] !== '*' || value[a - 2] === '*'
  }
  if (around(from - open.length, to)) return { from: from - open.length, to: to + close.length, text: value.slice(from, to) }
  if (action === 'inlineCode') {
    const included = /^(`+)([\s\S]*?)\1$/.exec(value.slice(from, to))
    if (included) return { from, to, text: included[2] }
  }
  if (to - from >= open.length + close.length && around(from, to - close.length) &&
      !(action === 'italic' && value[from + 1] === '*' && value[from + 2] !== '*'))
    return { from, to, text: value.slice(from + open.length, to - close.length) }
}

function wrap(field: HTMLTextAreaElement, action: Inline) {
  const wrapped = wrapper(field, action)
  if (wrapped) return replace(field, wrapped, wrapped.text, 0, wrapped.text.length)
  const { value, selectionStart, selectionEnd } = field
  const selected = value.slice(selectionStart, selectionEnd)
  const text = selected.trim() || selected
  const from = selectionStart + selected.indexOf(text)
  const span = { from, to: from + text.length }
  let [open, close]: readonly [string, string] = marks[action]
  if (action === 'inlineCode') {
    const fence = ticks(text, 1)
    const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
    open = fence + pad
    close = pad + fence
  }
  return replace(field, span, open + text + close, open.length, open.length + text.length)
}

function lineKind(line: string) {
  const match = listMarker.exec(line.trimStart())
  if (!match) return null
  return match[2] !== undefined ? 'cycleTaskState' : /^\d/.test(match[1]) ? 'orderedList' : 'bulletList'
}

function fencedBlock(field: HTMLTextAreaElement, { from, to }: Span) {
  if (!from) return
  const start = from < 2 ? 0 : field.value.lastIndexOf('\n', from - 2) + 1
  const fence = field.value.slice(start, from - 1)
  if (!/^`{3,}$/.test(fence) || !field.value.startsWith('\n' + fence, to)) return
  const end = to + 1 + fence.length
  if (end === field.value.length || field.value[end] === '\n') return { from: start, to: end }
}

function editLines(field: HTMLTextAreaElement, action: Action) {
  const span = currentLines(field)
  const { lines } = span
  const selected = field.selectionStart !== field.selectionEnd
  const before = lines.join('\n')
  if (action === 'codeBlock') {
    const wrapped = fencedBlock(field, span)
    if (wrapped) return replace(field, wrapped, before, 0, before.length)
    const fence = ticks(before, 3)
    const start = fence.length + 1
    return replace(field, span, fence + '\n' + before + '\n' + fence, start, start + before.length)
  }
  const level = heading(action)
  const quote = action === 'blockquote'
  const all = lines.every(line => quote ? quoteMarker.test(line.trimStart()) : lineKind(line) === action)
  const check = all && action === 'cycleTaskState' && lines.some(line => listMarker.exec(line.trimStart())?.[2] === ' ')
  let ordinal = 0
  const text = lines.map(line => {
    if (action === 'indent') return '    ' + line
    if (action === 'outdent') return line.replace(/^(?: {1,4}|\t)/, '')
    if (!line.trim() && lines.length > 1 && !quote) return line
    const body = line.trimStart()
    const indent = line.slice(0, line.length - body.length)
    if (level !== null) {
      const prefix = blockPrefix.exec(body)![0]
      return indent + prefix + (level ? '#'.repeat(level) + ' ' : '') + body.slice(prefix.length).replace(headingMarker, '')
    }
    if (quote) return indent + (all ? body.replace(quoteMarker, '') : '> ' + body)
    const marker = check ? '- [x] ' : all ? '' : action === 'orderedList' ? ++ordinal + '. ' :
      action === 'bulletList' ? '- ' : '- [ ] '
    return indent + marker + body.replace(listMarker, '')
  }).join('\n')
  const caret = Math.max(0, field.selectionStart - span.from + text.length - before.length)
  return replace(field, span, text, selected ? 0 : caret, selected ? text.length : caret)
}

function editSource(field: HTMLTextAreaElement, action: Action) {
  if (action === 'undo' || action === 'redo') {
    field.focus({ preventScroll: true })
    return field.ownerDocument.execCommand?.(action) ?? false
  }
  if (inline(action)) return wrap(field, action)
  const { value, selectionStart: from, selectionEnd: to } = field
  if (action === 'link' || action === 'image') {
    const label = value.slice(from, to).replace(/([\[\]\\])/g, '\\$1')
    const prefix = (action === 'image' ? '![' : '[') + label + ']('
    return replace(field, { from, to }, prefix + 'https://)', prefix.length, prefix.length + 8)
  }
  if (action === 'table' || action === 'horizontalRule') {
    const prefix = !to || value.slice(to - 2, to) === '\n\n' ? '' : value[to - 1] === '\n' ? '\n' : '\n\n'
    const suffix = value.startsWith('\n\n', to) ? '' : value[to] === '\n' ? '\n' : '\n\n'
    const table = action === 'table'
    const text = prefix + (table ? '|  |  |\n| --- | --- |\n|  |  |' : '---') + suffix
    return replace(field, { from: to, to }, text, table ? prefix.length + 2 : prefix.length + 5)
  }
  return editLines(field, action)
}

export const markdownAddressEvent = 'markdown-address'
export type MarkdownAddress = { image: boolean; href: string; insert(href: string): void }

function address(editor: Editor, image: boolean) {
  const { from, to, empty } = editor.state.selection
  const href = image ? '' : editor.getAttributes('link').href ?? ''
  const request: MarkdownAddress = {
    image, href,
    insert(value) {
      if (editor.isDestroyed || !editor.isEditable) return
      if (image) editor.commands.setImage({ src: value, alt: editor.state.doc.textBetween(from, to, ' ') })
      else if (empty && !href)
        editor.commands.insertContent({ type: 'text', text: value, marks: [{ type: 'link', attrs: { href: value } }] })
      else editor.chain().extendMarkRange('link').setLink({ href: value }).run()
    },
  }
  editor.view.dom.dispatchEvent(new CustomEvent(markdownAddressEvent, { detail: request }))
  return true
}

function editVisual(editor: Editor, action: Action) {
  const level = heading(action)
  const cmd = editor.commands
  if (level !== null) return level ? cmd.setHeading({ level }) : cmd.setParagraph()
  switch (action) {
    case 'undo': return cmd.undo()
    case 'redo': return cmd.redo()
    case 'bold': return cmd.toggleBold()
    case 'italic': return cmd.toggleItalic()
    case 'strike': return cmd.toggleStrike()
    case 'highlight': return cmd.toggleHighlight()
    case 'inlineCode': return cmd.toggleCode()
    case 'blockquote': return cmd.toggleBlockquote()
    case 'codeBlock': return cmd.toggleCodeBlock()
    case 'horizontalRule': return cmd.setHorizontalRule()
    case 'bulletList': return cmd.toggleBulletList()
    case 'orderedList': return cmd.toggleOrderedList()
    case 'cycleTaskState':
      if (editor.isActive('taskItem', { checked: false })) return cmd.updateAttributes('taskItem', { checked: true })
      return cmd.toggleTaskList()
    case 'indent': return cmd.sinkListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem')
    case 'outdent': return cmd.liftListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem')
    case 'table': return cmd.insertTable({ rows: 2, cols: 2, withHeaderRow: true })
    case 'link': case 'image': return address(editor, action === 'image')
    case 'clearFormatting': return editor.chain().unsetAllMarks().clearNodes().run()
    default: return false
  }
}

const actions = new Set<Action>([
  'undo', 'redo', 'bulletList', 'orderedList', 'cycleTaskState', 'indent', 'outdent',
  'blockquote', 'codeBlock', 'horizontalRule', 'link', 'image', 'table',
])

export type MarkdownCommands = ReturnType<typeof markdownCommands>
export function markdownCommands(target: HTMLTextAreaElement | Editor, prefs: Pick<Preferences, 'shortcuts'>) {
  const field = target instanceof HTMLTextAreaElement ? target : null
  const visual = target instanceof HTMLTextAreaElement ? null : target
  const element = field ?? visual!.view.dom
  function can(action: Action) {
    if (field ? field.readOnly || field.disabled : visual!.isDestroyed || !visual!.isEditable) return false
    if (action === 'clearFormatting') return !!visual
    if (!inline(action) && heading(action) === null && !actions.has(action)) return false
    if (action === 'undo' || action === 'redo') return visual ? visual.can()[action]() :
      (field!.ownerDocument.queryCommandEnabled?.(action) ?? true)
    if (action === 'indent' || action === 'outdent') {
      if (visual) {
        const item = visual.isActive('taskItem') ? 'taskItem' : 'listItem'
        return action === 'indent' ? visual.can().sinkListItem(item) : visual.can().liftListItem(item)
      }
      const { lines } = currentLines(field!)
      return action === 'indent' ? lines.length > 1 || !!lineKind(lines[0]) : lines.some(l => /^[ \t]/.test(l))
    }
    if (visual) {
      if (action === 'table') return !visual.isActive('table') && visual.state.selection.empty
      if (inline(action) || action === 'link' || action === 'image')
        return !visual.isActive('codeBlock') && (action === 'inlineCode' || !visual.isActive('code'))
    }
    return true
  }
  function active(action: Action) {
    if (visual) return !visual.isDestroyed && visual.isActive(
      action === 'inlineCode' ? 'code' : action === 'cycleTaskState' ? 'taskList' : action)
    if (inline(action)) return !!wrapper(field!, action)
    if (action === 'codeBlock') return !!fencedBlock(field!, currentLines(field!))
    if (action !== 'blockquote' && action !== 'orderedList' && action !== 'bulletList' && action !== 'cycleTaskState') return false
    return currentLines(field!).lines.every(line => action === 'blockquote'
      ? quoteMarker.test(line.trimStart()) : lineKind(line) === action)
  }
  function level(): BlockLevel | 'mixed' | null {
    if (visual) {
      if (visual.isDestroyed || visual.isActive('codeBlock')) return null
      return visual.getAttributes('heading').level ?? 0
    }
    const levels = currentLines(field!).lines.map(line =>
      (/^(#{1,6})(?:\s|$)/.exec(line.trimStart().replace(blockPrefix, ''))?.[1].length ?? 0) as BlockLevel)
    return levels.every(n => n === levels[0]) ? levels[0] : 'mixed'
  }
  function run(action: Action) {
    if (!can(action)) return false
    if (field) return editSource(field, action)
    visual!.view.focus()
    return editVisual(visual!, action)
  }
  function keyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return false
    // Alt+arrows belong to this file, independently of the note's shortcuts.
    if (markdownArrow(event)) {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false
      event.preventDefault()
      event.stopPropagation()
      const direction = event.key === 'ArrowUp' ? -1 : 1
      if (field && !field.disabled && !field.readOnly) moveSourceLines(field, direction)
      if (visual?.isEditable && !visual.isDestroyed && !visual.view.composing) moveVisualLines(visual, direction)
      return true
    }
    const action = keyboardAction(event, prefs.shortcuts)
    const available = action && can(action)
    if (!available) {
      // StarterKit also registers its own shortcuts. Keep disabled and
      // reassigned combinations from silently applying the original command.
      if (!visual || !(event.ctrlKey || event.metaKey)) return false
      const builtin = keyboardAction(event)
      if (!builtin || !(builtin === 'underline' || inline(builtin) || heading(builtin) !== null || actions.has(builtin)))
        return false
    }
    event.preventDefault()
    event.stopPropagation()
    if (available) run(action)
    return true
  }
  return { element, can, active, level, run, keyDown }
}
