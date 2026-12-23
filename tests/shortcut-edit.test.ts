import { expect, it } from 'vitest'
import { assignShortcut, displacedKey, resetShortcuts, shortcutWarning } from '../src/editor/shortcut-edit'
import {
  defaultShortcuts, isWorkspaceShortcut, keyboardAction, shortcutConflicts, shortcutHint, shortcutIds, shortcutLabel,
} from '../src/editor/shortcut-map'

it('os padrões de comandos no mesmo contexto não entram em conflito', () => {
  for (const id of shortcutIds) expect(shortcutConflicts(id, defaultShortcuts[id], {}), id).toEqual([])
  expect(shortcutConflicts('bold', 'Ctrl+a', {})).toEqual(['selectAll'])
  expect(shortcutConflicts('treeRename', 'Ctrl+a', {})).toEqual(['treeSelectAll'])
  expect(shortcutConflicts('navigateBack', 'Ctrl+a', {})).toEqual(['selectAll', 'treeSelectAll'])
  expect(shortcutConflicts('navigateForward', 'Alt+Shift+ArrowRight', {})).toEqual(['tableInsertColumnRight'])
  expect(shortcutConflicts('navigateBack', 'Ctrl+Shift+t', {})).toEqual(['reopenTab', 'tableExpandColumn'])
  expect(shortcutConflicts('insertFootnote', 'Ctrl+Enter', {})).toEqual(['confirmMarker', 'tableInsertRow'])
})

it('uma tecla de função sem identificação usa o código físico e respeita a configuração da árvore', () => {
  const key = (extra: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: 'Unidentified', code: 'F2', ...extra })
  expect(keyboardAction(key(), {}, 'library')).toBe('treeRename')
  expect(keyboardAction(key(), { treeRename: '' }, 'library')).toBeNull()
  expect(keyboardAction(key({ code: 'F8' }), { treeRename: 'F8' }, 'library')).toBe('treeRename')
  expect(keyboardAction(key({ key: 'AudioVolumeDown' }), {}, 'library')).toBeNull()
  expect(keyboardAction(key({ isComposing: true }), {}, 'library')).toBeNull()
  expect(keyboardAction(key({ shiftKey: true }), {}, 'library')).toBeNull()
})

it('o modo noturno usa Ctrl+Shift+D, preserva o atalho de rodapé e respeita teclas personalizadas', () => {
  const key = new KeyboardEvent('keydown', { key: 'D', ctrlKey: true, shiftKey: true })
  expect(keyboardAction(key)).toBe('toggleNightMode')
  expect(isWorkspaceShortcut(key)).toBe(true)
  expect(shortcutHint('toggleNightMode')).toBe('Ctrl+Shift+D')
  expect(keyboardAction(new KeyboardEvent('keydown', { key: 'N', ctrlKey: true, shiftKey: true }))).toBe('insertFootnote')
  const existing = { italic: 'Ctrl+Shift+d' }
  expect(keyboardAction(key, existing)).toBe('italic')
  expect(shortcutHint('toggleNightMode', existing)).toBe('')
  const changed = assignShortcut(existing, 'toggleNightMode', 'F8')
  const other = new KeyboardEvent('keydown', { key: 'F8' })
  expect(keyboardAction(other, changed)).toBe('toggleNightMode')
  expect(keyboardAction(other, assignShortcut(changed, 'toggleNightMode', ''))).toBeNull()
  expect(keyboardAction(key, resetShortcuts(changed))).toBe('toggleNightMode')
})

it('o modo somente leitura mantém a combinação anterior e permite trocar ou remover o atalho', () => {
  const key = new KeyboardEvent('keydown', { key: 'M', ctrlKey: true, shiftKey: true })
  expect(keyboardAction(key)).toBe('toggleReadOnly')
  expect(isWorkspaceShortcut(key)).toBe(true)
  expect(shortcutHint('toggleReadOnly')).toBe('Ctrl+Shift+M')
  const existing = { treeRename: 'Ctrl+Shift+m' }
  expect(shortcutHint('toggleReadOnly', existing)).toBe('')
  expect(isWorkspaceShortcut(key, existing)).toBe(false)
  expect(keyboardAction(key, existing, 'library')).toBe('treeRename')
  const changed = assignShortcut(existing, 'toggleReadOnly', 'F8')
  const reassigned = new KeyboardEvent('keydown', { key: 'F8' })
  expect(keyboardAction(reassigned, changed)).toBe('toggleReadOnly')
  expect(keyboardAction(reassigned, assignShortcut(changed, 'toggleReadOnly', ''))).toBeNull()
  expect(keyboardAction(key, resetShortcuts(changed))).toBe('toggleReadOnly')
})

it('a paleta global usa Ctrl+P, mantém Ctrl+Shift+P para plugins e permite trocar ou remover a tecla', () => {
  const key = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true })
  expect(keyboardAction(key)).toBe('commandPalette')
  expect(isWorkspaceShortcut(key)).toBe(true)
  expect(shortcutHint('commandPalette')).toBe('Ctrl+P')
  expect(keyboardAction(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true }))).toBe('pluginCommands')
  const changed = assignShortcut({}, 'commandPalette', 'F8')
  expect(keyboardAction(key, changed)).toBeNull()
  const reassigned = new KeyboardEvent('keydown', { key: 'F8' })
  expect(keyboardAction(reassigned, changed)).toBe('commandPalette')
  expect(keyboardAction(reassigned, assignShortcut(changed, 'commandPalette', ''))).toBeNull()
  expect(keyboardAction(key, resetShortcuts(changed))).toBe('commandPalette')
})

