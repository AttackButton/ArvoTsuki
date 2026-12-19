import { useRef, useState } from 'react'
import { FolderOpen, RotateCcw, Trash2, X } from 'lucide-react'
import { t } from '../i18n'
import type { Preferences } from '../shared/api'
import { defaultFileAssociations, fileExtension, normalizeExtension } from '../shared/file-associations'
import type { ProjectImport } from '../shared/project-file'
import { Tool } from './Controls'
import { preferenceFields } from './palette-preferences'
import './file-associations.css'

type Rules = Record<string, ProjectImport>

function typedExtensions(text: string) {
  return text.split(/[\s,;]+/).filter(Boolean).map(normalizeExtension)
}

// File managers may supply a URI list instead of File objects. Neither path
// needs access to file contents or the editor's attachment importer.
function transferredExtensions(data: DataTransfer) {
  if (data.files.length) return Array.from(data.files, file => fileExtension(file.name))
  const text = data.getData('text/uri-list') || data.getData('text/plain')
  if (!/[\\/:]|[^\s,;]\./.test(text)) return typedExtensions(text)
  return text.split(/\r?\n/).map(line => line.trim())
    .filter(line => line && !line.startsWith('#') && line !== 'copy' && line !== 'cut')
    .map(line => fileExtension(line.replace(/^"(.*)"$/, '$1')))
}

function ImportOptions() {
  return <>
    <option value="ask">{t('Perguntar ao inserir')}</option>
    <option value="link">{t('Vincular ao original')}</option>
    <option value="copy">{t('Copiar para o {app}')}</option>
  </>
}

