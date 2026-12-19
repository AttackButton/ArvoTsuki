import { getLanguage, plural, t } from '../../i18n'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight, Plus, Settings } from 'lucide-react'
import { Popup, type Anchor } from '../../ui/Controls'
import type { SidebarProps } from '../sidebar'
import { DayNotes, useCalendarNotes } from './DayNotes'
import { dayKey, localDate, monthGrid, moveDay, moveMonth, weekStart } from './dates'
import { calendarOptions } from './options'
import './calendar.css'

const monthFormat = new Intl.DateTimeFormat(getLanguage(), { month: 'short' })
const dayFormat = new Intl.DateTimeFormat(getLanguage(), { weekday: 'short' })
const months = Array.from({ length: 12 }, (_, i) => shortName(monthFormat, new Date(2023, i, 1)))
const weekdays = Array.from({ length: 7 }, (_, i) => shortName(dayFormat, new Date(2023, 0, 1 + i)))
function shortName(format: Intl.DateTimeFormat, date: Date) {
  const text = format.format(date).replace(/\.$/, '')
  return text[0].toLocaleUpperCase(getLanguage()) + text.slice(1)
}
const menuLabels = { month: t('Escolher mês e ano'), settings: t('Configurações do calendário'), notes: t('Notas do dia') }
type Menu = { kind: keyof typeof menuLabels; at: Anchor; trigger: HTMLElement }
const inRange = (date: Date) => date.getFullYear() >= 1 && date.getFullYear() <= 9999
const noteCount = (n: number) => plural(n, '{0} nota', '{0} notas')
const longDate = new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'long' })
const fullDate = new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'full' })

function useToday() {
  const [today, setToday] = useState(() => dayKey(new Date()))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      const now = new Date()
      setToday(dayKey(now))
      const midnight = new Date(now)
      midnight.setHours(24, 0, 0, 0)
      clearTimeout(timer)
      timer = setTimeout(refresh, midnight.getTime() - now.getTime() + 100)
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      clearTimeout(timer)
    }
  }, [])
  return today
}

function MonthPicker({ date, select }: { date: Date; select: (value: Date) => void }) {
  const [year, setYear] = useState(String(date.getFullYear()))
  const valid = /^\d{1,4}$/.test(year) && Number(year) > 0
  function jump(month: number) {
    if (valid) select(moveMonth(date, (Number(year) - date.getFullYear()) * 12 + month - date.getMonth()))
  }
  return <form className="calendar-popup calendar-picker" onSubmit={e => { e.preventDefault(); jump(date.getMonth()) }}>
    <div>
      <button type="button" aria-label={t('Ano anterior')} disabled={!valid || Number(year) === 1}
        onClick={() => setYear(String(Number(year) - 1))}><ChevronLeft /></button>
      <input aria-label={t('Ano')} type="number" min={1} max={9999} required value={year} onChange={e => setYear(e.target.value)}
        onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.stopPropagation() }} />
      <button type="button" aria-label={t('Próximo ano')} disabled={!valid || Number(year) === 9999}
        onClick={() => setYear(String(Number(year) + 1))}><ChevronRight /></button>
    </div>
    {months.map((name, index) => <button type="button" key={name} disabled={!valid}
      aria-pressed={index === date.getMonth() && Number(year) === date.getFullYear()}
      onClick={() => jump(index)}>{name}</button>)}
  </form>
}

