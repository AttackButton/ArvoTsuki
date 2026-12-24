// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { copyBackup } from '../electron/backup-copy'
import { LibraryCatalog } from '../electron/library-catalog'
import { Library } from '../electron/storage'
import { getLanguage, setLanguage } from '../src/i18n'

let root: string, base: string, file: string
let list: LibraryCatalog
const language = getLanguage()

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'library-catalog-')))
  base = join(root, 'profile')
  file = join(base, 'library-catalog.json')
  list = await LibraryCatalog.open(base)
})
afterEach(async () => {
  setLanguage(language)
  await rm(root, { recursive: true, force: true })
})

async function init(path: string) {
  const lib = await Library.open(path)
  await lib.close()
}

const separate = { separateOriginal: true }

it('vincula os agendamentos locais à pasta gerenciada e não só ao seu nome', async () => {
  expect(list.localBackupKey).toBeUndefined()
  list = await LibraryCatalog.open(base, separate)
  const original = list.current
  await init(original.path)
  const key = list.localBackupKey
  expect(key).toMatch(/^[a-f0-9]{64}$/)
  await list.rename(original.id, 'Pessoal')
  expect((await LibraryCatalog.open(base, separate)).localBackupKey).toBe(key)
  const sibling = await list.create('Trabalho')
  await list.activate(sibling.id)
  expect(list.localBackupKey).toBeDefined()
  expect(list.localBackupKey).not.toBe(key)
  const external = await list.create('Externa', root)
  await list.activate(external.id)
  expect(list.localBackupKey).toBeUndefined()
  await list.activate(original.id)
  await rename(original.path, join(root, 'anterior'))
  expect((await LibraryCatalog.open(base, separate)).localBackupKey).not.toBe(key)
})

it('cria a original e as demais bibliotecas lado a lado, mantendo o catálogo no perfil', async () => {
  list = await LibraryCatalog.open(base, separate)
  const original = list.current
  const managed = join(base, 'libraries')
  expect(original).toMatchObject({ id: 'original', original: true, path: join(managed, 'original') })
  // The library lock needs this folder before opening the database.
  expect(await readdir(original.path)).toEqual([])
  expect(await list.resolve(original.id)).toEqual(original)
  await init(original.path)
  expect(await list.register(original.path)).toEqual(original)
  const other = await list.create('Trabalho')
  expect(other.path).toBe(join(managed, 'Trabalho'))
  await list.activate(other.id)
  expect((await readdir(base)).sort()).toEqual(['libraries', 'library-catalog.json'])
  list = await LibraryCatalog.open(base, separate)
  expect(list.current).toEqual(other)
  await list.activate(original.id)
  expect(list.current).toEqual(original)
  await list.forget(other.id)
  expect((await list.register(other.path)).path).toBe(other.path)
  const external = await list.create('Estudos', root)
  expect(external.path).toBe(join(root, 'Estudos'))
  expect((await LibraryCatalog.open(base, separate)).current).toEqual(original)
})

it('recusa separar uma biblioteca já existente no perfil ou criar a original dentro de outra', async () => {
  await init(base)
  const before = await readdir(base)
  await expect(LibraryCatalog.open(base, separate)).rejects.toThrow(/segurança/)
  expect(await readdir(base)).toEqual(before)
  expect((await LibraryCatalog.open(base)).current.path).toBe(base)
  const managed = join(root, 'outro', 'libraries')
  await init(managed)
  await expect(LibraryCatalog.open(join(root, 'outro'), separate)).rejects.toThrow(/segurança/)
  expect(await readdir(managed)).not.toContain('original')
  await expect(LibraryCatalog.open(join(base, 'assets'), separate)).rejects.toThrow(/segurança/)
  expect(await readdir(join(base, 'assets'))).not.toContain('libraries')
})

it('preserva a recuperação de um perfil antigo mesmo se o banco estiver ausente', async () => {
  const recovery = join(base, 'pages', '.recovery')
  await mkdir(recovery, { recursive: true })
  await writeFile(join(recovery, 'nota.pending'), 'rascunho')
  await expect(LibraryCatalog.open(base, separate)).rejects.toThrow()
  expect(await readdir(base)).toEqual(['pages'])
  expect(await readFile(join(recovery, 'nota.pending'), 'utf8')).toBe('rascunho')
})

it('reserva a raiz do perfil separado e impede sobreposição com qualquer biblioteca', async () => {
  list = await LibraryCatalog.open(base, separate)
  const original = list.current
  await init(original.path)
  const privateFolder = join(base, 'markdown-drafts')
  await init(privateFolder)
  await expect(list.register(privateFolder)).rejects.toThrow(/segurança/)
  await expect(list.register(root)).rejects.toThrow(/segurança/)
  await expect(list.create('original')).rejects.toThrow(/segurança/)
  for (const parent of [base, privateFolder, original.path, join(original.path, 'assets')])
    await expect(list.create('Nova', parent)).rejects.toThrow(/segurança/)
  expect(list.state().entries).toEqual([original])
})

