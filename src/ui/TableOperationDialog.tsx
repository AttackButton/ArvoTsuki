import { getLanguage, t } from '../i18n'
import { useState, type ReactNode } from 'react'
import type { EditorView } from '@tiptap/pm/view'
import { TABLE_LIMITS, validTableSize } from '../shared/table'
import { minimumColumnWidth } from '../editor/table-display-widths'
import { insertAxis, type TableAxis, type TableWhere } from '../editor/table-structure'
import { pickAxis, sequence, tableArea, tablePick, type TableRequest } from '../editor/table-ranges'
import {
  copiedGrid, copyRows, hasHeader, insertGridCopy, insertionReference, markTableCells, projectTableArea, replaceTableCells,
  sizeAxes, sortGrid, type GridLayout, type SortKey, type TableArea,
} from '../editor/table-batch'
import { convertToRegularGrid, mergedCellCount, regularGrid, splitTable, subdivideTable } from '../editor/table-split'
import { Dialog } from './Controls'
import { CellAppearanceDialog } from './CellAppearanceDialog'

type Props = { view: EditorView; request: TableRequest; close(): void }
type FieldProps = Props & { area: TableArea }

function Form({ title, label, disabled, children, close, run, focusCancel }: {
  title: string; label: string; disabled?: boolean; children: ReactNode; close(): void; run(): void | boolean
  focusCancel?: boolean
}) {
  const [error, setError] = useState(false)
  return <Dialog title={title} close={close}>
    <form className="table-operation" onSubmit={event => {
      event.preventDefault()
      if (disabled) return
      if (run() === false) setError(true)
      else close()
    }}>
      {children}
      {error && <p className="table-input-error" role="alert">{t('Verifique as células mescladas e os limites da tabela. A operação não foi aplicada.')}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" data-initial-focus={focusCancel} onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={disabled}>{label}</button>
      </div>
    </form>
  </Dialog>
}

function Insert({ view, close, request, area }: FieldProps) {
  const [quantity, setQuantity] = useState('1')
  const [where, setWhere] = useState<TableWhere>('after')
  const [keep, setKeep] = useState(true)
  const axis = request.axis!
  const row = axis === 'row'
  const item = row ? t('linha') : t('coluna')
  const items = row ? t('linhas') : t('colunas')
  const { map } = area
  const limit = Math.min(row ? TABLE_LIMITS.rows : TABLE_LIMITS.columns,
    Math.floor(TABLE_LIMITS.cells / (row ? map.width : map.height))) - (row ? map.height : map.width)
  const count = Number(quantity)
  const valid = Number.isInteger(count) && count >= 1 && count <= limit
  return <Form title={t('Inserir {0}', items)} close={close} disabled={!valid}
    label={valid ? t('Inserir {0} {1}', count, count === 1 ? item : items) : t('Inserir')}
    run={() => insertAxis(view, axis, where, count, keep, insertionReference(map, request.reference, axis, where))}>
    <label>{t('Quantidade de {0}', items)}<input type="number" min="1" max={limit} step="1" required value={quantity}
        onChange={event => setQuantity(event.target.value)} aria-invalid={!valid} />
    </label>
    {!valid && <p role="alert" className="table-input-error">{t('Escolha um número inteiro entre 1 e {0}.', limit)}</p>}
    <label>{t('Posição')}<select value={where} onChange={event => setWhere(event.target.value as TableWhere)}>
        <option value="before">{row ? t('Acima da linha atual') : t('À esquerda da coluna atual')}</option>
        <option value="after">{row ? t('Abaixo da linha atual') : t('À direita da coluna atual')}</option>
        <option value="end">{t('Ao final da tabela')}</option>
      </select>
    </label>
    <label className="pref-check"><input type="checkbox" checked={keep} onChange={event => setKeep(event.target.checked)} />
      {row ? t('Manter altura da linha de referência') : t('Manter largura da coluna de referência')}</label>
    {where === 'end' && keep && <p>{t('Será usada a medida da última {0}.', item)}</p>}
  </Form>
}

function Axis({ axis, set }: { axis: TableAxis; set(value: TableAxis): void }) {
  return <label>{t('Aplicar em')}<select value={axis} onChange={event => set(event.target.value as TableAxis)}>
    <option value="row">{t('Linhas')}</option><option value="column">{t('Colunas')}</option>
  </select></label>
}

function SelectRanges({ view, request, area, close }: FieldProps) {
  const [axis, setAxis] = useState<TableAxis>('row')
  const [pattern, setPattern] = useState('all')
  const [include, setInclude] = useState(false)
  const [interval, setInterval] = useState('3')
  const [start, setStart] = useState('1')
  const [custom, setCustom] = useState('')
  const len = axis === 'row' ? area.map.height : area.map.width
  const header = axis === 'row' && hasHeader(area.table) && pattern !== 'all'
  const skip = Number(header && !include)
  const every = pattern === 'every' ? Number(interval) : 2
  const first = pattern === 'every' ? Number(start) : pattern === 'even' ? 2 : 1
  const ids = new Set<number>()
  let valid = true
  if (pattern === 'custom') {
    for (const part of custom.split(',')) {
      const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part.trim())
      const a = Number(match?.[1]), b = Number(match?.[2] ?? a)
      if (!match || a < 1 || b < a || b > len - skip) { valid = false; break }
      for (let i = a; i <= b; i++) ids.add(skip + i - 1)
    }
  } else if (Number.isInteger(every) && every >= 1 && Number.isInteger(first) && first >= 1) {
    for (let i = skip + first - 1; i < len; i += pattern === 'all' ? 1 : every) ids.add(i)
  }
  const label = axis === 'row' ? t('linha') : t('coluna')
  return <Form title={t('Selecionar linhas ou colunas')} close={close} label={t('Selecionar')} disabled={!valid || !ids.size}
    run={() => pickAxis(view, request.reference, axis, [...ids])}>
    <Axis axis={axis} set={setAxis} />
    <label>{t('Padrão')}<select value={pattern} onChange={event => setPattern(event.target.value)}>
      <option value="all">{t('Todas')}</option>
      <option value="odd">{t('Intercaladas a partir da primeira (1ª, 3ª, 5ª…)')}</option>
      <option value="even">{t('Intercaladas a partir da segunda (2ª, 4ª, 6ª…)')}</option>
      <option value="every">{t('A cada N')}</option>
      <option value="custom">{t('Por intervalo')}</option>
    </select></label>
    {pattern === 'custom' && <label>{t('Intervalos')}<input value={custom} placeholder="1, 4–6, 9" onChange={event => setCustom(event.target.value)} /></label>}
    {pattern === 'every' && <div className="table-dimensions">
      <label>{t('A cada')}<input type="number" min="1" value={interval} onChange={event => setInterval(event.target.value)} /></label>
      <label>{t('A partir de')}<input type="number" min="1" value={start} onChange={event => setStart(event.target.value)} /></label>
    </div>}
    {header && <label className="pref-check"><input type="checkbox" checked={include} onChange={event => setInclude(event.target.checked)} />{t('Incluir cabeçalho na contagem')}</label>}
    <p role="status">{valid && ids.size ? ids.size + ' ' + (ids.size === 1 ? label : axis === 'row' ? t('linhas') : t('colunas')) + ' · ' +
      [...ids].sort((a, b) => a - b).slice(0, 14).map(i => i + 1 - skip).join(', ') + (ids.size > 14 ? '…' : '') :
      t('Selecione índices de 1 a {0}.', (len - skip))}</p>
    <p>{t('Use Ctrl+clique nas células para incluir ou retirar uma {0} da seleção.', label)}</p>
  </Form>
}

