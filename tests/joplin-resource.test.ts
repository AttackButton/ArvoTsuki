// @vitest-environment node
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readImageSource } from '../electron/image-import'
import { MAX_IMAGE_BYTES } from '../src/shared/api'
import { joplinResourceId } from '../src/shared/joplin-resource'

const id = '0123456789abcdef'.repeat(2)
const png = Buffer.from('89504e470d0a1a0a', 'hex')

it('reconhece os destinos Markdown, etiquetas e caminhos usados pelos editores do Joplin', () => {
  for (const value of [id, id + '.PNG', ':/' + id, './' + id + '.png?t=520', 'resources/' + id + '.gif',
    '/home/user/.config/joplin-desktop/resources/' + id + '.webp',
    'file:///C:/Users/Ana/.config/joplin-desktop/resources/' + id + '.jpg',
    'C:\\Users\\Ana\\.config\\joplin-desktop\\resources\\' + id.toUpperCase() + '.png',
    'joplin-content://note-viewer//home/user/.config/joplin-desktop/resources/' + id + '.png?t=1734',
    'joplin-content://file-media/home/user/.config/joplin-desktop/resources/' + id + '.png?access-key=temporary'])
    expect(joplinResourceId(value)).toBe(id)
  for (const value of ['https://site.test/resources/' + id + '.png', 'file://site.test/resources/' + id + '.png',
    'ftp://site.test/resources/' + id + '.png', '//site.test/resources/' + id + '.png', id + '.pdf',
    'joplin-content://untrusted/resources/' + id + '.png',
    'joplin-content://note-viewer/%2e%2e/resources/' + id + '.png',
    '/profile/resources/../resources/' + id + '.png', 'um texto qualquer/resources/' + id + '.png'])
    expect(joplinResourceId(value)).toBeNull()
})

