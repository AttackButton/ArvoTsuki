import { t } from '../i18n'
import { useState } from 'react'
import { Check } from 'lucide-react'
import type { TreeItem } from '../shared/api'
import { Dialog } from './Controls'
import { describeItems } from './Library'

const swatches = [
  [t('Vermelho'), '#dc7973'], [t('Laranja'), '#da995b'], [t('Amarelo'), '#d4b35e'],
  [t('Verde'), '#76a67f'], [t('Turquesa'), '#67aaa6'], [t('Azul'), '#7b9dc7'],
  [t('Violeta'), '#a190c7'], [t('Rosa'), '#c28ba6'],
] as const

export function TreeIconColorDialog({ targets, colors, busy, error, save, close }: {
  targets: TreeItem[]
  colors: Record<string, string>
  busy: boolean
  error: string
  save: (color: string | null) => void
  close: () => void
}) {
  const [value, setValue] = useState<string | null>(() => {
    const first = colors[targets[0].id] ?? null
    return targets.every(item => (colors[item.id] ?? null) === first) ? first : ''
  })
  const valid = value !== null && /^#?[\da-f]{6}$/i.test(value)
  const hex = valid ? '#' + value.replace(/^#/, '').toLowerCase() : null
  return <Dialog title={t('Cor do ícone')} close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      if (!busy && (value === null || hex)) save(hex)
    }}>
      <p className="icon-color-target">{targets.length === 1 ? targets[0].name : describeItems(targets)}</p>
      <div className="swatches icon-swatches" role="group" aria-label={t('Cores dos ícones')}>
        {swatches.map(([name, color]) => <button type="button" key={color}
          aria-label={name} title={name} aria-pressed={hex === color}
          style={{ backgroundColor: color }} onClick={() => setValue(color)}>
          {hex === color && <Check size={15} />}
        </button>)}
      </div>
      <div className="icon-color-custom">
        <label>{t('Seletor de cor')}<input type="color" value={hex ?? '#7b9dc7'} onChange={event => setValue(event.target.value)} />
        </label>
        <label>{t('Hexadecimal')}<input type="text" value={value ?? ''} placeholder="#7b9dc7" maxLength={7} spellCheck={false}
            autoComplete="off" aria-invalid={!!value && !valid} onChange={event => setValue(event.target.value)} />
        </label>
      </div>
      <button type="button" className="icon-color-default" aria-pressed={value === null} onClick={() => setValue(null)}>
        {value === null && <Check size={14} />} {t('Usar cor padrão')}</button>
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" disabled={busy} onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={busy || (value !== null && !valid)}>{t('Aplicar cor')}</button>
      </div>
    </form>
  </Dialog>
}
