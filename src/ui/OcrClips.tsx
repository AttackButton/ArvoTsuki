import { useEffect, useRef, useState } from 'react'
import { Sigma, X } from 'lucide-react'
import { t } from '../i18n'
import type { DesktopAPI } from '../shared/api'
import type { OcrRegion } from '../shared/ocr'
import { displayImage } from '../editor/schema'
import { MathPreview } from './MathPreview'

export function OcrClip({ api, src, area, number, update, locked, begin }: {
  api: Pick<DesktopAPI, 'extractImageText' | 'cancelImageExtraction'>
  src: string
  area: OcrRegion
  number: number
  locked: boolean
  begin(): void
  update(next?: OcrRegion): void
}) {
  const [code, setCode] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const pending = useRef(false)
  const converted = useRef<{ before: string; after: string } | undefined>(undefined)
  useEffect(() => () => {
    if (pending.current) {
      pending.current = false
      void api.cancelImageExtraction().catch(() => {})
    }
  }, [api])
  async function propose() {
    setMessage('')
    setCode('')
    setLoading(true)
    pending.current = true
    try {
      const { x, y, width, height } = area
      const result = await api.extractImageText(src, true, [{ kind: 'formula', x, y, width, height }])
      if (pending.current) setCode(result.text)
    } catch {
      if (pending.current) setMessage(t('Nenhuma sugestão. Digite o TeX ou mantenha a imagem.'))
    } finally {
      if (pending.current) {
        setLoading(false)
        pending.current = false
      }
    }
  }
  const chemical = code?.startsWith('\\ce{') && code.endsWith('}')
  function chemistry() {
    if (chemical) return setCode(converted.current && converted.current.after === code ? converted.current.before : code!.slice(4,-1))
    if (code === undefined) return
    const after = '\\ce{' + code.replaceAll('\\rightarrow', '->')
      .replaceAll('\\rightleftharpoons', '<=>').replace(/_\{(\d+)\}/g,'$1') + '}'
    converted.current = { before: code, after }
    setCode(after)
  }
  return <div className="ocr-clip" inert={locked}>
    <div className="ocr-tool-row">
      <b>{number}</b>
      <span className="ocr-clip-preview">
        <img src={displayImage(src)} alt={t('Recorte')} style={{ width: 100 / area.width + '%',
          marginLeft: -100 * area.x / area.width + '%', marginTop: 0,
          clipPath: 'inset(' + area.y*100 + '% 0 ' + (1-area.y-area.height)*100 + '% 0)',
          transform: 'translateY(-' + (area.y * 100) + '%)' }}
          onLoad={e => {
            const img = e.currentTarget
            const ratio = img.naturalWidth * area.width / (img.naturalHeight * area.height)
            img.parentElement!.style.aspectRatio = String(ratio)
            img.parentElement!.style.flexBasis = Math.min(150, 100 * ratio) + 'px'
          }} />
      </span>
      {code === undefined && <button type="button" onClick={() => { begin(); setMessage(''); if (area.tex) setCode(area.tex); else void propose() }}>
        <Sigma />{area.tex ? t('Editar fórmula') : t('Sugerir TeX')}</button>}
      <button type="button" aria-label={t('Remover recorte {0}', number)} onClick={() => update()}><X /></button>
    </div>
    {loading ? <p role="status">{t('Reconhecendo o texto neste computador…')}</p> : code !== undefined ? <>
      <p>{message || (code ? t('Confira cada sinal e índice antes de usar a fórmula.') :
        t('Nenhuma sugestão. Digite o TeX ou mantenha a imagem.'))}</p>
      {/[0O]/.test(code) && /[A-Za-z]/.test(code) && <strong>{t('Confira a letra O e o número 0 na imagem. O reconhecimento pode confundi-los.')}</strong>}
      <textarea aria-label={t('Código TeX')} maxLength={2048} rows={2} value={code}
        onChange={e => { setMessage(''); setCode(e.target.value) }} />
      {!!code && <MathPreview tex={code} block />}
      <div className="ocr-tool-row">
        <button type="button" aria-pressed={!!chemical} onClick={chemistry}>{t('Química')}</button>
        {area.tex && <button type="button" onClick={() => { setCode(undefined); update(area) }}>{t('Voltar')}</button>}
        <button type="button" onClick={() => { setCode(undefined); update({ ...area, tex: undefined }) }}>{t('Manter imagem')}</button>
        <button type="button" disabled={!code.trim() || code.length > 2048} onClick={async () => {
          const { renderMath } = await import('../editor/math-render')
          if (!renderMath(document.createElement('span'), code.trim(), true))
            return setMessage(t('Confira o código e o formato da fórmula.'))
          update({ ...area, tex: code.trim() })
          setCode(undefined)
        }}>{t('Usar fórmula')}</button>
      </div>
    </> : area.tex && <MathPreview tex={area.tex} block />}
  </div>
}