describe('anexo local do Joplin', () => {
  let directory: string
  let profile: string
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'folio-joplin-'))
    vi.stubEnv('XDG_CONFIG_HOME', directory)
    profile = join(directory, 'joplin-desktop')
    await mkdir(join(profile, 'resources'), { recursive: true })
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })
  const read = () => readImageSource({ kind: 'joplin', id })
  const actualId = 'abcdef0123456789'.repeat(2)
  const filename = id + '.png'
  const readByName = (name = filename) => readImageSource({ kind: 'joplin', id, filename: name })

  it('importa bytes do arquivo identificado no perfil padrão, mesmo sem extensão', async () => {
    const attachment = join(profile, 'resources', id)
    await writeFile(attachment, png)
    expect(await read()).toEqual({ bytes: png, ext: 'png', alt: id })
    await rename(attachment, attachment + '.PNG')
    expect((await read()).bytes).toEqual(png)
    await expect(readImageSource({ kind: 'joplin', id: '../' + id })).rejects.toThrow('Identificador')
  })

  it('usa anexos do perfil selecionado quando há vários perfis', async () => {
    await writeFile(join(profile, 'profiles.json'), JSON.stringify({ currentProfileId: 'o9mg3u1g' }))
    await writeFile(join(profile, 'resources', id + '.png'), 'conteúdo de outro perfil')
    const resources = join(profile, 'profile-o9mg3u1g/resources')
    await mkdir(resources, { recursive: true })
    await writeFile(join(resources, id + '.jpeg'), png)
    expect((await read()).ext).toBe('png')
    await writeFile(join(profile, 'profiles.json'), JSON.stringify({ currentProfileId: '../outro' }))
    await expect(read()).rejects.toThrow('perfil ativo')
  })

  it.each(['title', 'filename'])('recupera o ID real pelo %s original sem alterar o catálogo nem criar arquivos', async key => {
    const path = join(profile, 'database.sqlite')
    const db = new DatabaseSync(path)
    db.exec('CREATE TABLE resources (id TEXT, title TEXT, filename TEXT)')
    db.prepare('INSERT INTO resources VALUES(?, ?, ?)').run(actualId, key === 'title' ? filename : '', key === 'filename' ? filename : '')
    db.close()
    await writeFile(join(profile, 'resources', actualId + '.png'), png)
    const before = await readFile(path)
    await expect(read()).rejects.toThrow('não foi encontrada') // an explicit :/id never uses the title
    await expect(readByName('../' + filename)).rejects.toThrow('não foi encontrada')
    await expect(readByName(actualId + '.png')).rejects.toThrow('não foi encontrada')
    expect((await readByName()).bytes).toEqual(png)
    expect(await readFile(path)).toEqual(before)
    expect((await readdir(profile)).sort()).toEqual(['database.sqlite', 'resources'])
  })

  it('considera recursos gravados no WAL, rejeita títulos ambíguos e não cria o índice do Joplin', async () => {
    const path = join(profile, 'database.sqlite')
    const db = new DatabaseSync(path)
    try {
      db.exec('CREATE TABLE resources (id TEXT, title TEXT, filename TEXT); PRAGMA journal_mode = WAL')
      const add = db.prepare('INSERT INTO resources VALUES(?, ?, ?)')
      add.run(actualId, filename, '')
      await writeFile(join(profile, 'resources', actualId + '.png'), png)
      const before = await Promise.all([readFile(path), readFile(path + '-wal'), readdir(profile)])
      expect((await readByName()).bytes).toEqual(png)
      expect(await Promise.all([readFile(path), readFile(path + '-wal'), readdir(profile)])).toEqual(before)
      add.run('a'.repeat(32), '', filename)
      await expect(readByName()).rejects.toThrow('não foi encontrada')
      const other = join(profile, 'profile-offline')
      await mkdir(other)
      await copyFile(path, join(other, 'database.sqlite'))
      await copyFile(path + '-wal', join(other, 'database.sqlite-wal'))
      await writeFile(join(profile, 'profiles.json'), JSON.stringify({ currentProfileId: 'offline' }))
      await expect(readByName()).rejects.toThrow('não foi encontrada')
      expect((await readdir(other)).sort()).toEqual(['database.sqlite', 'database.sqlite-wal'])
    } finally { db.close() }
  })

  it('trata catálogo ausente, sem tabela ou com identificador inválido como recurso indisponível', async () => {
    await expect(readByName()).rejects.toThrow('não foi encontrada')
    const db = new DatabaseSync(join(profile, 'database.sqlite'))
    try {
      db.exec('CREATE TABLE exemplo (id TEXT)')
      await expect(readByName()).rejects.toThrow('não foi encontrada')
      db.exec('CREATE TABLE resources (id TEXT, title TEXT, filename TEXT)')
      db.prepare('INSERT INTO resources VALUES(?, ?, ?)').run('../' + actualId, filename, '')
      await expect(readByName()).rejects.toThrow('não foi encontrada')
    } finally { db.close() }
  })

  it('rejeita arquivos ausentes, formatos desconhecidos e anexos maiores que o permitido', async () => {
    await expect(read()).rejects.toThrow('não foi encontrada')
    const target = join(profile, 'resources', id + '.png')
    await writeFile(target, 'não é imagem')
    await expect(read()).rejects.toThrow('PNG')
    await truncate(target, MAX_IMAGE_BYTES + 1)
    await expect(read()).rejects.toThrow('32 MB')
  })

  it.skipIf(process.platform === 'win32')('rejeita links simbólicos para fora dos recursos', async () => {
    const outside = join(directory, 'privada.png')
    await writeFile(outside, png)
    await symlink(outside, join(profile, 'resources', id + '.png'))
    await expect(read()).rejects.toThrow('caminho')
    const second = join(profile, 'profile-12345678')
    await mkdir(second)
    await symlink(directory, join(second, 'resources'))
    await writeFile(join(directory, id + '.png'), png)
    await writeFile(join(profile, 'profiles.json'), JSON.stringify({ currentProfileId: '12345678' }))
    await expect(read()).rejects.toThrow('caminho')
  })
})
