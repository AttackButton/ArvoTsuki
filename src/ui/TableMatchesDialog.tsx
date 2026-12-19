import { t } from '../i18n'
import { useMemo, useState } from 'react'
import type { EditorView } from '@tiptap/pm/view'
import { TABLE_LIMITS, validTableSize } from '../shared/table'
import {
  applyTableChanges, findTableMatches, indexTables, normalizeCellText, planTableChanges,
  type Correspondence, type TableChange, type TableChangePlan, type TableMatches,
} from '../editor/table-matches'
import { copyTableMatches, matchDimensions, type MatchFormat } from '../editor/table-match-clipboard'
import { Dialog } from './Controls'
import './table-matches.css'

const actions = { copy: t('Copiar'), clear: t('Limpar conteúdo'), row: t('Excluir linhas'), column: t('Excluir colunas') }
const formats = { table: t('Tabela'), column: t('Uma coluna'), row: t('Uma linha'), text: t('Texto em linhas') }
const previewLimit = 30

function count(n: number, noun: 'célula' | 'tabela' | 'linha' | 'coluna') {
  const labels = {
    célula: [t('célula'), t('células')], tabela: [t('tabela'), t('tabelas')],
    linha: [t('linha'), t('linhas')], coluna: [t('coluna'), t('colunas')],
  }
  return n + ' ' + labels[noun][n === 1 ? 0 : 1]
}

function Preview({ matches, query, matchCase, total }: {
  matches: TableMatches[]; query: string; matchCase: boolean; total: number
}) {
  const sample = []
  const needle = normalizeCellText(query)
  for (const table of matches) {
    for (const { text, offset, row, column } of table.hits) {
      const from = matchCase ? text.indexOf(needle) : text.toLowerCase().indexOf(needle.toLowerCase())
      const to = from + needle.length
      sample.push(<li key={table.tablePos + offset} title={text.slice(0, 500)}>
        <span>{t('Tabela {0} · L', table.number)}{row + 1} C{column + 1}</span>
        <div>{from > 32 && '…'}{text.slice(Math.max(0, from - 32), from)}
          <mark>{text.slice(from, Math.min(to, from + 90))}{needle.length > 90 && '…'}</mark>
          {text.slice(to, to + 65)}{text.length > to + 65 && '…'}</div>
      </li>)
      if (sample.length === previewLimit) break
    }
    if (sample.length === previewLimit) break
  }
  return <section className="match-preview">
    <strong role="status">{!needle ? t('Digite um texto para ver os resultados.') : !total ? t('Nenhuma célula encontrada.') :
      t('{0} em {1}', count(total, 'célula'), count(matches.length, 'tabela'))}</strong>
    {total > previewLimit && <span> {t('· Primeiras {0} células', previewLimit)}</span>}
    {total > 0 && <ul tabIndex={0} aria-label={t('Células encontradas')}>{sample}</ul>}
  </section>
}

function Review({ plan }: { plan: TableChangePlan }) {
  const { action, changes } = plan
  const clear = action === 'clear'
  const unit = clear ? 'célula' : action === 'row' ? 'linha' : 'coluna'
  const units = action === 'row' ? t('linhas') : t('colunas')
  const total = changes.reduce((n, change) => n + (clear ? change.offsets : change.indices).size, 0)
  const other = changes.reduce((n, change) => n + change.other, 0)
  const whole = changes.filter(change => change.whole).length
  return <div className="match-review">
    <p>{clear ? (t('Limpar todo o conteúdo de') + ' ') : (t('Excluir') + ' ')}
      <strong>{count(total, unit)}</strong> {t('em')} {count(changes.length, 'tabela')}?</p>
    {clear ? <p>{t('As células ficarão vazias e manterão suas posições.')}</p> :
      <p>{t('Isso inclui as {0} inteiras, mesmo fora da tela.', units)}{other > 0 && <strong> {other === 1 ? t('Outra célula com dados será apagada.') :
          t('{0} outras células com dados serão apagadas.', other)}</strong>}
        {whole > 0 && <strong>{whole === 1 ? t('Uma tabela inteira será excluída.') :
          t('{0} tabelas inteiras serão excluídas.', whole)}</strong>}</p>}
    <ul tabIndex={0} aria-label={t('Alterações por tabela')}>
      {changes.map(change => <li key={change.tablePos}>
        <b>{t('Tabela {0}', change.number)}</b> · {clear ? count(change.offsets.size, 'célula') :
          (change.indices.size === 1 ? t(unit) : units) + ' ' +
            [...change.indices].sort((a, b) => a - b).map(n => n + 1).join(', ')}
        {change.whole && <strong>{t('Excluir tabela inteira')}</strong>}
        {!!change.nested && <strong>{t('Isso também exclui')} {count(change.nested, 'tabela')} {t('dentro das células afetadas.')}</strong>}
        {!!change.examples.length && <div>{t('Você também perderá')} {change.examples.map(s => '“' + s + '”').join(', ')}
          {change.other > change.examples.length ? (' ' + t('e outros dados.')) : '.'}</div>}
      </li>)}
    </ul>
    <p>{t('Você pode desfazer todas as alterações de uma vez.')}</p>
  </div>
}

