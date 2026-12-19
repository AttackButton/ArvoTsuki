import { t } from '../i18n'
import { useMemo, useState } from 'react'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import {
  applyOutlineTable, defaultOutlineTableOptions, previewOutlineTable, type OutlineTableOptions, type OutlineTableSource,
} from '../editor/outline-table'
import { decodeListFormat } from '../shared/list-format'
import { Dialog } from './Controls'
import { notePreviewSample } from './PasteOptions'
import './outline-table-dialog.css'

const markerHint = t('As caixas de tarefas são mantidas mesmo sem marcadores.')

function count(n: number, noun: 'linha' | 'coluna' | 'bloco' | 'título') {
  const labels = {
    linha: [t('linha'), t('linhas')], coluna: [t('coluna'), t('colunas')],
    bloco: [t('bloco'), t('blocos')], título: [t('título'), t('títulos')],
  }
  return n + ' ' + labels[noun][n === 1 ? 0 : 1]
}

function Preview({ table, defaults, byLevel }: { table: PMNode; defaults: string; byLevel: boolean }) {
  // Bound the sample independently from the number of cells being converted.
  const rows = table.childCount
  const columns = table.firstChild!.childCount
  const height = Math.min(rows, 20)
  const width = Math.min(columns, 10)
  const format = decodeListFormat(defaults) ?? undefined
  return <>
    <div className="outline-table-summary">
      <strong>{t('Prévia')}</strong>
      <span role="status">{count(rows, 'linha')} × {count(columns, 'coluna')}</span>
    </div>
    <div className="paste-preview outline-table-preview" tabIndex={0}>
      <table aria-label={t('Prévia da tabela')} style={{ minWidth: width * 136 }}>
        <tbody>{table.content.content.slice(0, height).map((row, i) =>
          <tr key={i}>{row.content.content.slice(0, width).map((cell, j) => {
            const Cell = cell.type.spec.tableRole === 'header_cell' ? 'th' : 'td'
            const { sample, truncated } = notePreviewSample(cell.slice(0), 800, 16, format, byLevel)
            return <Cell key={j}>{sample}{truncated && '…'}</Cell>
          })}</tr>
        )}</tbody>
      </table>
    </div>
    {(height < rows || width < columns) && <p>{t('A prévia mostra o início da tabela ({0} × {1}).', height, width)}</p>}
  </>
}

export function OutlineTableDialog({ editor, source, close }: {
  editor: Editor; source: OutlineTableSource; close: () => void
}) {
  const [options, setOptions] = useState<OutlineTableOptions>(() => ({
    ...defaultOutlineTableOptions, header: !source.flat,
  }))
  const [failed, setFailed] = useState(false)
  const hasTitles = !source.flat || options.header
  const hasItems = !hasTitles || source.blocks.some(block => block.body.length > 0)
  const preview = useMemo(() => previewOutlineTable(source, options), [source, options])
  const problem = preview.error ?? (failed && t('Não foi possível aplicar a conversão. Abra a prévia novamente.'))
  function change(patch: Partial<OutlineTableOptions>) {
    setOptions(current => ({ ...current, ...patch }))
    setFailed(false)
  }
  function apply(copy: boolean) {
    if (!preview.table) return
    if (applyOutlineTable(editor, source, options, copy)) close()
    else setFailed(true)
  }
  return <Dialog title={t('Converter em tabela')} close={close} keepMarkerSelection>
    <form className="outline-table-dialog" onSubmit={event => { event.preventDefault(); apply(false) }}>
      <div className="outline-table-fields">
        <label>{t('Organização')}<select value={options.orientation}
            onChange={e => change({ orientation: e.target.value as OutlineTableOptions['orientation'] })}>
            <option value="columns">{source.flat ? t('Uma coluna') : t('Uma coluna por bloco')}</option>
            <option value="rows">{source.flat ? t('Uma linha') : t('Uma linha por bloco')}</option>
          </select>
        </label>
        {!source.flat && <label>{t('Conteúdo de cada bloco')}<select value={options.distribution}
            onChange={e => change({ distribution: e.target.value as OutlineTableOptions['distribution'] })}>
            <option value="group">{t('Uma célula para todos os itens')}</option>
            <option value="items">{t('Uma célula por item principal')}</option>
          </select>
        </label>}
      </div>
      <p>{source.currentBranch
        ? t('A linha atual será o título. Com os subitens, o bloco tem {0}.', count(source.lineCount, 'linha'))
        : source.pickedBranches
        ? t('{0} na ordem da nota. Com os subitens, são {1}.', count(source.blockCount, 'título'), count(source.lineCount, 'linha'))
        : source.lineCount === 1 ? t('A linha selecionada ocupa uma célula.') : source.flat
        ? t('{0} no mesmo nível. Cada linha ocupa uma célula.', count(source.lineCount, 'linha'))
        : t('{0} em {1}. {2}', count(source.blockCount, 'bloco'), count(source.lineCount, 'linha'), (options.distribution === 'group'
            ? t('O título fica em uma célula e o restante na seguinte.')
            : t('Cada item leva seus subitens para a mesma célula.')))}</p>
      <div className="outline-table-checks">
        <label className="pref-check"><input type="checkbox" checked={options.header}
          onChange={e => change({ header: e.target.checked })} />
          {source.flat ? t('Usar a primeira linha como cabeçalho') : t('Usar a primeira linha de cada bloco como cabeçalho')}
        </label>
        {hasTitles && <label className="pref-check" title={markerHint}>
          <input type="checkbox" checked={options.titleMarkers} onChange={e => change({ titleMarkers: e.target.checked })} />
          {t('Preservar marcadores dos títulos')}</label>}
        {hasItems && <label className="pref-check" title={markerHint}>
          <input type="checkbox" checked={options.markers} onChange={e => change({ markers: e.target.checked })} />
          {hasTitles ? t('Preservar marcadores dos itens') : t('Preservar marcadores')}
        </label>}
        {!source.flat && <label className="pref-check"><input type="checkbox" checked={options.hierarchy}
          onChange={e => change({ hierarchy: e.target.checked })} />{t('Preservar hierarquia interna')}</label>}
      </div>
      {preview.table && <Preview table={preview.table} defaults={source.defaults} byLevel={source.byLevel} />}
      {problem && <p className="table-input-error" role="alert">{problem}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="button" disabled={!preview.table} onClick={() => apply(true)}
          title={t('Inserir a tabela abaixo e manter as linhas originais')}>{t('Criar cópia')}</button>
        <button type="submit" className="primary" disabled={!preview.table}
          title={source.currentBranch ? t('Substituir a linha atual e seus subitens pela tabela')
            : source.pickedBranches ? t('Substituir os títulos escolhidos e seus subitens pela tabela')
            : t('Substituir as linhas selecionadas pela tabela')}>{t('Converter')}</button>
      </div>
    </form>
  </Dialog>
}
