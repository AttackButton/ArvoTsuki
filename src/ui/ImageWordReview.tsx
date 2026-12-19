import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { X } from 'lucide-react'
import { t } from '../i18n'
import type { OcrWord } from '../shared/ocr'

export type WordInspection = {
  word: OcrWord
  value: string
  row: number
  index: number
  anchor: HTMLElement
}

// Reuse the oriented photo already on screen. Draw only the selected word
// and some context, even for large scans. The canvas never leaves this view.
function draw(canvas: HTMLCanvasElement, image: HTMLImageElement, word: OcrWord) {
  const w = image.naturalWidth, h = image.naturalHeight
  const pad = h * word.height
  const x = Math.max(0, word.x * w - pad * 3)
  const y = Math.max(0, word.y * h - pad * .6)
  const width = Math.min(w, (word.x + word.width) * w + pad * 3) - x
  const height = Math.min(h, (word.y + word.height) * h + pad * .6) - y
  const context = canvas.getContext('2d')
  if (!context || width <= 0 || height <= 0) return false
  const scale = Math.min(920 / width, 280 / height)
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale)) + 7
  context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height - 7)
  // Point to the selected token without painting over the source pixels.
  const start = (word.x * w - x) * scale
  const extent = word.width * w * scale
  context.fillStyle = '#fff'
  context.fillRect(start - 1, canvas.height - 7, extent + 2, 7)
  context.fillStyle = '#6551d6'
  context.fillRect(start, canvas.height - 6, extent, 6)
  return true
}

export function ImageWordReview({ inspect, image, saved, close, apply }: {
  inspect: WordInspection
  image: RefObject<HTMLImageElement | null>
  saved?: string
  close(): void
  apply(to: string, remember: boolean): void
}) {
  const { word, value } = inspect
  const token = value.slice(word.from, word.to)
  const [correction, setCorrection] = useState(token)
  const [remember, setRemember] = useState(false)
  const [failed, setFailed] = useState(false)
  const crop = useRef<HTMLCanvasElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const next = correction.trim()
  const canApply = !!next && next !== token
  useLayoutEffect(() => {
    input.current?.select()
    const photo = image.current
    if (!photo) return
    const show = () => setFailed(!crop.current || !draw(crop.current, photo, word))
    if (photo.complete) show()
    else {
      photo.addEventListener('load', show)
      photo.addEventListener('error', show)
      return () => {
        photo.removeEventListener('load', show)
        photo.removeEventListener('error', show)
      }
    }
  }, [image, word])

  return <div className="ocr-word-review" role="group" aria-label={t('Conferir “{0}”', token)}
    onKeyDown={event => {
      if (!event.nativeEvent.isComposing && event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
      }
    }}>
    <div className="ocr-tool-row">
      <strong>{token}</strong>
      <span>{t('Confiança do OCR')} · {Math.round(word.confidence * 100)}%</span>
      <button type="button" aria-label={t('Fechar detalhes')} onClick={close}><X /></button>
    </div>
    {failed ? <p role="alert">{t('Não foi possível carregar a imagem.')}</p> :
      <canvas ref={crop} role="img" aria-label={t('Recorte ampliado')} />}
    <div className="ocr-tool-row">
      {word.alternative && <button type="button" onClick={() => setCorrection(word.alternative!.text)}>
        {t('Outra leitura · {0}', word.alternative.text)} · {Math.round(word.alternative.confidence * 100)}%
      </button>}
      {saved && saved !== word.alternative?.text &&
        <button type="button" onClick={() => setCorrection(saved)}>{t('Dicionário')} · {saved}</button>}
    </div>
    <div className="ocr-tool-row">
      <input ref={input} type="text" maxLength={100} value={correction} aria-label={t('Correção')}
        onChange={event => setCorrection(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && canApply) {
            event.preventDefault()
            apply(next, remember && next !== saved)
          }
        }} />
      <button type="button" className="primary" disabled={!canApply} onClick={() => apply(next, remember && next !== saved)}>
        {t('Aplicar à ocorrência atual')}
      </button>
    </div>
    <label><input type="checkbox" checked={remember && saved !== next} disabled={saved === next}
      onChange={event => setRemember(event.target.checked)} />
      {saved ? t('Atualizar no dicionário') : t('Adicionar ao dicionário')}
    </label>
  </div>
}
