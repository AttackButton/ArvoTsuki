import { t } from '../i18n'
export const libraryDefaults = {
  treeRename: 'F2',
  treeNewTab: 'Ctrl+Enter',
  treeToggle: 'Ctrl+Space',
  treeSelectAll: 'Ctrl+a',
  favoritePaste: 'Ctrl+v',
  favoriteRemove: 'Delete',
} as const

export const libraryLabels = {
  treeRename: t('Renomear o item com foco na árvore de cadernos'),
  treeNewTab: t('Abrir nota em nova aba'),
  treeToggle: t('Alternar seleção de um item'),
  treeSelectAll: t('Selecionar notas do mesmo nível ou todos os favoritos'),
  favoritePaste: t('Colar nos favoritos'),
  favoriteRemove: t('Remover dos favoritos'),
} satisfies Record<keyof typeof libraryDefaults, string>

export const zoomDefaults = {
  zoomIn: 'Ctrl++',
  zoomOut: 'Ctrl+-',
  zoomReset: 'Ctrl+0',
} as const

export const zoomLabels = {
  zoomIn: t('Aumentar o zoom da nota'),
  zoomOut: t('Diminuir o zoom da nota'),
  zoomReset: t('Voltar ao zoom de 100%'),
} satisfies Record<keyof typeof zoomDefaults, string>
