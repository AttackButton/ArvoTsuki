// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { constants } from 'node:fs'
import { copyFile, type FileHandle, link, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, stat, statfs, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { copyBackup } from '../electron/backup-copy'

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, copyFile: vi.fn(fs.copyFile), mkdtemp: vi.fn(fs.mkdtemp), open: vi.fn(fs.open), rename: vi.fn(fs.rename), statfs: vi.fn(fs.statfs) }
})

const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
let root: string, source: string, destination: string, original: string, controller: AbortController
const copy = (previous?: string) => copyBackup(source, destination, controller.signal, previous)

beforeEach(async () => {
  controller = new AbortController()
  root = await mkdtemp(join(tmpdir(), 'folio-backup-'))
  source = join(root, 'captura')
  destination = join(root, 'destino')
  original = join(source, 'nota.md')
  await mkdir(source)
  await mkdir(destination)
  await writeFile(original, 'Última edição')
  await writeFile(join(destination, 'anterior'), 'Preservado')
})

afterEach(async () => {
  vi.resetAllMocks()
  await rm(root, { recursive: true, force: true })
})

function onOutput(action: (file: FileHandle) => void) {
  vi.mocked(open).mockImplementation(async (path, flags, mode) => {
    const file = await fs.open(path, flags, mode)
    if (flags === 'wx+') action(file)
    return file
  })
}

it('publica uma pasta independente com subpastas vazias, arquivos ocultos, datas e mídia em blocos', async () => {
  const live = join(root, 'original.md')
  await link(original, live)
  const recovery = join(source, 'pages', '.recovery', 'cópia')
  await mkdir(dirname(recovery), { recursive: true })
  await writeFile(recovery, 'Editar')
  const old = new Date('2025-01-20T00:00:00Z')
  await utimes(recovery, old, old)
  await mkdir(join(source, 'trash'))
  await writeFile(join(source, 'vazio'), '')
  const media = Buffer.alloc(1_100_003, 123)
  media[media.length - 1] = 17
  await writeFile(join(source, 'aula.mp4'), media)
  const first = await copy()
  expect(dirname(first)).toBe(await realpath(destination))
  expect(basename(first)).toMatch(/^arvotsuki-\d{4}-\d\d-\d\d-\d\d-\d\d-\d\d-[a-f0-9-]+$/)
  expect(await readdir(join(first, 'trash'))).toEqual([])
  expect((await stat(join(first, 'pages', '.recovery', 'cópia'))).mtime).toEqual(old)
  expect((await readFile(join(first, 'aula.mp4'))).equals(media)).toBe(true)
  expect((await stat(join(first, 'vazio'))).size).toBe(0)
  if (process.platform !== 'win32') {
    expect((await stat(first)).mode & 0o777).toBe(0o700)
    expect((await stat(join(first, 'nota.md'))).mode & 0o777).toBe(0o600)
  }
  expect(statfs).toHaveBeenCalledTimes(1)
  await writeFile(live, 'Novo')
  const second = await copy()
  expect(await readFile(join(first, 'nota.md'), 'utf8')).toBe('Última edição')
  expect(await readFile(join(second, 'nota.md'), 'utf8')).toBe('Novo')
  expect((await readdir(destination)).sort()).toEqual(['anterior', basename(first), basename(second)].sort())
})

it('clona anexos do backup anterior, confere os bytes e mantém as cópias independentes', async () => {
  const assets = join(source, 'assets')
  await mkdir(assets)
  const book = join('assets', 'livro.pdf')
  const movie = join('assets', 'aula.mp4')
  const data = Buffer.alloc(1_100_003, 17)
  await writeFile(join(source, book), 'Livro')
  await writeFile(join(source, movie), data)
  const first = await copy()
  // Simulate a filesystem with FICLONE support even on tmpfs in CI.
  vi.mocked(copyFile).mockImplementation((from, to) => fs.copyFile(from, to, constants.COPYFILE_EXCL))
  await writeFile(join(first, book), 'Outro')
  await writeFile(join(assets, 'novo.png'), 'Anexo novo')
  await writeFile(original, 'Nova leitura')
  const second = await copy(first)
  expect(copyFile).toHaveBeenCalledTimes(2)
  expect(copyFile).toHaveBeenCalledWith(join(first, movie), expect.any(String),
    constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE_FORCE)
  expect(await readFile(join(first, book), 'utf8')).toBe('Outro')
  expect(await readFile(join(second, book), 'utf8')).toBe('Livro')
  expect(await readFile(join(second, 'assets', 'novo.png'), 'utf8')).toBe('Anexo novo')
  expect(await readFile(join(second, 'nota.md'), 'utf8')).toBe('Nova leitura')
  expect((await stat(join(second, movie))).nlink).toBe(1)
  await writeFile(join(first, movie), 'Arquivo alterado')
  await rm(first, { recursive: true })
  expect((await readFile(join(second, movie))).equals(data)).toBe(true)
})

