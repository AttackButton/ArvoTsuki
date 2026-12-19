import { t } from '../i18n'
import { useId, useState, type CSSProperties } from 'react'
import type { Editor } from '@tiptap/core'
import { tablePick } from '../editor/table-ranges'
import { tableColorPatterns, type TableColorPalette, type TableColorPattern } from '../shared/table-colors'
import { Dialog } from './Controls'

const labels: Record<TableColorPattern, string> = {
  cells: t('Célula ou seleção'),
  rows: t('Linha inteira da seleção'),
  columns: t('Coluna inteira da seleção'),
  table: t('Tabela inteira'),
  header: t('Primeira linha (cabeçalho)'),
  alternateRows: t('Linhas alternadas'),
  alternateColumns: t('Colunas alternadas'),
  checkerboard: t('Tabuleiro de xadrez'),
}

const fills = [
  [t('Azul'), '#315b78'], [t('Verde'), '#38765a'], [t('Violeta'), '#6b529c'], [t('Terracota'), '#a5483e'],
  [t('Rosa'), '#f5c8d4'], [t('Amarelo'), '#ffe39a'], [t('Menta'), '#c2e2d2'], [t('Azul claro'), '#dcebf3'],
] as const

function hex(value: string) {
  return /^#?[a-f\d]{6}$/i.test(value) ? '#' + value.replace(/^#/, '').toLowerCase() : null
}

function ColorField({ label, draft, color, change }: {
  label: string; draft: string; color: string; change: (value: string) => void
}) {
  const id = useId()
  return <div className="table-color-field">
    <label htmlFor={id}>{label}</label>
    <div>
      <input type="color" aria-label={t('Escolher {0}', label.toLowerCase())} value={color}
        onChange={event => change(event.target.value)} />
      <input id={id} type="text" value={draft} maxLength={7} spellCheck={false} autoComplete="off"
        aria-invalid={!hex(draft)} onChange={event => change(event.target.value)} />
    </div>
  </div>
}

export function TableColorDialog({ editor, palette, remember, close }: {
  editor: Editor; palette: TableColorPalette; remember: (colors: TableColorPalette) => void; close: () => void
}) {
  const [pattern, setPattern] = useState<TableColorPattern>('cells')
  const [draft, setDraft] = useState(palette)
  const [error, setError] = useState('')
  const pick = tablePick.getState(editor.state)
  const tracks = pick && pick.axis !== 'table' && (pick.rectangle || pick.slots) ? pick : null
  function unavailable(value: TableColorPattern) {
    return value === 'rows' && tracks?.row.length === 0 || value === 'columns' && tracks?.column.length === 0
  }
  const alternating = pattern === 'alternateRows' || pattern === 'alternateColumns' || pattern === 'checkerboard'
  const valid = !!hex(draft.primary) && (!alternating || !!hex(draft.secondary))
  const colors = { primary: hex(draft.primary) ?? palette.primary, secondary: hex(draft.secondary) ?? palette.secondary }
  function apply(fill: TableColorPalette | null) {
    if (editor.isDestroyed || !editor.isEditable || !editor.commands.colorTable(pattern, fill)) {
      setError(t('Selecione uma célula da tabela para aplicar o preenchimento.'))
      return
    }
    if (fill && (palette.primary !== fill.primary || palette.secondary !== fill.secondary)) remember(fill)
    close()
  }
  return <Dialog title={t('Fundo da tabela')} close={close}>
    <form onSubmit={event => { event.preventDefault(); if (valid) apply(colors) }}>
      <div className="table-fill-layout">
        <label>{t('Aplicar em')}<select value={pattern} onChange={event => setPattern(event.target.value as TableColorPattern)}>
            {tableColorPatterns.map(value => <option key={value} value={value} disabled={unavailable(value)}>{labels[value]}</option>)}
          </select>
        </label>
        <table aria-hidden="true" className="table-fill-preview" data-pattern={pattern}
          style={{ '--fill-primary': colors.primary, '--fill-secondary': colors.secondary } as CSSProperties}>
          <tbody>{[0, 1, 2].map(row => <tr key={row}>{[0, 1, 2].map(col => <td key={col} />)}</tr>)}</tbody>
        </table>
      </div>
      <div className="table-fill-swatches" role="group" aria-label={t('Cores rápidas')}>
        {fills.map(([name, color]) => <button key={color} type="button" title={name}
          aria-label={t('Aplicar fundo {0}', name.toLowerCase())} style={{ backgroundColor: color }}
          onClick={() => apply({ ...colors, primary: color })} />)}
      </div>
      <div className="table-color-fields">
        <ColorField label={t('Cor principal')} draft={draft.primary} color={colors.primary}
          change={primary => setDraft({ ...draft, primary })} />
        {alternating && <ColorField label={t('Cor alternada')} draft={draft.secondary} color={colors.secondary}
          change={secondary => setDraft({ ...draft, secondary })} />}
      </div>
      {!valid && <p className="table-input-error" role="status">{t('Use seis dígitos hexadecimais, como #315b78.')}</p>}
      {error && <p className="table-input-error" role="alert">{error}</p>}
      <div className="dialog-actions table-fill-actions">
        <button type="button" onClick={() => apply(null)}>{t('Remover cor')}</button>
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={!valid}>{t('Aplicar')}</button>
      </div>
    </form>
  </Dialog>
}
