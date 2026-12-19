/** Calendar days follow the local civil date, including for notes created near midnight. */
export function dayKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return year + '-' + month + '-' + String(date.getDate()).padStart(2, '0')
}

export function localDate(key: string): Date {
  // An explicit local time avoids UTC parsing and daylight-saving gaps at midnight.
  const date = new Date(key + 'T12:00:00')
  return dayKey(date) === key ? date : new Date(NaN)
}

export function moveDay(date: Date, days: number): Date {
  const result = new Date(date)
  result.setHours(12, 0, 0, 0)
  result.setDate(date.getDate() + days)
  return result
}

export function moveMonth(date: Date, months: number): Date {
  const result = moveDay(date, 0)
  // Day zero of the following month is the last day of the target month.
  result.setMonth(date.getMonth() + months + 1, 0)
  result.setDate(Math.min(date.getDate(), result.getDate()))
  return result
}

export function weekStart(date: Date, sundayFirst: boolean): Date {
  const offset = (date.getDay() + (sundayFirst ? 0 : 6)) % 7
  return moveDay(date, -offset)
}

export function monthGrid(date: Date, sundayFirst: boolean): Date[] {
  const first = weekStart(moveDay(date, 1 - date.getDate()), sundayFirst)
  return Array.from({ length: 42 }, (_, index) => moveDay(first, index))
}
