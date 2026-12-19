import { t } from '../../i18n'
import { useState } from 'react'
import { Copy, Plus, Trash2 } from 'lucide-react'
import type { HeaderAction, HeaderField, HeaderTemplate, HeaderState } from '../../shared/headers'
import { isMaterial, validateHeaderTemplate } from '../../shared/headers'
import { headerKey, headerLabel, materialGlyph, propertyDisplay, type HeaderValue } from '../../shared/header-index'
import { fieldLines, fillBody, mergeFields, parseFields } from './fields'
import { PropertyGlyph } from './PropertyGlyph'

export function DraftPreview({ fields, values, body, glyphs }: {
  fields: HeaderField[]; values: HeaderValue[]; body?: string; glyphs?: HeaderState['glyphs']
}) {
  return <div className="property-preview" aria-label={t('Prévia')} role="group">
    <strong>{t('Prévia')}</strong>
    {fields.map(field => {
      const value = 'name' in field ? propertyDisplay(field) : values.find(v => v.key === field.kind)?.value
      const key = headerKey(field)
      return <div key={key}><span>
        {'name' in field && <PropertyGlyph glyph={glyphs?.[key] ?? materialGlyph(field)} size={13} />}
        {headerLabel(field)}
      </span> {value || '—'}</div>
    })}
    {!fields.length && <p>{t('Sem campos.')}</p>}
    {body && <pre>{body}</pre>}
  </div>
}

export function SourceFields({ text, change }: { text: string; change(text: string): void }) {
  return <>
    <label>{t('Texto do cabeçalho')}
      <textarea spellCheck={false} value={text} onChange={e => change(e.target.value)} rows={7}
        placeholder={t('@nome\n@data\nAutor: Machado de Assis\nAno [número]: 1881')} />
    </label>
    <p className="pref-note">{t('Uma linha por campo. Use @nome, @data, @caminho e @tags para os dados da nota.')}</p>
    <details className="field-examples">
      <summary>{t('Exemplos de propriedades')}</summary>
      <pre>{t('Autor: Machado de Assis\nAno [número]: 1881\nRevisão [data]: 2026-12-18\nLido [caixa]: sim\nApostila [arquivo]:\n  @exibição: miniatura\nSite [link]: https://example.org\nEquação [fórmula]: E = mc^2')}</pre>
    </details>
  </>
}