it('a paleta respeita Ctrl+P já atribuído ao editor ou à biblioteca até a substituição explícita', () => {
  const key = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true })
  const bindings = { bold: 'Ctrl+p', treeRename: 'Ctrl+p' }
  expect(shortcutHint('commandPalette', bindings)).toBe('')
  expect(isWorkspaceShortcut(key, bindings)).toBe(false)
  expect(keyboardAction(key, bindings)).toBe('bold')
  expect(keyboardAction(key, bindings, 'library')).toBe('treeRename')
  expect(shortcutConflicts('commandPalette', 'Ctrl+p', bindings)).toEqual(['bold', 'treeRename'])
  const restored = assignShortcut(bindings, 'commandPalette', 'Ctrl+p')
  expect(keyboardAction(key, restored)).toBe('commandPalette')
  expect(keyboardAction(key, restored, 'library')).toBeNull()
})

it('os atalhos para excluir linhas e colunas respeitam combinações já usadas em perfis anteriores', () => {
  const bindings = { bold: 'Alt+Delete', zoomIn: 'Alt+Shift+Delete' }
  for (const id of ['tableDeleteCurrentRow', 'tableDeleteCurrentColumn'] as const) {
    const key = new KeyboardEvent('keydown', { key: 'Delete', altKey: true, shiftKey: id === 'tableDeleteCurrentColumn' })
    expect(shortcutLabel(id, bindings)).toBe('')
    expect(keyboardAction(key, bindings, 'table')).toBeNull()
    const restored = assignShortcut(bindings, id, defaultShortcuts[id])
    expect(keyboardAction(key, restored, 'table')).toBe(id)
  }
})

it('transfere a tecla de todas as ações afetadas sem modificar o rascunho anterior', () => {
  const initial = { futureAction: 'F7', link: 'F6' }
  const changed = assignShortcut(initial, 'insertFootnote', 'Ctrl+t')
  expect(initial).toEqual({ futureAction: 'F7', link: 'F6' })
  expect(shortcutLabel('insertFootnote', changed)).toBe('Ctrl+T')
  for (const id of ['expandSelection', 'tableExpandRow'] as const) {
    expect(shortcutLabel(id, changed)).toBe('')
    expect(displacedKey(changed, id)).toBe('Ctrl+t')
    expect(shortcutConflicts(id, 'Ctrl+t', changed)).toEqual(['insertFootnote'])
  }
  const reassigned = assignShortcut(changed, 'expandSelection', 'Ctrl+j')
  expect(displacedKey(reassigned, 'expandSelection')).toBeUndefined()
  expect(displacedKey(reassigned, 'tableExpandRow')).toBe('Ctrl+t')
  expect(resetShortcuts(reassigned)).toEqual({ futureAction: 'F7' })
})

it('libera a combinação alternativa sem apagar a principal e verifica conflitos na restauração', () => {
  const changed = assignShortcut({}, 'insertFootnote', 'Ctrl+y')
  expect(shortcutHint('redo', changed)).toBe('Ctrl+Shift+Z')
  expect(shortcutHint('redo', { redo: 'F7' })).toBe('F7')
  expect(keyboardAction(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true }), changed)).toBe('insertFootnote')
  expect(shortcutConflicts('redoAlt', defaultShortcuts.redoAlt, changed)).toEqual(['insertFootnote'])
  const restored = assignShortcut(changed, 'redoAlt', defaultShortcuts.redoAlt)
  expect(shortcutHint('redo', restored)).toBe('Ctrl+Y')
  expect(displacedKey(restored, 'insertFootnote')).toBe('Ctrl+y')
  expect(displacedKey(restored, 'redoAlt')).toBeUndefined()
  expect(shortcutHint('indent', { indent: '' })).toBe('Alt+→')
})

it('reconhece teclados diferentes, as reservas do sistema e as combinações por contexto', () => {
  expect(shortcutConflicts('bold', 'Ctrl+=', {})).toEqual(['zoomIn'])
  expect(shortcutConflicts('bold', 'Ctrl+Shift++', {})).toEqual(['zoomIn'])
  expect(shortcutWarning('b')).toBeTruthy()
  expect(shortcutWarning('Shift+B')).toBeTruthy()
  expect(shortcutWarning('Shift+F10')).toBeTruthy()
  expect(shortcutWarning('F8')).toBe('')
  const key = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true })
  expect(keyboardAction(key, {}, 'table')).toBe('tableInsertRow')
  expect(keyboardAction(key, {}, 'footnote')).toBe('confirmFootnote')
  expect(keyboardAction(key, {}, 'findPanel')).toBe('previewFindApply')
  expect(keyboardAction(key, {}, 'library')).toBe('treeNewTab')
  expect(keyboardAction(key)).toBe('confirmMarker')
})
