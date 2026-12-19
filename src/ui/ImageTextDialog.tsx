import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Columns2, Copy, FilePlus2, RefreshCw, Rows2, Save, ScanText, Table2, TextCursorInput } from 'lucide-react'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { t } from '../i18n'
import type { DesktopAPI } from '../shared/api'
import type { OcrListMode, OcrRegion, OcrResult, OcrReviewPreferences, OcrTableHighlight } from '../shared/ocr'
import { hasOcrList } from '../shared/ocr-list'
import type { MediaOccurrence } from '../editor/media-actions'
import { extractedBlocks, imageBulletModel, imageColumnFill, imagePlainText, imageTableNode, imageTablePlainText,
  insertBlocks, insertImageTable, insertImageText } from '../editor/image-text'
import { titleLevels } from '../editor/image-text-headings'
import { compactImageTable, editImageTable, imageTextCellLevels } from '../editor/image-text-table'
import { changedCells, changeWrapping, correctionMatch, loadRevision, reviewScan, type OcrEdits } from '../editor/image-text-review'
import type { OcrReviewState, OcrRevision, ReviewCommand } from '../shared/ocr-review'
import { ImageReviewTools } from './ImageReviewTools'
import { ImageWordReview, type WordInspection } from './ImageWordReview'
import { needsReview } from '../editor/image-text-checks'
import { copyTableNode } from '../editor/copy-table'
import { writeEditorClipboard } from '../editor/write-editor-clipboard'
import { editorBindings, keyboardAction } from '../editor/shortcut-map'
import { notifyOcrRescan } from '../editor/ocr-events'
import { displayImage } from '../editor/schema'
import { Dialog } from './Controls'
import { ImageTextField } from './ImageTextField'
import { materializeCrops } from './image-ocr-crops'
import { mixedSegments } from '../editor/image-text-figures'
import { assertImageEditable } from '../editor/image-edit'
import { delimitedTex } from '../shared/markdown-math'
import './image-text-dialog.css'

const message = (err: unknown) => err instanceof Error ? err.message.replace(/^.*?Error: /, '') : String(err)