it('rejeita uma pasta privada indicada pela seleção gravada no catálogo', async () => {
  list = await LibraryCatalog.open(base, separate)
  await init(list.current.path)
  const other = await list.create('Pessoal', root)
  await list.activate(other.id)
  const destination = join(base, 'markdown-recovery')
  await rename(other.path, destination)
  const catalog = JSON.parse(await readFile(file, 'utf8'))
  catalog.folders[0].path = destination
  await writeFile(file, JSON.stringify(catalog))
  list = await LibraryCatalog.open(base, separate)
  expect(list.current.original).toBe(true)
  expect(list.state().warning).toContain('Pessoal')
  await expect(list.resolve(other.id)).rejects.toThrow()
})

it.skipIf(process.platform === 'win32')('bloqueia links no perfil separado, na original e em seus arquivos', async () => {
  const target = join(root, 'destino')
  const alias = join(root, 'atalho')
  const managed = join(base, 'libraries')
  const original = join(managed, 'original')
  await mkdir(target)
  await symlink(target, alias)
  await expect(LibraryCatalog.open(alias, separate)).rejects.toThrow()
  await symlink(target, managed)
  await expect(LibraryCatalog.open(base, separate)).rejects.toThrow()
  await rm(managed)
  await mkdir(managed)
  await symlink(target, original)
  await expect(LibraryCatalog.open(base, separate)).rejects.toThrow()
  expect(await readdir(target)).toEqual([])
  await rm(original)
  list = await LibraryCatalog.open(base, separate)
  await init(target)
  const redirected = join(managed, 'Externa')
  await symlink(target, redirected)
  await expect(list.create('Nova', redirected)).rejects.toThrow()
  await expect(list.register(redirected)).rejects.toThrow()
  for (const name of ['pages', 'assets', 'trash', 'library.sqlite', 'library.sqlite-wal']) {
    const path = join(original, name)
    await symlink(join(target, name), path)
    await expect(LibraryCatalog.open(base, separate)).rejects.toThrow()
    await expect(list.resolve('original')).rejects.toThrow()
    await rm(path)
  }
})

it('usa o perfil original sem exigir um catálogo anterior nem gravar o nome padrão traduzido', async () => {
  const entry = list.current
  expect(entry).toMatchObject({ path: base, original: true, name: 'Minha biblioteca' })
  expect(await list.resolve(entry.id)).toEqual(entry)
  expect(await readdir(base)).toEqual([])
  await init(base)
  await list.create('Universidade')
  setLanguage('en')
  expect(list.current.name).toBe('My library')
  await list.rename(entry.id, 'Pessoal')
  expect((await LibraryCatalog.open(base)).current.name).toBe('Pessoal')
})

it('reconhece o perfil anterior sem catálogo e não altera os arquivos da biblioteca', async () => {
  const legacy = await Library.open(base)
  const page = await legacy.create('page', null, 'Rascunho', 'antes da atualização')
  await legacy.close()
  const before = await readFile(join(base, 'library.sqlite'))
  const markdown = await readFile(join(base, 'pages', page.id + '.md'))
  const files = await readdir(base)
  expect(files).not.toContain('library-catalog.json')
  const upgraded = await LibraryCatalog.open(base)
  expect(upgraded.current).toMatchObject({ original: true, path: base })
  expect(await upgraded.register(base)).toEqual(upgraded.current)
  expect(upgraded.state().warning).toBeUndefined()
  expect(await readdir(base)).toEqual(files)
  expect(await readFile(join(base, 'library.sqlite'))).toEqual(before)
  expect(await readFile(join(base, 'pages', page.id + '.md'))).toEqual(markdown)
})

it('mantém o apelido definido pelo usuário quando a tradução do nome original coincide com ele', async () => {
  const extra = await list.create('My library')
  setLanguage('en')
  expect(list.current.name).toBe('My library (2)')
  expect((await list.resolve(extra.id)).name).toBe('My library')
  setLanguage('pt-BR')
  expect(list.current.name).toBe('Minha biblioteca')
})