function Dimensions({ rows, cols, setRows, setCols }: {
  rows: string; cols: string; setRows(v: string): void; setCols(v: string): void
}) {
  return <div className="table-dimensions">
    <label>{t('Linhas')}<input type="number" min="1" max={TABLE_LIMITS.rows} value={rows} onChange={event => setRows(event.target.value)} /></label>
    <label>{t('Colunas')}<input type="number" min="1" max={TABLE_LIMITS.columns} value={cols} onChange={event => setCols(event.target.value)} /></label>
  </div>
}

function GridPreview({ table, label }: { table: TableArea['table']; label: string }) {
  return <div className="table-copy-preview"><table aria-label={label}><tbody>
    {table.content.content.slice(0, 5).map((row, i) => <tr key={i}>
      {row.content.content.slice(0, 6).map((cell, j) => <td key={j} colSpan={cell.attrs.colspan} rowSpan={cell.attrs.rowspan}>
        {cell.textContent.slice(0, 26) || (cell.firstChild?.content.size ? '…' : ' ')}</td>)}
    </tr>)}
  </tbody></table></div>
}

function CopyGrid({ area, view, close }: FieldProps) {
  const [layout, setLayout] = useState<GridLayout>('compact')
  const [keep, setKeep] = useState(true)
  const [repeat, setRepeat] = useState(false)
  const [customRows, setRows] = useState<string>()
  const [customCols, setCols] = useState<string>()
  const projection = projectTableArea(area, layout)
  const header = layout === 'compact' && projection.rows[0] > 0 && hasHeader(area.table)
  const height = copyRows(projection, header && repeat).length
  const width = projection.columns.length
  const rows = customRows ?? String(height)
  const cols = customCols ?? String(width)
  const valid = !!projection.cells.size && validTableSize(+rows, +cols) && +rows >= height && +cols >= width
  const preview = valid && copiedGrid(projection, keep, header && repeat, +rows, +cols)
  return <Form title={t('Criar tabela a partir da seleção')} label={t('Criar tabela')} close={close} disabled={!preview} run={() => {
    if (!preview) return false
    insertGridCopy(view, area, preview)
  }}>
    <label>{t('Tamanho da grade')}<select value={layout} onChange={event => {
        setLayout(event.target.value as GridLayout)
        setRows(undefined)
        setCols(undefined)
        setRepeat(false)
      }}>
        <option value="compact">{t('Adaptar às células copiadas')}</option>
        <option value="packed">{t('Compactar à esquerda')}</option>
        <option value="full">{t('Manter todas as linhas e colunas')}</option>
      </select>
    </label>
    <p>{layout === 'full' ? t('Cada célula copiada fica na posição original. As demais ficam vazias.') :
      layout === 'packed' ? t('As células selecionadas vão para a esquerda. Linhas mais curtas são completadas à direita.') :
      t('Só entram as linhas e colunas da seleção. As lacunas ficam vazias.')}</p>
    {layout !== 'full' && <Dimensions {...{ rows, cols, setRows, setCols }} />}
    <label className="pref-check"><input type="checkbox" checked={keep} onChange={event => setKeep(event.target.checked)} />{t('Preservar larguras e alturas')}</label>
    {header && <label className="pref-check"><input type="checkbox" checked={repeat} onChange={event => {
      setRepeat(event.target.checked)
      if (customRows !== undefined) setRows(String(Math.max(0, Number(rows) + (event.target.checked ? 1 : -1))))
    }} />{t('Repetir cabeçalho')}</label>}
    {preview && <GridPreview table={preview} label={t('Prévia da seleção')} />}
    <p role="status" className={preview ? '' : 'table-input-error'}>{preview
      ? t('A cópia de {0} × {1} será inserida abaixo da tabela original.', rows, cols)
      : t('Use pelo menos {0} linhas e {1} colunas, com até {2} células.', height, width, TABLE_LIMITS.cells.toLocaleString(getLanguage()))}</p>
  </Form>
}

