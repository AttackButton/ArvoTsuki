import { t } from '../i18n'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, type EditorView } from '@tiptap/pm/view'
import { pickedLinePositions } from './line-selection'
import { taskCheckboxBefore, taskReplacesMarker } from './list-task-checkbox'

type Marker = 'bulletList' | 'orderedList'

function setGapHint(gap: HTMLElement, element: Element) {
  const description = taskCheckboxBefore(element)
    ? t('Entre a caixa de tarefa e o marcador. Backspace remove a caixa. Delete remove o marcador.')
    : t('Entre o marcador e a caixa de tarefa. Backspace remove o marcador. Delete remove a caixa.')
  gap.setAttribute('aria-label', description)
  gap.title = description
}

export function refreshTaskMarkerHints(view: EditorView) {
  const { dom } = view
  const active = dom.ownerDocument.activeElement
  if (active?.matches('.task-marker-gap') && dom.contains(active) && taskReplacesMarker(active)) view.focus()
  dom.querySelectorAll<HTMLElement>('.task-marker-gap').forEach(gap => setGapHint(gap, dom))
}

function unmodified(event: KeyboardEvent) {
  return !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && !event.isComposing
}

export function enterTaskMarkerGap(view: EditorView, event: KeyboardEvent) {
  if (!view.editable || event.key !== 'ArrowLeft' || !unmodified(event)) return false
  const { selection } = view.state
  const cursor = selection instanceof TextSelection && selection.$cursor
  if (!cursor || cursor.parentOffset || cursor.depth < 2 || cursor.index(-1) !== 0 ||
      cursor.node(-1).attrs.taskChecked == null || pickedLinePositions(view.state).length) return false
  const li = view.nodeDOM(cursor.before(-1))
  const gap = li instanceof Element && li.querySelector<HTMLElement>(':scope > .task-marker-gap')
  if (!gap || taskReplacesMarker(gap)) return false
  gap.focus({ preventScroll: true })
  return true
}

// The checkbox and the marker have no character positions in Markdown. Give
// their boundary real DOM focus while the document selection stays at the
// head of the item. This also keeps IME and pasted text out of that boundary.
export function taskMarkerGap(end: number, removeMarker: (state: EditorState, tr: Transaction, kind: Marker) => boolean) {
  return Decoration.widget(end, (view, getPos) => {
    const gap = view.dom.ownerDocument.createElement('span')
    gap.className = 'task-marker-gap'
    gap.tabIndex = -1
    gap.contentEditable = 'false'
    gap.setAttribute('role', 'group')
    gap.setAttribute('aria-keyshortcuts', 'Backspace Delete')
    setGapHint(gap, view.dom)
    gap.addEventListener('pointerenter', () => setGapHint(gap, view.dom))
    function anchor() {
      const pos = getPos()
      if (pos == null || !view.editable) return
      const end = view.state.doc.resolve(pos)
      if (end.parent.type.name === 'listItem' && end.parent.attrs.taskChecked != null) return end.before()
    }
    gap.addEventListener('focus', () => {
      if (taskReplacesMarker(gap)) { view.focus(); return }
      setGapHint(gap, view.dom)
      const pos = anchor()
      if (pos === undefined) return
      const selection = TextSelection.create(view.state.doc, pos + 2)
      if (!selection.eq(view.state.selection) || pickedLinePositions(view.state).length)
        view.dispatch(view.state.tr.setSelection(selection))
    })
    gap.addEventListener('mousedown', event => {
      if (event.button !== 0 || taskReplacesMarker(gap)) return
      event.preventDefault()
      gap.focus({ preventScroll: true })
    })
    gap.addEventListener('keydown', event => {
      if (!unmodified(event) || taskReplacesMarker(gap)) return
      const pos = anchor()
      if (pos === undefined) return
      const before = taskCheckboxBefore(view.dom)
      if (event.key === 'Backspace' || event.key === 'Delete') {
        event.preventDefault()
        const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 2))
        if (event.key === (before ? 'Backspace' : 'Delete')) tr.setNodeAttribute(pos, 'taskChecked', null)
        else {
          const kind = tr.doc.resolve(pos).parent.type.name
          if ((kind !== 'orderedList' && kind !== 'bulletList') || !removeMarker(view.state, tr, kind)) return
        }
        view.dispatch(closeHistory(tr).scrollIntoView())
        view.focus()
      } else if (event.key === (before ? 'ArrowLeft' : 'ArrowRight')) {
        event.preventDefault()
        gap.parentElement?.querySelector<HTMLElement>(':scope > .list-task-checkbox')?.focus({ preventScroll: true })
      } else if (event.key === 'Escape' || event.key === 'ArrowRight') {
        event.preventDefault()
        view.focus()
      } else if (['ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        // Past the outer edge, return to the text caret for native movement.
        view.focus()
      }
    })
    return gap
  }, {
    key: 'task-marker-gap', side: -1, ignoreSelection: true,
    stopEvent: event => !(event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey)),
  })
}
