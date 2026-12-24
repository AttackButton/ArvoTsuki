import { t } from '../../i18n'
import { Suspense, useEffect, useRef } from 'react'
import { StorageIndicator } from '../../ui/StorageIndicator'
import { ArrowUpRight, FolderOpen, FilePenLine } from 'lucide-react'
import { displayImage } from '../../editor/schema'
import { videoThumbnail } from '../../editor/video-thumbnail'
import type { DesktopAPI, TreeItem } from '../../shared/api'
import { avAssetPath, avKind, avPlaybackURL } from '../../shared/av-media'
import { documentAssetPath, documentFormat } from '../../shared/document-file'
import { propertyDisplay, type PropertyField } from '../../shared/header-index'
import { assetPath } from '../../shared/image-asset'
import { externalProjectPath, projectSource } from '../../shared/project-file'
import { projectLabel } from '../../shared/project-label'
import { webAddress } from '../../shared/web-links'
import { webMedia } from '../../shared/web-media'
import { Formula } from './MaterialInput'
import { formatTime } from './PositionControls'

export function presentation(field: PropertyField) {
  return field.display ?? (field.kind === 'file' || field.kind === 'formula' ? 'thumbnail' : 'link')
}

export function materialLabel(field: PropertyField, items: TreeItem[]) {
  if (field.kind === 'note') return field.title || items.find(i => i.id === field.value)?.name || t('Nota indisponível')
  return field.title || propertyDisplay(field)
}

function badge(field: PropertyField) {
  if (field.kind === 'note') return t('Nota')
  if (projectSource(field.value)) return projectLabel(field.value)
  const media = webMedia(field.value)
  if (media) return media.kind === 'spotify' ? 'Spotify' : 'YouTube'
  if (avKind(field.value)) return avKind(field.value) === 'video' ? t('Vídeo') : t('Áudio')
  if (field.title?.toLowerCase().endsWith('.js')) return 'JS'
  return documentFormat(field.value)?.toUpperCase() ?? (assetPath.test(field.value) ? t('Imagem') : t('Web'))
}

// Decoding one visible PDF at a time keeps large headers from spawning dozens
// of workers. Keep only the small snapshot and never fetch a remote thumbnail.
let queue = Promise.resolve()
function Thumbnail({ field, api }: { field: PropertyField; api: DesktopAPI }) {
  const ref = useRef<HTMLSpanElement>(null)
  const { value, mark } = field
  useEffect(() => {
    const root = ref.current
    if (!root) return
    let alive = true
    const draw = (frame: HTMLImageElement | HTMLCanvasElement) => {
      if (!alive) return
      const canvas = document.createElement('canvas')
      const width = frame instanceof HTMLImageElement ? frame.naturalWidth : frame.width
      const height = frame instanceof HTMLImageElement ? frame.naturalHeight : frame.height
      if (!width || !height) return
      const scale = Math.min(150 / width, 112 / height)
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      canvas.getContext('2d')?.drawImage(frame, 0, 0, canvas.width, canvas.height)
      root.replaceChildren(canvas)
    }
    if (avAssetPath.test(value) && avKind(value) === 'video') {
      const probe = videoThumbnail(root, avPlaybackURL(value)!, undefined, '', () => {}, { position: mark, ready: draw })
      probe.setVisible(true)
      return () => { alive = false; probe.destroy() }
    }
    if (!assetPath.test(value) && !(documentAssetPath.test(value) && documentFormat(value) === 'pdf')) return
    const id = crypto.randomUUID()
    let cancel: (() => void) | undefined
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      if (assetPath.test(value)) {
        const img = new Image()
        img.onload = () => draw(img)
        img.src = displayImage(value)
        cancel = () => { img.onload = null; img.removeAttribute('src') }
        return
      }
      queue = queue.then(async () => {
        if (!alive) return
        cancel = () => { void api.cancelDocumentRead(id).catch(() => {}) }
        const { openPDF } = await import('../../editor/pdf-preview')
        if (!alive) return
        const data = await api.readDocument(value, id)
        if (!alive || data.format !== 'pdf') return
        const holder = document.createElement('div')
        const pdf = openPDF(holder, data.bytes, undefined, { pinned: mark, thumbnail: true, onPage() {} })
        cancel = pdf.destroy
        try {
          await pdf.ready
          const page = holder.querySelector('canvas')
          if (page) draw(page)
        } finally { cancel?.(); cancel = undefined }
      }).catch(() => {}) // Keep the type badge if the preview is unavailable.
    })
    observer.observe(root)
    return () => { alive = false; observer.disconnect(); cancel?.(); cancel = undefined }
  }, [api, value, mark])
  if (field.kind === 'formula') return <Suspense fallback={null}><Formula small text={value} /></Suspense>
  return <span className="material-thumb" aria-hidden="true"><span>{badge(field)}</span><span ref={ref} /></span>
}

