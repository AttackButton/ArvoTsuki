import { t } from '../../i18n'
import { PropertyMessage } from './PropertyMessage'
import { Suspense, useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, ExternalLink, FolderOpen, Link2, Maximize2, Minimize2, Pencil, Unlink, X } from 'lucide-react'
import type { DesktopAPI, TreeItem } from '../../shared/api'
import { assetPath } from '../../shared/image-asset'
import { documentFormat } from '../../shared/document-file'
import { avKind } from '../../shared/av-media'
import { noteLink } from '../../shared/note-link'
import { canShowInFolder, projectSource } from '../../shared/project-file'
import { webAddress } from '../../shared/web-links'
import { headerKey, materialIdentity, type PropertyField } from '../../shared/header-index'
import { isMaterial, type HeaderAction, type HeaderState } from '../../shared/headers'
import { displayImage } from '../../editor/schema'
import { Dialog, Tool } from '../../ui/Controls'
import { Formula, noteOptions } from './MaterialInput'
import { materialLabel } from './MaterialValue'
import { DocumentReader } from './DocumentReader'
import { WebReader } from './WebReader'

export interface ReaderTarget { source: string; page: string; key: string }

interface Props {
  target: ReaderTarget
  items: TreeItem[]
  readOnlyPageIds?: string[]
  api: DesktopAPI
  state: HeaderState
  update(action: HeaderAction): Promise<void>
  edit(index: number): void
  open(id: string, target?: ReaderTarget): void
  reload(): Promise<unknown>
  close(): void
  notify(error: unknown): void
}

