import { getLanguage, t } from '../i18n'
import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import type { Editor } from '@tiptap/core'
import { automaticPageWidth, pageWidthCSS, readingLayout, type ReadingSetting } from '../shared/reading-layout'
import type { Preferences } from '../shared/api'
import { Popup, type Anchor } from './Controls'
import { ReadingScrollbar } from './ReadingScrollbar'
import { PageLayoutPanel, useFullWidth, type LayoutControls } from './PageLayoutPanel'
import { preferenceFields as fields } from './palette-preferences'

const labels = { lineHeight: fields.lineHeight.label, pageWidth: fields.pageWidth.label, pageZoom: t('Zoom da nota') }
const decimal = new Intl.NumberFormat(getLanguage(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function ReadingSlider({ setting, value, change }: {
  setting: Exclude<ReadingSetting, 'pageWidth'>
  value: number
  change: (value: number) => void
}) {
  const id = useId()
  const range = readingLayout[setting]
  function describe(n: number) {
    switch (setting) {
      case 'lineHeight': return decimal.format(n) + '×'
      case 'pageZoom': return n + '%'
    }
  }
  const reset = t('Restaurar {0} padrão', labels[setting].toLocaleLowerCase(getLanguage()))
  return (
    <div className="reading-slider">
      <label htmlFor={id}>{labels[setting]}</label>
      <output htmlFor={id}>{describe(value)}</output>
      <input id={id} type="range" min={range.min} max={range.max} step={range.step}
        value={value} aria-valuetext={describe(value)} onChange={(e) => change(e.target.valueAsNumber)} />
      <button type="button" className="tool" aria-label={reset} title={reset + ' (' + describe(range.initial) + ')'}
        disabled={value === range.initial} onClick={() => change(range.initial)}>
        <RotateCcw />
      </button>
    </div>
  )
}

export function ReadingPage({ prefs, zoom, layout, header, children, editor }: {
  prefs: Pick<Preferences, 'fontFamily' | 'fontSize'>
  editor: Editor
  zoom: number
  layout: LayoutControls
  header: ReactNode
  children: ReactNode
}) {
  const [paper, setPaper] = useState<HTMLDivElement | null>(null)
  const drag = useRef<{ x: number; width: number; limit: number; scale: number; release(): void } | null>(null)
  useEffect(() => () => drag.current?.release(), [])
  const [preview, setPreview] = useState<number | null>(null)
  const [widthMenu, setWidthMenu] = useState<Anchor | null>(null)
  const { min, max } = readingLayout.pageWidth
  const scale = zoom / 100
  const { pageAlignment, pageWidth, pageWidthMode } = layout.value
  const centered = pageAlignment === 'center'
  const full = useFullWidth(pageWidthMode === 'full' ? paper : null)
  const width = preview ?? (pageWidthMode === 'auto' ? automaticPageWidth(prefs.fontSize) : full || pageWidth)
  const widthCSS = preview === null ? pageWidthCSS(layout.value, prefs.fontSize) : preview + 'px'
  const changeWidth = (next: number) => layout.change({ pageWidth: next, pageWidthMode: 'fixed' })
  // Pointer coordinates and the scroll panel use viewport pixels. The width
  // preference and its keyboard increments use the page's unzoomed units.
  const visibleWidth = () => paper!.getBoundingClientRect().width / scale
  function availableWidth() {
    const article = paper!.parentElement!
    const style = getComputedStyle(article)
    const inner = article.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    return Math.min(max, Math.floor(inner / scale))
  }
  const clamp = (n: number, limit: number) => Math.max(min, Math.min(limit, Math.round(n)))

  function resized(x: number) {
    const start = drag.current!
    return clamp(start.width + (x - start.x) * start.scale, start.limit)
  }
  function endDrag() {
    const active = drag.current
    drag.current = null
    active?.release()
    setPreview(null)
  }
  function handle(side: 'left' | 'right') {
    const direction = side === 'right' ? 1 : -1
    function startDrag(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || !event.isPrimary) return
      event.preventDefault()
      const limit = availableWidth()
      if (limit <= min) return
      const { currentTarget, pointerId } = event
      currentTarget.setPointerCapture(pointerId)
      window.addEventListener('blur', endDrag)
      drag.current = {
        x: event.clientX, width: visibleWidth(),
        limit, scale: direction * (centered ? 2 : 1) / scale,
        release() {
          window.removeEventListener('blur', endDrag)
          if (currentTarget.hasPointerCapture(pointerId)) currentTarget.releasePointerCapture(pointerId)
        },
      }
    }
    return (
      <div role="separator" aria-label={t('Largura do texto, borda {0}', (side === 'right' ? t('direita') : t('esquerda')))}
        aria-orientation="vertical" aria-valuemin={Math.min(min, width)} aria-valuemax={Math.max(max, width)} aria-valuenow={width}
        tabIndex={0} aria-keyshortcuts="Shift+F10"
        title={t('Arraste para ajustar a largura do texto ou clique com o botão direito para ver as opções')}
        className={'page-width-handle ' + side}
        onPointerDown={startDrag}
        onContextMenu={(e) => {
          e.preventDefault()
          if (!drag.current) setWidthMenu({ x: e.clientX, y: e.clientY })
        }}
        onPointerMove={(e) => {
          if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
          if (!(e.buttons & 1)) return endDrag()
          setPreview(resized(e.clientX))
        }}
        onPointerUp={(e) => {
          if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
          const next = resized(e.clientX)
          if (e.clientX !== drag.current.x && Math.abs(next - drag.current.width) >= 1) changeWidth(next)
          endDrag()
        }}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={(e) => {
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault()
            const box = e.currentTarget.getBoundingClientRect()
            const viewport = paper!.parentElement!.getBoundingClientRect()
            const y = (Math.max(box.top, viewport.top) + Math.min(box.bottom, viewport.bottom)) / 2
            setWidthMenu({ x: box.left + box.width / 2, y })
            return
          }
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          const visible = visibleWidth()
          const limit = availableWidth()
          const next = clamp(visible + direction * (e.key === 'ArrowRight' ? 10 : -10), limit)
          if (limit > min && Math.abs(next - visible) >= 1) changeWidth(next)
        }} />
    )
  }
  return (
    <div ref={setPaper} className="paper" data-page-alignment={pageAlignment}
      data-page-outline={layout.showOutline} style={{ '--page-width': widthCSS, '--page-zoom': scale } as CSSProperties}>
      {header}
      <div className="reading-body">
        {children}
        <ReadingScrollbar editor={editor} fontFamily={prefs.fontFamily} fontSize={prefs.fontSize} zoom={zoom} />
        {layout.showOutline && pageAlignment !== 'left' && handle('left')}
        {layout.showOutline && pageAlignment !== 'right' && handle('right')}
      </div>
      {widthMenu && (
        <Popup label={labels.pageWidth} at={widthMenu} close={() => setWidthMenu(null)} focusSlider>
          <PageLayoutPanel controls={layout} editor={editor} fontSize={prefs.fontSize} />
        </Popup>
      )}
    </div>
  )
}