function Resize({ area, close, view }: FieldProps) {
  const [axis, setAxis] = useState<TableAxis>(tablePick.getState(view.state)?.axis === 'column' ? 'column' : 'row')
  const [auto, setAuto] = useState(false)
  const [px, setPx] = useState('')
  const row = axis === 'row'
  const min = row ? 20 : minimumColumnWidth
  return <Form title={t('Redimensionar')} label={t('Aplicar')} close={close}
    disabled={!area.axes[axis].length || !auto && (!Number.isInteger(+px) || +px < min || +px > TABLE_LIMITS.maxSize)}
    run={() => sizeAxes(view, area, axis, auto ? null : +px)}>
    <Axis axis={axis} set={setAxis} />
    <p>{area.axes[axis].length} {row ? t('linha(s)') : t('coluna(s)')} {t('na seleção.')}</p>
    <label>{row ? t('Altura mínima') : t('Largura')} {t('em px')}<input type="number" min={min} max={TABLE_LIMITS.maxSize} disabled={auto}
      value={px} onChange={event => setPx(event.target.value)} /></label>
    <label className="pref-check"><input type="checkbox" checked={auto} onChange={event => setAuto(event.target.checked)} />{t('Ajustar ao conteúdo')}</label>
  </Form>
}

function Edit({ area, view, close }: FieldProps) {
  const [mode, setMode] = useState('fill')
  const [value, setValue] = useState('')
  const [remove, setRemove] = useState(false)
  const format = mode !== 'fill' && mode !== 'clear'
  return <Form title={t('Editar células')} label={t('Aplicar')} close={close} disabled={mode === 'fill' && !value}
    run={() => format ? markTableCells(view, area, mode, remove) : replaceTableCells(view, area, mode === 'fill' ? value : '')}>
    <p>{area.cells.size} {area.cells.size === 1 ? t('célula selecionada') : t('células selecionadas')}</p>
    <label>{t('Ação')}<select value={mode} onChange={event => setMode(event.target.value)}>
      <option value="fill">{t('Preencher com o mesmo texto')}</option>
      <option value="clear">{t('Limpar conteúdo')}</option>
      <option value="bold">{t('Negrito')}</option>
      <option value="italic">{t('Itálico')}</option>
      <option value="underline">{t('Sublinhado')}</option>
      <option value="strike">{t('Tachado')}</option>
    </select></label>
    {mode === 'fill' && <label>{t('Substituir conteúdo por')}<input value={value} onChange={event => setValue(event.target.value)} /></label>}
    {format && <label className="pref-check"><input type="checkbox" checked={remove} onChange={event => setRemove(event.target.checked)} />{t('Remover formatação escolhida')}</label>}
  </Form>
}

