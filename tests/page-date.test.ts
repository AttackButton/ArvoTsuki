// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { defaultPageDateFormat, formatPageDate, isPageDateFormat, pageDateParts } from '../src/shared/page-date'

const instant = '2024-07-30T16:28:00.000Z'
const none = { ...defaultPageDateFormat, weekday: false, day: false, month: false, year: false, time: false }

describe('data e hora da página', () => {
  it.each([
    ['pt-BR', 'Terça-feira, 30 de julho de 2024'],
    ['en-US', 'Tuesday, July 30, 2024'],
    ['en-GB', 'Tuesday, 30 July 2024'],
    ['ja-JP', '2024年7月30日（火曜日）'],
  ] as const)('usa o idioma e a ordem regional de %s', (locale, date) => {
    expect(formatPageDate(instant, { ...defaultPageDateFormat, locale }, 'UTC')).toEqual({ date, time: '16:28' })
  })

  it.each([
    ['weekday', 'Terça-feira', ''],
    ['day', '30', ''],
    ['month', 'Julho', ''],
    ['year', '2024', ''],
    ['time', '', '16:28'],
  ] as const)('exibe somente %s', (part, date, time) => {
    expect(formatPageDate(instant, { ...none, [part]: true }, 'UTC')).toEqual({ date, time })
  })

  it('mantém as datas parciais legíveis', () => {
    expect(formatPageDate(instant, { ...none, locale: 'ja-JP', weekday: true }, 'UTC').date).toBe('火曜日')
    expect(formatPageDate(instant, { ...none, locale: 'ja-JP', month: true }, 'UTC').date).toBe('7月')
    expect(formatPageDate(instant, { ...none, day: true, year: true }, 'UTC').date).toBe('30 · 2024')
    expect(formatPageDate(instant, { ...none, weekday: true, month: true }, 'UTC').date).toBe('Terça-feira, julho')
    expect(formatPageDate(instant, { ...none, day: true, month: true }, 'UTC').date).toBe('30 de julho')
    expect(formatPageDate(instant, { ...none, month: true, year: true }, 'UTC').date).toBe('Julho de 2024')
  })

  it('usa o mesmo fuso na data e na hora ao cruzar a meia-noite', () => {
    const nextDay = new Date('2024-07-31T00:28:00Z')
    expect(formatPageDate(nextDay, defaultPageDateFormat, 'America/Sao_Paulo')).toEqual({
      date: 'Terça-feira, 30 de julho de 2024', time: '21:28',
    })
    expect(formatPageDate(nextDay, defaultPageDateFormat, 'UTC')).toEqual({
      date: 'Quarta-feira, 31 de julho de 2024', time: '00:28',
    })
  })

  it('permite relógio de 12 horas independente da região e trata a meia-noite', () => {
    const format = { ...none, time: true, locale: 'en-US', hourCycle: 'h12' } as const
    expect(formatPageDate(instant, format, 'UTC').time).toMatch(/^4:28\sPM$/)
    expect(formatPageDate('2024-07-31T00:28:00Z', format, 'UTC').time).toMatch(/^12:28\sAM$/)
  })

  it('aceita qualquer combinação com pelo menos uma parte e rejeita configurações malformadas', () => {
    for (let mask = 1; mask < 2 ** pageDateParts.length; mask++) {
      const format = { ...none }
      pageDateParts.forEach((part, index) => { format[part] = !!(mask & (1 << index)) })
      expect(isPageDateFormat(format)).toBe(true)
    }
    for (const value of [
      none, null, [], { ...defaultPageDateFormat, locale: 'xx' }, { ...defaultPageDateFormat, hourCycle: 'h24' },
      { ...defaultPageDateFormat, time: 1 }, { ...defaultPageDateFormat, day: undefined },
      { ...defaultPageDateFormat, seconds: true },
    ]) expect(isPageDateFormat(value)).toBe(false)
  })

  it('omite o cabeçalho quando o instante é inválido', () => {
    expect(formatPageDate('inválido', defaultPageDateFormat)).toEqual({ date: '', time: '' })
  })
})
