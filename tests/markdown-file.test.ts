// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { chmod, link, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { backupManifest } from '../electron/backup-copy'
import { DocumentReads, importAttachment } from '../electron/document-file'
import { MarkdownFiles } from '../electron/markdown-file'
import { Library } from '../electron/storage'
import { projectLinkPrefix } from '../src/shared/link-scheme'

let dir: string, library: Library, files: MarkdownFiles
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'folio-markdown-'))
  library = await Library.open(join(dir, 'biblioteca'))
  files = new MarkdownFiles(library)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await files.clear()
  await library.close()
  await rm(dir, { recursive: true, force: true })
})

const assetPath = (src: string) => join(library.root, 'assets', basename(src))
const recovery = () => join(library.root, 'markdown-recovery')
const reference = async (path: string, extension = 'md') => projectLinkPrefix + await library.registerProject(path) + '.' + extension
async function external(bytes: Buffer | string, name = 'Leitura.md') {
  const path = join(dir, name)
  await writeFile(path, bytes)
  return { path, src: await reference(path, name.split('.').at(-1)!.toLowerCase()) }
}

it('preserva o Markdown bruto, o BOM, os espaços, a extensão e os fins de linha em cada cópia independente', async () => {
  const body = '---\r\ntitle: notas\r\n---\r\n\r\n**Texto**  \r\n<img src="foto.png">'
  const bytes = Buffer.from('\ufeff' + body)
  const original = await importAttachment(library.root, { name: 'Estudo.Markdown', bytes })
  const duplicate = await importAttachment(library.root, { name: 'Outro.md', bytes })
  expect(duplicate.src).toBe(original.src)
  const opened = await files.open(original.src)
  expect(opened.text).toBe(body.replaceAll('\r\n', '\n'))
  const saved = await files.save(original.src, opened.revision, opened.text.replace('Texto', 'Outro'))
  expect(saved.src).toMatch(/^\.\.\/assets\/[a-f0-9-]+\.markdown$/)
  expect(saved.src).not.toBe(original.src)
  expect(await readFile(assetPath(original.src))).toEqual(bytes)
  expect(await readFile(assetPath(saved.src), 'utf8')).toBe('\ufeff' + body.replace('Texto', 'Outro'))
  // If updating the note failed, the old reference is still valid for retry.
  const retry = await files.save(original.src, opened.revision, 'Repetição')
  expect(await readFile(assetPath(retry.src), 'utf8')).toBe('\ufeffRepetição')
  const again = await files.save(saved.src, saved.revision, opened.text)
  expect([original.src, saved.src]).not.toContain(again.src)
  expect(await readFile(assetPath(again.src))).toEqual(bytes)
})

it.each([
  ['UTF-8', (text: string) => Buffer.from(text), '\n'],
  ['UTF-8 BOM', (text: string) => Buffer.from('\ufeff' + text), '\r\n'],
  ['UTF-16LE', (text: string) => Buffer.from('\ufeff' + text, 'utf16le'), '\r'],
  ['UTF-16BE', (text: string) => Buffer.from('\ufeff' + text, 'utf16le').swap16(), '\r\n'],
  ['Windows-1252', (text: string) => Buffer.from(text.replaceAll('€', '\x80'), 'latin1'), '\r\n'],
] as const)('grava o original vinculado em %s, mantém o vínculo e permite recuperar os bytes anteriores', async (_, encode, eol) => {
  const before = encode('# Café' + eol + '€ 3')
  const { path, src } = await external(before, 'Preço.MARKDOWN')
  const opened = await files.open(src)
  expect(opened.text).toBe('# Café\n€ 3')
  const saved = await files.save(src, opened.revision, '# Pão\n€ 1\n')
  expect(saved.src).toBe(src)
  expect(saved.revision).not.toBe(opened.revision)
  expect(await readFile(path)).toEqual(encode('# Pão' + eol + '€ 1' + eol))
  const [backup] = await readdir(recovery())
  expect(backup).toMatch(/^Preço\.MARKDOWN\.[a-f0-9]+\.bak$/)
  expect(await readFile(join(recovery(), backup))).toEqual(before)
  await files.save(src, saved.revision, '# Pão\n€ 2')
  expect(await readFile(path)).toEqual(encode('# Pão' + eol + '€ 2'))
  expect(await readdir(recovery())).toEqual([backup])
  expect(await readFile(join(recovery(), backup))).toEqual(encode('# Pão' + eol + '€ 1' + eol))
  expect((await readdir(dir)).some(item => item.endsWith('.bak'))).toBe(false)
  expect(await readdir(join(library.root, 'assets'))).toEqual([])
  await expect(new DocumentReads(library.root).read(src)).rejects.toThrow()
})

