import { t } from '../i18n'
import type { Attribute } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { Decoration, type EditorView } from '@tiptap/pm/view'

export function taskCheckboxBefore(element: Element) {
  return element.closest('[data-task-checkbox-position]')?.getAttribute('data-task-checkbox-position') === 'before'
}

export function taskReplacesMarker(element: Element, bullet = element.closest('li')?.parentElement?.tagName === 'UL') {
  const mode = element.closest('[data-task-marker-replacement]')?.getAttribute('data-task-marker-replacement')
  return mode === 'all' || (bullet && mode !== 'none')
}

export const listTaskAttribute: Attribute = {
  default: null,
  parseHTML: el => {
    const value = el.getAttribute('data-task-checked')
    return value === 'true' || value === 'false' ? value === 'true' : null
  },
  renderHTML: ({ taskChecked }) => typeof taskChecked === 'boolean'
    ? { 'data-task-checked': String(taskChecked) } : {},
}

function taskTitle(checked: boolean) {
  return checked ? t('Marcar como pendente') : t('Marcar como concluída')
}

// contenteditable does not disable native controls. Both Tiptap's task items
// and the extra checkboxes next to numbered markers survive mode changes.
export function taskCheckboxView(view: EditorView) {
  let editable = true
  let nodeViews = view.props.nodeViews
  function update(view: EditorView, previous: EditorState) {
    // EditorContent remounts the task node views when switching tabs.
    const rebuilt = nodeViews !== view.props.nodeViews || previous.doc !== view.state.doc
    if (view.editable === editable && (editable || !rebuilt)) return
    editable = view.editable
    nodeViews = view.props.nodeViews
    for (const input of view.dom.querySelectorAll<HTMLInputElement>(
      'ul[data-type=taskList] > li > label > input[type=checkbox], .list-task-checkbox',
    )) {
      if (input.disabled === !editable) continue
      input.disabled = !editable
      if (input.classList.contains('list-task-checkbox')) input.title = editable ? taskTitle(input.checked) : ''
    }
  }
  update(view, view.state)
  return { update }
}

// Keep the editor's first child as the list item's editable head. CSS puts
// the widget in the chosen marker column irrespective of child lists.
export function listTaskCheckbox(pos: number, item: PMNode, editorId: string) {
  const checked: boolean = item.attrs.taskChecked
  const label = 'task-head-' + editorId + '-' + pos
  const head = Decoration.node(pos + 1, pos + 1 + item.firstChild!.nodeSize, { id: label })
  const checkbox = Decoration.widget(pos + item.nodeSize - 1, (view, getPos) => {
    const input = view.dom.ownerDocument.createElement('input')
    input.type = 'checkbox'
    input.className = 'list-task-checkbox'
    input.checked = checked
    input.setAttribute('aria-label', t('Tarefa'))
    input.setAttribute('aria-describedby', label)
    input.disabled = !view.editable
    if (view.editable) input.title = taskTitle(checked)
    input.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Escape'].includes(event.key) || !view.editable ||
          event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return
      const towardGap = taskCheckboxBefore(input) ? 'ArrowRight' : 'ArrowLeft'
      if (!taskReplacesMarker(input) && event.key === towardGap) {
        event.preventDefault()
        input.parentElement?.querySelector<HTMLElement>(':scope > .task-marker-gap')?.focus({ preventScroll: true })
        return
      }
      const pos = getPos()
      if (pos == null) return
      const end = view.state.doc.resolve(pos)
      if (end.parent.type.name !== 'listItem') return
      if (event.key !== 'ArrowLeft') event.preventDefault()
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end.before() + 2)))
      view.focus()
    })
    input.addEventListener('change', () => {
      const at = getPos()
      if (!view.editable || at === undefined) { input.checked = checked; return }
      const { state } = view
      const end = state.doc.resolve(at)
      if (end.parent.type.name !== 'listItem' || typeof end.parent.attrs.taskChecked !== 'boolean') return
      const itemPos = end.before()
      const focused = input.ownerDocument.activeElement === input
      view.dispatch(closeHistory(state.tr.setNodeAttribute(itemPos, 'taskChecked', input.checked)))
      if (focused) {
        const li = view.nodeDOM(itemPos)
        if (li instanceof Element) li.querySelector<HTMLInputElement>(':scope > .list-task-checkbox')?.focus({ preventScroll: true })
      }
    })
    return input
  }, {
    key: label + '-' + checked,
    side: -1,
    stopEvent: event => !(event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey)),
    ignoreSelection: true,
  })
  return [head, checkbox]
}
