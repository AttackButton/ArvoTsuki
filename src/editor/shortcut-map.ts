import { t } from '../i18n'
import { PluginKey, type EditorState } from '@tiptap/pm/state'
import { formatDefaults, formatLabels } from './format-defaults'
import { tableDefaults, tableLabels } from './table-shortcuts'
import { libraryDefaults, libraryLabels, zoomDefaults, zoomLabels } from './workspace-shortcuts'

const alternatives = {
  indentAlt: 'indent', outdentAlt: 'outdent', redoAlt: 'redo', strikeAlt: 'strike',
  orderedListAlt: 'orderedList', bulletListAlt: 'bulletList', cycleTaskStateAlt: 'cycleTaskState',
} as const

export const defaultShortcuts = {
  bold: 'Ctrl+b',
  italic: 'Ctrl+i',
  underline: 'Ctrl+u',
  strike: 'Ctrl+Shift+x',
  bulletList: 'Ctrl+.',
  orderedList: 'Ctrl+;',
  cycleTaskState: 'Ctrl+l',
  indent: 'Tab',
  outdent: 'Shift+Tab',
  moveLineUp: 'Alt+ArrowUp',
  moveLineDown: 'Alt+ArrowDown',
  previousBlock: 'Ctrl+ArrowUp',
  nextBlock: 'Ctrl+ArrowDown',
  expandSelection: 'Ctrl+t',
  organizeLines: 'Ctrl+Shift+o',
  undo: 'Ctrl+z',
  redo: 'Ctrl+Shift+z',
  save: 'Ctrl+s',
  link: 'Ctrl+k',
  cycleSuggestion: 'Ctrl+Space',
  insertFootnote: 'Ctrl+Shift+n',
  insertMath: 'Alt+=',
  find: 'Ctrl+f',
  findLibrary: 'Ctrl+Shift+f',
  findApply: 'Ctrl+h',
  commandPalette: 'Ctrl+p',
  toggleReadOnly: 'Ctrl+Shift+m',
  toggleNightMode: 'Ctrl+Shift+d',
  pluginCommands: 'Ctrl+Shift+p',
  addTag: 'Ctrl+Shift+g',
  navigateBack: 'Alt+Shift+ArrowUp',
  navigateForward: 'Alt+Shift+ArrowDown',
  toggleRecentTab: 'Ctrl+Tab',
  closeTab: 'Ctrl+w',
  reopenTab: 'Ctrl+Shift+t',
  copy: 'Ctrl+c',
  cut: 'Ctrl+x',
  paste: 'Ctrl+v',
  pastePlain: 'Ctrl+Shift+v',
  selectAll: 'Ctrl+a',
  hardBreak: 'Shift+Enter',
  confirmMarker: 'Ctrl+Enter',
  confirmFootnote: 'Ctrl+Enter',
  previewFindApply: 'Ctrl+Enter',
  indentAlt: 'Alt+ArrowRight',
  outdentAlt: 'Alt+ArrowLeft',
  redoAlt: 'Ctrl+y',
  strikeAlt: 'Ctrl+Shift+s',
  orderedListAlt: 'Ctrl+Shift+7',
  bulletListAlt: 'Ctrl+Shift+8',
  cycleTaskStateAlt: 'Ctrl+Shift+9',
  ...formatDefaults,
  ...tableDefaults,
  ...libraryDefaults,
  ...zoomDefaults,
} as const

export type ShortcutId = keyof typeof defaultShortcuts
export type EditorAction = ShortcutId | 'taskList'
export type Bindings = Partial<Record<EditorAction, string>>
export const shortcutSource = new PluginKey<() => Bindings | undefined>('shortcutSource')
export const editorBindings = (state: EditorState) => shortcutSource.getState(state)?.()

