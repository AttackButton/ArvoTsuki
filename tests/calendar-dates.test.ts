// @vitest-environment node
import { expect, it } from 'vitest'
import { dayKey, localDate, monthGrid, moveDay, moveMonth, weekStart } from '../src/plugins/calendar/dates'

it('mantém o dia local da criação e representa cada dia ao meio-dia', () => {
  expect(dayKey(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31')
  expect(dayKey(new Date(2027, 0, 1, 0, 1))).toBe('2027-01-01')
  for (const day of ['0001-01-01', '0099-07-10', '2000-02-29', '9999-12-31']) {
    const date = localDate(day)
    expect(dayKey(date)).toBe(day)
    expect(date.getHours()).toBe(12)
  }
  expect(localDate('2026-02-29').getTime()).toBeNaN()
})

it.each([
  ['2018-11-03', 1, '2018-11-04'], // São Paulo advanced its clocks at midnight.
  ['2019-02-17', -1, '2019-02-16'],
  ['2024-02-28', 1, '2024-02-29'],
  ['2024-12-28', 7, '2025-01-04'],
  ['2026-01-01', -1, '2025-12-31'],
] as const)('avança dias a partir de %s sem acumular desvios de horário', (from, days, to) => {
  const date = localDate(from)
  expect(moveDay(date, days)).toEqual(localDate(to))
  expect(dayKey(date)).toBe(from)
})

it.each([
  ['2024-01-31', 1, '2024-02-29'],
  ['2024-02-29', 12, '2025-02-28'],
  ['2100-03-31', -1, '2100-02-28'],
  ['2000-03-31', -1, '2000-02-29'],
  ['2026-12-31', 1, '2027-01-31'],
  ['2026-01-09', -13, '2024-12-09'],
] as const)('muda o mês de %s por %i, limitando o dia ao fim do mês', (from, months, to) => {
  const date = localDate(from)
  expect(moveMonth(date, months)).toEqual(localDate(to))
  expect(dayKey(date)).toBe(from)
})

it('inclui o domingo na semana correta ao mudar o primeiro dia', () => {
  const sunday = localDate('2026-03-01')
  expect(weekStart(sunday, true)).toEqual(sunday)
  expect(weekStart(sunday, false)).toEqual(localDate('2026-02-23'))
})

it.each([
  ['2026-12-15', false, '2026-11-30', '2027-01-10', 31],
  ['2026-12-15', true, '2026-11-29', '2027-01-09', 31],
  ['2024-02-29', false, '2024-01-29', '2024-03-10', 29],
  ['2026-02-07', true, '2026-02-01', '2026-03-14', 28],
] as const)('preenche seis semanas de %s com os dias vizinhos', (key, sundayFirst, start, end, count) => {
  const date = localDate(key)
  const grid = monthGrid(date, sundayFirst)
  expect(grid).toHaveLength(42)
  expect(grid[0]).toEqual(localDate(start))
  expect(grid[41]).toEqual(localDate(end))
  expect(new Set(grid.map(dayKey)).size).toBe(42)
  expect(grid.filter(day => day.getMonth() === date.getMonth())).toHaveLength(count)
  expect(dayKey(date)).toBe(key)
})
