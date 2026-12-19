import { t } from '../i18n'
import { defaultShortcuts, shortcutConflicts, shortcutIds, shortcutValue, type ShortcutId } from './shortcut-map'

type Overrides = Record<string, string>

// Keep the previous key alongside the empty override until its command
// receives a new shortcut. Unknown preferences survive a reset.
export function displacedKey(bindings: Overrides, id: ShortcutId) {
  return bindings[id] === '' ? bindings['replaced.' + id] : undefined
}

export function assignShortcut(bindings: Overrides, id: ShortcutId, value: string) {
  const next = { ...bindings }
  for (const other of shortcutConflicts(id, value, bindings)) {
    next['replaced.' + other] = shortcutValue(other, bindings)
    next[other] = ''
  }
  if (value) delete next['replaced.' + id]
  if (value === defaultShortcuts[id]) delete next[id]
  else next[id] = value
  return next
}

export function resetShortcuts(bindings: Overrides) {
  const next = { ...bindings }
  for (const id of shortcutIds) {
    delete next[id]
    delete next['replaced.' + id]
  }
  return next
}

export function shortcutWarning(value: string) {
  if (['Alt+F4', 'Alt+Tab', 'Alt+Shift+Tab', 'Ctrl+Escape', 'Shift+F10', 'ContextMenu'].includes(value))
    return t('Essa combinação está reservada para o sistema ou o menu de contexto.')
  if (!/^(Ctrl\+|Alt\+|(?:Shift\+)?F(?:[1-9]|1\d|2[0-4])$)/.test(value) && value !== 'Shift+Enter')
    return t('Use Ctrl, Alt ou uma tecla de função para preservar a digitação e a navegação.')
  return ''
}