it('ignora anexos de uma pasta com outro prefixo de backup', async () => {
  const book = join('assets', 'livro.pdf')
  await mkdir(join(source, 'assets'))
  await writeFile(join(source, book), 'Livro')
  const first = await copy()
  const foreign = join(destination, basename(first).replace(/^arvotsuki-/, 'outro-'))
  await fs.rename(first, foreign)
  const second = await copy(foreign)
  expect(copyFile).not.toHaveBeenCalled()
  expect(await readFile(join(second, book), 'utf8')).toBe('Livro')
})

it('reavalia o espaço para a cópia integral se o disco não aceita clonagem', async () => {
  const movie = join('assets', 'aula.mp4')
  await mkdir(join(source, 'assets'))
  await writeFile(join(source, movie), Buffer.alloc(1_000_000, 42))
  const first = await copy()
  const volume = await fs.statfs(destination, { bigint: true })
  vi.mocked(statfs).mockResolvedValue({ ...volume, frsize: 4096n, bavail: 16_400n })
  vi.mocked(copyFile).mockRejectedValue(Object.assign(Error(), { code: 'EOPNOTSUPP' }))
  await expect(copy(first)).rejects.toThrow('64 MiB')
  expect(copyFile).toHaveBeenCalledOnce()
  expect((await readdir(destination)).sort()).toEqual([basename(first), 'anterior'].sort())
  vi.mocked(statfs).mockReset()
  const second = await copy(first)
  expect((await readFile(join(second, movie))).equals(await readFile(join(source, movie)))).toBe(true)
})

it.skipIf(process.platform === 'win32')('ignora um link simbólico no lugar do anexo do backup anterior', async () => {
  await mkdir(join(source, 'assets'))
  const book = join('assets', 'texto.txt')
  await writeFile(join(source, book), 'Conteúdo')
  const first = await copy()
  await rm(join(first, book))
  await symlink(join(source, book), join(first, book))
  const second = await copy(first)
  expect(copyFile).not.toHaveBeenCalled()
  expect(await readFile(join(second, book), 'utf8')).toBe('Conteúdo')
})

it('recusa destino dentro da captura', async () => {
  await mkdir(join(source, 'subpasta'))
  await expect(copyBackup(source, join(source, 'subpasta'), controller.signal)).rejects.toThrow('fora da pasta')
  expect(await readdir(join(source, 'subpasta'))).toEqual([])
})

it.skipIf(process.platform === 'win32')('não segue links simbólicos em notas ou diretórios', async () => {
  const alias = join(source, 'redirecionamento')
  for (const target of [join(destination, 'anterior'), destination]) {
    await symlink(target, alias)
    await expect(copy()).rejects.toThrow('link simbólico')
    await rm(alias)
  }
  expect(await readdir(destination)).toEqual(['anterior'])
})

it('calcula o espaço para todos os arquivos com margem antes de escrever no destino', async () => {
  await writeFile(join(source, 'vídeo.mp4'), Buffer.alloc(1_000_000))
  const volume = await fs.statfs(destination, { bigint: true })
  vi.mocked(statfs).mockResolvedValueOnce({ ...volume, frsize: 4096n, bavail: 16_400n })
  await expect(copy()).rejects.toThrow('64 MiB')
  expect(open).not.toHaveBeenCalled()
  expect(await readdir(destination)).toEqual(['anterior'])
})

it('permite um destino sem suporte à consulta de espaço e ainda verifica os dados', async () => {
  vi.mocked(statfs).mockRejectedValueOnce(Object.assign(Error(), { code: 'ENOSYS' }))
  expect(await readFile(join(await copy(), 'nota.md'), 'utf8')).toBe('Última edição')
})

it('cancela no meio da transferência e limpa apenas a pasta temporária criada por esta execução', async () => {
  await writeFile(original, Buffer.alloc(1_100_000))
  await mkdir(join(destination, '.arvotsuki-partial-outro'))
  let chunks = 0
  onOutput(file => {
    const write = file.writeFile.bind(file)
    vi.spyOn(file, 'writeFile').mockImplementation(async (data, options) => {
      await write(data, options)
      chunks++
      controller.abort()
    })
  })
  await expect(copy()).rejects.toMatchObject({ name: 'AbortError' })
  expect(chunks).toBe(1)
  expect((await readdir(destination)).sort()).toEqual(['.arvotsuki-partial-outro', 'anterior'])
  expect(rename).not.toHaveBeenCalled()
})

