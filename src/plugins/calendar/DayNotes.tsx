import { getLanguage, t } from '../../i18n'
import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, FileText, Link2, Unlink } from 'lucide-react'
import type { PageSearchHit, TreeItem } from '../../shared/api'
import type { SidebarProps } from '../sidebar'
import { dayKey, localDate } from './dates'

interface CalendarNote {
  item: TreeItem
  path?: string
  linked: boolean
}

// The search catalog has local creation timestamps and disambiguated paths.
// Never read the Markdown files to populate the calendar.
export function useCalendarNotes({ items, listSearchCandidates, calendarDates, settings }: SidebarProps) {
  const [catalog, setCatalog] = useState<Map<string, PageSearchHit>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let stale = false
    listSearchCandidates({ kind: 'library' }, { kind: 'all' }).then(pages => {
      if (stale) return
      setCatalog(new Map(pages.map(page => [page.id, page])))
      setFailed(false)
    }, () => { if (!stale) setFailed(true) })
    return () => { stale = true }
  }, [items, listSearchCandidates])

  const byDay = useMemo(() => {
    const result = new Map<string, CalendarNote[]>()
    for (const item of items) {
      if (item.kind !== 'page') continue
      const page = catalog?.get(item.id)
      const linked = calendarDates[item.id]
      const key = linked || (settings.created && page && dayKey(new Date(page.createdAt)))
      if (!key) continue
      const notes = result.get(key) ?? []
      notes.push({ item, path: page?.path, linked: !!linked })
      result.set(key, notes)
    }
    return result
  }, [items, catalog, calendarDates, settings.created])
  return { byDay, failed, loading: !catalog && !failed }
}

export function DayNotes({ host, date, notes, failed, loading, dismiss, jump }: {
  host: SidebarProps
  date: string
  notes: CalendarNote[]
  failed: boolean
  loading: boolean
  dismiss: () => void
  jump: (date: string) => void
}) {
  const { pageId, calendarDates, linkDate, openItem } = host
  const assigned = pageId && calendarDates[pageId]
  const unlink = assigned === date
  return <div className="calendar-popup">
    <strong>{localDate(date).toLocaleDateString(getLanguage(), { dateStyle: 'long' })}</strong>
    {failed && <p role="alert">{t('Não foi possível consultar as datas de criação.')}</p>}
    {!notes.length && <p>{loading ? t('Carregando notas…') : t('Nenhuma nota neste dia.')}</p>}
    <div className="calendar-list">
      {notes.map(({ item, path, linked }) =>
        <button key={item.id} type="button" aria-label={item.name} aria-current={item.id === pageId ? 'page' : undefined}
          title={(path ?? item.name) + '\n' + t('Ctrl + clique para abrir em nova aba')}
          onClick={event => {
            dismiss()
            openItem(item, event.ctrlKey || event.metaKey)
          }}>
          {linked ? <Link2 /> : <FileText />}
          <span>{item.name}<small>{linked ? t('Vinculada') : t('Criada')}{path && ' · ' + notebookLabel(path, item.name)}</small></span>
        </button>)}
    </div>
    {pageId && <div className="calendar-link">
      <button type="button" onClick={() => linkDate(pageId, unlink ? null : date)}>
        {unlink ? <Unlink /> : <Link2 />}{unlink ? t('Desvincular nota atual') : t('Vincular nota atual')}
      </button>
      {assigned && !unlink && <>
        <p>{t('Vincular a este dia substitui a data anterior.')}</p>
        <button type="button" onClick={() => jump(assigned)}>
          <CalendarDays />{t('Ir ao vínculo de {0}', localDate(assigned).toLocaleDateString(getLanguage()))}
        </button>
      </>}
    </div>}
  </div>
}

function notebookLabel(path: string, name: string) {
  // Keep the numbered suffix that distinguishes notes with the same title.
  const parent = path.endsWith('/' + name) ? path.slice(0, -name.length - 1) : path
  return parent || t('Raiz da biblioteca')
}