it('mantém separadores mistos e evita substituir o original quando o texto é idêntico', async () => {
  const { src, path } = await external('Um\r\nDois\nTrês\rFim')
  const opened = await files.open(src)
  expect(opened.text).toBe('Um\nDois\nTrês\nFim')
  const same = await files.save(src, opened.revision, opened.text)
  expect(await readdir(library.root)).not.toContain('markdown-recovery')
  await files.save(src, same.revision, 'Um\nNovo\nDois\nTrês\nFim')
  expect(await readFile(path, 'utf8')).toBe('Um\r\nNovo\r\nDois\nTrês\rFim')
})

it('não aceita caminhos crus, web, sufixos trocados, referências desconhecidas nem formatos diferentes', async () => {
  const { path, src } = await external('Externo')
  const txt = await importAttachment(library.root, { name: 'Outro.txt', bytes: Buffer.from('Interno') })
  for (const input of [path, pathToFileURL(path).href, 'https://example.com/item.md', txt.src,
    src + 'own', src.replace('.md', '.txt'), projectLinkPrefix + randomUUID() + '.md',
    '../pages/' + randomUUID() + '.md', '../assets/../pages/' + randomUUID() + '.md', null as never]) {
    await expect(files.open(input)).rejects.toThrow()
    await expect(files.watch(input, vi.fn())).rejects.toThrow()
  }
  const copy = await importAttachment(library.root, { name: 'Cópia.md', bytes: Buffer.from('Interno') })
  await expect(files.watch(copy.src, vi.fn())).rejects.toThrow()
  await library.setPreferences({ previewMarkdown: false })
  await expect(files.open(src)).rejects.toThrow('desativada')
  await expect(files.watch(src, vi.fn())).rejects.toThrow('desativada')
})

it('agrupa as alterações do vínculo por 500 ms e continua após substituição e recriação', async () => {
  const a = await external('Antes')
  const b = await external('Outro', 'Leitura.md.bak.md')
  const first = vi.fn(), second = vi.fn()
  await files.watch(a.src, first)
  await files.watch(b.src, second)
  const swap = join(dir, 'alterações.tmp')
  await writeFile(a.path, 'Começo')
  await writeFile(swap, 'Fim')
  await rename(swap, a.path)
  await vi.waitFor(() => expect(first).toHaveBeenCalledTimes(1), { timeout: 2500 })
  expect(first.mock.calls).toEqual([[]])
  expect(second).not.toHaveBeenCalled()
  await rm(a.path)
  await writeFile(a.path, 'Recriado')
  await writeFile(b.path, 'Mudança secundária')
  await files.unwatch(b.src)
  await vi.waitFor(() => expect(first).toHaveBeenCalledTimes(2), { timeout: 2500 })
  expect(second).not.toHaveBeenCalled()
  expect((await files.open(a.src)).text).toBe('Recriado')
})

it('cancela os avisos pendentes ao remover a inscrição ou sair da biblioteca', async () => {
  const a = await external('Antes')
  const b = await external('Outro', 'Segundo.md')
  const changed = vi.fn()
  await files.watch(a.src, changed)
  await files.watch(b.src, changed)
  await writeFile(a.path, 'Um')
  await writeFile(b.path, 'Dois')
  await files.unwatch(a.src)
  await files.clear()
  await writeFile(a.path, 'Três')
  await writeFile(b.path, 'Quatro')
  await new Promise(resolve => setTimeout(resolve, 600))
  expect(changed).not.toHaveBeenCalled()
})

