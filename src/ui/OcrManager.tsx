import { useEffect, useRef, useState } from 'react'
import { FileText, ScanText } from 'lucide-react'
import { t } from '../i18n'
import { displayImage } from '../editor/schema'
import { scanPdfOcr } from '../editor/pdf-ocr'
import { isLocalPdf } from '../shared/document-file'
import type { DesktopAPI, Preferences } from '../shared/api'
import { Dialog } from './Controls'
import { ClearOcrDialog } from './ClearOcrDialog'
import type { PageSession } from './PageSession'
import { clearScopedOcr, inspectOcrFile, noteFiles, type ClearScope, type OcrInspection, type OcrScope } from './ocr-management'
import './ocr-manager.css'

interface Props {
  scope: OcrScope
  api: DesktopAPI
  sessions: ReadonlyMap<string, PageSession>
  prefs: Preferences
  enable(patch: Partial<Preferences>): Promise<void>
  close(): void
}

function status(row: OcrInspection) {
  if (row.failed && !row.scanned && !row.pending.length) return t('Não foi possível verificar este anexo.')
  if (row.pending.length) return isLocalPdf(row.file.src)
    ? t('Páginas sem OCR · {0}', row.pending.length) : t('Sem OCR')
  return row.scanned ? t('OCR concluído') : t('Texto original do PDF')
}

function AttachmentRow({ row, index, disabled, enabled, selected, toggle, scan }: {
  row: OcrInspection
  index: number
  disabled: boolean
  enabled: boolean
  selected: boolean
  toggle(): void
  scan(pages: number[]): void
}) {
  const { file, pending } = row
  const [page, setPage] = useState(0)
  const pdf = isLocalPdf(file.src)
  const name = file.name || (pdf ? 'PDF ' : t('Imagem') + ' ') + index
  const single = pending.includes(page) ? page : 0
  return <li>
    <label>
      <input type="checkbox" disabled={disabled} checked={selected} onChange={toggle} />
      {pdf ? <FileText aria-hidden /> : <img alt="" loading="lazy" src={displayImage(file.src)} />}
      <span><strong title={name}>{name}</strong><small>{status(row)}</small>
        {pdf && pending.length === 1 && <small>{t('Página {0}', pending[0])}</small>}
        {!!row.failed && !!(row.pending.length || row.scanned) && <small>{t('Falhas · {0}', row.failed)}</small>}
      </span>
    </label>
    {!!pending.length && enabled && <>
      {pdf && pending.length > 1 &&
        <select value={single} disabled={disabled} aria-label={t('Páginas para escanear')}
          onChange={event => setPage(Number(event.target.value))}>
          <option value={0}>{t('Todas as pendentes')}</option>
          {pending.map(number => <option key={number} value={number}>{t('Página {0}', number)}</option>)}
        </select>}
      <button type="button" disabled={disabled} onClick={() => scan(single ? [single] : pending)}>
        <ScanText aria-hidden />{t('Escanear')}
      </button>
    </>}
  </li>
}

