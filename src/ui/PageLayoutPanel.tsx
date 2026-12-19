import { t } from '../i18n'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import type { Editor } from '@tiptap/core'
import { automaticPageWidth, clampPageWidth, readingLayout, type PageLayout } from '../shared/reading-layout'
import { preferenceFields as fields } from './palette-preferences'
import './page-layout.css'

export interface LayoutControls {
  value: PageLayout
  own: boolean
  showOutline: boolean
  setShowOutline(visible: boolean): void
  change(patch: Partial<PageLayout>): void
  setOwn(enabled: boolean): void
}

const positions = [['left', t('À esquerda')], ['center', t('Centralizada')], ['right', t('À direita')]] as const
const widths = [
  [t('Leitura'), 600, t('Livros e textos extensos')],
  [t('Equilibrada'), readingLayout.pageWidth.initial, t('Uso cotidiano')],
  [t('Ampla'), 900, t('Estudos, listas e fórmulas')],
] as const

// The slider uses unzoomed CSS pixels. In full width, start the adjustment
// from the current paper width even when the user has resized the window.
export function useFullWidth(paper?: HTMLElement | null) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    if (!paper) return
    const update = () => setWidth(paper.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(paper)
    return () => observer.disconnect()
  }, [paper])
  return paper ? width : 0
}

type Width = Pick<PageLayout, 'pageWidth' | 'pageWidthMode'>
export function PageWidthOptions({ value, fontSize, change, editor }: {
  value: Width; fontSize: number; change(patch: Width): void; editor?: Editor
}) {
  const sliderId = useId()
  const field = useRef<HTMLInputElement>(null)
  const [text, setText] = useState<string | null>(null)
  const [custom, setCustom] = useState(false)
  // Popup closes on document pointerdown, before a normal blur can run.
  // Commit the field first, including a click straight back into the note.
  const editing = text !== null
  useLayoutEffect(() => {
    if (!editing) return
    const leave = (event: PointerEvent) => {
      if (event.target !== field.current) field.current?.blur()
    }
    window.addEventListener('pointerdown', leave, true)
    return () => window.removeEventListener('pointerdown', leave, true)
  }, [editing])
  const { min, max, initial } = readingLayout.pageWidth
  const { pageWidth, pageWidthMode: mode } = value
  const full = useFullWidth(mode === 'full' && editor && !editor.isDestroyed ? editor.view.dom.closest<HTMLElement>('.paper') : null)
  const auto = automaticPageWidth(fontSize)
  const pixels = mode === 'auto' ? auto : mode === 'full' && full ? clampPageWidth(full) : pageWidth
  const showPercent = mode === 'full' && text === null
  const preset = mode === 'fixed' && !custom && widths.find(([, width]) => width === pageWidth)
  function fixed(width: number, manual = false) {
    setCustom(manual)
    if (mode !== 'fixed' || width !== pageWidth) change({ pageWidth: width, pageWidthMode: 'fixed' })
  }
  function dynamic(pageWidthMode: 'full' | 'auto') {
    setCustom(false)
    change({ pageWidth, pageWidthMode })
  }
  function commit() {
    if (text) fixed(clampPageWidth(Number(text)), true)
    setText(null)
  }
  return <div className="page-width-options" data-preference-keywords={fields.pageWidth.keywords}>
    <div className="width-heading">
      <label htmlFor={sliderId}>{fields.pageWidth.label}</label>
      <div className="width-number">
        <input ref={field} type="text" inputMode="numeric" maxLength={4} aria-label={t('Largura personalizada em pixels')}
          placeholder={showPercent ? '100%' : undefined} value={text ?? (showPercent ? '' : String(pixels))}
          onFocus={event => event.target.select()} onBlur={commit}
          onChange={event => {
            const raw = event.target.value
            if (/^\d*$/.test(raw)) setText(raw)
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') { event.preventDefault(); field.current?.blur() }
            if (event.key === 'Escape' && text !== null) {
              event.stopPropagation()
              setText(null)
            }
          }} />
        {!showPercent && <span>px</span>}
      </div>
    </div>
    <div className="width-options" role="group" aria-label={t('Opções de largura')}>
      {widths.map(([name, width, hint]) => <button key={name} type="button" aria-label={name} title={hint}
        aria-pressed={!!preset && preset[1] === width} onClick={() => fixed(width)}>
        {name}<small>{width} px</small>
      </button>)}
      <button type="button" aria-label={t('Largura total')} title={t('Usar todo o espaço disponível na janela')}
        aria-pressed={mode === 'full'} onClick={() => dynamic('full')}>{t('Largura total')}<small>100%</small></button>
      <button type="button" aria-label={t('Automática')} title={t('Acompanhar o tamanho da fonte padrão da nota')}
        aria-pressed={mode === 'auto'} onClick={() => dynamic('auto')}>{t('Automática')}<small>{auto} px</small></button>
      <button type="button" aria-label={t('Personalizada')} title={t('Ajustar a largura em pixels')}
        aria-pressed={mode === 'fixed' && !preset} onClick={() => {
          fixed(pageWidth, true)
          requestAnimationFrame(() => field.current?.select())
        }}>{t('Personalizada')}<small>{min}–{max} px</small></button>
    </div>
    <div className="width-slider">
      <input id={sliderId} type="range" min={min} max={max} value={pixels}
        aria-valuetext={mode === 'full' ? t('Largura total') : pixels + ' px'} onChange={e => fixed(e.target.valueAsNumber, true)} />
      <button type="button" className="tool" aria-label={t('Restaurar largura do texto padrão')}
        title={t('Restaurar largura do texto padrão ({0} px)', initial)} disabled={mode === 'fixed' && pageWidth === initial}
        onClick={() => fixed(initial)}><RotateCcw /></button>
    </div>
    <div className="width-hint">{mode === 'auto' ? t('A largura acompanha o tamanho da fonte padrão.') :
      mode === 'full' ? t('Usa toda a largura disponível na janela.') : t('A nota se ajusta se a janela ficar mais estreita.')}</div>
  </div>
}

