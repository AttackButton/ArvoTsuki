import { t } from '../i18n'
import { useState, type KeyboardEvent } from 'react'
import { ArrowLeft, Check, ChevronRight, Contrast, Eraser, Pipette } from 'lucide-react'
import { DEFAULT_TEXT_COLOR } from '../editor/schema'
import type { TextColorTarget } from '../editor/text-color'
import { cellTextTone } from '../shared/cell-color'
import { HIGHLIGHTS } from '../shared/highlights'
import { MAX_RECENT_TEXT_COLORS } from '../shared/text-colors'
import { MenuItem } from './Controls'
import './text-color.css'

const suggestions = new Map([
  [DEFAULT_TEXT_COLOR, t('Azul')], ['#a074e6', t('Violeta')], ['#df5681', t('Rosa')],
  ['#da7735', t('Laranja')], ['#459857', t('Verde')], ['#169b9c', t('Turquesa')],
])
const scopeLabels = { selection: t('Seleção'), line: t('Linha'), typing: t('Digitação') }
const themeHint = t('Remove a cor personalizada e acompanha a cor padrão do tema claro ou escuro. Mantém as outras formatações.')

function navigateSwatches(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
  const index = buttons.findIndex(button => button === event.target)
  buttons[(index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length].focus()
}

export function HighlightMenu({ color, scope, onChoose }: {
  color: string | null
  scope?: TextColorTarget['scope']
  onChoose(color: string | null): void
}) {
  return <>
    <div className="text-color-heading">
      <h3>{t('Marca-texto')}</h3>
      {scope && <span>{scopeLabels[scope]}</span>}
    </div>
    <div className="swatches" onKeyDown={navigateSwatches}>
      {HIGHLIGHTS.map(entry => (
        <button type="button" key={entry.color} title={entry.name} aria-label={entry.name}
          aria-pressed={color === entry.color} style={{ background: entry.color }}
          onMouseDown={event => event.preventDefault()} onClick={() => onChoose(entry.color)}>
          {color === entry.color && <Check aria-hidden="true" size={14} />}
        </button>
      ))}
    </div>
    <MenuItem label={t('Remover marca-texto')} icon={<Eraser />} onClick={() => onChoose(null)} />
  </>
}

export function TextColorMenu({ recent, target, onChoose, close }: {
  recent: string[]
  target: TextColorTarget
  onChoose: (color: string | null) => void
  close: () => void
}) {
  const colors = [...new Set([...recent, ...suggestions.keys()])].slice(0, MAX_RECENT_TEXT_COLORS)
  const initial = target.color && target.color !== 'mixed' ? target.color : colors[0]
  const [draft, setDraft] = useState<string | null>(null)
  const [returning, setReturning] = useState(false)
  if (draft !== null) {
    const color = /^#?[a-f\d]{6}$/i.test(draft) ? '#' + draft.slice(-6).toLowerCase() : null
    return (
      <form className="text-color-menu" data-menu-step="forward" onSubmit={event => {
        event.preventDefault()
        if (color) onChoose(color)
      }}>
        <div className="text-color-heading">
          <button className="tool" type="button" aria-label={t('Voltar à paleta')} title={t('Voltar à paleta')}
            onClick={() => { setDraft(null); setReturning(true) }}><ArrowLeft /></button>
          <h3>{t('Mais cores')}</h3>
        </div>
        <div className="text-color-fields">
          <label className="text-color-picker">
            <input type="color" title={t('Escolher cor')} aria-label={t('Escolher cor')} value={color ?? initial}
              onChange={event => setDraft(event.target.value)} />
            <Pipette aria-hidden="true" color={cellTextTone(color ?? initial) === 'light' ? 'white' : 'black'} />
          </label>
          <input type="text" spellCheck={false} aria-label={t('Cor hexadecimal')} aria-invalid={!color}
            placeholder="#RRGGBB" autoFocus maxLength={7} value={draft} onFocus={event => event.target.select()}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation() }} />
          <span aria-hidden="true" style={{ color: color ?? 'var(--muted)' }}>Aa</span>
        </div>
        <div className="text-color-actions">
          <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
          <button type="submit" className="primary" disabled={!color}>{t('Aplicar')}</button>
        </div>
      </form>
    )
  }
  return (
    <div className="text-color-menu" data-menu-step={returning ? 'back' : undefined}>
      <div className="text-color-heading">
        <h3>{t('Cor do texto')}</h3>
        <span>{scopeLabels[target.scope]}</span>
      </div>
      <div className="text-color-swatches" onKeyDown={navigateSwatches}>
        {colors.map(color => {
          const name = suggestions.get(color)
          const label = (name ? name + ' · ' : '') + color.toUpperCase()
          return <button type="button" key={color} data-color={color} title={label} aria-label={label}
            aria-pressed={target.color === color} style={{ background: color, color: cellTextTone(color) === 'light' ? 'white' : 'black' }}
            onMouseDown={event => event.preventDefault()} onClick={() => onChoose(color)}>
            {target.color === color && <Check aria-hidden="true" />}
          </button>
        })}
      </div>
      <button type="button" className="menu-item text-color-more" autoFocus={returning} onClick={() => setDraft(initial)}>
        <span className="text-color-wheel" aria-hidden="true" />{t('Mais cores…')}<ChevronRight aria-hidden="true" />
      </button>
      <button type="button" className="menu-item" title={themeHint} aria-description={themeHint}
        aria-pressed={target.color === null} onMouseDown={event => event.preventDefault()} onClick={() => onChoose(null)}>
        <Contrast aria-hidden="true" />{t('Cor do tema')}{target.color === null && <Check aria-hidden="true" />}
      </button>
    </div>
  )
}