export function ImageTextDialog({ view, item, api, enabled, options, prefer, createNote, close }: {
  view: EditorView
  item: MediaOccurrence
  api: Pick<DesktopAPI, 'extractImageText' | 'cancelImageExtraction' | 'copyDraft' | 'imageOcrReview' | 'readAnimation' | 'importImage'>
  enabled: boolean
  options: OcrReviewPreferences
  prefer(patch: Partial<OcrReviewPreferences>): void
  createNote(blocks: PMNode[]): Promise<void>
  close(): void
}) {
  const { src, alt } = item.node.attrs
  const [request, setRequest] = useState<'read' | OcrRegion[] | null>(enabled ? 'read' : null)
  const [library, setLibrary] = useState<OcrReviewState>()
  const [source, setSource] = useState<OcrResult>()
  const [areaPending, setAreaPending] = useState(false)
  const [changedTex, setChangedTex] = useState(false)
  const [regions, setRegions] = useState<OcrRegion[]>([])
  const [restored, setRestored] = useState<number[]>([])
  const [original, setOriginal] = useState<ReturnType<typeof reviewScan>>()
  const [edits, setEdits] = useState<OcrEdits>({})
  const [version, setVersion] = useState<number>()
  const [saving, setSaving] = useState(false)
  const [selection, setSelection] = useState(0)
  const [highlightChecks, setHighlightChecks] = useState(false)
  const [inspect, setInspect] = useState<WordInspection>()
  const photo = useRef<HTMLImageElement>(null)
  const [confirm, setConfirm] = useState<{ run(): void; label: string; warning: string }>()
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [copied, setCopied] = useState(false)
  const [creating, setCreating] = useState(false)
  const busy = creating || saving
  const {
    ocrReadingOrder, ocrCompactTable: compact, ocrBlankLine: blankLine, ocrBulletPerParagraph: addBullets,
    ocrListMode: lists, highlightOcrTitles: emphasize, highlightOcrParagraphs: shade, ocrTableHighlight: tableHighlight,
  } = options
  // A scan may lack the preferred layout. Keep it for the next compatible image.
  const mixed = regions.some(a => a.kind === 'preserve')
  const order = original?.[ocrReadingOrder] && !(mixed && ocrReadingOrder === 'table') ? ocrReadingOrder : 'columns'
  const bullets = addBullets ? imageBulletModel(view, item) : undefined
  const fullGrid = order === 'table' ? edits.table ?? original?.table : undefined
  const grid = compact && fullGrid ? compactImageTable(fullGrid) : fullGrid
  const tableOptions = { highlight: tableHighlight, lists, bullets, blankLine }
  const draft = order === 'table' ? undefined : original?.[order]
  const sampleGrid = useMemo(() => {
    if (order !== 'table' || !highlightChecks || !original?.table) return
    return compact ? compactImageTable(original.table) : original.table
  }, [order, compact, original, highlightChecks])
  const hasChecks = (draft ?? original?.columns)?.words.some(needsReview)
  const text = order === 'table' ? '' : edits[order] ?? draft?.text ?? ''
  const levels = titleLevels(draft?.titles ?? [], text)
  const hasTitles = grid ? grid.rows.some(row => row.some(cell => imageTextCellLevels(cell)?.size)) : levels.size > 0
  const hasLists = grid ? grid.rows.some(row => row.some(cell => hasOcrList(cell.text))) : hasOcrList(text)
  const hasText = grid ? grid.rows.some(row => row.some(cell => cell.text.trim())) : !!text.trim()
  const hasEdits = changedTex || !!changedCells(original?.table, edits.table)?.length ||
    (edits.columns !== undefined && edits.columns !== original?.columns.text) ||
    (edits.rows !== undefined && edits.rows !== original?.rows?.text)

  function showRevision(revision: OcrRevision, id?: number) {
    setInspect(undefined)
    const result = loadRevision({ ...revision, preserveLines: revision.preserveLines ?? options.ocrPreserveLines })
    setOriginal(result.original)
    setSource(revision.source)
    setRestored(revision.restored)
    setAreaPending(false)
    setChangedTex(false)
    setRegions(revision.regions)
    setEdits(result.edits)
    setVersion(id)
    setSelection(i => i + 1)
  }

  useEffect(() => {
    if (!request) return
    let active = true
    let pending = false
    function failed(reason: string) {
      setError(original ? reason + ' ' + t('A leitura anterior foi mantida.') : reason)
    }
    async function read(areas: 'read' | OcrRegion[]) {
      const initial = areas === 'read'
      const info = await api.imageOcrReview(src)
      if (!active) return
      if (!initial && library && info.hash !== library.hash) throw Error(t('Anexo de imagem inválido.'))
      setLibrary(info)
      if (initial && info.current) {
        showRevision(info.current, info.versions[0].id)
        return
      }
      pending = true
      const value = await api.extractImageText(src, !initial, initial ? undefined : areas)
      if (!active) return
      if (!value.text.trim() && (initial || !areas.some(a => a.kind === 'preserve'))) {
        failed(t('Nenhum texto legível encontrado na imagem.'))
        return
      }
      showRevision({ source: value, regions: initial ? [] : areas, restored: [] })
      if (!initial) {
        setStatus(t('A imagem foi lida novamente.'))
        if (enabled && !areas.length) notifyOcrRescan()
      }
    }
    void read(request).catch(err => {
      if (active) failed(message(err))
    }).finally(() => {
      pending = false
      if (active) setRequest(null)
    })
    return () => {
      active = false
      if (pending) void api.cancelImageExtraction().catch(() => {})
    }
  }, [api, src, request, enabled])

  function resetFeedback() {
    setCopied(false)
    setError('')
    setStatus('')
    setConfirm(undefined)
  }
  function guard(run: () => void, label: string, rescan = false) {
    resetFeedback()
    if (hasEdits && !version) setConfirm({ run, label, warning: rescan
      ? t('Escanear novamente substituirá as edições desta janela.')
      : t('Esta ação substituirá as edições que ainda não foram salvas.') })
    else run()
  }
  function requestScan(areas: OcrRegion[]) {
    setInspect(undefined)
    guard(() => setRequest(areas), t('Escanear novamente'), true)
  }
  async function command(action: ReviewCommand): Promise<boolean> {
    if (!library || saving) return false
    resetFeedback()
    if (action.type === 'open' && hasEdits && !version) {
      setConfirm({ label: t('Abrir'), warning: t('Esta ação substituirá as edições que ainda não foram salvas.'),
        run: () => void execute(action) })
      return false
    }
    return execute(action)
  }
  async function execute(action: ReviewCommand) {
    if (!library) return false
    setSaving(true)
    try {
      const next = await api.imageOcrReview(src, { ...action, hash: library.hash })
      setLibrary(next)
      if (action.type === 'open' && next.current) showRevision(next.current, action.id)
      if (action.type === 'save') {
        setVersion(next.versions[0].id)
        setStatus(t('Revisão salva nesta biblioteca.'))
      }
      if (action.type === 'delete' && version === action.id) setVersion(undefined)
      if (action.type === 'template' && action.regions) setStatus(t('Modelo salvo.'))
      return true
    } catch (err) {
      setError(message(err))
      return false
    } finally { setSaving(false) }
  }
  function saveReview() {
    if (!source) return
    void command({ type: 'save', revision: {
      source, regions, restored, preserveLines: original?.preserveLines,
      columns: edits.columns, rows: edits.rows, cells: changedCells(original?.table, edits.table),
    } })
  }
  function restoreNoise(indices: number[]) {
    if (!source) return
    guard(() => {
      setOriginal(reviewScan(source, indices, original?.preserveLines))
      setEdits({})
      setVersion(undefined)
      setRestored(indices)
    }, t('Aplicar'))
  }
  function changeOptions(patch: Partial<OcrReviewPreferences>) {
    setInspect(undefined)
    resetFeedback()
    if (patch.ocrPreserveLines !== undefined && source && original) {
      const next = changeWrapping(source, restored, original, edits, patch.ocrPreserveLines)
      setOriginal(next.original)
      setEdits(next.edits)
      setVersion(undefined)
    }
    prefer(patch)
  }
  function editCell(r: number, i: number, value: string) {
    if (!fullGrid || !original?.table) return
    setInspect(undefined)
    resetFeedback()
    setVersion(undefined)
    setEdits({ ...edits, table: editImageTable(original.table, fullGrid, r, i, value, compact) })
  }
  const suggestions = useMemo(() => {
    const result = new Map<string, { row: number; index: number; value: string; at: number }>()
    if (!library?.corrections.length) return result
    function check(value: string, row = 0, index = 0) {
      if (!value) return
      for (const { from } of library!.corrections) {
        if (result.has(from)) continue
        const at = correctionMatch(value, from)
        if (at >= 0) result.set(from, { row, index, value, at })
      }
    }
    if (grid) grid.rows.forEach((row, r) => row.forEach((cell, i) => check(cell.text, r, i)))
    else check(text)
    return result
  }, [library, grid, text])
  function replace(from: string, to: string) {
    const match = suggestions.get(from)
    if (!match) return
    const { row, index, value, at } = match
    const next = value.slice(0, at) + to + value.slice(at + from.length)
    editValue(next, row, index)
  }
  function editValue(next: string, row = 0, index = 0) {
    if (grid) editCell(row, index, next)
    else {
      setInspect(undefined)
      resetFeedback()
      setVersion(undefined)
      setEdits({ ...edits, [order]: next })
    }
  }
  function closeInspect() {
    if (!inspect) return
    const { anchor } = inspect
    const preview = anchor.closest<HTMLElement>('.image-text-preview')
    setInspect(undefined)
    requestAnimationFrame(() => (anchor.isConnected ? anchor : preview)?.focus({ preventScroll: true }))
  }
  async function correctOccurrence(to: string, remember: boolean) {
    if (!inspect) return
    const { word, value, row, index } = inspect
    if (value !== (grid ? grid.rows[row]?.[index]?.text : text)) return closeInspect()
    const from = value.slice(word.from, word.to)
    if (remember && !await command({ type: 'correction', from, to })) return
    closeInspect()
    editValue(value.slice(0, word.from) + to + value.slice(word.to), row, index)
  }
  function reviewedText() {
    return extractedBlocks(view.state.schema, text, emphasize ? levels : undefined, shade, { lists, bullets, blankLine })
  }
  // Figures and equations are blocks. Keep them in the chosen reading order
  // without altering the text field, the search index or the original file.
  function mixedBlocks(objects?: Map<OcrRegion, PMNode>) {
    const { schema } = view.state
    const segments = mixedSegments(text, draft, regions)
    return segments.flatMap(part => {
      if ('text' in part) {
        const local = new Map([...levels].map(([index, level]) => [index - part.line, level]))
        return extractedBlocks(schema, part.text, emphasize ? local : undefined, shade, { lists, bullets, blankLine })
      }
      if (objects) return [objects.get(part)!]
      return part.tex ? [schema.nodes.blockMath.create({ tex: part.tex })] : []
    })
  }
  async function prepareMixed() {
    if (!library || (await api.imageOcrReview(src)).hash !== library.hash) throw Error(t('Anexo de imagem inválido.'))
    return mixedBlocks(await materializeCrops(api, src, library.hash, view.state.schema, regions))
  }
  async function insert() {
    if (mixed) {
      resetFeedback()
      setCreating(true)
      try {
        assertImageEditable(view, item)
        const blocks = await prepareMixed()
        assertImageEditable(view, item)
        if (!insertBlocks(view, item.pos, blocks))
          throw Error(t('Não foi possível inserir o texto nesta posição. Copie o texto antes de fechar.'))
        close()
      } catch (err) { setCreating(false); setError(message(err)) }
      return
    }
    const inserted = grid ? insertImageTable(view, item, grid, emphasize, shade, tableOptions)
      : insertImageText(view, item, text, emphasize ? levels : undefined, shade, lists, bullets, blankLine)
    if (inserted) close()
    else setError(t('Não foi possível inserir o texto nesta posição. Copie o texto antes de fechar.'))
  }
  async function copy() {
    resetFeedback()
    try {
      if (grid) {
        const table = imageTableNode(view.state.schema, grid, emphasize, shade, tableOptions)
        if (!copyTableNode(view, table, imageTablePlainText(grid, lists, bullets, blankLine)))
          return setError(t('Não foi possível copiar a tabela.'))
      } else {
        const plain = mixed ? mixedSegments(text, draft, regions).map(part =>
          'text' in part ? imagePlainText(part.text, lists, bullets, { blankLine }) :
            part.tex ? delimitedTex(part.tex, true) : '').filter(Boolean).join(blankLine ? '\n\n' : '\n') :
          imagePlainText(text, lists, bullets, { blankLine })
        const blocks = mixed ? mixedBlocks() : (bullets || lists === 'native') && reviewedText()
        if (blocks && blocks.some(block => block.type.name !== 'paragraph')) {
          const { dom } = view.serializeForClipboard(new Slice(Fragment.fromArray(blocks), 0, 0))
          if (!writeEditorClipboard(view.dom.ownerDocument, dom.innerHTML, plain))
            return setError(t('Não foi possível copiar o texto.'))
        } else await api.copyDraft(plain)
      }
      setCopied(true)
    } catch (err) {
      setError(message(err))
    }
  }
  async function create() {
    resetFeedback()
    setCreating(true)
    try {
      const { schema } = view.state
      await createNote(mixed ? await prepareMixed() : grid ? [imageTableNode(schema, grid, emphasize, shade, tableOptions)] : reviewedText())
      close()
    } catch (err) {
      setCreating(false)
      setError(message(err))
    }
  }

  const hint = highlightChecks && hasChecks && !hasEdits
    ? t('Clique em uma palavra sublinhada para conferir a leitura.')
    : hasEdits && (original?.rows || original?.table)
    ? t('Cada ordem de leitura mantém suas próprias edições nesta janela.')
    : grid ? t('Clique em uma célula para editar.') : t('Clique no texto para editar.')

  return <Dialog title={t('Extrair texto da imagem')} close={() => { if (!busy) close() }} keepMarkerSelection>
    <div className={'image-text-dialog' + (original || (library && error) ? ' has-result' : '')} inert={busy}
      onKeyDown={event => {
        if (!grid || request || confirm || areaPending || !hasText || event.defaultPrevented || event.target instanceof HTMLInputElement ||
            event.target instanceof HTMLTextAreaElement || !window.getSelection()?.isCollapsed ||
            keyboardAction(event.nativeEvent, editorBindings(view.state)) !== 'copy') return
        event.preventDefault()
        event.stopPropagation()
        void copy()
      }}>
      <div className="image-text-workspace">
        {library && (source || error) ? <div className="ocr-sidebar" inert={!!request || !!confirm}>
          <div hidden={!!inspect}>
            <ImageReviewTools api={api} pending={setAreaPending}
              updateTex={next => { setRegions(next); setChangedTex(true); setVersion(undefined); resetFeedback() }} key={selection} src={src} alt={alt} imageRef={photo} state={library} source={source} regions={regions}
              restored={restored} restore={restoreNoise} command={command} scan={requestScan}
              original={() => source && guard(() => showRevision({ source, restored: [], regions }), t('Ver leitura original'))}
              suggestions={new Set(suggestions.keys())} replace={replace} />
          </div>
          {inspect && <ImageWordReview key={[inspect.row, inspect.index, inspect.word.from].join('-')}
            image={photo} inspect={inspect} close={closeInspect} apply={correctOccurrence}
            saved={library.corrections.find(c => c.from === inspect.value.slice(inspect.word.from, inspect.word.to))?.to} />}
        </div> : <img src={displayImage(src)} alt={alt || t('Imagem selecionada')} />}
        {original && <div className="image-text-content" inert={areaPending}>
          <div className="image-text-tools">
            <strong>{t('Texto reconhecido')}</strong>
            {version ? <span className="image-cached">{t('Revisão {0}', version)}</span>
              : original.cached && !request && <span className="image-cached">{t('Leitura anterior')}</span>}
            {!request && !confirm && <>
              <button type="button" onClick={saveReview} disabled={areaPending || !!version || (!hasText && !mixed)}
                title={t('Guarda o texto e as áreas lidas nesta biblioteca, separadamente do cache.')}>
                <Save />{t('Salvar revisão')}</button>
              <button type="button" disabled={areaPending} onClick={() => requestScan(regions)}><RefreshCw />{t('Escanear novamente')}</button>
            </>}
          </div>
          {(original.rows || (!mixed && original.table)) && <div className="image-text-order" role="group" aria-label={t('Ordem de leitura')} inert={!!request || !!confirm}>
            <button type="button" aria-pressed={order === 'columns'} onClick={() => changeOptions({ ocrReadingOrder: 'columns' })}>
              <Columns2 />{t('Por colunas')}
            </button>
            {original.rows && <button type="button" aria-pressed={order === 'rows'} onClick={() => changeOptions({ ocrReadingOrder: 'rows' })}>
              <Rows2 />{t('Por linhas')}
            </button>}
            {!mixed && original.table && <button type="button" aria-pressed={order === 'table'} onClick={() => changeOptions({ ocrReadingOrder: 'table' })}>
              <Table2 />{t('Em tabela')}
            </button>}
          </div>}
          {mixed && <span className="image-cached">{t('Recortes · {0}   Fórmulas · {1}',
            regions.filter(r => r.kind === 'preserve' && !r.tex).length, regions.filter(r => r.tex).length)}</span>}
          <div className="image-text-output" key={selection + (grid && compact ? 'compact' : order)} inert={!!request || !!confirm}
            onFocus={event => { if (event.target instanceof HTMLTextAreaElement) setInspect(undefined) }}>
            {grid ? <table aria-label={t('Prévia')} style={{ minWidth: grid.columns * 144 }}><tbody>
              {grid.rows.map((row, r) => <tr key={r}>{row.map((cell, i) =>
                <td key={i} colSpan={cell.span}
                  style={shade && tableHighlight !== 'text' ? { backgroundColor: imageColumnFill(cell.column) } : undefined}>
                  <ImageTextField label={t('Linha {0}, coluna {1}', r + 1, cell.column + 1)} value={cell.text}
                    review={sampleGrid && { original: sampleGrid.rows[r][i].text, words: sampleGrid.rows[r][i].checks,
                      active: inspect?.row === r && inspect.index === i ? inspect.word.from : undefined,
                      inspect: (word, anchor) => setInspect({ value: cell.text, word, row: r, index: i, anchor }) }}
                    blankLine={blankLine} bullet={bullets?.label} paragraphStarts={cell.paragraphStarts}
                    column={cell.column} shade={shade && tableHighlight !== 'cell'} lists={lists}
                    onChange={value => editCell(r, i, value)} levels={emphasize ? imageTextCellLevels(cell) : undefined} />
                </td>)}</tr>)}
            </tbody></table> :
            <ImageTextField label={t('Texto reconhecido')} value={text} shade={shade} lists={lists} blankLine={blankLine} bullet={bullets?.label}
              review={highlightChecks && draft ? { original: draft.text, words: draft.words, active: inspect?.word.from,
                inspect: (word, anchor) => setInspect({ value: text, word, row: 0, index: 0, anchor }) } : undefined}
              levels={emphasize ? levels : undefined} onChange={editValue} />}
          </div>
          <div className="image-text-options" inert={!!request || !!confirm}>
            <label><input type="checkbox" checked={shade}
              onChange={e => changeOptions({ highlightOcrParagraphs: e.target.checked })} />
              {grid ? t('Destacar colunas') : t('Destacar parágrafos')}</label>
            {grid && <select aria-label={t('Estilo de destaque das colunas')} disabled={!shade}
              value={tableHighlight} onChange={e => changeOptions({ ocrTableHighlight: e.target.value as OcrTableHighlight })}>
              <option value="cell">{t('Fundo das células')}</option>
              <option value="text">{t('Marca-texto')}</option>
              <option value="both">{t('Fundo e marca-texto')}</option>
            </select>}
            {hasTitles && <label>
              <input type="checkbox" checked={emphasize}
                onChange={e => changeOptions({ highlightOcrTitles: e.target.checked })} />
              {t('Destacar títulos ao inserir')}
            </label>}
            {hasChecks && <label><input type="checkbox" checked={highlightChecks} onChange={event => {
              setInspect(undefined)
              setHighlightChecks(event.target.checked)
            }} />{t('Destacar possíveis erros')}</label>}
          </div>
          <div className="image-text-options" inert={!!request || !!confirm}>
            <label><input type="checkbox" checked={addBullets}
              onChange={e => changeOptions({ ocrBulletPerParagraph: e.target.checked })} />{t('Bullet por parágrafo')}</label>
            <label><input type="checkbox" checked={blankLine}
              onChange={e => changeOptions({ ocrBlankLine: e.target.checked })} />{t('Linha em branco entre parágrafos')}</label>
            {original.hasWraps && <label><input type="checkbox" checked={original.preserveLines}
              onChange={e => changeOptions({ ocrPreserveLines: e.target.checked })} />{t('Preservar quebras de linha originais')}</label>}
            {grid && <label><input type="checkbox" checked={compact}
              onChange={e => changeOptions({ ocrCompactTable: e.target.checked })} />{t('Uma célula por coluna')}</label>}
            {hasLists && <label>{t('Marcadores')}
              <select value={lists} onChange={e => changeOptions({ ocrListMode: e.target.value as OcrListMode })}>
                <option value="literal">{t('Manter como texto')}</option>
                <option value="native">{t('Listas e tarefas editáveis')}</option>
                <option value="remove">{t('Sem marcadores')}</option>
              </select>
            </label>}
          </div>
        </div>}
      </div>
      {request ? <p role="status">{t('Reconhecendo o texto neste computador…')}</p>
        : confirm ? <p role="alert">{confirm.warning}</p>
        : error ? <p role="alert">{error}</p>
        : original ? <p role="status">{copied ? (grid ? t('Tabela copiada') : t('Texto copiado.')) : status || hint}</p>
        : <p>{t('O Tesseract vai ler apenas esta imagem no seu computador. A busca em imagens continuará desativada e a transcrição não ficará em cache.')}</p>}
      <div className="dialog-actions">
        {confirm ? <>
          <button type="button" onClick={() => setConfirm(undefined)}>{t('Manter edições')}</button>
          <button type="button" className="primary" onClick={() => {
            setConfirm(undefined)
            confirm.run()
          }}>{confirm.label}</button>
        </> : request && original ? <button type="button" onClick={() => setRequest(null)}>{t('Cancelar leitura')}</button> : <>
          <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
          {!request && (!original ?
            <button type="button" className="primary" data-initial-focus onClick={() => {
              setRequest(error ? [] : 'read')
              resetFeedback()
            }}><ScanText />{error ? t('Tentar novamente') : t('Extrair texto')}</button> : <>
            <button type="button" disabled={areaPending || (!hasText && !mixed)} onClick={create}>
              <FilePlus2 />{t('Criar nota com o texto extraído')}
            </button>
            {view.editable && <button type="button" disabled={areaPending || (!hasText && !mixed)} onClick={insert}>
              <TextCursorInput />{grid ? t('Inserir tabela') : t('Inserir abaixo da imagem')}
            </button>}
            <button type="button" className="primary" disabled={areaPending || (!hasText && !regions.some(r => r.tex))} onClick={copy}>
              {copied ? <Check /> : <Copy />}{grid ? t('Copiar tabela') : t('Copiar texto')}
            </button>
          </>)}
        </>}
      </div>
    </div>
  </Dialog>
}
