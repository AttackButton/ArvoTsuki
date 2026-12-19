import { getLanguage, t } from '../../i18n'
import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import { type DesktopAPI, type TreeItem } from '../../shared/api'
import type { PropertyField } from '../../shared/header-index'
import type { AttachmentReference } from '../../shared/attachment-state'
import { attachmentId } from '../../shared/attachment-identity'
import { projectSource } from '../../shared/project-file'
import { namesakeLabels } from '../../shared/tree'
import { itemPathLabel } from '../../ui/Library'

export const Formula = lazy(() => import('./Formula'))
export interface MaterialSources {
  api: DesktopAPI
  items: TreeItem[]
  pageId: string
  attachments: AttachmentReference[]
}

export function noteOptions(items: TreeItem[], kind: TreeItem['kind'], exclude?: string) {
  const byId = new Map(items.map(i => [i.id, i]))
  const labels = namesakeLabels(items)
  return items.filter(i => i.kind === kind && i.id !== exclude)
    .map(i => ({ id: i.id, label: itemPathLabel(i, byId, labels, ' › ') }))
    .sort((a, b) => a.label.localeCompare(b.label, getLanguage(), { numeric: true }))
}

// Projects can be reused, but do not have a reader document or bookmarks.
export function materialFileKey(ref: AttachmentReference) {
  return projectSource(ref.src) ? ref.src : attachmentId(ref.src, ref.documentId)
}

export async function importMaterial(api: DesktopAPI, file: File): Promise<AttachmentReference | undefined> {
  if (/\.js$/i.test(file.name)) {
    // A source listing is always imported as plain text, including its managed extension.
    if (file.size > 2 * 1024 * 1024) throw Error(t('Escolha um código de até 2 MB.'))
    const copy = await api.importMedia(new File([file], file.name + '.txt', { type: 'text/plain' }))
    return { src: copy.src, name: file.name }
  }
  const [inserted] = await api.importLocalFiles([file])
  return inserted && { src: inserted.src, name: file.name }
}

export function MaterialInput({ field, change, sources, loading }: {
  field: PropertyField; change(field: PropertyField): void; sources: MaterialSources; loading(busy: boolean): void
}) {
  const { kind, value } = field
  const picker = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const notes = useMemo(() => kind === 'note' ? noteOptions(sources.items, 'page', sources.pageId) : [],
    [sources.items, sources.pageId, kind])
  const replace = (value: string, attachment?: AttachmentReference) => {
    if (value === field.value && !attachment) return
    change({ kind, name: field.name, value, ...(field.display && { display: field.display }),
      ...(attachment?.name && { title: attachment.name }), ...(attachment?.documentId && { documentId: attachment.documentId }),
      ...(!attachment && field.title && { title: field.title }),
      ...(kind === 'formula' && field.referenceId && { referenceId: field.referenceId }) })
  }
  async function importFile(files: FileList) {
    if (!files.length || busy) return
    if (files.length > 1) { setError(t('Escolha um arquivo por propriedade.')); return }
    setError('')
    const file = files[0]
    setBusy(true)
    loading(true)
    try {
      const result = await importMaterial(sources.api, file)
      if (result) replace(result.src, result)
    } catch (cause) { setError((cause as Error).message) }
    finally { setBusy(false); loading(false) }
  }
  return <div className="material-input" aria-busy={busy}>
    {kind === 'file' && <>
      <div className="material-drop" onDragOver={e => { e.preventDefault(); e.stopPropagation() }}
        onDrop={e => { e.preventDefault(); e.stopPropagation(); void importFile(e.dataTransfer.files) }}
        onPaste={e => {
          if (e.clipboardData.files.length) { e.preventDefault(); e.stopPropagation(); void importFile(e.clipboardData.files) }
        }}>
        <input hidden type="file" ref={picker} aria-label={t('Arquivo da propriedade')}
          onChange={e => { if (e.target.files) void importFile(e.target.files); e.target.value = '' }} />
        <button type="button" disabled={busy} onClick={() => picker.current?.click()}>
          <FileUp size={15} />{busy ? t('Importando…') : value ? t('Trocar arquivo…') : t('Escolher arquivo…')}
        </button>
        <small>{value ? field.title || value : t('Arraste ou cole um arquivo aqui.')}</small>
      </div>
      {error && <p role="alert" className="danger">{error}</p>}
      {!!sources.attachments.length && <label>{t('Reutilizar anexo')}
        <select value="" onChange={e => {
          const item = sources.attachments.find(a => materialFileKey(a) === e.target.value)
          if (item) replace(item.src, item)
        }}>
          <option value="">{t('Da nota ou de uma propriedade…')}</option>
          {sources.attachments.map(a => <option key={materialFileKey(a)} value={materialFileKey(a)}>{a.name}</option>)}
        </select>
      </label>}
    </>}
    {kind === 'note' && <label>{t('Nota de destino')}
      <select value={value} onChange={e => replace(e.target.value)}>
        <option value="">{t('Escolher nota…')}</option>
        {value && !notes.some(note => note.id === value) && <option value={value}>{t('Nota indisponível')}</option>}
        {notes.map(note => <option key={note.id} value={note.id}>{note.label}</option>)}
      </select>
    </label>}
    {kind === 'url' && <label>{t('Endereço')}
      <input type="url" placeholder="https://…" maxLength={8192} value={value}
        onChange={e => replace(e.target.value)} />
      <small>{t('Site, YouTube, episódio do Spotify ou link direto de documento, áudio ou vídeo.')}</small>
    </label>}
    {kind === 'formula' && <>
      <label>{t('Fórmula em TeX')}
        <textarea rows={3} spellCheck={false} maxLength={8000} placeholder="E = mc^2"
          value={value} onChange={e => replace(e.target.value)} />
      </label>
      {!!value && <Suspense fallback={null}><Formula text={value} /></Suspense>}
    </>}
    <div className="material-meta">
      <label>{t('Legenda')}
        <input value={field.title ?? ''} placeholder={t('Opcional')} maxLength={1000}
          onChange={e => change({ ...field, title: e.target.value || undefined })} />
      </label>
      <label>{t('Exibição')}
        <select value={field.display ?? (kind === 'formula' || kind === 'file' ? 'thumbnail' : 'link')}
          onChange={e => change({ ...field, display: e.target.value as PropertyField['display'] })}>
          <option value="link">{t('Link')}</option><option value="thumbnail">{t('Miniatura')}</option>
        </select>
      </label>
    </div>
  </div>
}
