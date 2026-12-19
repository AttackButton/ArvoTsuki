import { t } from '../../i18n'
import { headerKey, type BuiltinKind, type HeaderValue, type PropertyField } from '../../shared/header-index'
import { isMaterial, validateHeaderLayout, type HeaderField } from '../../shared/headers'
import { searchable } from '../../shared/search-text'

export const tokens: Record<BuiltinKind, string> = { name: 'nome', created: 'data', path: 'caminho', tags: 'tags' }
export const types = {
  text: 'Texto', number: 'Número', date: 'Data', checkbox: 'Caixa',
  file: 'Arquivo', url: 'Link', formula: 'Fórmula', note: 'Nota',
} satisfies Record<PropertyField['kind'], string>
const suffix = /\s+\[(texto|n[uú]mero|data|caixa|arquivo|link|f[oó]rmula|nota)\]$/iu

export function fieldLines(fields: HeaderField[]) {
  return fields.map(field => {
    if (!('name' in field)) return '@' + tokens[field.kind]
    const type = field.kind === 'text' && !suffix.test(field.name) ? '' : ' [' + types[field.kind].toLowerCase() + ']'
    const value = field.kind === 'checkbox' ? field.value === 'true' ? 'sim' : 'não' : field.value
    const lines = [field.name + type + ': ' + value.replaceAll('\n', '\n  | ')]
    if (field.title !== undefined) lines.push('  @título: ' + field.title)
    if (field.display !== undefined) lines.push('  @exibição: ' + (field.display === 'thumbnail' ? 'miniatura' : 'link'))
    if (field.mark !== undefined) lines.push('  @marca: ' + field.mark)
    if (field.referenceId) lines.push('  @referência: ' + field.referenceId)
    if (field.documentId) lines.push('  @documento: ' + field.documentId)
    return lines.join('\n')
  }).join('\n')
}

const options = { titulo: 'title', exibicao: 'display', marca: 'mark', referencia: 'referenceId', documento: 'documentId' } as const

function parseOption(field: HeaderField | undefined, label: string, value: string, line: number) {
  const name = searchable(label.trim())
  if (!field || !('name' in field) || !isMaterial(field.kind) || !Object.hasOwn(options, name))
    throw Error(t('Opção de material inválida na linha {0}.', line))
  const key = options[name as keyof typeof options]
  if (Object.hasOwn(field, key)) throw Error(t('Opção de material repetida na linha {0}.', line))
  if (key === 'title') field.title = value
  else if (key === 'display') {
    const display = searchable(value.trim())
    if (display !== 'link' && display !== 'miniatura') throw Error(t('Na linha {0}, use link ou miniatura.', line))
    field.display = display === 'miniatura' ? 'thumbnail' : 'link'
  } else if (key === 'mark') {
    if (!/^\d+$/.test(value.trim())) throw Error(t('Na linha {0}, use um número inteiro para a marca.', line))
    field.mark = Number(value)
  } else field[key] = value.trim()
}

export function parseFields(text: string): HeaderField[] {
  const fields: HeaderField[] = []
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue
    const previous = fields.at(-1)
    const continuation = /^[ \t]+\| ?(.*)$/s.exec(raw)
    if (continuation) {
      if (previous?.kind !== 'formula') throw Error(t('A continuação na linha {0} exige uma fórmula.', index + 1))
      previous.value += '\n' + continuation[1]
      continue
    }
    const option = /^[ \t]+@([^:]+): ?(.*)$/s.exec(raw)
    if (option) {
      parseOption(previous, option[1], option[2], index + 1)
      continue
    }
    const token = (Object.keys(tokens) as BuiltinKind[]).find(key => '@' + tokens[key] === searchable(raw.trim()))
    if (token) fields.push({ kind: token })
    else {
      const at = raw.indexOf(':')
      if (at < 1) throw Error(t('Na linha {0}, use Nome: valor ou um dos campos automáticos.', index + 1))
      const label = raw.slice(0, at).trim()
      const match = suffix.exec(label)
      const name = label.replace(suffix, '').trim()
      const kind = (Object.keys(types) as PropertyField['kind'][]).find(key =>
        match && searchable(types[key]) === searchable(match[1])) ?? 'text'
      let value = raw.slice(at + 1).replace(/^ /, '')
      if (kind !== 'text' && kind !== 'formula') value = value.trim()
      if (kind === 'checkbox') {
        const flag = searchable(value)
        if (['sim', 'true', '1', 'x'].includes(flag)) value = 'true'
        else if (['nao', 'false', '0', ''].includes(flag)) value = 'false'
        else throw Error(t('Na linha {0}, use sim ou não para a caixa.', index + 1))
      }
      fields.push({ name, kind, value })
    }
  }
  validateHeaderLayout({ fields })
  return fields
}

export function moveField(fields: HeaderField[], from: number, to: number) {
  if (from === to || !fields[from] || !fields[to]) return fields
  const next = fields.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

// A template suggests values for missing properties. Existing note values take precedence.
export function mergeFields(current: HeaderField[], template: HeaderField[]) {
  const properties = new Map(current.filter(field => 'name' in field).map(field => [headerKey(field), field]))
  const fields = template.map(field => {
    const key = headerKey(field)
    const existing = properties.get(key)
    properties.delete(key)
    return existing ?? field
  })
  fields.push(...properties.values())
  validateHeaderLayout({ fields })
  return fields
}

export function fillBody(text: string, values: HeaderValue[]) {
  const replacements = new Map(values.map(field => [searchable(field.label), field.value]))
  for (const field of values) if (Object.hasOwn(tokens, field.key))
    replacements.set('@' + tokens[field.key as BuiltinKind], field.value)
  return text.replace(/{{([^{}\n]+)}}/g, (original, name: string) => replacements.get(searchable(name.trim())) ?? original)
}
