import { t } from '../i18n'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Slice } from '@tiptap/pm/model'
import { Selection, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { depthBefore, isMovableHead, lineDepth, MAX_INDENT_LEVEL, outlineDepthBounds } from './list-depth'
import { defaultPasteOptions, type PasteOptions } from './paste-settings'
import { transformPaste } from './paste-options'
import { relocate } from './relocate-outline'

type Notify = (error: unknown) => void
type NativePaste = () => Promise<void>
export type PasteRequest = { options: PasteOptions; notify: Notify; automatic?: boolean; transformed?: boolean }
const requests = new WeakMap<ClipboardEvent, PasteRequest>()
const waiting = new WeakSet<Document>()
const nothing = t('Não há conteúdo para colar com essas opções.')

// Electron delivers the clipboard event separately from the IPC reply. Keep
// the capture listener even if the menu closes or focus moves in between.
function nextPaste(view: EditorView, paste: NativePaste, notify: Notify,
  receive: (event: ClipboardEvent, data: DataTransfer) => void) {
  if (view.isDestroyed || !view.editable) return
  const doc = view.dom.ownerDocument
  if (waiting.has(doc)) return
  view.focus()
  const { selection, doc: source } = view.state
  const controller = new AbortController()
  const listener = { capture: true, signal: controller.signal }
  const stop = () => {
    controller.abort()
    waiting.delete(doc)
    clearTimeout(timeout)
  }
  const fail = (error: unknown) => {
    if (controller.signal.aborted) return
    stop()
    notify(error)
  }
  waiting.add(doc)
  const timeout = setTimeout(() => fail(t('Não foi possível ler a área de transferência.')), 2000)
  const onPaste = (event: ClipboardEvent) => {
    stop()
    try {
      if (view.isDestroyed || !view.editable || view.composing || source !== view.state.doc ||
          !selection.eq(view.state.selection) || !view.dom.contains(event.target as Node) ||
          event.target instanceof Element && !!event.target.closest('[data-markdown-visual]'))
        throw Error(t('O destino da colagem mudou. Escolha a posição e tente novamente.'))
      if (!event.clipboardData) throw Error(nothing)
      receive(event, event.clipboardData)
    } catch (error) {
      event.preventDefault()
      event.stopImmediatePropagation()
      notify(error)
    }
  }
  if (view.dom.isConnected) doc.addEventListener('paste', onPaste, listener)
  else view.dom.addEventListener('paste', onPaste, listener)
  try { void paste().catch(fail) } catch (error) { fail(error) }
}

export function capturePaste(view: EditorView, paste: NativePaste, notify: Notify, receive: (data: DataTransfer) => void) {
  nextPaste(view, paste, notify, (event, data) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    receive(data)
  })
}

export function requestPaste(view: EditorView, options: PasteOptions | undefined, paste: NativePaste, notify: Notify,
  matches?: (data: DataTransfer) => boolean) {
  nextPaste(view, paste, notify, (event, data) => {
    if (matches && !matches(data)) throw Error(t('A área de transferência mudou. Abra as opções de colagem novamente.'))
    if (!options) {
      // The main Paste command follows Ctrl+V but still requests rich HTML
      // when Shift+F10 opened the menu. The submenu is always explicit.
      requests.set(event, { options: defaultPasteOptions, automatic: true, notify })
      return
    }
    if (options.subtopic && (!(view.state.selection instanceof TextSelection) || !view.state.selection.empty))
      throw Error(t('Posicione o cursor na linha que receberá o subtópico.'))
    // A request belongs to this event only. Ordinary Ctrl+V and the default
    // menu entry share the native path, including the normal table handlers.
    const custom = (Object.keys(defaultPasteOptions) as (keyof PasteOptions)[]).some(key => options[key] !== defaultPasteOptions[key])
    requests.set(event, { options: custom ? options : defaultPasteOptions, notify })
  })
}

export function pasteRequest(event: ClipboardEvent) {
  return requests.get(event)
}

export function requestedSlice(request: PasteRequest, source: Slice, state: EditorState) {
  const slice = transformPaste(source, request.options, state)
  if (slice.content.size) return slice
  request.notify(nothing)
}

// Place the branch after the current line and before its existing descendants.
// A marked object owns a leading empty paragraph and must move as one unit.
export function subtopicTransaction(state: EditorState, from: number, slice: Slice) {
  const $from = state.doc.resolve(from)
  if (!['paragraph', 'heading'].includes($from.parent.type.name) ||
      slice.content.content.some(node => !node.isBlock || !node.type.validContent(node.content)))
    throw Error(t('Escolha um parágrafo ou título para receber o subtópico.'))
  const parent = $from.node(-1)
  const head = !$from.index(-1)
  const marked = head && ['listItem', 'taskItem'].includes(parent.type.name)
  const column = lineDepth(state.doc.resolve($from.before()), $from.parent) - Number(marked)
  const insertAt = $from.after() + (head && isMovableHead(parent, 1) ? parent.child(1).nodeSize : 0)
  const containing = depthBefore($from, $from.depth)
  const { leftRoom, deepest } = outlineDepthBounds(state.doc.type.create(null, slice.content))
  const delta = column + 1 - (Number.isFinite(leftRoom) ? leftRoom : 0)
  if (delta + deepest > MAX_INDENT_LEVEL) throw Error(t('O subtópico ultrapassa o limite de recuos da nota.'))
  const content = Fragment.fromArray(slice.content.content.map(node =>
    relocate(node, 0, containing, delta, node.type.name !== 'horizontalRule')))
  const tr = state.tr.insert(insertAt, content)
  return tr.setSelection(Selection.near(tr.doc.resolve(insertAt + content.size), -1))
}

// Run the ordinary editor and grid handlers with the transformed slice, so
// the original is never inserted as an intermediate undo or save step.
export function handleRequestedPaste(view: EditorView, event: ClipboardEvent, source: Slice) {
  const request = requests.get(event)
  if (!request || request.options === defaultPasteOptions || request.transformed) return false
  request.transformed = true
  try {
    const slice = requestedSlice(request, source, view.state)
    if (!slice) return true
    if (!request.options.subtopic && view.someProp('handlePaste', handle => handle(view, event, slice))) return true
    const tr = request.options.subtopic ? subtopicTransaction(view.state, view.state.selection.from, slice)
      : view.state.tr.replaceSelection(slice)
    if (!tr.docChanged) throw Error(t('Não foi possível colar nesta posição.'))
    view.dispatch(closeHistory(tr).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
  } catch (error) { request.notify(error) }
  return true
}