export const actionLabels = {
  bold: t('Negrito'),
  italic: t('Itálico'),
  underline: t('Sublinhado'),
  strike: t('Tachado'),
  moveLineUp: t('Mover linha para cima'),
  moveLineDown: t('Mover linha para baixo'),
  previousBlock: t('Ir ao início do bloco acima'),
  nextBlock: t('Ir ao início do próximo bloco'),
  expandSelection: t('Selecionar linha, ramo e nota'),
  organizeLines: t('Organizar linhas'),
  bulletList: t('Lista com bullets'),
  orderedList: t('Lista numerada'),
  cycleTaskState: t('Alternar estado da tarefa'),
  indent: t('Aumentar recuo'),
  outdent: t('Diminuir recuo'),
  undo: t('Desfazer'),
  redo: t('Refazer'),
  save: t('Salvar'),
  link: t('Inserir link'),
  cycleSuggestion: t('Alternar sugestão entre link, tag e fórmula'),
  insertMath: t('Inserir fórmula'),
  insertFootnote: t('Inserir nota de rodapé'),
  find: t('Pesquisar no documento'),
  findLibrary: t('Pesquisar na biblioteca'),
  findApply: t('Localizar e aplicar'),
  commandPalette: t('Paleta de comandos'),
  toggleReadOnly: t('Modo somente leitura'),
  toggleNightMode: t('Modo noturno'),
  pluginCommands: t('Comandos de plugins'),
  addTag: t('Adicionar tag à nota'),
  navigateBack: t('Voltar no histórico de notas'),
  navigateForward: t('Avançar no histórico de notas'),
  toggleRecentTab: t('Alternar entre as duas últimas notas'),
  closeTab: t('Fechar aba ativa'),
  reopenTab: t('Reabrir última aba fechada fora da tabela'),
  copy: t('Copiar'),
  cut: t('Recortar'),
  paste: t('Colar'),
  pastePlain: t('Colar como texto simples'),
  selectAll: t('Selecionar a nota inteira'),
  hardBreak: t('Quebrar linha no parágrafo'),
  confirmMarker: t('Confirmar marcador sugerido ou quebrar linha'),
  confirmFootnote: t('Confirmar o texto da nota de rodapé'),
  previewFindApply: t('Gerar prévia em Localizar e aplicar'),
  indentAlt: t('Aumentar recuo (alternativo)'),
  outdentAlt: t('Diminuir recuo (alternativo)'),
  redoAlt: t('Refazer (alternativo)'),
  strikeAlt: t('Tachado (alternativo)'),
  orderedListAlt: t('Lista numerada (alternativo)'),
  bulletListAlt: t('Lista com bullets (alternativo)'),
  cycleTaskStateAlt: t('Alternar estado da tarefa (alternativo)'),
  ...formatLabels,
  ...tableLabels,
  ...libraryLabels,
  ...zoomLabels,
} satisfies Record<ShortcutId, string>

export function formatShortcut(value: string) {
  return value
    .replace(/Space$/, t('Espaço'))
    .replace(/ArrowUp/g, '↑')
    .replace(/ArrowDown/g, '↓')
    .replace(/ArrowLeft/g, '←')
    .replace(/ArrowRight/g, '→')
    .replace(/\+[a-z]$/i, (letter) => letter.toUpperCase())
}

export const shortcutIds = Object.keys(defaultShortcuts) as ShortcutId[]
const workspace = new Set<ShortcutId>(['find', 'findLibrary', 'findApply', 'commandPalette', 'toggleReadOnly', 'toggleNightMode', 'pluginCommands', 'addTag',
  'navigateBack', 'navigateForward', 'toggleRecentTab', 'closeTab', 'reopenTab'])

export function shortcutScope(id: ShortcutId) {
  if (id === 'confirmFootnote') return 'footnote'
  if (id === 'previewFindApply') return 'findPanel'
  if (Object.hasOwn(tableDefaults, id)) return 'table'
  if (Object.hasOwn(libraryDefaults, id)) return 'library'
  if (Object.hasOwn(zoomDefaults, id)) return 'zoom'
  return workspace.has(id) ? 'workspace' : 'editor'
}

const addedDefaults = new Set<ShortcutId>(['insertMath', 'cycleSuggestion', 'addTag', 'pluginCommands', 'commandPalette', 'toggleReadOnly', 'toggleNightMode',
  'tableInvertSelection', 'tableDeleteCurrentRow', 'tableDeleteCurrentColumn'])

export function shortcutValue(id: ShortcutId, bindings?: Bindings) {
  // Older profiles could already have reassigned a new default shortcut.
  // Keep both the menu and key handler consistent with that assignment.
  if (addedDefaults.has(id) && bindings && bindings[id] === undefined &&
      shortcutIds.some(other => bindings[other] && comparable(bindings[other]) === comparable(defaultShortcuts[id]) &&
        overlaps(id, other))) return ''
  return bindings?.[id] ?? defaultShortcuts[id]
}

export function shortcutLabel(id: ShortcutId, bindings?: Bindings) {
  return formatShortcut(shortcutValue(id, bindings))
}

