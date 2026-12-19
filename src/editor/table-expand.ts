import { t } from '../i18n'
import { TextSelection, type Selection } from '@tiptap/pm/state'
import { cellAround } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { validTableSize } from '../shared/table'
import { insertAxis, tableReference, type TableAxis, type TableWhere } from './table-structure'
import { wholeTableSelected } from './selected-table'

export type TableExpansion = {
  axis: TableAxis
  hasCursor: boolean
  insert(where: TableWhere): void
}

// Selecting a word still identifies one cell. A row, a range of cells or the
// whole table has no single text cursor to use as the insertion point.
export function hasCellCursor(selection: Selection) {
  if (!(selection instanceof TextSelection)) return false
  const cell = cellAround(selection.$head)
  return !!cell && (selection.empty || cell.pos === cellAround(selection.$anchor)?.pos)
}

// Look up the owning node view even when the click lands on the + glyph.
// Resolving the pointer as a document position would move the cursor to the edge.
const controls = new WeakMap<Element, () => TableExpansion | undefined>()
export function tableExpandAt(target: EventTarget | null) {
  const button = target instanceof Element && target.closest('.table-expand')
  return button ? controls.get(button)?.() : undefined
}

// Siblings of the table inside the same scrollport. They never enter the
// editable tbody, its cell map, the clipboard or the Markdown serializer.
export function mountTableExpand(wrapper: HTMLElement, view: EditorView, getPos: () => number | undefined) {
  function control(axis: TableAxis, label: string) {
    const button = wrapper.ownerDocument.createElement('button')
    button.type = 'button'
    button.className = 'table-expand table-expand-' + axis
    button.contentEditable = 'false'
    button.title = label + '\n' + t('Clique com o botão direito para escolher a posição.')
    button.setAttribute('aria-label', label)
    const glyph = wrapper.ownerDocument.createElement('span')
    glyph.textContent = '+'
    button.append(glyph)
    wrapper.append(button)
    button.onpointerdown = event => {
      // Keep the reference cell even when the pointer is over the far edge.
      event.preventDefault()
      event.stopPropagation()
    }
    button.onkeydown = event => {
      event.stopPropagation()
      if (event.key === 'Escape') view.focus()
    }
    function expansion(): TableExpansion | undefined {
      if (button.disabled || view.isDestroyed || !view.editable) return
      const tablePos = getPos()
      if (tablePos === undefined || view.nodeDOM(tablePos) !== wrapper) return
      const state = view.state
      const active = tableReference(state)
      const hasCursor = active?.tablePos === tablePos && hasCellCursor(state.selection)
      const reference = active?.tablePos === tablePos && !wholeTableSelected(state)
        ? active : { tablePos, row: 0, column: 0 }
      return {
        axis, hasCursor,
        insert(where) {
          if (view.isDestroyed || view.state.doc !== state.doc || !view.state.selection.eq(state.selection)) return
          // Let the editor insert outside the full span of a merged cell.
          if (hasCursor && where !== 'end') insertAxis(view, axis, where)
          else insertAxis(view, axis, 'end', 1, true, reference)
        },
      }
    }
    controls.set(button, expansion)
    button.onclick = event => {
      event.stopPropagation()
      expansion()?.insert(event.shiftKey ? 'after' : event.altKey ? 'before' : 'end')
    }
    return button
  }
  const column = control('column', t('Adicionar coluna ao final da tabela'))
  const row = control('row', t('Adicionar linha ao final da tabela'))
  return {
    update(rows: number, columns: number) {
      column.disabled = !validTableSize(rows, columns + 1)
      row.disabled = !validTableSize(rows + 1, columns)
    },
    destroy() {
      column.remove()
      row.remove()
    },
  }
}
