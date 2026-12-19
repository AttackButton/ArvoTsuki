// @vitest-environment node
import { afterEach, beforeEach, expect, it } from 'vitest'
import { link, mkdir, mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConversationFiles } from '../electron/conversation-file'
import { Library } from '../electron/storage'

let root: string
let library: Library
let files: ConversationFiles

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-saved-html-'))
  library = await Library.open(join(root, 'library'))
  files = new ConversationFiles(source => library.importImage(source))
})
afterEach(async () => {
  files.close()
  await library.close()
  await rm(root, { recursive: true, force: true })
})

it('abre HTML com a codificação da origem e importa o vetor local uma única vez', async () => {
  const html = '<meta http-equiv="Content-Type" content="text/html; charset=windows-1252"><p>Diálogo e ação</p><img src="./Minha%20conversa_arquivos/figura%20um">'
  const path = join(root, 'Minha conversa.htm')
  await writeFile(path, Buffer.from(html, 'latin1'))
  const dir = join(root, 'Minha conversa_arquivos')
  await mkdir(dir)
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle r="3"/></svg>'
  await writeFile(join(dir, 'figura um'), svg)
  const opened = await files.open(path)
  expect(opened).toEqual({ html, name: 'Minha conversa', token: expect.any(String) })
  const [one, two] = await Promise.all([
    files.image(opened.token, './Minha%20conversa_arquivos/figura%20um'),
    files.image(opened.token, 'Minha conversa_arquivos/figura um#svg'),
  ])
  expect(one).toEqual(two)
  expect(one.src).toMatch(/\.svg$/)
  expect(await readFile(join(library.root, 'pages', one.src), 'utf8')).toBe(svg)
  files.finish(opened.token)
  await expect(files.image(opened.token, 'Minha conversa_arquivos/figura um')).rejects.toThrow('encerrada')
})

it('rejeita caminhos absolutos, outras pastas e dados sem assinatura de imagem', async () => {
  const path = join(root, 'Conversa.html')
  await writeFile(path, Buffer.from('\uFEFF<p>Olá</p>', 'utf16le'))
  const first = await files.open(path)
  expect(first.html).toBe('<p>Olá</p>')
  const dir = join(root, 'Conversa_files')
  await mkdir(dir)
  await writeFile(join(dir, 'figura.png'), 'página de erro')
  await expect(files.image(first.token, 'Conversa_files/figura.png')).rejects.toThrow('imagem')
  await expect(files.image(first.token, 'Conversa_files/ausente.png')).rejects.toThrow(/^Essa imagem não está na pasta de recursos/)
  for (const ref of ['figura.png', '/tmp/a', 'file:///tmp/a', 'https://example.org/a', 'outra_pasta/p.png',
    'Conversa_files/%2e%2e/p.png', 'Conversa_files/%2Fetc', 'Conversa_files/%5c..', 'Conversa_files/a:b',
    'Conversa_files/./p.png', 'Conversa_files/p.png%00']) {
    await expect(files.image(first.token, ref)).rejects.toThrow('pasta de recursos')
  }
  const second = await files.open(path)
  files.finish(first.token)
  await expect(files.image(second.token, 'Conversa_files/figura.png')).rejects.toThrow('imagem')
  files.close()
  await expect(files.image(second.token, 'Conversa_files/figura.png')).rejects.toThrow('encerrada')
})

it.skipIf(process.platform === 'win32')('recusa referências por links simbólicos e arquivos ligados a outra pasta', async () => {
  const path = join(root, 'Conversa.html')
  await writeFile(path, '<p>Teste</p>')
  const { token } = await files.open(path)
  const dir = join(root, 'Conversa_files')
  const external = join(root, 'originais')
  await mkdir(external)
  const original = join(external, 'figura.gif')
  await writeFile(original, 'GIF89a')
  await symlink(external, dir)
  await expect(files.image(token, 'Conversa_files/figura.gif')).rejects.toThrow('pasta de recursos')
  await rm(dir)
  await mkdir(dir)
  await symlink(original, join(dir, 'link.gif'))
  await link(original, join(dir, 'copia.gif'))
  for (const file of ['link.gif', 'copia.gif']) {
    await expect(files.image(token, 'Conversa_files/' + file)).rejects.toThrow('pasta de recursos')
  }
})

it('recusa arquivo fora do tipo ou do limite de 32 MB antes de alocar o documento', async () => {
  await expect(files.open(join(root, 'texto.md'))).rejects.toThrow('HTML')
  const path = join(root, 'grande.html')
  await writeFile(path, '')
  await truncate(path, 32 * 1024 * 1024 + 1)
  await expect(files.open(path)).rejects.toThrow('32 MB')
})
