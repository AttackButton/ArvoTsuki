import { getLanguage, t } from '../../i18n'
import { useId } from 'react'
import { isMaterial, type HeaderField, type HeaderState } from '../../shared/headers'
import { MaterialInput, type MaterialSources } from './MaterialInput'
import { headerKey, type PropertyField } from '../../shared/header-index'
import { types } from './fields'

export const emptyProperty: PropertyField = { kind: 'text', name: '', value: '' }

export function knownProperties(state: HeaderState, fields: HeaderField[]) {
  const seen = new Set(fields.map(headerKey))
  const choices = new Map<string, PropertyField>()
  for (const group of [...state.templates, ...Object.values(state.pages)]) {
    for (const field of group.fields) if ('name' in field && !seen.has(headerKey(field)))
      choices.set(headerKey(field), field)
  }
  return [...choices.values()].sort((a, b) => a.name.localeCompare(b.name, getLanguage()))
}

export function PropertyInputs({ field, change, suggestions, compact = false, sources, loading }: {
  field: PropertyField; change(field: PropertyField): void; suggestions: PropertyField[]; compact?: boolean
  sources: MaterialSources; loading(busy: boolean): void
}) {
  const id = useId()
  const { kind, name, value } = field
  function setType(next: PropertyField['kind'], label = name) {
    if (kind === next) { change({ ...field, name: label }); return }
    const converted = next === 'checkbox' ? 'false' : kind === 'checkbox' || next === 'file' || next === 'note' ? '' : value
    change({ name: label, kind: next, value: converted })
  }
  return <div className={compact ? 'property-inputs compact' : 'property-inputs'}>
    <label><span>{t('Nome da propriedade')}</span>
      <input list={id} maxLength={80} value={name} placeholder={t('Ex. Autor')} onChange={e => {
        const name = e.target.value
        const known = !value && suggestions.find(p => p.name === name)
        if (known) setType(known.kind, name)
        else change({ ...field, name })
      }} />
    </label>
    <datalist id={id}>{suggestions.map(p => <option key={p.name} value={p.name}>{t(types[p.kind])}</option>)}</datalist>
    <label><span>{t('Tipo')}</span>
      <select value={kind} onChange={e => setType(e.target.value as PropertyField['kind'])}>
        {Object.entries(types).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
      </select>
    </label>
    {isMaterial(kind) ? <MaterialInput field={field} change={change} sources={sources} loading={loading} /> : <label><span>{t('Valor')}</span>
      {kind === 'checkbox' ? <span className="property-check">
        <input type="checkbox" aria-label={t('Valor')} checked={value === 'true'}
          onChange={e => change({ ...field, value: String(e.target.checked) })} />{value === 'true' ? t('Sim') : t('Não')}
      </span> :
        <input type={kind === 'date' ? 'date' : 'text'} inputMode={kind === 'number' ? 'decimal' : undefined}
          placeholder={kind === 'number' ? '0' : t('Sem valor')} maxLength={1000} value={value}
          onChange={e => change({ ...field, value: e.target.value })} />}
    </label>}
  </div>
}