it('cria uma biblioteca vazia e preserva notas e preferências independentes entre trocas e reinícios', async () => {
  const original = list.current
  const first = await Library.open(base)
  const firstNote = await first.create('page', null, 'Esboço', 'do perfil original')
  await first.setPreferences({ theme: 'light' })
  const other = await list.create('  Pós-graduação  ')
  expect(other).toMatchObject({ original: false, path: join(base, 'libraries', 'Pós-graduação') })
  expect(list.current).toEqual(original)
  await first.close()
  await list.activate(other.id)
  const second = await Library.open(other.path)
  try {
    expect(await second.list()).toEqual([])
    await second.setPreferences({ theme: 'dark' })
    await second.create('page', null, 'Esboço', 'da faculdade')
  } finally { await second.close() }
  list = await LibraryCatalog.open(base)
  expect(list.current).toEqual(other)
  await list.rename(other.id, 'Faculdade')
  expect(list.current).toEqual({ ...other, name: 'Faculdade' })
  await expect(list.forget(other.id)).rejects.toThrow()
  await expect(list.forget(original.id)).rejects.toThrow()
  await list.activate(original.id)
  const reopened = await Library.open(base)
  try {
    expect((await reopened.preferences()).theme).toBe('light')
    expect((await reopened.readPage(firstNote.id)).markdown).toBe('do perfil original')
    const backup = await reopened.captureBackup(new AbortController().signal)
    try {
      const entries = await readdir(backup.directory)
      expect(entries).not.toContain('library-catalog.json')
      expect(entries).not.toContain('libraries')
    } finally { await backup.dispose() }
  } finally { await reopened.close() }
  await list.forget(other.id)
  expect((await LibraryCatalog.open(base)).state().entries).toEqual([original])
  const stored = await Library.open(other.path)
  try {
    const [note] = await stored.list()
    expect((await stored.readPage(note.id)).markdown).toBe('da faculdade')
    expect((await stored.preferences()).theme).toBe('dark')
  } finally { await stored.close() }
  expect((await list.register(other.path)).path).toBe(other.path)
})

it('abre exatamente o banco escolhido em outro perfil e ignora a seleção gravada naquele perfil', async () => {
  const external = join(root, 'Outra pasta')
  await init(external)
  const other = await LibraryCatalog.open(external)
  const work = await other.create('Trabalho')
  await other.activate(work.id)
  const before = await readdir(external)
  const linked = await list.register(external)
  expect(linked.path).toBe(external)
  expect(await list.register(external)).toEqual(linked)
  await list.activate(linked.id)
  expect((await LibraryCatalog.open(base)).current.path).toBe(external)
  expect((await LibraryCatalog.open(external)).current.path).toBe(work.path)
  expect(await readdir(external)).toEqual(before)
})

it('não sobrescreve pastas ou nomes e diferencia pastas homônimas ao registrar', async () => {
  const parent = join(root, 'Curso')
  await mkdir(parent)
  const one = await list.create('Aulas', parent)
  expect(one.path).toBe(join(parent, 'Aulas'))
  await expect(list.create('aULas')).rejects.toThrow(/esse nome/)
  await expect(list.rename(list.current.id, 'aulas')).rejects.toThrow(/esse nome/)
  await init(join(root, 'Aulas'))
  expect((await list.register(join(root, 'Aulas'))).name).toBe('Aulas (2)')
  await mkdir(join(parent, 'Pasta'))
  await expect(list.create('Pasta', parent)).rejects.toThrow(/já existe/)
  expect(await readdir(join(parent, 'Pasta'))).toEqual([])
  for (const invalid of ['.', '..', ' ../Notas ', 'a\\b', 'a:b', 'LPT1.txt', ' ', 'a'.repeat(81)])
    await expect(list.create(invalid)).rejects.toThrow()
  await expect(list.rename('inexistente', 'Teste')).rejects.toThrow()
  await expect(list.activate('inexistente')).rejects.toThrow()
  expect(list.current.original).toBe(true)
})

