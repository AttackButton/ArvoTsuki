// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { hash } from '../electron/recovery'
import { Library } from '../electron/storage'

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, rename: vi.fn(fs.rename) }
})

let root: string, lib: Library
const file = (name: string) => join(root, name + '.json')
const restart = async () => {
  await lib.close()
  lib = await Library.open(root)
}
const damaged = async (name: string) => {
  const files = (await readdir(root)).filter(f => f.startsWith(name + '.invalid-'))
  expect(files).toHaveLength(1)
  return readFile(join(root, files[0]))
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-settings-'))
  lib = await Library.open(root)
})
afterEach(async () => {
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

it('recupera o posicionamento à direita e os ajustes por nota sem regravar as preferências gerais', async () => {
  const id = (await lib.preferences()).lastPageId!
  const layout = { pageAlignment: 'left', pageWidth: 975, pageWidthMode: 'full' } as const
  const patch = { pageAlignment: 'right', pageWidthMode: 'auto', pageLayoutOverrides: { [id]: layout } } as const
  await lib.setPreferences({ ...patch, pageWidth: 688, theme: 'light' })
  const original = await readFile(file('preferences'))
  const invalid = JSON.stringify({ ...patch, pageLayoutOverrides: { [id]: { ...layout, pageWidth: 5 } } })
  await writeFile(file('page-layout'), invalid)
  await restart()
  expect(await damaged('page-layout')).toEqual(Buffer.from(invalid))
  expect(await lib.preferences()).toMatchObject({ ...patch, pageWidth: 688, theme: 'light' })
  expect(await readFile(file('preferences'))).toEqual(original)
  await restart()
  expect(lib.preferenceWarning).toBeNull()
  expect(await lib.preferences()).toMatchObject(patch)
})

it('guarda cores e símbolos das divisões separadamente e recupera a última cor válida', async () => {
  expect(await lib.preferences()).toMatchObject({ splitColors: true, splitGlyphs: true, splitFirstColor: '#c65362' })
  const appearance = { splitColors: false, splitGlyphs: true, splitFirstColor: '#A590de' }
  await lib.setPreferences({ ...appearance, theme: 'light' })
  const general = JSON.parse(await readFile(file('preferences'), 'utf8'))
  for (const key of Object.keys(appearance)) expect(general).not.toHaveProperty(key)
  expect(JSON.parse(await readFile(file('split-preferences'), 'utf8'))).toEqual(appearance)
  await restart()
  expect(await lib.preferences()).toMatchObject(appearance)
  for (const [key, value] of Object.entries({ splitColors: 'true', splitGlyphs: 0, splitFirstColor: '#123' })) {
    await expect(lib.setPreferences({ [key]: value })).rejects.toThrow(key)
  }
  const invalid = JSON.stringify({ ...appearance, splitFirstColor: 'red' })
  await writeFile(file('split-preferences'), invalid)
  await restart()
  expect(await lib.preferences()).toMatchObject(appearance)
  expect(await damaged('split-preferences')).toEqual(Buffer.from(invalid))
})

it('separa as escolhas de edição Markdown da prévia e só grava originais automaticamente quando autorizado', async () => {
  const initial = { markdownAutoEdit: true, markdownAutoSaveLinked: false }
  expect(await lib.preferences()).toMatchObject(initial)
  await lib.setPreferences({ previewText: false, theme: 'light' })
  const previews = await readFile(file('document-previews'))
  const general = await readFile(file('preferences'))
  await lib.setPreferences({ markdownAutoSaveLinked: true })
  await restart()
  expect(await lib.preferences()).toMatchObject({ markdownAutoEdit: true, markdownAutoSaveLinked: true })
  await lib.setPreferences({ markdownAutoEdit: false })
  const choices = { markdownAutoEdit: false, markdownAutoSaveLinked: true }
  expect(JSON.parse(await readFile(file('markdown-editing'), 'utf8'))).toEqual(choices)
  expect(await readFile(file('document-previews'))).toEqual(previews)
  expect(await readFile(file('preferences'))).toEqual(general)
  for (const key of Object.keys(choices)) await expect(lib.setPreferences({ [key]: 'true' })).rejects.toThrow(key)
  await restart()
  expect(await lib.preferences()).toMatchObject({ ...choices, previewText: false })
  await unlink(file('markdown-editing'))
  await restart()
  expect(await lib.preferences()).toMatchObject({ ...initial, previewText: false })
  await writeFile(file('markdown-editing'), '{"markdownAutoSaveLinked":true}')
  await restart()
  expect(lib.preferenceWarning).toBeNull()
  expect(await lib.preferences()).toMatchObject({ markdownAutoEdit: true, markdownAutoSaveLinked: true, previewText: false })
})

it('valida e recupera as configurações do histórico sem reativar a captura automática', async () => {
  expect(await lib.preferences()).toMatchObject({
    versionHistoryEnabled: true, versionIntervalMinutes: 5, versionRetentionDays: 90, versionStorageMB: 256,
  })
  const patch = {
    versionHistoryEnabled: false, versionIntervalMinutes: 1, versionRetentionDays: 180, versionStorageMB: 1024,
  }
  await lib.setPreferences({ ...patch, theme: 'light' })
  const general = JSON.parse(await readFile(file('preferences'), 'utf8'))
  for (const [key, value] of Object.entries(patch)) {
    expect(general).not.toHaveProperty(key)
    await expect(lib.setPreferences({ [key]: String(value) })).rejects.toThrow(key)
  }
  await expect(lib.setPreferences({ versionIntervalMinutes: 2 })).rejects.toThrow('versionIntervalMinutes')
  await expect(lib.setPreferences({ versionRetentionDays: 0 })).rejects.toThrow('versionRetentionDays')
  await expect(lib.setPreferences({ versionStorageMB: 500 })).rejects.toThrow('versionStorageMB')
  expect(JSON.parse(await readFile(file('version-history'), 'utf8'))).toEqual(patch)
  await restart()
  expect(await lib.preferences()).toMatchObject(patch)
  const invalid = '{"versionHistoryEnabled":true,"versionIntervalMinutes":-1}'
  await writeFile(file('version-history'), invalid)
  await restart()
  expect(await lib.preferences()).toMatchObject(patch)
  expect(await damaged('version-history')).toEqual(Buffer.from(invalid))
})

it('recupera o último arquivo válido de cada grupo e mantém intactos os bytes inválidos', async () => {
  const page = (await lib.preferences()).lastPageId!
  const patch = { shortcuts: { link: 'Alt+k' }, theme: 'light' as const, openPageIds: [page], confirmTableDeletion: false }
  await lib.setPreferences(patch)
  const general = await readFile(file('preferences'))
  const truncated = general.subarray(0, 44)
  const invalid = Buffer.from('{"confirmTableDeletion":"sim"}')
  await writeFile(file('preferences'), truncated)
  await writeFile(file('table-editing'), invalid)
  await restart()
  expect(await lib.preferences()).toMatchObject(patch)
  expect(lib.preferenceWarning).toContain('última cópia válida')
  expect(lib.preferenceWarning).toContain('preferences.json')
  expect(lib.preferenceWarning).toContain('table-editing.json')
  expect(await damaged('preferences')).toEqual(truncated)
  expect(await damaged('table-editing')).toEqual(invalid)
  expect(await readFile(file('preferences'))).toEqual(general)
  await restart()
  expect(lib.preferenceWarning).toBeNull()
  expect(await lib.preferences()).toMatchObject(patch)
})

it('atualiza a cópia após uma edição externa válida e não interpreta UTF-8 inválido como caractere de substituição', async () => {
  await lib.setPreferences({ fontFamily: 'Inter' })
  const valid = '{"fontFamily":"Outra fonte"}'
  await writeFile(file('preferences'), valid)
  await restart()
  expect(lib.preferenceWarning).toBeNull()
  const invalid = Buffer.concat([Buffer.from('{"fontFamily":"'), Buffer.from([0xff]), Buffer.from('"}')])
  await writeFile(file('preferences'), invalid)
  await restart()
  expect(await damaged('preferences')).toEqual(invalid)
  expect((await lib.preferences()).fontFamily).toBe('Outra fonte')
  expect(await readFile(file('preferences'), 'utf8')).toBe(valid)
})

it('respeita a remoção intencional do JSON sem reutilizar uma permissão antiga mais tarde', async () => {
  await lib.setPreferences({ enableConversationImport: true })
  await unlink(file('conversation-import'))
  await restart()
  expect((await lib.preferences()).enableConversationImport).toBe(false)
  expect(lib.preferenceWarning).toBeNull()
  await writeFile(file('conversation-import'), '{')
  await restart()
  expect((await lib.preferences()).enableConversationImport).toBe(false)
  expect(lib.preferenceWarning).toContain('configurações padrão')
  expect(await damaged('conversation-import')).toEqual(Buffer.from('{'))
})

it.each([
  ['integridade incorreta', '{"theme":"light"}', '0'.repeat(64)],
  ['opção incompatível', '{"theme":"purple"}', hash('{"theme":"purple"}')],
])('não aplica cópia com %s', async (_, content, digest) => {
  await lib.setPreferences({ theme: 'light', confirmTableDeletion: false })
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try {
    db.prepare("UPDATE preference_backups SET content=?,digest=? WHERE name='preferences'").run(content, digest)
  } finally { db.close() }
  await writeFile(file('preferences'), '{}[')
  await restart()
  expect(await lib.preferences()).toMatchObject({ theme: 'dark', confirmTableDeletion: false })
  expect(lib.preferenceWarning).toContain('configurações padrão')
  expect(await damaged('preferences')).toEqual(Buffer.from('{}['))
})

it('não promove uma configuração parcial quando uma gravação combinada falha', async () => {
  await lib.setPreferences({ theme: 'light', confirmTableDeletion: false })
  const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  vi.mocked(rename).mockImplementation(async (from, to) => {
    if (to === file('preferences')) throw Error('Destino ocupado')
    await fs.rename(from, to)
  })
  try {
    await expect(lib.setPreferences({ theme: 'dark', confirmTableDeletion: true })).rejects.toThrow('Destino ocupado')
  } finally { vi.mocked(rename).mockImplementation(fs.rename) }
  await lib.saveBounds({ x: 0, y: 0, width: 1200, height: 720 })
  await writeFile(file('table-editing'), '')
  await writeFile(file('preferences'), '')
  await restart()
  expect(await lib.preferences()).toMatchObject({ theme: 'light', confirmTableDeletion: false })
})

it('não restaura uma permissão revogada se a atualização da cópia de segurança falhar', async () => {
  await lib.setPreferences({ enableConversationImport: true, downloadConversationImages: true })
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try {
    db.exec("CREATE TRIGGER fail_copy BEFORE UPDATE ON preference_backups BEGIN SELECT RAISE(ABORT,'Falha'); END")
  } finally { db.close() }
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const revoked = { enableConversationImport: false, downloadConversationImages: false }
  try { await lib.setPreferences(revoked) } finally { warning.mockRestore() }
  expect(lib.preferenceWarning).toContain('Não foi possível atualizar')
  expect(JSON.parse(await readFile(file('conversation-import'), 'utf8'))).toEqual(revoked)
  await writeFile(file('conversation-import'), '')
  await restart()
  expect(await lib.preferences()).toMatchObject(revoked)
  expect(lib.preferenceWarning).toContain('configurações padrão')
})

it('aceita a geometria antiga e recupera a maximização se o valor salvo for inválido', async () => {
  const normal = { x: 75, y: 5, width: 1150, height: 680 }
  await writeFile(file('window'), JSON.stringify(normal))
  expect(await lib.getBounds()).toEqual(normal)
  await lib.saveBounds({ ...normal, maximized: true })
  await writeFile(file('window'), JSON.stringify({ ...normal, maximized: 'false' }))
  await restart()
  expect(await lib.getBounds()).toEqual({ ...normal, maximized: true })
  expect(lib.preferenceWarning).toContain('window.json')
})

it('não regrava cópias sem alterações e recupera a última posição da janela', async () => {
  const bounds = { x: 75, y: 5, width: 1150, height: 680 }
  await lib.saveBounds(bounds)
  await lib.setPreferences({ theme: 'light' })
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try {
    db.exec("CREATE TRIGGER unchanged BEFORE UPDATE ON preference_backups BEGIN SELECT RAISE(ABORT,'Cópia repetida'); END")
  } finally { db.close() }
  await restart()
  expect(await lib.getBounds()).toEqual(bounds)
  expect(lib.preferenceWarning).toBeNull()
  await writeFile(file('window'), '{"x":0,"y":0,"width":1,"height":1}')
  await restart()
  expect(await lib.getBounds()).toEqual(bounds)
  expect(lib.preferenceWarning).toContain('window.json')
  expect(await damaged('window')).toEqual(Buffer.from('{"x":0,"y":0,"width":1,"height":1}'))
  expect(JSON.parse(await readFile(file('window'), 'utf8'))).toEqual(bounds)
})