export function PageLayoutPanel({ controls, editor, fontSize }: {
  controls: LayoutControls; editor: Editor; fontSize: number
}) {
  const { value, own, setOwn, change } = controls
  const outlineScope = useId()
  return <div className="page-layout-panel">
    <label className="layout-scope" title={t('Desmarque para voltar a usar a largura e a posição gerais.')}>
      <input type="checkbox" checked={own} onChange={e => setOwn(e.target.checked)} />
      {t('Aplicar somente a esta nota')}</label>
    <div className="layout-position" role="group" aria-label={t('Posição da nota')}>
      <strong>{t('Posição da nota')}</strong>
      {positions.map(([position, label], index) => (
        <button key={position} type="button" aria-pressed={value.pageAlignment === position}
          onClick={() => change({ pageAlignment: position })}>
          <svg aria-hidden="true" viewBox="0 0 52 24">
            <rect x="0.75" y="0.75" width="50.5" height="22.5" rx="3" fill="none" stroke="currentColor" opacity=".6" />
            <rect x={4 + index * 11} y="4" width="22" height="16" rx="1.5" fill="currentColor" opacity=".88" />
          </svg>{label}
        </button>
      ))}
    </div>
    <PageWidthOptions key={String(own)} value={value} editor={editor} fontSize={fontSize} change={change} />
    <div className="layout-outline">
      <label title={t('Com o contorno oculto, use este painel para ajustar a largura.')}>
        <input type="checkbox" aria-describedby={outlineScope} checked={controls.showOutline}
          onChange={e => controls.setShowOutline(e.target.checked)} />
        {fields.showPageOutline.label}
      </label>
      <small id={outlineScope}>{t('Todas as notas')}</small>
    </div>
  </div>
}
