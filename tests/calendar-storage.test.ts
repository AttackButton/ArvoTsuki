// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Library } from '../electron/storage'

let root: string, lib: Library
const file = () => join(root, 'calendar-dates.json')
const dates = async () => (await lib.preferences()).calendarDates
const reopen = async () => {
  await lib.close()
  lib = await Library.open(root)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-calendar-'))
  lib = await Library.open(root)
})
afterEach(async () => {
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

it('a data escolhida acompanha a nota, inclusive na Lixeira, sem mudar o Markdown ou a criação', async () => {
  const folder = await lib.create('notebook', null, 'Reuniões')
  const page = await lib.create('page', null, 'Roteiro', 'Preparar material')
  const original = await lib.readPage(page.id)
  const calendarDates = { [page.id]: '2028-02-29' }
  await lib.setPreferences({ calendarDates, theme: 'light' })
  expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual({ calendarDates })
  expect(JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))).not.toHaveProperty('calendarDates')
  await lib.rename(page.id, 'Pauta')
  await lib.move(page.id, folder.id, 0)
  await lib.remove(folder.id)
  await reopen()
  expect(await dates()).toEqual(calendarDates)
  await lib.restore(folder.id, null)
  expect(await dates()).toEqual(calendarDates)
  expect(await lib.readPage(page.id)).toEqual(original)
  await lib.setPreferences({ calendarDates: {} })
  await reopen()
  expect(await dates()).toEqual({})
})

it('aceita somente UUIDs de notas e datas civis reais sem horário ou fuso', async () => {
  const folder = await lib.create('notebook', null, 'Estudos')
  const page = await lib.create('page', folder.id, 'Agenda')
  const day = '2026-12-15'
  const calendarDates = { [page.id]: day }
  await lib.setPreferences({ calendarDates: { ...calendarDates, [folder.id]: day, [randomUUID()]: day } })
  expect(await dates()).toEqual(calendarDates)
  for (const invalid of ['2026-02-29', '2026-02-30', '2024-13-01', '0000-01-01', '2026-1-2', day + 'T00:00:00Z', '']) {
    await expect(lib.setPreferences({ calendarDates: { [page.id]: invalid } })).rejects.toThrow('calendarDates')
  }
  await expect(lib.setPreferences({ calendarDates: { invalido: day } })).rejects.toThrow('calendarDates')
  await reopen()
  expect(await dates()).toEqual(calendarDates)
})

it('elimina apenas as datas das notas excluídas definitivamente, com ou sem Lixeira', async () => {
  const first = await lib.create('page', null, 'Primeira')
  const second = await lib.create('page', null, 'Segunda')
  const calendarDates = { [first.id]: '2026-01-01', [second.id]: '2027-02-01' }
  await lib.setPreferences({ calendarDates })
  await lib.remove(first.id)
  await lib.purgeTrash(first.id)
  expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual({ calendarDates: { [second.id]: '2027-02-01' } })
  await lib.setPreferences({ useTrash: false, calendarDates })
  expect(await dates()).toEqual({ [second.id]: '2027-02-01' })
  await lib.removeMany([second.id], false)
  expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual({ calendarDates: {} })
  await reopen()
  expect(await dates()).toEqual({})
})

it('inclui as datas no backup e recupera a cópia válida quando o arquivo é danificado', async () => {
  const page = await lib.create('page', null, 'Consulta')
  const calendarDates = { [page.id]: '2026-12-31' }
  await lib.setPreferences({ calendarDates })
  const capture = await lib.captureBackup(new AbortController().signal)
  try {
    expect(JSON.parse(await readFile(join(capture.directory, 'calendar-dates.json'), 'utf8'))).toEqual({ calendarDates })
  } finally { await capture.dispose() }
  const damaged = JSON.stringify({ calendarDates: { [page.id]: '2026-12-32' } })
  await writeFile(file(), damaged)
  await reopen()
  expect(lib.preferenceWarning).toContain('calendar-dates.json')
  expect(await dates()).toEqual(calendarDates)
  const saved = (await readdir(root)).find(name => name.startsWith('calendar-dates.invalid-'))!
  expect(await readFile(join(root, saved), 'utf8')).toBe(damaged)
})
