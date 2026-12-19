export const dateLocales = ['pt-BR', 'en-US', 'en-GB', 'es-ES', 'zh-CN', 'hi-IN', 'ja-JP'] as const
export const pageDateParts = ['weekday', 'day', 'month', 'year', 'time'] as const

export interface PageDateFormat extends Record<(typeof pageDateParts)[number], boolean> {
  locale: typeof dateLocales[number]
  hourCycle: 'h12' | 'h23'
}

export const defaultPageDateFormat: PageDateFormat = {
  locale: 'pt-BR',
  hourCycle: 'h23',
  weekday: true,
  day: true,
  month: true,
  year: true,
  time: true,
}

export function isPageDateFormat(value: unknown): value is PageDateFormat {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const fields = value as Record<string, unknown>
  return (
    Object.keys(fields).every((key) => Object.hasOwn(defaultPageDateFormat, key)) &&
    dateLocales.some(locale => locale === fields.locale) &&
    (fields.hourCycle === 'h12' || fields.hourCycle === 'h23') &&
    pageDateParts.every((part) => typeof fields[part] === 'boolean') &&
    pageDateParts.some((part) => fields[part] === true)
  )
}

export function formatPageDate(value: string | Date, format: PageDateFormat, timeZone?: string) {
  const instant = typeof value === 'string' ? new Date(value) : value
  if (!Number.isFinite(instant.getTime())) return { date: '', time: '' }
  const print = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(format.locale, { ...options, timeZone }).format(instant)

  let calendar = ''
  if (format.day && format.year && !format.month) {
    // ICU falls back to strings like "2024 (dia: 30)" for this sparse combination.
    calendar = [print({ day: 'numeric' }), print({ year: 'numeric' })].join(' · ')
  } else if (format.day || format.month || format.year) {
    calendar = print({
      day: format.day ? 'numeric' : undefined,
      month: format.month ? 'long' : undefined,
      year: format.year ? 'numeric' : undefined,
    })
  }
  const weekday = format.weekday ? print({ weekday: 'long' }) : ''
  const date = format.locale === 'ja-JP' && calendar && weekday ? calendar + '（' + weekday + '）'
    : format.locale === 'zh-CN' ? [calendar, weekday].filter(Boolean).join(' ')
    : [weekday, calendar].filter(Boolean).join(', ')
  const time = format.time
    ? print({
        hour: format.hourCycle === 'h23' ? '2-digit' : 'numeric',
        minute: '2-digit',
        hourCycle: format.hourCycle,
      })
    : ''
  return {
    date: date.charAt(0).toLocaleUpperCase(format.locale) + date.slice(1),
    time,
  }
}