export function shortcutHint(id: ShortcutId, bindings?: Bindings) {
  const primary = shortcutLabel(id, bindings)
  const alternate = (Object.keys(alternatives) as (keyof typeof alternatives)[])
    .find(other => alternatives[other] === id)
  if (!alternate) return primary
  const secondary = shortcutLabel(alternate, bindings)
  return id === 'redo' && !bindings?.redo ? secondary || primary : primary || secondary
}

export function isFunctionKey(event: KeyboardEvent) {
  const key = !event.key || event.key === 'Unidentified' ? event.code : event.key
  return /^F(?:[1-9]|1\d|2[0-4])$/.test(key)
}

export function shortcutFromEvent(event: KeyboardEvent): string | null {
  if (event.isComposing || event.keyCode === 229 || event.getModifierState?.('AltGraph')) return null
  const ctrl = event.ctrlKey || event.metaKey
  let key = event.key
  if (!key || key === 'Unidentified') {
    const codes: Record<string, string> = { Period: '.', Semicolon: ';', NumpadAdd: '+', NumpadSubtract: '-' }
    key = isFunctionKey(event) ? event.code : codes[event.code]
  }
  if (!key || ['Control', 'Shift', 'Alt', 'Meta', 'Dead', 'Process'].includes(key)) return null
  if (ctrl && (event.shiftKey || event.altKey) && /^Digit\d$/.test(event.code)) key = event.code.at(-1)!
  if (key === ' ') key = 'Space'
  // Ctrl+Alt is also AltGr on some layouts. Only recognize the existing
  // heading/code bindings, and never a reported AltGraph event.
  if (ctrl && event.altKey && (event.shiftKey || !/^[0-6c]$/i.test(key))) return null
  return [ctrl && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift',
    key.length === 1 ? key.toLowerCase() : key].filter(Boolean).join('+')
}

// Different layouts and the numeric keypad report the zoom key differently.
function comparable(value: string) {
  const key = value.toLowerCase()
  return key === 'ctrl+=' || key === 'ctrl+shift++' ? 'ctrl++' : key
}

type Scope = Exclude<ReturnType<typeof shortcutScope>, 'workspace' | 'editor'> | 'main'
const byScope = new Map<Scope, ShortcutId[]>()
for (const id of shortcutIds) {
  const scope = shortcutScope(id)
  const key = scope === 'workspace' || scope === 'editor' ? 'main' : scope
  if (!byScope.has(key)) byScope.set(key, [])
  byScope.get(key)!.push(id)
}

export function keyboardAction(event: KeyboardEvent, bindings?: Bindings, scope: Scope = 'main'): EditorAction | null {
  // Printable keys without a modifier are always text input.
  if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key?.length === 1) return null
  const value = shortcutFromEvent(event)
  if (!value) return null
  const combo = comparable(value)
  let match: ShortcutId | undefined
  // Explicit shortcuts from older profiles take precedence over new defaults.
  for (const id of byScope.get(scope)!) {
    if (comparable(shortcutValue(id, bindings)) !== combo) continue
    match = id
    if (bindings?.[id] !== undefined) break
  }
  if (!match) return null
  return alternatives[match as keyof typeof alternatives] ?? match
}

function overlaps(a: ShortcutId, b: ShortcutId) {
  const first = shortcutScope(a), second = shortcutScope(b)
  if (first === second) return true
  if (first === 'footnote' || second === 'footnote') return false
  if (first === 'findPanel' || second === 'findPanel') return first === 'workspace' || second === 'workspace'
  if (first === 'library' || second === 'library') return ![first, second].some(s => s === 'editor' || s === 'table')
  // These commands deliberately share a key. A table gets the first chance
  // to handle it (e.g. expand by column vs. reopen tab).
  if (first === 'table' || second === 'table')
    return defaultShortcuts[a] !== defaultShortcuts[b]
  return true
}

export function shortcutConflicts(id: ShortcutId, value: string, bindings: Bindings) {
  if (!value) return []
  return shortcutIds.filter(other => other !== id && overlaps(id, other) &&
    comparable(shortcutValue(other, bindings)) === comparable(value))
}

// Reassigned workspace keys must reach App before a menu or tree moves focus.
export function isWorkspaceShortcut(event: KeyboardEvent, bindings?: Bindings) {
  const action = keyboardAction(event, bindings)
  return !!action && action !== 'taskList' && shortcutScope(action) === 'workspace'
}
