import { t } from '../i18n'
import { useState, type CSSProperties } from 'react'
import type { EditorView } from '@tiptap/pm/view'
import type { TableArea } from '../editor/table-batch'
import { commonCellValue, formatCells, type BorderOptions, type Rotation } from '../editor/cell-appearance'
import { Dialog } from './Controls'

const labels = {
  top: t('Superior'), right: t('Direita'), bottom: t('Inferior'), left: t('Esquerda'),
  horizontal: t('Internas horizontais'), vertical: t('Internas verticais'),
}
const edges = Object.keys(labels) as (keyof BorderOptions)[]
const presets = {
  keep: t('Manter atuais'), all: t('Todas as bordas'), outer: t('Somente externas'), inner: t('Somente internas'),
  horizontal: t('Somente horizontais'), vertical: t('Somente verticais'), none: t('Sem bordas'), custom: t('Personalizar'),
}
type Preset = keyof typeof presets

function borders(mode: Preset): BorderOptions {
  const outer = mode === 'outer' || mode === 'all'
  const inner = mode === 'inner' || mode === 'all'
  return {
    top: outer || mode === 'horizontal', bottom: outer || mode === 'horizontal',
    left: outer || mode === 'vertical', right: outer || mode === 'vertical',
    horizontal: inner || mode === 'horizontal', vertical: inner || mode === 'vertical',
  }
}

function Example({ visible, rotation }: { visible: BorderOptions; rotation: string }) {
  return <div className="table-style-example" aria-hidden="true">
    <table><tbody>{[0, 1, 2].map(row => <tr key={row}>{[0, 1, 2].map(col => {
      const style: CSSProperties = {
        borderTopStyle: row === 0 && visible.top ? 'solid' : 'none',
        borderLeftStyle: col === 0 && visible.left ? 'solid' : 'none',
        borderRightStyle: (col === 2 ? visible.right : visible.vertical) ? 'solid' : 'none',
        borderBottomStyle: (row === 2 ? visible.bottom : visible.horizontal) ? 'solid' : 'none',
      }
      return <td key={col} style={style}>{row === 1 && col === 1 &&
        <span data-cell-rotation={rotation}>{t('sample::Título')}</span>}</td>
    })}</tr>)}</tbody></table>
  </div>
}

export function CellAppearanceDialog({ view, area, close }: { view: EditorView; area: TableArea; close(): void }) {
  const initial = String(commonCellValue(area, 'rotation') ?? 0)
  const [rotation, setRotation] = useState(initial)
  const [preset, setPreset] = useState<Preset>('keep')
  const [custom, setCustom] = useState(borders('all'))
  const [error, setError] = useState(false)
  const visible = preset === 'custom' ? custom : borders(preset === 'keep' ? 'all' : preset)
  const changed = preset !== 'keep' || rotation !== initial
  return <Dialog title={t('Bordas e orientação')} close={close}>
    <form className="table-operation" onSubmit={e => {
      e.preventDefault()
      if (!changed) return
      if (formatCells(view, area, {
        rotation: rotation === initial ? undefined : Number(rotation) as Rotation,
        borders: preset === 'keep' ? undefined : visible,
      })) close()
      else setError(true)
    }}>
      <p>{area.cells.size === 1 ? t('Aplicar à célula atual.') : t('Aplicar a') + ' ' + area.cells.size + ' ' + t('células selecionadas.')}</p>
      <div className="table-style-fields">
        <div>
          <label>{t('Bordas')}
            <select value={preset} onChange={e => {
              if (e.target.value === 'custom') setCustom(visible)
              setPreset(e.target.value as Preset)
            }}>
              {Object.entries(presets).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <label>{t('Orientação do texto')}
            <select value={rotation} onChange={e => setRotation(e.target.value)}>
              {initial === 'mixed' && <option value="mixed">{t('Manter orientações')}</option>}
              <option value="0">{t('Horizontal')}</option>
              <option value="90">{t('90° · De cima para baixo')}</option>
              <option value="270">{t('270° · De baixo para cima')}</option>
            </select>
          </label>
        </div>
        <Example visible={visible} rotation={rotation} />
      </div>
      {preset === 'custom' && <fieldset className="table-border-options">
        <legend>{t('Bordas visíveis')}</legend>
        {edges.map(side => <label key={side} className="pref-check">
          <input type="checkbox" checked={custom[side]} onChange={e => setCustom({ ...custom, [side]: e.target.checked })} />
          {labels[side]}
        </label>)}
      </fieldset>}
      <p>{t('As células permanecem independentes, mesmo sem bordas.')}</p>
      {error && <p className="table-input-error" role="alert">{t('A tabela mudou. Selecione as células novamente.')}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={!changed}>{t('Aplicar')}</button>
      </div>
    </form>
  </Dialog>
}