it.each(['', 'CREATE TABLE items (id INTEGER PRIMARY KEY)'])('não altera bancos SQLite sem o esquema da biblioteca (%s)', async sql => {
  const path = join(root, 'Inválida')
  await mkdir(path)
  await expect(list.register(path)).rejects.toThrow()
  expect(await readdir(path)).toEqual([])
  for (const name of ['assets', 'pages', 'trash']) await mkdir(join(path, name))
  const db = new DatabaseSync(join(path, 'library.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; ' + sql)
  db.close()
  const before = await readFile(join(path, 'library.sqlite'))
  const files = await readdir(path)
  await expect(list.register(path)).rejects.toThrow(/biblioteca válida/)
  expect(await readdir(path)).toEqual(files)
  expect(await readFile(join(path, 'library.sqlite'))).toEqual(before)
  expect(await readdir(base)).toEqual([])
})

it('rejeita backups do aplicativo, pastas internas e bibliotecas aninhadas', async () => {
  const source = await Library.open(base)
  try {
    const signal = new AbortController().signal
    const backup = await source.captureBackup(signal)
    try {
      const snapshot = await copyBackup(backup.directory, root, signal)
      await expect(list.register(backup.directory)).rejects.toThrow(/segurança/)
      await expect(list.register(snapshot)).rejects.toThrow(/segurança/)
      await expect(list.create('Nova', snapshot)).rejects.toThrow(/segurança/)
    } finally { await backup.dispose() }
  } finally { await source.close() }
  const other = await list.create('Teste')
  await expect(list.create('Inválida', join(base, 'assets'))).rejects.toThrow()
  await expect(list.create('Inválida', other.path)).rejects.toThrow()
  await expect(list.register(root)).rejects.toThrow()
  for (const name of ['.sample-partial-12345', '.backup-' + randomUUID(), 'incompleto.partial']) {
    const path = join(root, name)
    await init(path)
    await expect(list.register(path)).rejects.toThrow(/segurança/)
    await expect(list.create('Teste 2', path)).rejects.toThrow()
  }
})

it.skipIf(process.platform === 'win32')('deduplica aliases, verifica os subdiretórios e bloqueia desvios por links', async () => {
  const external = join(root, 'Pessoal')
  const link = join(root, 'Atalho')
  await init(external)
  await symlink(external, link)
  const registered = await list.register(link)
  expect(await list.register(external)).toEqual(registered)
  await symlink(external, join(base, 'libraries'))
  await expect(list.create('Redirecionada')).rejects.toThrow()
  const sidecar = join(external, 'library.sqlite-wal')
  await symlink(join(external, 'library.sqlite'), sidecar)
  await expect(list.resolve(registered.id)).rejects.toThrow()
  await rm(sidecar)
  expect(await list.resolve(registered.id)).toEqual(registered)
  await rename(join(external, 'pages'), join(external, 'guardadas'))
  await symlink(join(external, 'guardadas'), join(external, 'pages'))
  await expect(list.resolve(registered.id)).rejects.toThrow()
  expect(list.state().entries).toHaveLength(2)
})

it('volta à original em memória se a sessão estiver indisponível após a validação', async () => {
  await init(base)
  const original = list.current
  const other = await list.create('Pessoal')
  await list.activate(other.id)
  list = await LibraryCatalog.open(base)
  expect(list.current).toEqual(other)
  expect(list.fallbackToOriginal()).toEqual(original)
  expect(list.state().warning).toContain('Pessoal')
  expect((await LibraryCatalog.open(base)).current).toEqual(other)
})

it('não recria uma pasta ausente nem abre outra biblioteca em seu lugar', async () => {
  await init(base)
  const external = await list.create('Viagem', root)
  await list.activate(external.id)
  const before = await readFile(file)
  const moved = join(root, 'Guardada')
  await rename(external.path, moved)
  list = await LibraryCatalog.open(base)
  expect(list.current.original).toBe(true)
  expect(list.state().warning).toContain('Viagem')
  expect(list.state().entries).toContainEqual(external)
  await expect(list.activate(external.id)).rejects.toThrow()
  expect(await readdir(root)).not.toContain('Viagem')
  expect(await readFile(file)).toEqual(before)
  await init(external.path)
  await expect(list.resolve(external.id)).rejects.toThrow(/mudou/)
  await expect(list.register(external.path)).rejects.toThrow(/mudou/)
  await list.forget(external.id)
  const replacement = await list.register(external.path)
  expect(replacement.id).not.toBe(external.id)
  await list.activate(replacement.id)
  expect((await LibraryCatalog.open(base)).current).toEqual(replacement)
  const linked = await list.register(moved)
  await list.activate(linked.id)
  expect((await LibraryCatalog.open(base)).current.path).toBe(moved)
})

it('preserva os bytes de um catálogo inválido, mesmo ao reconstruir a lista', async () => {
  const damaged = Buffer.from([0xff, 0xfe, 0x00])
  await writeFile(file, damaged)
  list = await LibraryCatalog.open(base)
  expect(list.current.original).toBe(true)
  expect(list.state().warning).toContain('lista')
  expect(await readFile(file)).toEqual(damaged)
  await list.rename(list.current.id, 'Estudos')
  const saved = (await readdir(base)).find(name => name.endsWith('.invalid'))!
  expect(await readFile(join(base, saved))).toEqual(damaged)
  expect((await LibraryCatalog.open(base)).current.name).toBe('Estudos')
})

it('falha sem alterar a seleção ou sobrescrever mudanças concorrentes na lista', async () => {
  const other = await list.create('Viagem')
  const newer = await LibraryCatalog.open(base)
  await newer.rename(other.id, 'Férias')
  await expect(list.activate(other.id)).rejects.toThrow(/mudou/)
  await expect(list.create('Curso', root)).rejects.toThrow(/mudou/)
  expect(await readdir(root)).not.toContain('Curso')
  expect(list.current.original).toBe(true)
  expect((await LibraryCatalog.open(base)).state()).toEqual(newer.state())
  expect((await readdir(base)).some(name => name.endsWith('.tmp'))).toBe(false)
})