export function OcrManager({ scope, api, prefs, sessions, enable, close }: Props) {
  const note = scope.kind === 'note' ? scope : undefined
  const [clear, setClear] = useState<ClearScope | null>(scope.kind === 'note' ? null : scope)
  const [revision, setRevision] = useState(0)
  const [rows, setRows] = useState<OcrInspection[]>([])
  const [checked, setChecked] = useState<string[]>([])
  const [pendingOnly, setPendingOnly] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const task = useRef<AbortController | null>(null)
  const busy = !!progress

  useEffect(() => {
    if (!note) return
    const controller = task.current = new AbortController()
    const { signal } = controller
    setProgress(t('Verificando anexos…'))
    setRows([])
    setChecked([])
    async function inspect() {
      const files = await noteFiles(api, sessions, note!.id)
      for (const [i, file] of files.entries()) {
        signal.throwIfAborted()
        const step = t('{0} de {1}', i + 1, files.length)
        setProgress(t('Verificando anexos…') + ' ' + step)
        const row = await inspectOcrFile(api, file, signal, (page, total) =>
          setProgress(step + ' · PDF ' + t('{0} de {1}', page, total)))
          .catch(() => ({ file, scanned: 0, pending: [], failed: 1 }))
        signal.throwIfAborted()
        setRows(current => [...current, row])
      }
    }
    void inspect().catch(() => {
      if (!signal.aborted) setError(t('Não foi possível verificar os anexos da nota.'))
    }).finally(() => {
      if (!signal.aborted) setProgress('')
    })
    return () => task.current?.abort()
  }, [api, sessions, note, revision, prefs.previewPdf])

  async function scan(row: OcrInspection, pages: number[]) {
    const { src } = row.file
    const controller = task.current = new AbortController()
    const { signal } = controller
    setNotice('')
    setError('')
    setProgress(t('Reconhecendo o texto neste computador…'))
    try {
      if (isLocalPdf(src)) {
        const result = await scanPdfOcr(api, src, signal, pages, (i, total) =>
          setProgress(t('Reconhecendo o texto neste computador…') + ' ' + t('{0} de {1}', i, total)))
        if (result.failed) setError(t('Falhas · {0}', result.failed))
      } else {
        const cancel = () => { void api.cancelImageExtraction().catch(() => {}) }
        signal.addEventListener('abort', cancel, { once: true })
        try { await api.extractImageText(src) }
        finally { signal.removeEventListener('abort', cancel) }
      }
      signal.throwIfAborted()
      // Recheck the actual cache. Identical rasters can occur on several pages.
      const updated = await inspectOcrFile(api, row.file, signal, (i, total) =>
        setProgress(t('Verificando anexos…') + ' ' + t('{0} de {1}', i, total)), row)
      if (!signal.aborted) {
        setRows(current => current.map(item => item === row ? updated : item))
        if (!updated.pending.length) setChecked(old => old.filter(value => value !== src))
        if (updated.pending.length < row.pending.length) setNotice(t('Leitura salva no cache de OCR.'))
        else setError(t('Não foi possível escanear o anexo.'))
      }
    } catch {
      if (!signal.aborted) setError(t('Não foi possível escanear o anexo.'))
    } finally {
      if (!signal.aborted) setProgress('')
    }
  }

  function dismiss() {
    task.current?.abort()
    close()
  }

  const confirmation = clear && <ClearOcrDialog target={clear.kind === 'library' ? { library: api.clearOcrCache } :
    { title: clear.title, clear: (signal, update, commit) => clearScopedOcr(api, sessions, clear, signal, update, commit) }}
    cancel={() => note ? setClear(null) : close()}
    complete={message => {
      setClear(null)
      setError('')
      setNotice(message)
      setRevision(n => n + 1)
    }} />
  if (!note) return confirmation || <Dialog title={t('Limpar cache de OCR')} close={close}>
    <p role="status">{notice}</p>
    <div className="dialog-actions"><button className="primary" type="button" data-initial-focus="" onClick={close}>{t('Fechar')}</button></div>
  </Dialog>

  const pending = rows.filter(row => row.pending.length)
  const pdfs = rows.some(row => isLocalPdf(row.file.src))
  const requiresImages = !prefs.enableImageOCR && pending.some(row => !isLocalPdf(row.file.src))
  const requiresPdfs = !prefs.enablePdfOCR && pending.some(row => isLocalPdf(row.file.src))
  function activate(patch: Partial<Preferences>) {
    setError('')
    void enable(patch).catch(() => setError(t('Não foi possível salvar as preferências.')))
  }
  return <Dialog title={t('OCR da nota')} close={dismiss} keepMarkerSelection>
    <div className="ocr-manager">
      <strong className="ocr-note-name">{note.name}</strong>
      <p>{t('Escolha um anexo por vez. Verificar PDFs grandes e escanear páginas pode demorar.')}</p>
      <div className="ocr-filters">
        <button type="button" aria-pressed={!pendingOnly} onClick={() => setPendingOnly(false)}>{t('Todos')} · {rows.length}</button>
        <button type="button" aria-pressed={pendingOnly} onClick={() => {
          setPendingOnly(true)
          setChecked(old => old.filter(src => pending.some(row => row.file.src === src)))
        }}>{t('Sem OCR')} · {pending.length}</button>
      </div>
      <ul>
        {rows.map((row, index) => {
          const src = row.file.src
          if (pendingOnly && !row.pending.length) return null
          return <AttachmentRow key={src} row={row} index={index + 1} disabled={busy}
            enabled={isLocalPdf(src) ? prefs.enablePdfOCR && prefs.previewPdf : prefs.enableImageOCR}
            selected={checked.includes(src)}
            toggle={() => setChecked(old => old.includes(src) ? old.filter(value => value !== src) : [...old, src])}
            scan={pages => void scan(row, pages)} />
        })}
      </ul>
      {!busy && !error && !(pendingOnly ? pending : rows).length &&
        <p>{pendingOnly ? t('Nenhum anexo pendente.') : t('Nenhuma imagem ou PDF local nesta nota.')}</p>}
      {!busy && <div className="ocr-enable">
        {requiresImages && <button type="button" onClick={() => activate({ enableImageOCR: true })}>{t('Ativar busca em imagens')}</button>}
        {pdfs && !prefs.previewPdf && <button type="button" onClick={() => activate({ previewPdf: true })}>{t('Permitir abrir PDF dentro da nota')}</button>}
        {requiresPdfs && <button type="button" onClick={() => activate({ enablePdfOCR: true })}>{t('Ativar busca em PDFs digitalizados')}</button>}
      </div>}
      {!!error && <p className="danger" role="alert">{error}</p>}
      <p role="status">{progress || notice}</p>
      <div className="dialog-actions">
        {!!rows.length && <button type="button" disabled={busy} onClick={() => setClear(checked.length
          ? { kind: 'files', title: t('Anexos selecionados · {0}', checked.length),
              files: rows.filter(row => checked.includes(row.file.src)).map(row => row.file) }
          : { kind: 'notes', title: t('Nota “{0}”', note.name), ids: [note.id] })}>
          {checked.length ? t('Limpar OCR da seleção…') : t('Limpar OCR da nota…')}
        </button>}
        <button type="button" className="cancel" onClick={dismiss}>{busy ? t('Cancelar') : t('Fechar')}</button>
      </div>
    </div>
    {confirmation}
  </Dialog>
}
