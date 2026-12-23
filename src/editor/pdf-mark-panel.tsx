import { useState, type ReactNode } from 'react'
import {
  ArrowRightLeft,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  FilePlus,
  FolderInput,
  Highlighter,
  Link2,
  MessageSquare,
  Pencil,
  Scissors,
  Send,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'
import { t } from '../i18n'
import type { ReadingMark } from '../shared/attachment-state'
import type { LibraryOccurrence } from '../shared/link-occurrences'
import { pdfDestination, pdfFormats, type PdfFormat } from '../shared/pdf-link'
import { markKind } from './pdf-annotations'
import { pdfWorkspace, type PdfPosition } from './pdf-workspace'

export type PdfTargets = { targets: PdfPosition[]; format: PdfFormat; color: string; copy: boolean }
export type PanelState =
  | { type: 'marks' | 'links'; filter?: string }
  | { type: 'delete'; marks: ReadingMark[]; rows: LibraryOccurrence[]; fromLink: boolean }
  | { type: 'comment'; mark: ReadingMark; fresh?: boolean; rename?: boolean }
  | { type: 'target'; send?: ReadingMark[]; move?: LibraryOccurrence[]; enable?: boolean; firstHighlight?: string }
  | { type: 'settings' }
export interface PdfPanelProps {
  panel: PanelState
  marks: ReadingMark[]
  rows: LibraryOccurrence[]
  pending: boolean
  rowsLoaded: boolean
  confirm?: boolean
  busy: boolean
  config: PdfTargets
  selected: Set<string>
  show(panel?: PanelState): void
  go(mark: ReadingMark): void
  follow(row: LibraryOccurrence): void
  select(marks: ReadingMark[]): void
  comment(mark: ReadingMark, next: ReadingMark, fresh: boolean): void
  remove(marks: ReadingMark[], rows: LibraryOccurrence[]): void
  copy(mark: ReadingMark): void
  target(config: PdfTargets): void
  setConfirm(value: boolean | null): void
  cancel(): void
}

function Action({ icon, title, run, danger }: { icon: ReactNode; title: string; run(): void; danger?: boolean }) {
  return (
    <button type="button" title={title} aria-label={title} className={danger ? 'pdf-danger' : ''} onClick={run}>
      {icon}
    </button>
  )
}
function Detail({ label, children, initial = false }: { label: string; children: ReactNode; initial?: boolean }) {
  const [expanded, setExpanded] = useState(initial)
  return (
    <div className="pdf-fold">
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={(expanded ? t('Recolher') : t('Expandir')) + ' · ' + label}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <ChevronDown /> : <ChevronRight />}
      </button>
      <div className={expanded ? 'pdf-whole' : 'pdf-short'}>{children}</div>
    </div>
  )
}
function Editor({ panel, comment, cancel }: PdfPanelProps & { panel: Extract<PanelState, { type: 'comment' }> }) {
  const { mark, fresh, rename } = panel
  const [text, setText] = useState(rename ? mark.label : (mark.comment ?? ''))
  const title =
    mark.kind === 'crop' && fresh ? t('Confirmar recorte') : rename ? t('Nome do marcador') : t('Comentário')
  function save() {
    const value = text.trim()
    if (!value && (fresh || rename || mark.kind === 'comment')) return
    comment(
      mark,
      rename
        ? { ...mark, label: value }
        : { ...mark, comment: value, ...(mark.kind === 'comment' && value ? { label: value.slice(0, 100) } : {}) },
      !!fresh
    )
  }
  return (
    <>
      <b>
        {title} · {t('Pág.')} {mark.page}
      </b>
      <textarea
        autoFocus
        onFocus={(e) => {
          if (rename && fresh) e.currentTarget.select()
        }}
        aria-label={title}
        rows={rename ? 2 : 5}
        maxLength={rename ? 180 : 10000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || rename)) {
            e.preventDefault()
            save()
          }
        }}
      />
      <div className="pdf-actions">
        <button onClick={cancel}>{t('Cancelar')}</button>
        <button
          className="pdf-primary"
          disabled={!!(fresh || rename || mark.kind === 'comment') && !text.trim()}
          onClick={save}
        >
          {rename ? t('Salvar') : t('Salvar comentário')}
        </button>
      </div>
    </>
  )
}
function Delete({ panel, remove, cancel }: PdfPanelProps & { panel: Extract<PanelState, { type: 'delete' }> }) {
  const [both, setBoth] = useState(false)
  const { marks, rows, fromLink } = panel
  const title = fromLink ? t('Excluir links das notas?') : t('Remover marcações do PDF?')
  return (
    <div className="pdf-confirm" role="alertdialog" aria-label={title}>
      <b>{title}</b>
      <div>{t('{0} marcações · {1} links', marks.length, rows.length)}</div>
      {marks.length > 0 && rows.length > 0 && (
        <label>
          <input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} />
          {fromLink ? t('Excluir também a marcação do PDF') : t('Excluir também os links das notas')}
        </label>
      )}
      <div className="pdf-actions">
        <button autoFocus onClick={cancel}>
          {t('Cancelar')}
        </button>
        <button
          className="pdf-danger"
          onClick={() => remove(fromLink && !both ? [] : marks, !fromLink && !both ? [] : rows)}
        >
          {t('Confirmar remoção')}
        </button>
      </div>
    </div>
  )
}