function Sort({ area, view, request, close }: FieldProps) {
  const [header, setHeader] = useState(hasHeader(area.table))
  const [keys, setKeys] = useState<SortKey[]>([{ column: request.reference.column, kind: 'text', descending: false }])
  const columns = sequence(area.map.width)
  function update(i: number, patch: Partial<SortKey>) {
    setKeys(keys.map((value, j) => i === j ? { ...value, ...patch } : value))
  }
  return <Form title={t('Ordenar tabela')} label={t('Ordenar')} close={close} run={() => sortGrid(view, area, keys, header)}>
    {keys.map((key, i) => <div key={i} className="table-criteria">
      <label>{t('Coluna')}<select value={key.column} onChange={event => update(i, { column: Number(event.target.value) })}>
        {columns.map(c => <option key={c} value={c}>{c+1} · {area.table.nodeAt(area.map.map[c])!.textContent.slice(0,24)}</option>)}
      </select></label>
      <label>{t('Tipo')}<select value={key.kind} onChange={event => update(i, { kind: event.target.value as SortKey['kind'] })}>
        <option value="text">{t('Texto')}</option><option value="number">{t('Número')}</option><option value="date">{t('Data')}</option>
      </select></label>
      <label>{t('Ordem')}<select value={Number(key.descending)} onChange={event => update(i, { descending: event.target.value === '1' })}>
        <option value="0">{t('Crescente')}</option><option value="1">{t('Decrescente')}</option>
      </select></label>
      {keys.length > 1 && <button type="button" aria-label={t('Remover critério')} onClick={() => setKeys(keys.filter((_, j) => j !== i))}>×</button>}
    </div>)}
    {keys.length < columns.length && <button type="button" onClick={() => setKeys([...keys,
      { column: columns.find(c => !keys.some(k => k.column === c))!, kind: 'text', descending: false }])}>{t('+ Adicionar critério')}</button>}
    <label className="pref-check"><input type="checkbox" checked={header} onChange={event => setHeader(event.target.checked)} />{t('Manter primeira linha no topo')}</label>
  </Form>
}

