import { t } from '../i18n'
import { useMemo, useState } from 'react'
import {
  AudioLines, CirclePlay, FileText, Film, Globe, ImagePlay, ListVideo, Pause, Play, RotateCw, Search, X, SquarePlay,
  type LucideIcon,
} from 'lucide-react'
import type { TreeItem } from '../shared/api'
import { namesakeLabels } from '../shared/tree'
import { searchable } from '../shared/search-text'
import type { LiveKind } from '../editor/live-media'
import { Dialog, MenuItem } from './Controls'
import { itemPathLabel } from './Library'
import { useOpenItems, actionTargets, runMediaAction, type MediaCommand, type Sources, type OpenItem } from './open-media-actions'
import './open-media.css'

type Filter = LiveKind | 'all' | 'playing' | 'paused'
export type OpenMediaTarget = { element: HTMLElement; resume?: boolean }
const types: Record<LiveKind, { label: string; icon: LucideIcon; name: string }> = {
  youtube: { label: 'YouTube', icon: SquarePlay, name: 'YouTube' },
  video: { label: t('Vídeos'), icon: Film, name: t('Vídeo') },
  audio: { label: t('Áudios'), icon: AudioLines, name: t('Áudio') },
  animation: { label: t('GIFs e WebPs'), icon: ImagePlay, name: t('Animação') },
  pdf: { label: 'PDFs', icon: FileText, name: 'PDF' },
  site: { label: t('Sites'), icon: Globe, name: t('Site') },
  document: { label: t('Documentos'), icon: FileText, name: t('Documento') },
}
const filters: Filter[] = ['all', 'playing', 'paused', ...Object.keys(types) as LiveKind[]]
const label = (filter: Filter) => filter === 'all' ? t('Todas') : filter === 'playing' ? t('Em reprodução') :
  filter === 'paused' ? t('Pausadas') : types[filter].label
const matches = (item: OpenItem, filter: Filter) => filter === 'all' ||
  (filter === 'playing' || filter === 'paused' ? item[filter] : item.kind === filter)

export function OpenMediaCommand({ open, ...sources }: Sources & { open(): void }) {
  const entries = useOpenItems(sources)
  return <MenuItem label={t('Mídias abertas…')} icon={<ListVideo />} hint={String(entries.length)}
    title={t('Localizar, pausar, retomar e fechar mídias em todas as abas')} onClick={open} />
}

