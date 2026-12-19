import { t } from '../i18n'
import { HIGHLIGHTS } from './highlights'
import type { SearchPeriod, SearchScope } from './api'
import type { BulletStyle, NumberStyle } from './list-format'

export const FIND_LIMITS = {
  terms: 32, characters: 4096, lines: 100, pageHits: 1000, batchHits: 10_000,
  pageBytes: 4 * 1024 * 1024, batchBytes: 32 * 1024 * 1024,
} as const

export type FindFilter = { kind: 'all' } | { kind: 'heading'; level?: number } |
  { kind: 'bullet'; style?: BulletStyle } | { kind: 'number'; style?: NumberStyle }
export type FindAction = { kind: 'replace' } |
  { kind: 'format'; bold: boolean; underline: boolean; strike: boolean; highlight: string | null; color?: string | null }
export interface FindApplyQuery {
  terms: { find: string; replace: string }[]
  action: FindAction
  position: 'any' | 'first' | 'last'
  caseSensitive: boolean
  accentSensitive: boolean
  wholeWord: boolean
  filter: FindFilter
}
export interface FindApplyRequest {
  query: FindApplyQuery
  scope: SearchScope
  period: SearchPeriod
}
export interface FindOccurrence {
  from: number; to: number; termIndex: number; before: string; manual?: string; prefix?: string; suffix?: string
}
export interface FindPreviewPage {
  id: string; name: string; path: string; hits: FindOccurrence[]
}
export interface FindPreview {
  pages: FindPreviewPage[]
  total: number
  issues: string[]
  incomplete: boolean
}

export function normalizeFindQuery(query: FindApplyQuery): FindApplyQuery {
  const action = query.action.kind === 'format' && query.action.color
    ? { ...query.action, color: query.action.color.toLowerCase() } : query.action
  return { ...query, action, terms: query.terms.map(term => ({
    find: term.find.replace(/\r\n?/g, '\n'), replace: term.replace.replace(/\r\n?/g, '\n'),
  })) }
}

export function validateFindQuery(query: FindApplyQuery): string | null {
  if (!query.terms.length || query.terms.length > FIND_LIMITS.terms)
    return t('Use entre 1 e 32 termos por busca.')
  for (const [index, term] of query.terms.entries()) {
    const fields = query.action.kind === 'replace' ? [term.find, term.replace] : [term.find]
    if (fields.some(value => value.length > FIND_LIMITS.characters || value.split(/\r\n|\r|\n/).length > FIND_LIMITS.lines))
      return t('O termo {0} excede o limite de 4.096 caracteres ou 100 linhas por campo.', (index + 1))
    if (!term.find && (query.position === 'any' || query.terms.length !== 1))
      return t('Informe o texto de cada termo. Para usar a primeira ou última palavra de cada linha, deixe um único termo vazio.')
  }
  const action = query.action
  if (action.kind === 'format') {
    if (!(action.bold || action.underline || action.strike || action.highlight || action.color)) return t('Escolha ao menos uma formatação.')
    if (action.color != null && !/^#[0-9a-f]{6}$/i.test(action.color)) return t('Informe a cor da fonte com seis dígitos hexadecimais, por exemplo #708af4.')
    if (action.highlight && !HIGHLIGHTS.some(entry => entry.color === action.highlight)) return t('Escolha uma cor da paleta do marca-texto.')
  }
  return null
}
