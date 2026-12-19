// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { selectedExtensions } from '../electron/attachment-picker'
import { importLocalFiles } from '../electron/project-file'
import { Library } from '../electron/storage'
import { MediaCache } from '../electron/av-cache'
import { DocumentReads, importAttachment } from '../electron/document-file'
import { openDefaultMedia } from '../electron/open-default-media'
import { documentFormat, documentSource } from '../src/shared/document-file'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-doc-'))
  await mkdir(join(root, 'assets'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

async function pick(paths: string[], extensions: string[]) {
  const library = await Library.open(root)
  try {
    return await importLocalFiles(library, paths, vi.fn(), undefined, new Set(extensions))
  } finally { await library.close() }
}

it('aceita os três formatos, mantém o original e a extensão .markdown no seletor, detecta texto do Windows', async () => {
  const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF')
  const md = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('# Introdução\r\n', 'utf16le')])
  const txt = Buffer.from('atenção\r\n', 'latin1')
  const paths = ['A.PDF', 'Leitura.Markdown', 'Carta.txt'].map(name => join(root, name))
  await Promise.all([pdf, md, txt].map((data, i) => writeFile(paths[i], data)))
  const ext = selectedExtensions(['txt', 'md', 'pdf'])
  expect(ext).toEqual(['pdf', 'md', 'markdown', 'txt'])
  const items = await pick(paths, ext)
  expect(items.map(item => basename(item.src).split('.')[1])).toEqual(['pdf', 'markdown', 'txt'])
  const reads = new DocumentReads(root)
  expect(await reads.read(items[0].src)).toEqual({ format: 'pdf', bytes: new Uint8Array(pdf) })
  expect(await reads.read(items[1].src)).toEqual({ format: 'md', text: '# Introdução\r\n' })
  expect(await reads.read(items[2].src)).toEqual({ format: 'txt', text: 'atenção\r\n' })
  const fromClipboard = await importAttachment(root, pathToFileURL(paths[2]).href)
  expect(await readFile(join(root, 'assets', basename(fromClipboard.src)))).toEqual(txt)
  const empty = await importAttachment(root, { name: 'vazio.txt', bytes: Buffer.alloc(0) })
  expect(await reads.read(empty.src)).toEqual({ format: 'txt', text: '' })
})

it('rejeita arquivos incompatíveis e endereços fora dos anexos sem deixar um lote parcial', async () => {
  const paths = ['ok.md', 'mau.pdf'].map(name => join(root, name))
  await Promise.all(paths.map(path => writeFile(path, '# Texto')))
  await expect(pick(paths, ['md', 'pdf'])).rejects.toThrow('PDF')
  await expect(importAttachment(root, { name: 'arquivo.txt', bytes: Buffer.from([0x7f, 0x45, 0x4c, 0x46]) })).rejects.toThrow('binários')
  expect(await readdir(join(root, 'assets'))).toEqual([])
  const reads = new DocumentReads(root, vi.fn())
  for (const src of ['../pages/' + randomUUID() + '.md', pathToFileURL(paths[0]).href, 'https://user:password@a.example/a.txt']) {
    expect(documentSource(src)).toBe(false)
    await expect(reads.read(src)).rejects.toThrow()
  }
})

it.skipIf(process.platform === 'win32')('rejeita um link simbólico no lugar de um anexo gerenciado', async () => {
  const target = join(root, 'arquivo.txt')
  await writeFile(target, 'Texto')
  const name = randomUUID() + '.txt'
  await symlink(target, join(root, 'assets', name))
  const launch = vi.fn()
  await expect(new DocumentReads(root).read('../assets/' + name)).rejects.toThrow()
  await expect(openDefaultMedia(root, '../assets/' + name, launch, new AbortController().signal)).rejects.toThrow()
  expect(launch).not.toHaveBeenCalled()
})

it('só inicia a leitura com a preferência ativa, respeita o tipo da resposta, os limites e o comprimento completo', async () => {
  const cancelBody = vi.fn()
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }))
    .mockResolvedValueOnce(new Response(new ReadableStream({ cancel: cancelBody }), { headers: { 'content-length': '134217729' } }))
    .mockResolvedValueOnce(new Response('parte', { headers: { 'content-length': '99' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(2 * 1024 * 1024 + 1)))
  const reads = new DocumentReads(root, fetcher)
  const src = 'https://site.example/anexo.md?origem=1'
  expect(documentFormat(src)).toBe('md')
  await expect(reads.read(src, randomUUID(), async () => false)).rejects.toThrow('desativada')
  expect(fetcher).not.toHaveBeenCalled()
  await expect(reads.read(src)).rejects.toThrow('página da web')
  await expect(reads.read('https://site.example/a.pdf')).rejects.toThrow('128 MB')
  expect(cancelBody).toHaveBeenCalled()
  await expect(reads.read(src)).rejects.toThrow('incompleto')
  await expect(reads.read(src)).rejects.toThrow('2 MB')
})

it('cancela a leitura em voo por cartão e encerra todas as leituras da janela', async () => {
  const signals: AbortSignal[] = []
  const fetcher: typeof fetch = async (_url, init) => {
    const signal = init!.signal!
    signals.push(signal)
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  }
  const reads = new DocumentReads(root, fetcher)
  const id = randomUUID()
  const a = reads.read('https://site.example/a.txt', id)
  const b = reads.read('https://site.example/b.md')
  await vi.waitFor(() => expect(signals).toHaveLength(2))
  reads.cancel(id)
  await expect(a).rejects.toThrow()
  expect(signals[1].aborted).toBe(false)
  reads.clear()
  await expect(b).rejects.toThrow()
})

it('pode abrir documentos locais grandes pelo sistema e oferecer o download remoto como temporário ou cópia offline', async () => {
  const local = await importAttachment(root, { name: 'livro.pdf', bytes: Buffer.from('%PDF-1.4') })
  const file = join(root, 'assets', basename(local.src))
  await truncate(file, 129 * 1024 * 1024)
  await expect(new DocumentReads(root).read(local.src)).rejects.toThrow('128 MB')
  const launch = vi.fn<(path: string) => Promise<string>>().mockResolvedValue('')
  const signal = new AbortController().signal
  await openDefaultMedia(root, local.src, launch, signal)
  const preview = launch.mock.lastCall![0]
  expect(preview).not.toBe(file)
  expect(basename(preview)).toBe(basename(file))
  expect((await stat(preview)).size).toBe(129 * 1024 * 1024)

  const url = 'https://site.example/Roteiro%20final.Markdown?revisao=2'
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('', { status: 302, headers: { location: '/arquivo' } }))
    .mockResolvedValueOnce(new Response('# Texto'))
    .mockResolvedValueOnce(new Response('# Offline'))
  await openDefaultMedia(root, url, launch, signal, fetcher)
  const external = launch.mock.lastCall![0]
  expect(basename(external)).toBe('Roteiro final.markdown')
  expect(await readFile(external, 'utf8')).toBe('# Texto')
  expect(await readdir(join(root, 'assets'))).toEqual([basename(local.src)])
  const cache = new MediaCache(root, fetcher)
  const job = randomUUID()
  const saved = await cache.start(url, job)
  await cache.finish(job)
  expect(await new DocumentReads(root).read(saved.src)).toEqual({ format: 'md', text: '# Offline' })
  expect(fetcher.mock.calls.every(([, init]) => init?.credentials === 'omit' && init.referrerPolicy === 'no-referrer')).toBe(true)
})