function Regular({ view, close, area, request }: FieldProps) {
  const [source] = useState(area.table)
  const [preview] = useState(() => regularGrid(source))
  const merged = mergedCellCount(source)
  const { height, width } = area.map
  return <Form title={t('Converter em grade regular')} label={t('Converter')} close={close} focusCancel
    disabled={!merged || !preview || source !== area.table}
    run={() => convertToRegularGrid(view, request.reference, source)}>
    <p role="status">{height} × {width} · {merged === 1 ? t('1 célula mesclada') : t('{0} células mescladas', merged)}</p>
    <p>{t('O conteúdo de cada mescla ficará na célula superior esquerda. As outras posições ficarão vazias. As tabelas dentro das células serão mantidas.')}</p>
    {preview && <GridPreview table={preview} label={t('Prévia da grade regular')} />}
    {(height > 5 || width > 6) && <p>{t('A prévia mostra o início da tabela. A conversão vale para toda a grade.')}</p>}
    {source !== area.table && <p role="alert" className="table-input-error">{t('A tabela mudou. Reabra a prévia.')}</p>}
  </Form>
}

function Divide({ view, close, area, request }: FieldProps) {
  const [rows, setRows] = useState('2')
  const [cols, setCols] = useState('2')
  const [whole, setWhole] = useState(false)
  const [repeat, setRepeat] = useState(hasHeader(area.table))
  if (request.tool === 'split') return <Form title={t('Dividir tabela aqui')} label={t('Dividir')} close={close}
    run={() => splitTable(view, request.reference, repeat)}>
    <p>{t('Iniciar outra tabela a partir da linha')} {request.reference.row + 1}.</p>
    {hasHeader(area.table) && <label className="pref-check"><input type="checkbox" checked={repeat}
      onChange={event => setRepeat(event.target.checked)} />{t('Repetir cabeçalho')}</label>}
  </Form>
  const height = area.map.height + (+rows - 1) * (whole ? area.map.height : area.rows.length)
  const width = area.map.width + (+cols - 1) * (whole ? area.map.width : area.columns.length)
  return <Form title={t('Subdividir')} label={t('Subdividir')} close={close}
    disabled={!validTableSize(+rows, +cols) || +rows * +cols === 1 || !validTableSize(height, width)}
    run={() => subdivideTable(view, request.reference, +rows, +cols, whole)}>
    <p>{t('Escolha as partes por célula. As novas linhas e colunas atravessam a tabela inteira. O conteúdo fica no canto superior esquerdo e as demais posições ficam vazias.')}</p>
    {mergedCellCount(area.table) > 0 && <p><strong>{t('A subdivisão também desfaz todas as mesclas desta tabela.')}</strong></p>}
    <Dimensions {...{ rows, cols, setRows, setCols }} />
    <label className="pref-check"><input type="checkbox" checked={whole} onChange={event => setWhole(event.target.checked)} />{t('Aplicar à tabela inteira')}</label>
    <p role="status">{t('Grade resultante de {0} linhas × {1} colunas', height, width)}</p>
  </Form>
}

export function TableOperationDialog(props: Props) {
  const area = tableArea(props.view.state, props.request.reference)
  const Component = { insert: Insert, select: SelectRanges, copy: CopyGrid, edit: Edit, size: Resize, sort: Sort, split: Divide, divide: Divide,
    regular: Regular, appearance: CellAppearanceDialog, delete: null }[props.request.tool]
  return Component && <Component {...props} area={area} />
}