export function CalendarPanel(props: SidebarProps) {
  const { settings, change, close, createForDate, creationLocation } = props
  const panel = useRef<HTMLElement>(null)
  const activeDay = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const today = useToday()
  const [selection, setSelection] = useState<string | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const { byDay, loading, failed } = useCalendarNotes(props)
  const key = selection ?? today
  const date = useMemo(() => localDate(key), [key])
  const sunday = !!settings.sunday
  const days = useMemo(() => monthGrid(date, sunday).map(day =>
    ({ day, value: dayKey(day), name: fullDate.format(day) })), [date, sunday])
  const notes = byDay.get(key) ?? []
  const month = months[date.getMonth()]
  const title = longDate.format(date)

  function select(next: Date, focus = false) {
    if (!inRange(next)) return
    const value = dayKey(next)
    if (focus && value === key) activeDay.current?.focus()
    restoreFocus.current = focus && value !== key
    setSelection(value === today ? null : value)
  }
  useLayoutEffect(() => {
    if (restoreFocus.current) activeDay.current?.focus()
    restoreFocus.current = false
  }, [key])

  function show(kind: Menu['kind'], trigger: HTMLElement) {
    const box = panel.current!.getBoundingClientRect()
    if (menu?.trigger === trigger) setMenu(null)
    else setMenu({ kind, at: { x: box.right + 12, y: box.top }, trigger })
  }
  function onDayKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (Object.hasOwn(offsets, e.key)) select(moveDay(date, offsets[e.key]), true)
    else if (e.key === 'Home' || e.key === 'End') select(moveDay(weekStart(date, sunday), e.key === 'Home' ? 0 : 6), true)
    else if (e.key === 'PageUp' || e.key === 'PageDown') select(moveMonth(date, (e.shiftKey ? 12 : 1) * (e.key === 'PageUp' ? -1 : 1)), true)
    else if (e.key === 'Enter' || e.key === ' ') show('notes', e.currentTarget)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  function arrow(label: string, previous: boolean, next: Date) {
    return <button type="button" aria-label={label} title={label} disabled={!inRange(next)} onClick={() => select(next)}>
      {previous ? <ChevronLeft /> : <ChevronRight />}
    </button>
  }
  return <section className="calendar" aria-label={t('Calendário')} ref={panel}
    onKeyDown={e => {
      if (e.key === 'Escape' && !menu) {
        e.stopPropagation()
        close()
      }
    }}>
    <header>
      <div>
        {arrow(t('Mês anterior'), true, moveMonth(date, -1))}
        <button type="button" aria-label={menuLabels.month} title={menuLabels.month} aria-expanded={menu?.kind === 'month'}
          onClick={e => show('month', e.currentTarget)}>{month} {String(date.getFullYear()).padStart(4, '0')}</button>
        {arrow(t('Próximo mês'), false, moveMonth(date, 1))}
      </div>
      <div>
        {arrow(t('Dia anterior'), true, moveDay(date, -1))}
        <button type="button" title={t('Voltar para hoje')} onClick={() => select(localDate(today))}>{t('Hoje')}</button>
        {arrow(t('Próximo dia'), false, moveDay(date, 1))}
      </div>
    </header>
    <div className="calendar-grid" data-weekends={settings.weekends || undefined}>
      {days.slice(0, 7).map(({ day }) => <span key={day.getDay()}>{weekdays[day.getDay()]}</span>)}
      {days.map(({ day, value, name }) => {
        const selected = value === key
        const count = byDay.get(value)?.length ?? 0
        const label = name + ' · ' + noteCount(count)
        return <button type="button" key={value} ref={selected ? activeDay : undefined}
          tabIndex={selected ? 0 : -1} aria-pressed={selected} disabled={!inRange(day)}
          aria-current={value === today ? 'date' : undefined} aria-label={label} title={label}
          data-date={value} data-has-notes={count && settings.dots ? '' : undefined}
          data-weekend={day.getDay() === 0 || day.getDay() === 6 || undefined}
          data-outside={day.getMonth() !== date.getMonth() || undefined}
          onKeyDown={onDayKey} onClick={e => selected ? show('notes', e.currentTarget) : select(day, true)}>
          <span>{day.getDate()}</span>
        </button>
      })}
    </div>
    <footer>
      <button type="button" title={t('calendar::Ver notas de {0}', title)} aria-label={menuLabels.notes} aria-expanded={menu?.kind === 'notes'}
        onClick={e => show('notes', e.currentTarget)}>
        <span aria-live="polite">{date.getDate()} {month.toLowerCase()} · {noteCount(notes.length)}</span>
      </button>
      <button type="button" aria-label={t('Criar nota para esta data')} title={t('Criar nota para {0} {1}', title, creationLocation)}
        onClick={() => createForDate(key, title)}><Plus /></button>
      <button type="button" aria-label={menuLabels.settings} title={menuLabels.settings} aria-expanded={menu?.kind === 'settings'}
        onClick={e => show('settings', e.currentTarget)}><Settings /></button>
    </footer>
    {menu && <Popup key={menu.kind} at={menu.at} trigger={menu.trigger} label={menuLabels[menu.kind]}
      close={() => setMenu(null)} focusFirst>
      {menu.kind === 'month' && <MonthPicker date={date} select={next => { setMenu(null); select(next, true) }} />}
      {menu.kind === 'notes' && <DayNotes host={props} date={key} notes={notes} failed={failed} loading={loading}
        dismiss={() => setMenu(null)} jump={target => { setMenu(null); select(localDate(target), true) }} />}
      {menu.kind === 'settings' && <div className="calendar-popup">
        <strong>{t('Calendário')}</strong>
        {calendarOptions.map(({ id, label }) => <label key={id}>
          <input type="checkbox" checked={!!settings[id]} onChange={e => change({ [id]: e.target.checked })} />{label}
        </label>)}
        <p>{t('O vínculo manual tem prioridade sobre a data de criação.')}</p>
      </div>}
    </Popup>}
  </section>
}
