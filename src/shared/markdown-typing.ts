import { t } from '../i18n'
/** The preferences dialog lists each typing rule independently. */
export const markdownShortcuts = {
  heading: [t('Títulos'), t('# a ###### + espaço')],
  bold: [t('Negrito'), t('**texto** ou __texto__')],
  italic: [t('Itálico'), t('*texto* ou _texto_')],
  underline: [t('Sublinhado'), t('++texto++')],
  strike: [t('Tachado'), t('~~texto~~')],
  highlight: [t('Marca-texto'), t('==texto==')],
  bulletList: [t('Lista com marcadores'), t('-, + ou * seguido de espaço')],
  dotBullet: [t('Bullet com ponto'), t('. seguido de espaço no início da linha, no recuo atual')],
  orderedList: [t('Numeração decimal'), t('1. ou 13. seguido de espaço')],
  romanOrderedList: [t('Numeração romana'), t('I., IX. ou ix. seguido de espaço')],
  alphaOrderedList: [t('Numeração alfabética'), t('a., A. ou a) seguido de espaço')],
  taskItem: [t('Lista de tarefas'), t('- [ ], - [] ou - [x] seguido de espaço. No início da linha, também aceita [ ] e [x] seguidos de espaço.')],
  blockquote: [t('Citação'), t('> + espaço')],
  code: [t('Código inline'), t('`texto`')],
  codeBlock: [t('Bloco de código'), '``` + Enter'],
  horizontalRule: [t('Linha horizontal'), '---'],
  link: [t('Link'), t('[texto](https://…)')],
  image: [t('Imagem'), t('![descrição](endereço)')],
} as const

export type MarkdownShortcut = keyof typeof markdownShortcuts
export const markdownKeys = Object.keys(markdownShortcuts) as MarkdownShortcut[]
export type MarkdownTyping = Record<MarkdownShortcut | 'enabled', boolean>
export const defaultMarkdownTrimSpaces = {
  bold: true, italic: true, underline: true, strike: true, highlight: false, code: true,
} satisfies Partial<MarkdownTyping>
export type MarkdownInlineMark = keyof typeof defaultMarkdownTrimSpaces
export type MarkdownTrimSpaces = Record<MarkdownInlineMark, boolean>
export const inlineMarkKeys = Object.keys(defaultMarkdownTrimSpaces) as MarkdownInlineMark[]

export const defaultMarkdownTyping: MarkdownTyping = {
  ...Object.fromEntries(markdownKeys.map(key => [key, true])) as Record<MarkdownShortcut, boolean>,
  enabled: true,
}