export function OpenMediaDialog({ items, activeId, pageId, close, go, ...sources }: Sources & {
  items: TreeItem[]
  activeId?: string
  pageId?: string
  close(): void
  go(id: string, target: OpenMediaTarget): void
}) {
  const all = useOpenItems(sources)
  const media = pageId ? all.filter(item => item.pageId === pageId) : all
  // Number equal titles before filtering. A search must not change which
  // occurrence is the second one in the note.
  const totals = new Map<string, number>()
  const entries = media.map(item => {
    const key = [item.pageId, item.kind, item.title].join('/')
    const index = (totals.get(key) ?? 0) + 1
    totals.set(key, index)
    const page = item.kind === 'pdf' && item.element.querySelector<HTMLInputElement>('.document-pdf-nav input')
    const status = page && page.value && page.max ? t('Página {0} de {1}', page.value, page.max) : item.status
    return { ...item, status, key, index }
  })
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState(new Set<HTMLElement>())
  const paths = useMemo(() => {
    const byId = new Map(items.map(item => [item.id, item]))
    const labels = namesakeLabels(items)
    return new Map(sources.ids.map(id => {
      const page = byId.get(id)
      return [id, page ? itemPathLabel(page, byId, labels, ' › ') : t('Nota')]
    }))
  }, [items, sources.ids])
  const terms = searchable(query.trim()).split(/\s+/)
  const searched = entries.filter(entry => {
    const text = searchable([entry.title, paths.get(entry.pageId), entry.status, types[entry.kind].label].join(' '))
    return terms.every(term => text.includes(term))
  })
  const visible = searched.filter(item => matches(item, filter))
  const groups = new Map<string, typeof visible>()
  for (const item of visible) {
    const rows = groups.get(item.pageId)
    if (rows) rows.push(item)
    else groups.set(item.pageId, [item])
  }
  const selected = visible.filter(entry => chosen.has(entry.element))
  const others = visible.filter(entry => !chosen.has(entry.element))
  function choose(element: HTMLElement) {
    const next = new Set(chosen)
    if (!next.delete(element)) next.add(element)
    setChosen(next)
  }
  function apply(command: MediaCommand, targets: OpenItem[]) {
    runMediaAction(command, targets)
    if (command !== 'Fechar') return
    const next = new Set(chosen)
    for (const entry of targets) next.delete(entry.element)
    setChosen(next)
  }
  const resumable = actionTargets('Retomar', visible, all)
  function action(command: MediaCommand, scope: 'selecionadas' | 'outras' | 'todas') {
    const title = t(command + ' ' + scope)
    const enabled = scope === 'todas' || selected.length > 0
    const list = scope === 'todas' ? visible : scope === 'outras' ? others : selected
    const targets = command === 'Retomar' && scope === 'todas' ? resumable : actionTargets(command, list, all)
    return <button type="button" disabled={!enabled || !targets.length} aria-label={title}
      aria-description={enabled ? String(targets.length) : undefined}
      onClick={() => apply(command, targets)}>{title}{enabled && <> <span>{targets.length}</span></>}</button>
  }
  return <Dialog title={t('Mídias abertas')} close={close} dismissOnBackdrop>
    <div className="open-media">
      {pageId && <p className="open-media-tab" title={paths.get(pageId)}>{t('Somente nesta aba ·')} {paths.get(pageId)}</p>}
      <div className="open-media-search">
        <Search aria-hidden="true" />
        <input type="search" aria-label={t('Buscar mídia ou nota')} placeholder={t('Buscar mídia ou nota')} value={query}
          onChange={event => { setQuery(event.target.value); setChosen(new Set()) }} />
      </div>
      <div className="open-media-filters" role="group" aria-label={t('Filtrar mídias')}>
        {filters.map(kind => {
          const count = searched.filter(entry => matches(entry, kind)).length
          if (!count && kind !== 'all' && kind !== filter) return null
          return <button key={kind} type="button" aria-pressed={kind === filter}
            onClick={() => { setFilter(kind); setChosen(new Set()) }}>
            {kind === 'playing' && <CirclePlay aria-hidden="true" />}
            {kind === 'paused' && <Pause aria-hidden="true" />}
            {label(kind)} <span>{count}</span>
          </button>
        })}
      </div>
      <div className="open-media-groups">
        {!entries.length ? <p role="status">{pageId ? t('Nenhuma mídia aberta nesta aba.') : t('Nenhuma mídia aberta nas abas.')}</p> :
          !visible.length ? <p role="status">{t('Nenhuma mídia neste filtro.')}</p> : null}
        {[...groups].map(([id, rows]) =>
          <section key={id} aria-label={paths.get(id)}>
            {!pageId && <h3><span title={paths.get(id)}>{paths.get(id)}</span>{id === activeId && <small>{t('Nota atual')}</small>}</h3>}
            {rows.map(item => {
              const type = types[item.kind]
              const checked = chosen.has(item.element)
              const occurrence = totals.get(item.key)! > 1 ? (' ' + t('· {0}ª ocorrência', item.index)) : ''
              const detail = type.name + ' · ' + item.status + occurrence
              const control = item.pause ?? (item.resumeInNote ?
                () => go(id, { element: item.element, resume: true }) : item.resume)
              const command = item.pause ? t('Pausar') : item.resumeInNote ? t('Retomar na nota:') : t('Retomar')
              return <div key={item.pos} className="open-media-row" data-checked={checked} data-playing={item.playing}>
                <input type="checkbox" aria-label={t('Selecionar {0}', item.title)} aria-description={detail}
                  checked={checked} onChange={() => choose(item.element)} />
                <button type="button" className="open-media-jump" aria-label={t('Ir para {0}', item.title)}
                  aria-description={detail} title={t('Ir para {0}', item.title)} onClick={() => go(id, { element: item.element })}>
                  <type.icon aria-hidden="true" />
                  <span><strong>{item.title}</strong><small>{detail}</small></span>
                </button>
                {item.retry && <button type="button" className="tool" aria-label={t('Tentar novamente') + ' ' + item.title}
                  aria-description={detail} title={t('Tentar novamente')} onClick={item.retry}>
                  <RotateCw />
                </button>}
                {control && <button type="button" className="tool" aria-label={command + ' ' + item.title}
                  aria-description={detail} title={item.resumeInNote ? command + ' ' + item.title : command} onClick={() => control()}>
                  {item.pause ? <Pause /> : <Play />}
                </button>}
                <button type="button" className="tool" aria-label={t('Fechar {0}', item.title)} aria-description={detail}
                  title={item.kind === 'animation' ? t('Parar animação') : t('Fechar mídia')}
                  onClick={() => apply('Fechar', [item])}>
                  <X />
                </button>
              </div>
            })}
          </section>)}
      </div>
      <div className="open-media-summary" role="status">
        <span>{selected.length ? (selected.length === 1 ? t('1 selecionada') : t('{0} selecionadas', selected.length)) :
          t('{0}{1} em {2}{3}', visible.length, (visible.length === 1 ? (' ' + t('mídia')) : (' ' + t('mídias'))), groups.size, (groups.size === 1 ? (' ' + t('nota')) : (' ' + t('notas'))))}</span>
        {selected.length > 0 && <button type="button" onClick={() => setChosen(new Set())}>{t('Limpar seleção')}</button>}
      </div>
      <p className="open-media-note">
        {selected.length > 0 && <>{t('As ações com')} <strong>{t('outras')}</strong> {t('preservam a seleção.')} </>}
        {t('As ações afetam só a lista exibida. Os objetos ficam nas notas.')}{resumable.length < visible.filter(item => item.paused).length &&
          (' ' + t('A retomada em grupo mantém o que já toca e prioriza o último arquivo pausado por nota e um YouTube já carregado.'))}
        {visible.some(item => item.kind === 'site') && (' ' + t('Fechar sites pode descartar formulários em andamento.'))}
      </p>
      <div className="dialog-actions">
        {visible.some(item => ['animation', 'video', 'audio', 'youtube'].includes(item.kind)) && <>
          {action('Pausar', 'selecionadas')}
          {action('Pausar', 'outras')}
          {action('Pausar', 'todas')}
          {action('Retomar', 'selecionadas')}
          {action('Retomar', 'outras')}
          {action('Retomar', 'todas')}
        </>}
        {action('Fechar', 'selecionadas')}
        {action('Fechar', 'outras')}
        {action('Fechar', 'todas')}
      </div>
    </div>
  </Dialog>
}