export function TemplateEditor({ state, current, values, apply, run, busy, keepDraft }: {
  state: HeaderState; current: HeaderField[]; values: HeaderValue[]
  keepDraft(keep: boolean): void
  apply(fields: HeaderField[], body: string): void
  run(action: HeaderAction): Promise<void>
  busy: boolean
}) {
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const materials = current.some(f => 'name' in f && isMaterial(f.kind) && f.value)
  const blank = () => fieldLines(current.map(f => 'name' in f && isMaterial(f.kind)
    ? { kind: f.kind, name: f.name, display: f.display, value: '' } : f))
  const [source, setSource] = useState(blank)
  const [withMaterials, setWithMaterials] = useState(false)
  const [editedSource, setEditedSource] = useState(false)
  const [body, setBody] = useState('')
  const [include, setInclude] = useState(false)
  const [message, setMessage] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [switchTo, setSwitchTo] = useState<string>()
  const active = state.templates.find(t => t.id === id)
  const load = (template?: HeaderTemplate) => {
    keepDraft(!!template)
    setId(template?.id ?? '')
    setName(template?.name ?? '')
    setSource(template ? fieldLines(template.fields) : blank())
    setWithMaterials(false)
    setEditedSource(!!template)
    setBody(template?.body ?? '')
    setInclude(false)
    setDirty(false)
    setSwitchTo(undefined)
    setDeleting(false)
    setMessage('')
  }
  const open = (id: string) => dirty ? setSwitchTo(id) : load(state.templates.find(t => t.id === id))
  const edit = () => { keepDraft(true); setDirty(true); setMessage(''); setDeleting(false) }
  const fields = parsePreview(source)
  let merged: HeaderField[] = []
  let issue = fields.error
  if (!issue) {
    try { merged = mergeFields(current, fields.fields) }
    catch (error) { issue = (error as Error).message }
  }
  const text = fillBody(body, [
    ...values.filter(v => !v.key.startsWith('prop:')),
    ...merged.flatMap(f => 'name' in f ? [{ key: headerKey(f), label: f.name, value: propertyDisplay(f) }] : []),
  ])
  async function save() {
    try {
      const template = { id: id || crypto.randomUUID(), name: name.trim(), fields: parseFields(source), body }
      validateHeaderTemplate(template)
      await run({ type: 'saveTemplate', template })
      setId(template.id)
      setDirty(false)
      setMessage(t('Modelo salvo na biblioteca.'))
    } catch (error) { setMessage((error as Error).message) }
  }
  async function erase() {
    try {
      await run({ type: 'deleteTemplate', id })
      load()
      setMessage(t('Modelo excluído. As notas foram preservadas.'))
    } catch (error) { setMessage((error as Error).message) }
  }
  return <fieldset className="template-editor" disabled={busy}>
    <div className="model-chooser">
      <label>{t('Modelo da biblioteca')}<select value={id} onChange={e => open(e.target.value)}>
        <option value="">{t('Novo a partir do cabeçalho')}</option>
        {state.templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select></label>
      <label>{t('Nome do modelo')}<input maxLength={80} placeholder={t('Ex. Ficha de leitura')} value={name}
        onChange={e => { edit(); setName(e.target.value) }} /></label>
      <button type="button" title={t('Novo modelo')} aria-label={t('Novo modelo')} onClick={() => open('')}><Plus size={16} /></button>
      {active && <>
        <button type="button" title={t('Duplicar modelo')} aria-label={t('Duplicar modelo')} onClick={() => {
          setId(''); setName((name + ' ' + t('(cópia)')).slice(0, 80)); edit()
        }}><Copy size={16} /></button>
        <button type="button" title={t('Excluir modelo')} aria-label={t('Excluir modelo')} onClick={() => setDeleting(true)}><Trash2 size={16} /></button>
      </>}
    </div>
    {switchTo !== undefined && <div className="property-confirm">
      {t('Descartar as edições deste modelo?')}
      <button type="button" onClick={() => setSwitchTo(undefined)}>{t('Voltar')}</button>
      <button type="button" onClick={() => load(state.templates.find(t => t.id === switchTo))}>{t('Descartar')}</button>
    </div>}
    {deleting && <div className="property-confirm">{t('Excluir o modelo “{0}” da biblioteca?', active?.name ?? '')}
      <button type="button" onClick={() => setDeleting(false)}>{t('Voltar')}</button>
      <button type="button" onClick={() => void erase()}>{t('Confirmar exclusão')}</button>
    </div>}
    <div className="model-grid">
      <div>
        {!id && materials && !editedSource && <label className="property-check">
          <input type="checkbox" checked={withMaterials} onChange={e => {
            edit()
            setWithMaterials(e.target.checked)
            setSource(e.target.checked ? fieldLines(current) : blank())
          }} />{t('Incluir materiais e destinos desta nota no modelo')}
        </label>}
        <SourceFields text={source} change={s => { edit(); setEditedSource(true); setSource(s) }} />
        <label>{t('Texto do modelo (opcional)')}
          <textarea rows={3} spellCheck={false} maxLength={50000} value={body} onChange={e => { edit(); setBody(e.target.value) }}
            placeholder={t('Resumo de {{@nome}}\nAutor: {{Autor}}')} />
        </label>
        <p className="pref-note">{t('Use {{@nome}} ou o nome de um campo entre chaves, como {{Autor}}.')}</p>
      </div>
      <div>
        {issue ? <p className="danger" role="alert">{issue}</p> :
          <DraftPreview values={values} fields={merged} body={text} glyphs={state.glyphs} />}
        <p className="pref-note">{t('A prévia preserva as propriedades que a nota já possui e usa os valores do modelo para os campos novos.')}</p>
        {body && <label className="property-check"><input type="checkbox" checked={include}
          onChange={e => setInclude(e.target.checked)} />{t('Inserir o texto no cursor ao aplicar')}</label>}
      </div>
    </div>
    {message && <p role="status">{message}</p>}
    <div className="dialog-actions">
      <button type="button" onClick={() => void save()} disabled={!name.trim() || !!fields.error}>{t('Salvar modelo')}</button>
      <button type="button" className="primary" disabled={!!issue || deleting || switchTo !== undefined}
        onClick={() => apply(merged, include ? text : '')}>{t('Aplicar à nota')}</button>
    </div>
  </fieldset>
}

export function parsePreview(text: string) {
  try { return { fields: parseFields(text), error: '' } }
  catch (error) { return { fields: [], error: (error as Error).message } }
}