it('detecta alteração externa mesmo sem mudança de tamanho durante a cópia', async () => {
  onOutput(file => {
    vi.spyOn(file, 'sync').mockImplementation(async () => {
      await utimes(original, new Date(0), new Date(0))
    })
  })
  await expect(copy()).rejects.toThrow('mudou')
  expect(await readdir(destination)).toEqual(['anterior'])
})

it.skipIf(process.platform === 'win32')('falha sem recriar o destino apagado com o arquivo de saída ainda aberto', async () => {
  onOutput(file => {
    const sync = file.sync.bind(file)
    vi.spyOn(file, 'sync').mockImplementationOnce(async () => {
      await fs.rm(destination, { recursive: true })
      await sync()
    })
  })
  await expect(copy()).rejects.toThrow()
  expect(rename).not.toHaveBeenCalled()
  await expect(readdir(destination)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await readFile(original, 'utf8')).toBe('Última edição')
})

it('verifica o conteúdo antes da publicação mesmo que o arquivo gravado tenha o tamanho esperado', async () => {
  onOutput(file => {
    vi.spyOn(file, 'sync').mockImplementation(async () => {
      await file.write(Buffer.from('X'), 0, 1, 0)
    })
  })
  await expect(copy()).rejects.toThrow('não confere')
  expect(await readdir(destination)).toEqual(['anterior'])
})

it('uma falha na publicação deixa os backups anteriores intactos e permite tentar outra vez', async () => {
  const previous = await copy()
  vi.mocked(rename).mockRejectedValueOnce(Error('Destino ocupado'))
  await expect(copy()).rejects.toThrow('Destino ocupado')
  expect((await readdir(destination)).sort()).toEqual([basename(previous), 'anterior'].sort())
  expect(await readFile(join(previous, 'nota.md'), 'utf8')).toBe('Última edição')
  expect(await copy()).not.toBe(previous)
})

it('não cria uma pasta temporária se o destino for trocado durante o planejamento', async () => {
  const moved = join(root, 'desmontado')
  vi.mocked(mkdtemp).mockClear()
  vi.mocked(statfs).mockImplementationOnce(async () => {
    const volume = await fs.statfs(destination, { bigint: true })
    await fs.rename(destination, moved)
    await mkdir(destination)
    await writeFile(join(destination, 'outro'), 'Outro dispositivo')
    return volume
  })
  await expect(copy()).rejects.toThrow('A pasta de destino mudou')
  expect(mkdtemp).not.toHaveBeenCalled()
  expect(await readdir(destination)).toEqual(['outro'])
  expect(await readFile(join(moved, 'anterior'), 'utf8')).toBe('Preservado')
})

it.each(['removida', 'substituída'])('não confirma a cópia se a pasta datada for %s logo após a publicação', async change => {
  const moved = join(root, 'movida')
  let published = ''
  vi.mocked(rename).mockImplementationOnce(async (from, to) => {
    published = String(to)
    await fs.rename(from, to)
    await fs.rename(to, moved)
    if (change === 'substituída') {
      await mkdir(to)
      await writeFile(join(published, 'outro'), 'Arquivo de terceiros')
    }
  })
  await expect(copy()).rejects.toThrow('A pasta de destino mudou')
  expect(await readFile(join(moved, 'nota.md'), 'utf8')).toBe('Última edição')
  expect(await readFile(join(destination, 'anterior'), 'utf8')).toBe('Preservado')
  if (change === 'substituída') expect(await readFile(join(published, 'outro'), 'utf8')).toBe('Arquivo de terceiros')
  else expect(await readdir(destination)).toEqual(['anterior'])
})

it('detecta a troca da raiz após a publicação mesmo que a pasta datada ainda seja a original', async () => {
  const moved = join(root, 'movida')
  let published = ''
  vi.mocked(rename).mockImplementationOnce(async (from, to) => {
    published = String(to)
    await fs.rename(from, to)
    await fs.rename(destination, moved)
    await mkdir(destination)
    await fs.rename(join(moved, basename(published)), to)
  })
  await expect(copy()).rejects.toThrow('A pasta de destino mudou')
  expect(await readFile(join(published, 'nota.md'), 'utf8')).toBe('Última edição')
  expect(await readFile(join(moved, 'anterior'), 'utf8')).toBe('Preservado')
})

it('não remove uma pasta de outro processo que ocupou o caminho da cópia parcial', async () => {
  let replacement = ''
  vi.mocked(rename).mockImplementationOnce(async path => {
    replacement = String(path)
    await fs.rename(path, join(root, 'desmontado'))
    await mkdir(path)
    await writeFile(join(replacement, 'anotação.md'), 'Outro dispositivo')
    throw Error('Destino desconectado')
  })
  await expect(copy()).rejects.toThrow('Destino desconectado')
  expect(await readFile(join(replacement, 'anotação.md'), 'utf8')).toBe('Outro dispositivo')
})