it('só autoriza a versão aberta desta janela e deste vínculo', async () => {
  const a = await external('Igual')
  const b = await external('Igual', 'Outro.md')
  const { revision } = await files.open(a.src)
  expect((await files.open(a.src)).revision).toBe(revision)
  await expect(files.save(a.src, '', 'Teste')).rejects.toThrow()
  await expect(files.save(b.src, revision, 'Teste')).rejects.toThrow()
  await expect(new MarkdownFiles(library).save(a.src, revision, 'Teste')).rejects.toThrow()
  await files.clear()
  await expect(files.save(a.src, revision, 'Teste')).rejects.toThrow()
  expect(await readFile(a.path, 'utf8')).toBe('Igual')
  expect(await readFile(b.path, 'utf8')).toBe('Igual')
})

it('detecta edição externa e substituição por outra cópia mesmo com tamanho e texto iguais', async () => {
  const { src, path } = await external('Antes')
  const first = await files.open(src)
  await writeFile(path, 'Outro')
  await expect(files.save(src, first.revision, 'Minha edição')).rejects.toThrow('mudou')
  const second = await files.open(src)
  const replacement = join(dir, 'substituto.md')
  await writeFile(replacement, 'Outro')
  await rename(replacement, path)
  await expect(files.save(src, second.revision, 'Minha edição')).rejects.toThrow('mudou')
  expect(await readFile(path, 'utf8')).toBe('Outro')
  expect(await readdir(library.root)).not.toContain('markdown-recovery')
})

it('revalida após preparar a substituição e preserva uma edição feita durante a gravação', async () => {
  const { src, path } = await external('Antes')
  const { revision } = await files.open(src)
  const lookup = library.linkedProject.bind(library)
  vi.spyOn(library, 'linkedProject').mockImplementationOnce(lookup).mockImplementationOnce(async id => {
    await writeFile(path, 'Edição externa')
    return lookup(id)
  })
  await expect(files.save(src, revision, 'Minha edição')).rejects.toThrow('mudou')
  expect(await readFile(path, 'utf8')).toBe('Edição externa')
  expect((await readdir(dir)).some(name => name.endsWith('.tmp'))).toBe(false)
})

it('impede que gravações simultâneas feitas a partir da mesma versão sobrescrevam uma à outra', async () => {
  const { src, path } = await external('Original')
  const a = await files.open(src)
  const b = await files.open(src)
  const results = await Promise.allSettled([files.save(src, a.revision, 'Um'), files.save(src, b.revision, 'Dois')])
  expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected'])
  expect(await readFile(path, 'utf8')).toBe('Um')
})

it('separa homônimos na recuperação particular e não leva os originais para o backup da biblioteca', async () => {
  const first = await external('Primeiro')
  await mkdir(join(dir, 'Estudos'))
  const second = await external('Segundo', join('Estudos', basename(first.path)))
  for (const { src } of [first, second]) {
    const opened = await files.open(src)
    await files.save(src, opened.revision, 'Novo')
  }
  const names = await readdir(recovery())
  expect(names).toHaveLength(2)
  const copies = await Promise.all(names.map(name => readFile(join(recovery(), name), 'utf8')))
  expect(copies.sort()).toEqual(['Primeiro', 'Segundo'])
  const capture = await library.captureBackup(new AbortController().signal)
  try {
    expect(await readdir(capture.directory)).not.toContain('markdown-recovery')
    expect(await readdir(join(capture.directory, 'assets'))).toEqual([])
  } finally { await capture.dispose() }
})

it('o backup em curso não invalida a revisão do anexo nem permite outros vínculos físicos', async () => {
  const { src } = await importAttachment(library.root, { name: 'Livro.md', bytes: Buffer.from('Texto original') })
  const opened = await files.open(src)
  const capture = await library.captureBackup(new AbortController().signal)
  try {
    expect(await files.open(src)).toEqual(opened)
    const saved = await files.save(src, opened.revision, 'Mudança')
    expect(saved.src).not.toBe(src)
    expect(await readFile(join(capture.directory, 'assets', basename(src)), 'utf8')).toBe('Texto original')
    if (process.platform !== 'win32') {
      const alias = join(dir, 'atalho.md')
      await link(assetPath(src), alias)
      await expect(files.open(src)).rejects.toThrow()
      await rm(alias)
    }
  } finally { await capture.dispose() }
  expect(await files.open(src)).toEqual(opened)
})