export function MaterialValue({ field, api, items, selectors, open, setDisplay, showInFolder, editLinkedMarkdown }: {
  field: PropertyField; api: DesktopAPI; items: TreeItem[]; selectors: boolean
  showInFolder(): void
  editLinkedMarkdown?(src: string, name: string): void
  open(): void; setDisplay(value: 'link' | 'thumbnail'): void
}) {
  const style = presentation(field)
  const url = field.kind === 'url' || field.kind === 'file' ? webAddress(field.value) : undefined
  const note = field.kind === 'note' && field.title && items.find(i => i.id === field.value)?.name
  const title = field.value && materialLabel(field, items)
  const reference = field.referenceId && items.find(i => i.id === field.referenceId)?.name
  const pin = field.mark == null ? '' : documentFormat(field.value) === 'pdf' ? t('pág.') + ' ' + field.mark : formatTime(field.mark)
  const location = field.kind === 'file' && projectSource(field.value) &&
    (externalProjectPath.test(field.value) ? t('Vínculo externo') : t('Cópia no {app}'))
  const detail = [field.referenceId && ('↗ ' + (reference || t('Referência indisponível'))), note, url?.hostname, pin, location].filter(Boolean).join(' · ')
  return <div className="material-value">
    <button type="button" className="material-open" onClick={open} aria-label={title ? t('Abrir {0}', field.name) : t('Editar valor de {0}', field.name)}
      title={title || t('Sem valor')}>
      {style === 'thumbnail' && !!field.value && <Thumbnail key={field.value + '/' + field.mark} api={api} field={field} />}
      <span>
        {!title ? <em>{t('Sem valor')}</em> : field.kind === 'formula' && style === 'thumbnail' ? field.title : title}
        {(field.kind === 'file' || field.kind === 'url') && title && <StorageIndicator src={field.value} name={title} />}
        {detail && <small>{detail}</small>}
      </span>
      {field.kind === 'note' && !!title && <ArrowUpRight size={13} />}
    </button>
    {field.kind === 'file' && externalProjectPath.test(field.value) && <>
      {editLinkedMarkdown && /\.(md|markdown)$/.test(field.value) &&
        <button type="button" className="reader-action" onClick={() => editLinkedMarkdown(field.value, title || field.name)}>
          <FilePenLine size={15} aria-hidden="true" />{t('Editar Markdown')}
        </button>}
      <button type="button" className="reader-action" onClick={showInFolder}
        aria-label={t('Mostrar na pasta') + ' · ' + (title || field.name)}>
        <FolderOpen size={15} aria-hidden="true" />{t('Mostrar na pasta')}
      </button>
    </>}
    {selectors && <select aria-label={t('Exibição de {0}', field.name)} value={style}
      onChange={e => setDisplay(e.target.value as 'thumbnail' | 'link')}>
      <option value="thumbnail">{t('Miniatura')}</option>
      <option value="link">{t('Link')}</option>
    </select>}
  </div>
}
