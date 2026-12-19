import { t } from '../../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { DesktopAPI } from '../../shared/api'
import { avKind } from '../../shared/av-media'
import { documentFormat } from '../../shared/document-file'
import type { PropertyField } from '../../shared/header-index'
import { searchMatches } from '../../shared/search-text'
import { readingForReference, type Reading } from '../../editor/attachment-reading'
import type { openPDF } from '../../editor/pdf-preview'
import '../../editor/document-file.css'
import { PositionControls } from './PositionControls'
import { MediaReader } from './MediaReader'

export interface DocumentReaderProps {
  api: DesktopAPI
  field: PropertyField
  mark?(value: number | null): Promise<void>
}

export function DocumentReader({ api, field, mark }: DocumentReaderProps) {
  const { value: src, documentId } = field
  const name = field.title || field.name
  const reading = useMemo(() => readingForReference({ src, name, documentId }, api.attachmentDocument),
    [src, name, documentId, api])
  const Reader = avKind(src) ? MediaReader : DocumentPreview
  return <div className="property-document">
    <Reader key={JSON.stringify([src, documentId])} api={api} field={field} mark={mark} reading={reading} />
  </div>
}

function DocumentPreview({ api, field, reading, mark }: DocumentReaderProps & { reading?: Reading }) {
  const src = field.value
  const initialMark = useRef(field.mark)
  const preview = useRef<HTMLDivElement>(null)
  const pdf = useRef<ReturnType<typeof openPDF> | null>(null)
  const [page, setPage] = useState<{ current: number; max: number; resume?: number }>()
  const [text, setText] = useState<string>()
  const [status, setStatus] = useState(t('Carregando documento…'))
  const [error, setError] = useState('')
  useEffect(() => {
    const root = preview.current!
    const id = crypto.randomUUID()
    let active = true
    let pending = true
    async function load() {
      try {
        const file = await api.readDocument(src, id)
        pending = false
        if (!active) return
        if (file.format === 'pdf') {
          const { openPDF } = await import('../../editor/pdf-preview')
          if (!active) return
          pdf.current = openPDF(root, file.bytes, reading, {
            pinned: initialMark.current,
            onPage(current, max, resume) {
              setPage({ current, max, resume })
            },
          })
          await pdf.current.ready
        } else setText(file.text)
        if (active) setStatus('')
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : t('Não foi possível abrir o documento.'))
      }
    }
    void load()
    return () => {
      active = false
      if (pending) void api.cancelDocumentRead(id).catch(() => {})
      pdf.current?.destroy()
      pdf.current = null
      root.replaceChildren()
    }
  }, [api, src, reading])

  return <>
    {error ? <span role="alert">{error}</span> : status && <span role="status">{status}</span>}
    {page && <PositionControls kind="page" {...page} pinned={field.mark} mark={mark}
      seek={(next, remember) => pdf.current?.showPage(next, remember)} />}
    <div className="document-preview" ref={preview} hidden={documentFormat(src) !== 'pdf'} />
    {text != null && <TextPreview text={text} api={api} />}
  </>
}

function TextPreview({ text, api }: { text: string; api: DesktopAPI }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [feedback, setFeedback] = useState('')
  const highlight = useRef<HTMLElement>(null)
  // Keep one range even for large text files containing millions of matches.
  const { count, match } = useMemo(() => {
    let count = 0
    let match: { from: number; to: number } | undefined
    for (const range of searchMatches(text, query)) {
      if (count === index) match = range
      count++
    }
    return { count, match }
  }, [text, query, index])
  useEffect(() => {
    highlight.current?.scrollIntoView({ block: 'center' })
  }, [match])
  function move(delta: number) {
    if (count) setIndex((index + count + delta) % count)
  }
  async function copy() {
    try {
      await api.copyDraft(text)
      setFeedback(t('Texto copiado.'))
    } catch {
      setFeedback(t('Não foi possível copiar o texto.'))
    }
  }
  return <>
    <div className="property-text-tools">
      <input type="search" value={query} placeholder={t('Buscar no arquivo')} aria-label={t('Buscar no arquivo')}
        onChange={event => { setQuery(event.target.value); setIndex(0); setFeedback('') }}
        onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); move(event.shiftKey ? -1 : 1) }
        }} />
      {query && <span role="status">{count ? (index + 1) + ' ' + t('de') + ' ' + count : t('Sem resultados')}</span>}
      <button type="button" aria-label={t('Ocorrência anterior')} title={t('Ocorrência anterior')} disabled={count < 2}
        onClick={() => move(-1)}><ChevronUp size={15} /></button>
      <button type="button" aria-label={t('Próxima ocorrência')} title={t('Próxima ocorrência')} disabled={count < 2}
        onClick={() => move(1)}><ChevronDown size={15} /></button>
      <button type="button" disabled={!text} onClick={() => void copy()}>{t('Copiar texto')}</button>
      {feedback && <span role="status">{feedback}</span>}
    </div>
    <pre>{match ? <>{text.slice(0, match.from)}<mark ref={highlight}>{text.slice(match.from, match.to)}</mark>
      {text.slice(match.to)}</> : text}</pre>
  </>
}