it('interrompe a gravação se não puder manter a cópia de recuperação no perfil', async () => {
  const { src, path } = await external('Texto')
  const profile = join(dir, 'perfil')
  await mkdir(profile)
  const other = new MarkdownFiles(library, profile)
  const opened = await other.open(src)
  await writeFile(join(profile, 'markdown-recovery'), 'Ocupado')
  await expect(other.save(src, opened.revision, 'Diferente')).rejects.toThrow()
  expect(await readFile(path, 'utf8')).toBe('Texto')
  expect(await readFile(join(profile, 'markdown-recovery'), 'utf8')).toBe('Ocupado')
  expect((await readdir(dir)).some(name => name.endsWith('.tmp'))).toBe(false)
})

it('recusa vínculos a bibliotecas, anexos e backups mesmo que já estejam cadastrados', async () => {
  const page = (await library.list()).find(item => item.kind === 'page')!
  const copy = await importAttachment(library.root, { name: 'Cópia.md', bytes: Buffer.from('Cópia') })
  const backup = join(dir, 'backup')
  await mkdir(join(backup, 'pages'), { recursive: true })
  await writeFile(join(backup, backupManifest), '{}')
  const foreign = join(backup, 'pages', 'Nota.md')
  await writeFile(foreign, 'Backup')
  for (const item of [join(library.root, 'pages', page.id + '.md'), assetPath(copy.src), foreign]) {
    const link = await reference(item)
    await expect(files.open(link)).rejects.toThrow()
    await expect(files.watch(link, vi.fn())).rejects.toThrow()
  }
  const { src, path } = await external('Fora da biblioteca')
  const { revision } = await files.open(src)
  await writeFile(join(dir, 'library.sqlite'), '')
  await expect(files.save(src, revision, 'Teste')).rejects.toThrow()
  expect(await readFile(path, 'utf8')).toBe('Fora da biblioteca')
})

it.skipIf(process.platform === 'win32')('recusa links simbólicos e físicos e preserva as permissões do arquivo original', async () => {
  const { src, path } = await external('Antes')
  await chmod(path, 0o640)
  const { revision } = await files.open(src)
  await files.save(src, revision, 'Depois')
  expect((await stat(path)).mode & 0o777).toBe(0o640)
  const alias = join(dir, 'alias.md')
  await symlink(path, alias)
  const shortcut = await reference(alias)
  await expect(files.open(shortcut)).rejects.toThrow()
  await expect(files.watch(shortcut, vi.fn())).rejects.toThrow()
  const folder = join(dir, 'atalho')
  await symlink(dir, folder)
  await expect(files.open(await reference(join(folder, basename(path))))).rejects.toThrow()
  const asset = '../assets/' + randomUUID() + '.md'
  await symlink(path, assetPath(asset))
  await expect(files.open(asset)).rejects.toThrow()
  const last = await files.open(src)
  await link(path, join(dir, 'outra-cópia.md'))
  await expect(files.save(src, last.revision, 'Recusar')).rejects.toThrow()
  await expect(files.open(src)).rejects.toThrow()
  await expect(files.watch(src, vi.fn())).rejects.toThrow()
  expect(await readFile(path, 'utf8')).toBe('Depois')
})

it('rejeita dados binários, codificação inválida, perda de caracteres e textos grandes sem alterar o original', async () => {
  const original = Buffer.from('Café', 'latin1')
  const { src, path } = await external(original)
  const { revision } = await files.open(src)
  await expect(files.save(src, revision, '😀')).rejects.toThrow('codificação')
  await expect(files.save(src, revision, '\0')).rejects.toThrow('binários')
  await expect(files.save(src, revision, null as never)).rejects.toThrow()
  await expect(files.save(src, revision, 'a'.repeat(2 * 1024 * 1024 + 1))).rejects.toThrow('2 MB')
  expect(await readFile(path)).toEqual(original)
  await writeFile(path, Buffer.from([0xef, 0xbb, 0xbf, 0xff]))
  await expect(files.open(src)).rejects.toThrow('Codificação')
  await writeFile(path, 'A\0B')
  await expect(files.open(src)).rejects.toThrow('binários')
  await truncate(path, 2 * 1024 * 1024 + 1)
  await expect(files.open(src)).rejects.toThrow('2 MB')
})