function Targets({
  panel,
  config,
  target,
  cancel,
}: PdfPanelProps & { panel: Extract<PanelState, { type: 'target' }> }) {
  const workspace = pdfWorkspace()!
  const moving = !!panel.move
  const current = workspace.current()
  const [dest, setDest] = useState<PdfPosition[]>(() => {
    if (moving) return []
    if (!panel.send && !config.copy && !config.targets.length && current &&
        !workspace.preferences()?.readOnlyPageIds.includes(current)) return [{ pageId: current, at: 'end' }]
    return config.targets
  })
  const [copy, setCopy] = useState(!moving && config.copy)
  const [format, setFormat] = useState(config.format)
  const [color, setColor] = useState(config.color)
  const [filter, setFilter] = useState('')
  const [preview, setPreview] = useState<{ id: string; revision: string; blocks: { at: number; label: string }[] }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const tree = workspace.pages()
  const labels = new Map(tree.map((item) => [item.id, item]))
  const titles = (id: string) => {
    const names: string[] = []
    let item = labels.get(id)
    while (item) {
      names.unshift(item.name)
      item = item.parentId ? labels.get(item.parentId) : undefined
    }
    return names.join(' › ')
  }
  const options = tree
    .filter((item) => item.kind === 'page' && titles(item.id).toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => Number(b.id === current) - Number(a.id === current))
  function choose(pageId: string) {
    setPreview(undefined)
    const value: PdfPosition = { pageId, at: 'end' }
    setDest(
      moving
        ? [value]
        : dest.some((d) => d.pageId === pageId)
          ? dest.filter((d) => d.pageId !== pageId)
          : [...dest, value]
    )
  }
  function place(pageId: string, at: PdfPosition['at'], revision?: string) {
    setDest(dest.map((d) => (d.pageId === pageId ? { pageId, at, revision } : d)))
  }
  async function request(fn: () => Promise<void>) {
    setError('')
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const formats = [
    t('Painel de citação'),
    t('Trecho e página'),
    t('Somente página'),
    t('Somente título'),
    t('Somente reticências'),
  ]
  return (
    <>
      <b>{moving ? t('Mover link para nota…') : panel.send ? t('Enviar para nota…') : t('Criar link')}</b>
      <div className="pdf-actions">
        <input
          type="search"
          aria-label={t('Buscar nota')}
          placeholder={t('Buscar nota')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <button
          disabled={busy || !filter.trim()}
          title={t('Criar nota…')}
          aria-label={t('Criar nota…')}
          onClick={() =>
            request(async () => {
              choose(await workspace.create(filter.trim()))
              setFilter('')
            })
          }
        >
          <FilePlus />
        </button>
      </div>
      <div className="pdf-destinations">
        {options.map((item) => (
          <label key={item.id}>
            <input
              type={moving ? 'radio' : 'checkbox'}
              disabled={busy || workspace.preferences()?.readOnlyPageIds.includes(item.id)}
              checked={dest.some((d) => d.pageId === item.id)}
              onChange={() => choose(item.id)}
            />
            <span>
              {titles(item.id)}
              {item.id === current ? ' · ' + t('Nota atual') : ''}
            </span>
          </label>
        ))}
      </div>
      {dest.map((d) => (
        <div className="pdf-destination" key={d.pageId}>
          <div>{labels.get(d.pageId)?.name ?? t('Nota de destino indisponível.')}</div>
          <div className="pdf-actions">
            <select
              aria-label={t('Onde inserir a citação')}
              value={typeof d.at === 'number' ? 'custom' : d.at}
              onChange={(e) => place(d.pageId, e.target.value as 'start' | 'end' | 'cursor')}
            >
              <option value="end">{t('Fim da nota')}</option>
              <option value="start">{t('Início da nota')}</option>
              {d.pageId === current && <option value="cursor">{t('Na posição do cursor')}</option>}
              {typeof d.at === 'number' && <option value="custom">{t('Posição escolhida')}</option>}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                request(async () => {
                  if (preview?.id === d.pageId) return setPreview(undefined)
                  setPreview({ id: d.pageId, ...(await workspace.positions(d.pageId)) })
                })
              }
            >
              {t('Prévia')}
            </button>
          </div>
          {preview?.id === d.pageId && (
            <div className="pdf-insertion">
              <small>{t('Escolha a linha após a qual inserir.')}</small>
              {d.at === 'start' && <div className="pdf-here">{t('Inserir aqui')}</div>}
              {preview.blocks.map((block, i) => (
                <div key={block.at}>
                  <button onClick={() => place(d.pageId, block.at, preview.revision)}>{block.label}</button>
                  {(block.at === d.at || (d.at === 'end' && i === preview.blocks.length - 1)) && (
                    <div className="pdf-here">{t('Inserir aqui')}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
      {!moving && (
        <>
          <label>
            <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />
            {t('Copiar link')}
          </label>
          <select
            aria-label={t('Exibição do link')}
            value={format}
            onChange={(e) => setFormat(e.target.value as PdfFormat)}
          >
            {pdfFormats.map((value, i) => (
              <option key={value} value={value}>
                {formats[i]}
              </option>
            ))}
          </select>
          <div className="pdf-actions">
            <select
              aria-label={t('Cor do link')}
              value={color.startsWith('#') ? 'common' : color}
              onChange={(e) => setColor(e.target.value === 'common' ? '#bcb2ff' : e.target.value)}
            >
              <option value="mark">{t('Cor da marcação')}</option>
              <option value="common">{t('Cor comum')}</option>
              <option value="none">{t('Sem cor')}</option>
            </select>
            {color.startsWith('#') && (
              <input
                type="color"
                value={color}
                aria-label={t('Cor comum')}
                onChange={(e) => setColor(e.target.value)}
              />
            )}
          </div>
        </>
      )}
      {error && <div role="alert">{error}</div>}
      <div className="pdf-actions">
        <button onClick={cancel}>{t('Cancelar')}</button>
        <button
          className="pdf-primary"
          disabled={busy || (!copy && !dest.length) || dest.some((d) => !labels.has(d.pageId))}
          onClick={() => target({ targets: dest, copy, color, format })}
        >
          {moving ? t('Mover') : panel.send ? t('Enviar') : t('Concluir')}
        </button>
      </div>
    </>
  )
}
function List(props: PdfPanelProps) {
  const { marks, rows, panel, show, go, select, selected, pending } = props
  const filter = 'filter' in panel ? panel.filter : undefined
  const links = panel.type === 'links'
  const groups = new Map<string, LibraryOccurrence[]>()
  for (const row of rows) {
    const dest = pdfDestination(row.href)
    if (!dest || (filter && filter !== dest.mark)) continue
    const bucket = groups.get(dest.mark) ?? []
    bucket.push(row)
    groups.set(dest.mark, bucket)
  }
  const visible = marks.filter((m) => (links ? groups.has(m.id) : markKind(m) !== 'quote'))
  const shown = [...groups.values()].flat()
  const checked = visible.filter((m) => selected.has(m.id))
  const batch = checked.length ? checked : visible
  const batchIds = new Set(batch.map((m) => m.id))
  const batchRows =
    links && !checked.length ? shown : shown.filter((row) => batchIds.has(pdfDestination(row.href)?.mark ?? ''))
  function remove(items: ReadingMark[], citations: LibraryOccurrence[], fromLink = links) {
    show({ type: 'delete', marks: items, rows: citations, fromLink })
  }
  function move(citations: LibraryOccurrence[]) {
    show({ type: 'target', move: citations })
  }
  function occurrence(row: LibraryOccurrence, mark?: ReadingMark) {
    return (
      <div key={row.pageId + '-' + row.from} className="pdf-row pdf-citing">
        <Detail label={row.sourcePath}>
          <button className="pdf-jump" onClick={() => props.follow(row)}>
            {row.sourcePath}
          </button>
          <div>
            {row.before}
            {row.label}
            {row.after}
          </div>
        </Detail>
        <div className="pdf-actions">
          <Action icon={<ArrowRightLeft />} title={t('Mover link para nota…')} run={() => move([row])} />
          <Action
            icon={<Trash2 />}
            danger
            title={t('Excluir link da nota')}
            run={() => remove(mark ? [mark] : [], [row], true)}
          />
        </div>
      </div>
    )
  }
  const ids = new Set(marks.map((m) => m.id))
  return (
    <>
      <div className="pdf-tabs">
        <button aria-pressed={links} onClick={() => show({ type: 'links' })}>
          <Link2 />
          {t('Quem cita')}
        </button>
        <button aria-pressed={!links} onClick={() => show({ type: 'marks' })}>
          <Bookmark />
          {t('Marcações')}
        </button>
      </div>
      {filter && <button onClick={() => show({ type: 'links' })}>{t('Mostrar todos os vínculos')}</button>}
      <div className="pdf-actions">
        <span>{links ? t('{0} links', shown.length) : t('{0} marcações', visible.length)}</span>
        {visible.length > 0 && (
          <button onClick={() => select(checked.length === visible.length ? [] : visible)}>
            {checked.length === visible.length ? t('Desmarcar todos') : t('Selecionar todos')}
          </button>
        )}
        {props.rowsLoaded && (links ? batchRows.length > 0 : batch.length > 0) && (
          <Action
            danger
            icon={<Trash2 />}
            title={checked.length ? t('Excluir seleção') : t('Excluir todos')}
            run={() => remove(batch, batchRows)}
          />
        )}
      </div>
      {pending && <small>{t('Carregando…')}</small>}
      {checked.length > 0 && (
        <div className="pdf-actions">
          <button onClick={() => show({ type: 'target', send: checked })}>
            <Send />
            {t('Enviar')}
          </button>
          {!!batchRows.length && (
            <button onClick={() => move(batchRows)}>
              <FolderInput />
              {t('Mover links')}
            </button>
          )}
        </div>
      )}
      {!pending && (links ? !shown.length : !visible.length) && (
        <span>{links ? t('Nenhuma nota cita esta marcação.') : t('Nenhum marcador ou destaque neste documento.')}</span>
      )}
      {visible.map((mark) => {
        const kind = markKind(mark),
          bookmark = kind === 'bookmark',
          citations = groups.get(mark.id) ?? []
        const title =
          bookmark && !mark.point
            ? mark.label
            : t('Pág.') + ' ' + mark.page + ' · ' + (kind === 'comment' ? mark.comment || mark.label : mark.label)
        return (
          <section key={panel.type + mark.id} className="pdf-entry" style={{ borderInlineStartColor: mark.color }}>
            <div className="pdf-row">
              <input
                type="checkbox"
                aria-label={t('Selecionar') + ' · ' + title.slice(0, 60)}
                checked={selected.has(mark.id)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...marks.filter((m) => selected.has(m.id)), mark]
                      : marks.filter((m) => m !== mark && selected.has(m.id))
                  )
                }
              />
              <Detail label={title.slice(0, 60)} initial={links || (!!mark.comment && kind !== 'comment')}>
                <button className="pdf-jump" onClick={() => go(mark)}>
                  {bookmark ? (
                    <Bookmark />
                  ) : kind === 'crop' ? (
                    <Scissors />
                  ) : kind === 'comment' ? (
                    <MessageSquare />
                  ) : (
                    <Highlighter />
                  )}
                  {title}
                </button>
                {kind !== 'comment' && mark.comment && mark.comment !== mark.label && (
                  <div className="pdf-comment">{mark.comment}</div>
                )}
              </Detail>
            </div>
            <div className="pdf-actions">
              {bookmark && (
                <Action
                  title={t('Nome do marcador')}
                  icon={<Pencil />}
                  run={() => show({ type: 'comment', mark, rename: true })}
                />
              )}
              <Action
                title={mark.comment ? t('Editar comentário') : t('Comentar')}
                icon={<MessageSquare />}
                run={() => show({ type: 'comment', mark })}
              />
              <Action title={t('Copiar link da marcação')} icon={<ClipboardCopy />} run={() => props.copy(mark)} />
              <Action
                title={t('Enviar para nota…')}
                icon={<Send />}
                run={() => show({ type: 'target', send: [mark] })}
              />
              {!!citations.length && !links && (
                <button onClick={() => show({ type: 'links', filter: mark.id })}>
                  <Link2 />
                  {citations.length}
                </button>
              )}
              {!!citations.length && !links && (
                <Action title={t('Mover links')} icon={<ArrowRightLeft />} run={() => move(citations)} />
              )}
              {props.rowsLoaded && !links && (
                <Action
                  danger
                  title={
                    bookmark
                      ? t('pdf::Remover marcador')
                      : kind === 'highlight'
                        ? t('Remover destaque')
                        : t('Excluir marcação')
                  }
                  icon={<Trash2 />}
                  run={() => remove([mark], citations)}
                />
              )}
            </div>
            {links && citations.map((row) => occurrence(row, mark))}
          </section>
        )
      })}
      {links && [...groups].filter(([id]) => !ids.has(id)).flatMap(([, rows]) => rows.map((row) => occurrence(row)))}
    </>
  )
}
export function PdfPanel(props: PdfPanelProps) {
  const { panel, show } = props
  const left = panel.type === 'comment' && (panel.mark.point?.[0] ?? 0) > 0.5
  return (
    <div className={'pdf-side' + (left ? ' pdf-side-left' : '')} role="region" aria-label={t('Anotações do PDF')}>
      <div className="pdf-actions pdf-panel-top">
        <Action icon={<Settings2 />} title={t('Opções das marcações')} run={() => show({ type: 'settings' })} />
        <Action icon={<X />} title={t('Fechar painel')} run={() => show()} />
      </div>
      <fieldset disabled={props.busy}>
        {panel.type === 'comment' ? (
          <Editor {...props} panel={panel} key={panel.mark.id} />
        ) : panel.type === 'target' ? (
          <Targets {...props} panel={panel} key={panel.move ? 'move' : panel.send ? 'send' : 'configure'} />
        ) : panel.type === 'delete' ? (
          <Delete {...props} panel={panel} />
        ) : panel.type === 'settings' ? (
          <>
            <b>{t('Confirmar exclusão de marcações')}</b>
            <select
              aria-label={t('Confirmar exclusão de marcações')}
              value={String(props.confirm ?? 'default')}
              onChange={(e) => props.setConfirm(e.target.value === 'default' ? null : e.target.value === 'true')}
            >
              <option value="default">{t('Usar preferência geral')}</option>
              <option value="true">{t('Sempre')}</option>
              <option value="false">{t('Nunca')}</option>
            </select>
            <button onClick={props.cancel}>
              <Check />
              {t('Concluir')}
            </button>
          </>
        ) : (
          <List {...props} />
        )}
      </fieldset>
    </div>
  )
}
