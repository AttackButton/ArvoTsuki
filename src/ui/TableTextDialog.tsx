import { t } from '../i18n'
import { useMemo, useState, type ReactNode } from 'react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { hasHeader } from '../editor/table-batch'
import { tableTextBlocks, tableTextDefaults, type TableTextOptions } from '../editor/table-to-text'
import { Dialog } from './Controls'
import './table-text-dialog.css'

const storageKey = 'notarium.tableText.custom'
const maxSeparator = 64
const separators = [
  ['tab', t('Tabulação'), '\t'],
  ['dash', t('Travessão'), ' — '],
  ['comma', t('Vírgula'), ', '],
  ['semicolon', t('Ponto e vírgula'), '; '],
  ['pipe', t('Barra vertical'), ' | '],
  ['space', t('Espaço'), ' '],
  ['newline', t('Nova linha'), '\n'],
  ['blank', t('Linha em branco'), '\n\n'],
]

function validSeparator(value: unknown): value is string {
  return typeof value === 'string' && value.length <= maxSeparator &&
    (value === '\n' || value === '\n\n' || !/[\r\n]/.test(value))
}

function initialOptions(): TableTextOptions {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved) {
      const { mode, columnSeparator, rowSeparator, byColumn, includeHeader, skipEmpty, keepFormatting } = JSON.parse(saved)
      if (mode === 'custom' && validSeparator(columnSeparator) && validSeparator(rowSeparator) &&
          typeof byColumn === 'boolean' && typeof includeHeader === 'boolean' &&
          typeof skipEmpty === 'boolean' && typeof keepFormatting === 'boolean')
        return { mode, columnSeparator, rowSeparator, byColumn, includeHeader, skipEmpty, keepFormatting }
    }
  } catch { /* Storage may be unavailable or contain invalid JSON. */ }
  return tableTextDefaults('custom')
}

function Separator({ axis, value, change }: {
  axis: string; value: string; change: (value: string) => void
}) {
  const preset = separators.find(([, , text]) => value === text)
  const [kind, setKind] = useState(preset?.[0] ?? 'custom')
  const [custom, setCustom] = useState(preset ? '' : value)
  return <div>
    <label>{t('Separador de {0}', axis)}<select value={kind} onChange={event => {
        const key = event.target.value
        setKind(key)
        change(separators.find(([id]) => id === key)?.[2] ?? custom)
      }}>
        {separators.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        <option value="custom">{t('Personalizado')}</option>
      </select>
    </label>
    {kind === 'custom' && <input type="text" aria-label={t('Separador personalizado de {0}', axis)} value={custom}
      placeholder={t('Deixe vazio para unir')} maxLength={maxSeparator} spellCheck={false} onChange={event => {
        setCustom(event.target.value)
        change(event.target.value)
      }} />}
  </div>
}

// Render a bounded sample of the output paragraphs, with inert text even
// for links. Neither HTML nor attributes from the clipboard enter the DOM.
function Preview({ blocks }: { blocks: PMNode[] }) {
  const sample: ReactNode[] = []
  let remaining = 2000
  for (const [i, block] of blocks.entries()) {
    if (i) {
      remaining--
      if (remaining < 0) break
      sample.push('\n')
    }
    for (const node of block.content.content) {
      const text = node.text ?? '\n'
      if (remaining > 0) {
        const part = text.slice(0, remaining)
        sample.push(node.marks.length
          ? <span key={sample.length} data-marks={node.marks.map(mark => mark.type.name).join(' ')}>{part}</span>
          : part)
      }
      remaining -= text.length
      if (remaining < 0) break
    }
    if (remaining < 0) break
  }
  return <>
    <div className="table-text-heading">{t('Prévia')}{remaining < 0 && (' ' + t('· Somente o início do texto'))}</div>
    <div className="table-text-preview" role="region" aria-label={t('Prévia da colagem')} tabIndex={0}>
      {blocks.length ? sample : t('Não há conteúdo para colar com estas opções.')}
    </div>
  </>
}

export function TableTextDialog({ table, close, insert }: {
  table: PMNode; close: () => void; insert: (blocks: PMNode[]) => boolean
}) {
  const [options, setOptions] = useState(initialOptions)
  const [error, setError] = useState(false)
  const blocks = useMemo(() => tableTextBlocks(table, options), [table, options])
  function change(patch: Partial<TableTextOptions>) {
    setOptions(current => ({ ...current, ...patch }))
    setError(false)
  }
  return <Dialog title={t('Personalizar colagem da tabela')} close={close}>
    <form className="table-text-dialog" onSubmit={event => {
      event.preventDefault()
      if (!blocks.length) return
      if (!insert(blocks)) { setError(true); return }
      try { localStorage.setItem(storageKey, JSON.stringify(options)) } catch { /* The paste already succeeded. */ }
      close()
    }}>
      <div className="table-text-fields">
        <Separator axis={t('colunas')} value={options.columnSeparator} change={columnSeparator => change({ columnSeparator })} />
        <Separator axis={t('linhas')} value={options.rowSeparator} change={rowSeparator => change({ rowSeparator })} />
        <div>
          <label>{t('Percurso')}<select value={options.byColumn ? 'column' : 'row'} onChange={e => change({ byColumn: e.target.value === 'column' })}>
              <option value="row">{t('Por linha')}</option>
              <option value="column">{t('Por coluna')}</option>
            </select>
          </label>
          {options.byColumn && <p>{t('Cada coluna passa a ser uma linha antes de aplicar os separadores.')}</p>}
        </div>
        <div>
          {hasHeader(table) && <label className="pref-check"><input type="checkbox" checked={options.includeHeader}
            onChange={e => change({ includeHeader: e.target.checked })} />{t('Incluir cabeçalho')}</label>}
          <label className="pref-check"><input type="checkbox" checked={options.skipEmpty}
            onChange={e => change({ skipEmpty: e.target.checked })} />{t('Ignorar células vazias')}</label>
          <label className="pref-check"><input type="checkbox" checked={options.keepFormatting}
            onChange={e => change({ keepFormatting: e.target.checked })} />{t('Manter formatação do texto')}</label>
        </div>
      </div>
      <Preview blocks={blocks} />
      {error && <p className="table-input-error" role="alert">{t('Não foi possível colar o texto nesta posição.')}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={!blocks.length}>{t('Colar')}</button>
      </div>
    </form>
  </Dialog>
}