function ReferenceDialog({ target, field, api, state, items, reload, update, open, close, readOnlyPageIds }: Props & { field: PropertyField }) {
  const source = items.find(item => item.id === target.source)!
  const [name, setName] = useState((field.title || field.name).slice(0, 120))
  const [parent, setParent] = useState(source.parentId ?? '')
  const [existing, setExisting] = useState('')
  const [created, setCreated] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const key = materialIdentity(field)
  const protectedPages = new Set(readOnlyPageIds)
  const same = new Set(Object.entries(state.pages).filter(([, header]) => header.fields.some(f =>
    'name' in f && materialIdentity(f) === key && !f.referenceId)).map(([id]) => id))
  const pages = noteOptions(items, 'page', source.id).sort((a, b) => Number(same.has(b.id)) - Number(same.has(a.id)))
  const cancel = () => { if (!busy) close() }
  async function submit() {
    if (busy || protectedPages.has(existing)) return
    setBusy(true)
    let id = existing || created
    try {
      if (!id) {
        const page = await api.create('page', parent || null, name.trim(), '[' + t('Nota de origem') + '](' + noteLink(source.id) + ')\n')
        id = page.id
        setCreated(id)
        await reload()
      }
      await update({ type: 'reference', pageId: source.id, name: field.name, id })
      close()
      open(id, { ...target, page: id })
    } catch (cause) {
      setError((!existing && id ? t('A nota foi criada e está disponível para vincular.') + ' ' : '') + (cause as Error).message)
      setBusy(false)
    }
  }
  return <Dialog title={t('Nota de referência')} close={cancel}>
    <form onSubmit={e => { e.preventDefault(); void submit() }}>
      <p><PropertyMessage name={field.name} message={t('Ao clicar em {0}, a referência será aberta junto do material.')} /></p>
      <label>{t('Destino')}
        <select disabled={busy || !!created} value={existing} onChange={e => setExisting(e.target.value)}>
          <option value="">{t('Criar nova nota')}</option>
          {pages.map(item => <option key={item.id} value={item.id} disabled={protectedPages.has(item.id)}>
            {protectedPages.has(item.id) ? t('Somente leitura ·') + ' ' : same.has(item.id) && t('Mesmo material ·') + ' '}{item.label}
          </option>)}
        </select>
      </label>
      {!existing && <>
        <label>{t('Nome da referência')}<input required maxLength={120} value={name} disabled={busy || !!created}
          onChange={e => setName(e.target.value)} /></label>
        <label>{t('Caderno de destino')}<select disabled={busy || !!created} value={parent} onChange={e => setParent(e.target.value)}>
          <option value="">{t('Raiz da biblioteca')}</option>
          {noteOptions(items, 'notebook').map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
      </>}
      <p className="pref-note">{t('O material também ficará no cabeçalho da referência. Outras propriedades e o texto existente serão preservados.')}</p>
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={busy} onClick={cancel}>{t('Cancelar')}</button>
        <button className="primary" type="submit" disabled={busy || (!existing && !name.trim())}>
          {existing || created ? t('Vincular nota') : t('Criar referência')}
        </button>
      </div>
    </form>
  </Dialog>
}

function ImageReader({ field }: { field: PropertyField }) {
  const [zoom, setZoom] = useState(100)
  const [failed, setFailed] = useState(false)
  if (failed) return <p role="alert">{t('Imagem indisponível. Edite a propriedade para escolher o arquivo novamente.')}</p>
  return <>
    <label className="material-zoom">{t('Zoom')} <input type="range" min={25} max={400} step={25}
      value={zoom} onChange={e => setZoom(Number(e.target.value))} /> {zoom}%</label>
    <div className="material-picture"><img onError={() => setFailed(true)} style={{ width: zoom + '%' }}
      src={displayImage(field.value)} alt={field.title || field.name} /></div>
  </>
}

export function MaterialReader(props: Props) {
  const { api, state, target, items, open, edit, notify, update, close, readOnlyPageIds } = props
  // Opening a reference displays the original note's material next to a different note.
  const readOnly = readOnlyPageIds?.includes(target.source) || readOnlyPageIds?.includes(target.page)
  const root = useRef<HTMLElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [link, setLink] = useState(false)
  const [copied, setCopied] = useState(false)
  const layout = state.pages[target.source]
  const index = layout?.fields.findIndex(f => headerKey(f) === target.key) ?? -1
  const field = layout?.fields[index]
  const valid = field && 'name' in field && isMaterial(field.kind) && field.kind !== 'note' && !!field.value &&
    !(field.kind === 'file' && projectSource(field.value))
  useEffect(() => {
    root.current?.focus({ preventScroll: true })
  }, [target])
  useEffect(() => {
    if (!valid) close()
  }, [valid, close])
  if (!valid) return null
  const src = field.value
  const fromReference = target.page !== target.source
  const web = webAddress(src)
  const isDocument = field.kind !== 'formula' && (documentFormat(src) || avKind(src))
  const change = (next: PropertyField) => update({ type: 'page', pageId: target.source,
    layout: { ...layout, fields: layout.fields.map(f => f === field ? next : f) } })
  const mark = readOnly ? undefined : (next: number | null) => change({ ...field, mark: next ?? undefined })
  const reference = items.find(item => item.id === field.referenceId)
  return <aside className={'material-reader' + (expanded ? ' expanded' : '')} ref={root} tabIndex={-1}
    aria-label={t('Leitor lateral')} onKeyDown={e => {
      if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as Element).closest('dialog')) {
        e.preventDefault()
        e.stopPropagation()
        if (expanded) setExpanded(false)
        else close()
      }
    }}>
    <div className="reader-top">
      <span>{field.name}</span>
      {field.kind === 'file' && canShowInFolder(src) &&
        <Tool label={t('Mostrar na pasta')} onClick={() => void api.showInFolder(src).catch(notify)}><FolderOpen /></Tool>}
      {!readOnly && !fromReference && <Tool label={t('Editar propriedade no leitor')} onClick={() => edit(index)}><Pencil /></Tool>}
      <Tool label={expanded ? t('Voltar ao painel lateral') : t('Ampliar leitor')} onClick={() => setExpanded(!expanded)}>
        {expanded ? <Minimize2 /> : <Maximize2 />}
      </Tool>
      <Tool label={t('Fechar leitor')} onClick={close}><X /></Tool>
    </div>
    <div className="reader-scroll">
      <h2>{field.kind === 'formula' && !field.title ? t('Expressão matemática') : materialLabel(field, items)}</h2>
      {fromReference && <button type="button" className="reader-action" onClick={() => open(target.source)}>
        <ArrowLeft size={14} />{t('Voltar a {0}', items.find(i => i.id === target.source)?.name ?? '')}
      </button>}
      {field.kind === 'formula' ? <>
        <Suspense fallback={<span>{t('Preparando fórmula…')}</span>}><Formula text={src} /></Suspense>
        <pre className="reader-tex">{src}</pre>
        <button type="button" className="reader-action" onClick={() => void api.copyDraft(src).then(() => setCopied(true), notify)}>
          {copied ? t('TeX copiado') : t('Copiar TeX')}
        </button>
      </> : assetPath.test(src) ? <ImageReader key={src} field={field} /> : isDocument ? <>
        <DocumentReader api={api} field={field} mark={mark} />
        {web && <button type="button" className="reader-action" onClick={() => void api.openLink(src).catch(notify)}>
          <ExternalLink size={14} />{t('Abrir no navegador')}</button>}
      </> : <WebReader key={src} field={field} api={api} mark={mark}
        replaceURL={readOnly ? undefined : value => change({ ...field, value, mark: undefined })} />}
      {!fromReference && (!readOnly || field.referenceId) && <div className="reader-links">
        {reference && <button type="button" className="reader-action" onClick={() => open(reference.id, { ...target, page: reference.id })}>
          <BookOpen size={14} />{t('Abrir {0}', reference.name)}
        </button>}
        {!reference && field.referenceId && <p role="status">{t('Referência indisponível. O material foi mantido.')}</p>}
        {!readOnly && <button type="button" className="reader-action" onClick={() => setLink(true)}>
          <Link2 size={14} />{field.referenceId ? t('Trocar referência…') : t('Criar nota de referência…')}
        </button>}
        {!readOnly && field.referenceId && <button type="button" className="reader-action"
          onClick={() => void change({ ...field, referenceId: undefined }).catch(notify)}>
          <Unlink size={14} />{t('Desvincular sem apagar a nota')}
        </button>}
      </div>}
    </div>
    {!readOnly && link && <ReferenceDialog {...props} field={field} close={() => setLink(false)} />}
  </aside>
}
