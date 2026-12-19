import { t } from '../i18n'
import type { EditorState } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { wholeTableSelected } from '../editor/selected-table'
import { actionLabels, defaultShortcuts, shortcutHint, shortcutValue, type Bindings } from '../editor/shortcut-map'
import { hasCellCursor } from '../editor/table-expand'

export function indentControls(state?: EditorState, bindings?: Bindings) {
  const cell = !!state && hasCellCursor(state.selection)
  const table = !!state && wholeTableSelected(state)
  const disabled = state?.selection instanceof CellSelection && !table ||
    cell && !!state.selection.$head.parent.type.spec.code
  function control(action: 'indent' | 'outdent') {
    // Tab and Shift+Tab navigate cells, but a custom primary shortcut can
    // still indent text. A disabled alternate should never hint at Tab.
    const useAlternate = cell && shortcutValue(action, bindings) === defaultShortcuts[action]
    const id = useAlternate ? action === 'indent' ? 'indentAlt' : 'outdentAlt' : action
    const shortcut = !disabled && shortcutHint(id, bindings) || undefined
    const label = actionLabels[action] + (table ? ' ' + t('da tabela') : '')
    return { label, shortcut, hint: shortcut ? label + ' (' + shortcut + ')' : label }
  }
  return { cell: cell && !disabled, disabled, indent: control('indent'), outdent: control('outdent') }
}
