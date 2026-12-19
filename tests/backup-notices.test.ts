// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startupBackupNotice } from '../electron/backup-notices'
import { Library } from '../electron/storage'

let root: string, library: Library
const time = (date: string) => new Date(date + 'T12:00:00').getTime()
const startup = (date: string, drive: Parameters<typeof startupBackupNotice>[1] = null) =>
  startupBackupNotice(library, drive, time(date))

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-notice-'))
  library = await Library.open(root)
})
afterEach(async () => {
  await library.close()
  await rm(root, { recursive: true, force: true })
})

it('exibe o convite só uma vez e espaça os lembretes após dois adiamentos', async () => {
  expect(await startup('2027-12-31')).toBe('intro')
  expect(await startup('2027-12-31')).toBeNull()
  await library.close()
  library = await Library.open(root)
  expect(await startup('2028-02-28')).toBeNull()
  expect(await startup('2028-02-29')).toBe('setup')
  expect(await startup('2028-04-28')).toBeNull()
  expect(await startup('2028-04-29')).toBe('setup')
  expect(await startup('2028-06-29')).toBeNull()
  expect(await startup('2028-10-29')).toBe('setup')
  expect(await startup('2030-12-31')).toBe('setup')
  expect(await startup('2031-01-01')).toBeNull()
})

it('inicia o prazo na atualização e usa o intervalo fixo mesmo após dois avisos', async () => {
  await library.close()
  library = await Library.open(root)
  expect(await startup('2026-12-31')).toBeNull()
  await library.setPreferences({ backupSetupMonths: 2 })
  expect(await startup('2027-02-28')).toBe('setup')
  expect(await startup('2027-04-28')).toBe('setup')
  expect(await startup('2027-06-28')).toBe('setup')
  await library.setPreferences({ backupSetupReminder: false })
  expect(await startup('2028-12-31')).toBeNull()
})

it('consulta a unidade somente no vencimento de um lembrete ativo e reinicia o prazo ao desativar o backup', async () => {
  const check = vi.fn(async () => 'same-disk' as const)
  expect(await startup('2027-01-01', check)).toBeNull()
  expect(await startup('2027-12-31', check)).toBeNull()
  expect(check).not.toHaveBeenCalled()
  expect(await startup('2028-01-01', check)).toBe('same-disk')
  await library.setPreferences({ backupDriveReminder: false, backupDriveMonths: 6 })
  expect(await startup('2028-07-01', check)).toBeNull()
  expect(check).toHaveBeenCalledTimes(1)
  await library.setPreferences({ backupDriveReminder: true })
  expect(await startup('2028-07-01', check)).toBe('same-disk')
  expect(await startup('2029-02-08')).toBeNull()
  expect(await startup('2029-04-08')).toBe('setup')
})

it('não afirma que o disco é o mesmo quando não consegue confirmar', async () => {
  await startup('2026-05-01', async () => 'different')
  expect(await startup('2027-05-01', async () => 'different')).toBeNull()
  expect(await startup('2028-05-01', async () => 'unknown')).toBeNull()
  expect(await startup('2028-05-02', async () => 'same-volume')).toBe('same-volume')
})

it('reinicia um prazo inválido ou futuro sem repetir o convite para uma biblioteca existente', async () => {
  await library.close()
  library = await Library.open(root)
  const file = join(root, 'backup-notice.json')
  await writeFile(file, '{')
  expect(await startup('2029-01-01')).toBeNull()
  expect(await startup('2027-01-01')).toBeNull()
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
    configured: false, last: time('2027-01-01'), shownCount: 0,
  })
})