export function FileAssociations({ rules, change, indicators, setIndicators }: {
  rules: Rules; change(next: Rules): void
  indicators: Preferences['storageIndicators']; setIndicators(mode: Preferences['storageIndicators']): void
}) {
  const field = preferenceFields.fileAssociations
  const indicatorField = preferenceFields.storageIndicators
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState(new Set<string>())
  const [recent, setRecent] = useState(new Set<string>())
  const [invalid, setInvalid] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [resetting, setResetting] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const query = filter.trim().toLowerCase().replace(/^\./, '')
  const extensions = Object.keys(rules)
  const visible = extensions.filter(ext => ext.includes(query))
    .sort((a, b) => Number(recent.has(b)) - Number(recent.has(a)) || a.localeCompare(b))
  const checked = visible.filter(ext => selected.has(ext)).length

  function select(keys: string[], value: boolean) {
    const next = new Set(selected)
    for (const key of keys) value ? next.add(key) : next.delete(key)
    setSelected(next)
  }

  function add(keys: (string | undefined)[]) {
    const found = new Set(keys.filter(ext => ext !== undefined))
    setInvalid(!found.size || keys.includes(undefined))
    if (!found.size) return
    const next = { ...rules }
    for (const ext of found) next[ext] ??= 'ask'
    change(next)
    setSelected(found)
    setRecent(found)
    setResetting(false)
    setFilter('')
    list.current!.scrollTop = 0
  }

  function addDraft() {
    const keys = typedExtensions(draft)
    add(keys)
    if (keys.some(Boolean)) setDraft('')
  }

  function remove(ext: string) {
    const next = { ...rules }
    delete next[ext]
    select([ext], false)
    change(next)
  }

  function reset() {
    change(defaultFileAssociations())
    setDraft('')
    setFilter('')
    setSelected(new Set())
    setRecent(new Set())
    setInvalid(false)
    setResetting(false)
    list.current!.scrollTop = 0
  }

  return <details className="file-associations" tabIndex={-1} data-dragging={dragging || undefined}
    onDragOver={event => {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setDragging(true)
    }}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false)
    }}
    onDrop={event => {
      event.preventDefault()
      event.stopPropagation()
      setDragging(false)
      event.currentTarget.open = true
      add(transferredExtensions(event.dataTransfer))
    }}
    onPaste={event => {
      if (event.target === search.current && !event.clipboardData.files.length) return
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.open = true
      add(transferredExtensions(event.clipboardData))
    }}>
    <summary>{field.label} <span>({extensions.length})</span></summary>
    <label className="association-indicators" data-preference-keywords={indicatorField.keywords}>
      {indicatorField.label}
      <select value={indicators} aria-describedby="storage-indicators-hint"
        onChange={event => setIndicators(event.target.value as Preferences['storageIndicators'])}>
        <option value="always">{t('Sempre visíveis')}</option>
        <option value="external">{t('Somente vínculos externos')}</option>
        <option value="hover">{t('Ao passar o cursor')}</option>
        <option value="hidden">{t('Ocultos')}</option>
      </select>
    </label>
    <p id="storage-indicators-hint" className="pref-note">{t('O aviso de arquivo indisponível fica sempre visível.')}</p>
    <div data-preference-field="" data-preference-keywords={[field.keywords, ...extensions].join(' .')}>
      <p>{t('Escolha como inserir arquivos de fora da biblioteca. Desassociar uma extensão preserva os anexos existentes.')}</p>
      <div className="association-add">
        <input type="text" value={draft} placeholder=".psd, .xls, .blend" aria-label={t('Adicionar extensões')}
          aria-describedby="association-hint" spellCheck={false}
          onChange={event => { setDraft(event.target.value); setInvalid(false) }}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (draft.trim()) addDraft()
          }} />
        <button type="button" disabled={!draft.trim()} onClick={addDraft}>{t('Adicionar')}</button>
        <button type="button" onClick={() => picker.current?.click()}><FolderOpen /> {t('Escolher arquivos…')}</button>
        <input ref={picker} hidden type="file" multiple aria-label={t('Escolher arquivos…')} onChange={event => {
          const files = event.target.files
          if (files?.length) add(Array.from(files, file => fileExtension(file.name)))
          event.target.value = ''
        }} />
      </div>
      <p id="association-hint">{t('Digite extensões, cole ou arraste arquivos. Só usamos as extensões.')}</p>
      {invalid && <p role="alert">{t('Extensões inválidas ou bloqueadas.')}</p>}
      <div className="association-toolbar">
        <input type="checkbox" checked={checked > 0 && checked === visible.length} disabled={!visible.length}
          ref={node => { if (node) node.indeterminate = checked > 0 && checked < visible.length }}
          title={t('Selecionar todos os resultados')} aria-label={t('Selecionar todos os resultados')}
          onChange={event => select(visible, event.target.checked)} />
        <input type="search" ref={search} value={filter} placeholder={t('Filtrar extensões')} aria-label={t('Filtrar extensões')}
          onChange={event => setFilter(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter') event.preventDefault()
            if (event.key === 'Escape' && filter) {
              event.preventDefault()
              event.stopPropagation()
              setFilter('')
            }
          }} />
        <select value="" disabled={!selected.size} aria-label={t('Aplicar à seleção')} onChange={event => {
          const next = { ...rules }
          for (const ext of selected) next[ext] = event.target.value as ProjectImport
          change(next)
        }}>
          <option value="" disabled>{t('Aplicar à seleção')} ({selected.size})</option>
          <ImportOptions />
        </select>
        <Tool label={t('Limpar seleção')} disabled={!selected.size} onClick={() => setSelected(new Set())}><X /></Tool>
      </div>
      <div className="association-list" ref={list}>
        {!visible.length && <p role="status">{t('Nenhuma extensão encontrada.')}</p>}
        {visible.map(ext => <div key={ext} className="association-row">
          <label><input type="checkbox" checked={selected.has(ext)}
            onChange={event => select([ext], event.target.checked)} />.{ext}</label>
          <select aria-label={t('Ao inserir .{0}', ext)} value={rules[ext]}
            onChange={event => change({ ...rules, [ext]: event.target.value as ProjectImport })}>
            <ImportOptions />
          </select>
          <Tool label={t('Desassociar .{0}', ext)} className="association-remove" onClick={() => remove(ext)}><Trash2 /></Tool>
        </div>)}
      </div>
      <div className="association-reset">
        {resetting ? <>
          <span>{t('Restaurar as associações padrão?')} {t('As regras personalizadas serão substituídas.')}</span>
          <button type="button" onClick={() => setResetting(false)}>{t('Cancelar')}</button>
          <button type="button" onClick={reset}>{t('Restaurar')}</button>
        </> : <button type="button" onClick={() => setResetting(true)}><RotateCcw /> {t('Restaurar padrão')}</button>}
      </div>
    </div>
  </details>
}