export function TableMatchesDialog({ view, tablePos, close, onChange }: {
  view: EditorView; tablePos?: number; close(): void; onChange(message: string): void
}) {
  const [doc] = useState(() => view.state.doc)
  const tables = useMemo(() => indexTables(doc), [doc])
  const [scope, setScope] = useState(tablePos === undefined ? 'all' : String(tablePos))
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<Correspondence>('contains')
  const [matchCase, setMatchCase] = useState(false)
  const [action, setAction] = useState<'copy' | TableChange>('copy')
  const [format, setFormat] = useState<MatchFormat>('table')
  const [plan, setPlan] = useState<TableChangePlan>()
  const [error, setError] = useState('')
  const matches = useMemo(() => findTableMatches(
    scope === 'all' ? tables : tables.filter(t => String(t.tablePos) === scope), query, mode, matchCase,
  ), [tables, scope, query, mode, matchCase])
  const total = matches.reduce((n, table) => n + table.hits.length, 0)
  const { rows, columns } = matchDimensions(matches, format)
  const grid = action === 'copy' && format !== 'text'
  const overLimit = grid && total > 0 && !validTableSize(rows, columns)
  const disabled = !total || overLimit

  function submit() {
    if (disabled) return
    if (view.isDestroyed || !view.editable || view.state.doc !== doc)
      return setError(t('A nota mudou. Feche esta janela e faça a busca novamente.'))
    if (action === 'copy') {
      if (!copyTableMatches(view, matches, format)) return setError(t('Não foi possível copiar as células.'))
    } else {
      if (!plan) return setPlan(planTableChanges(doc, matches, action))
      if (!applyTableChanges(view, plan)) return setError(t('Não foi possível aplicar as alterações. Confira as tabelas.'))
      onChange(action === 'clear' ? t('Conteúdo apagado.') : action === 'row' ? t('Linhas excluídas.') : t('Colunas excluídas.'))
    }
    close()
  }

  function back() {
    setPlan(undefined)
    setError('')
  }
  const alert = error && <p className="table-input-error" role="alert">{error}</p>
  if (plan) return <Dialog key="confirm" title={t('Confirmar alterações')} close={back}>
    <Review plan={plan} />
    {alert}
    <div className="dialog-actions">
      <button type="button" className="cancel" data-initial-focus onClick={back}>{t('Cancelar')}</button>
      <button type="button" className="danger" onClick={submit}>{actions[plan.action]}</button>
    </div>
  </Dialog>

  return <Dialog key="search" title={t('Localizar células')} close={close}>
    <form className="table-matches" onChange={() => setError('')}
      onSubmit={event => { event.preventDefault(); submit() }}>
      <label>{t('Texto a procurar')}<input type="text" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Digite uma palavra ou um trecho')} />
      </label>
      <div className="table-dimensions">
        <label>{t('Correspondência')}<select value={mode} onChange={e => setMode(e.target.value as Correspondence)}>
            <option value="contains">{t('Contém o texto')}</option>
            <option value="exact">{t('Conteúdo exato da célula')}</option>
          </select>
        </label>
        <label>{t('Pesquisar em')}<select value={scope} onChange={e => setScope(e.target.value)}>
            <option value="all">{t('Todas as tabelas da nota')}</option>
            {tables.map(entry => <option key={entry.tablePos} value={entry.tablePos}>{t('Tabela {0} · {1} × {2}', entry.number, entry.map.height, entry.map.width)}</option>)}
          </select>
        </label>
      </div>
      <label className="pref-check">
        <input type="checkbox" checked={matchCase} onChange={e => setMatchCase(e.target.checked)} />
        {t('Diferenciar maiúsculas de minúsculas')}</label>
      <Preview matches={matches} query={query} matchCase={matchCase} total={total} />
      <div className="table-dimensions">
        <label>{t('Ação')}<select value={action} onChange={e => setAction(e.target.value as keyof typeof actions)}>
            {Object.entries(actions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {action === 'copy' && <label>{t('Copiar como')}<select value={format} onChange={e => setFormat(e.target.value as MatchFormat)}>
            {Object.entries(formats).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>}
      </div>
      {overLimit ? <p className="table-input-error" role="alert">{t('A cópia excede o limite de {0} linhas,', TABLE_LIMITS.rows)}{' '}{t('{0} colunas ou {1} células. Escolha outro formato ou refine a busca.', TABLE_LIMITS.columns, TABLE_LIMITS.cells)}</p> :
        <p className="match-hint">
          {grid && total > 0 && <b>{rows} × {columns} · </b>}
          {action === 'copy' ? format === 'table' ? t('Agrupa por linha de origem e completa as linhas menores com células vazias.') :
            t('Copia o conteúdo completo na ordem de leitura.') : action === 'clear' ? t('Mantém as células e o tamanho da tabela.') :
            t('Células mescladas incluem todas as {0} que ocupam.', (action === 'row' ? t('linhas') : t('colunas')))}
        </p>}
      {alert}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={disabled}>{action === 'copy' ? t('Copiar') : t('Revisar alterações')}</button>
      </div>
    </form>
  </Dialog>
}
