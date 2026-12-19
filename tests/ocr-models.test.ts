// @vitest-environment node
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hash } from '../electron/recovery'
import { changeOcrModel, ocrModels, readOcrModel } from '../electron/ocr-models'
import { defaultOcrLanguages, isOcrLanguageList, ocrModelCatalog, ocrModelDigest } from '../src/shared/ocr-models'

// Use an existing compressed file as the fixture for an optional download.
// The app never needs to fetch any models during tests.
vi.mock('../src/shared/ocr-models', async original => {
  const data = await original<typeof import('../src/shared/ocr-models')>()
  return {
    ...data,
    ocrModelCatalog: { ...data.ocrModelCatalog, spa: data.ocrModelCatalog.por },
  }
})

const bundled = (code: string) =>
  readFile(join('node_modules', '@tesseract.js-data', code, '4.0.0_best_int', code + '.traineddata.gz'))
const request = vi.fn<typeof fetch>()
let root: string
let directory: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-models-'))
  directory = join(root, 'ocr-models')
  vi.stubGlobal('fetch', request.mockReset())
})
afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true })
})

test('inclui português e inglês íntegros offline e limita a seleção a quatro idiomas distintos', async () => {
  expect(await ocrModels(root)).toEqual(['por', 'eng'])
  expect(await readdir(root)).toEqual([])
  for (const code of defaultOcrLanguages) {
    expect(hash(await bundled(code))).toBe(ocrModelDigest(code))
    await expect(changeOcrModel(root, code, true)).rejects.toThrow()
    await expect(changeOcrModel(root, code, false)).rejects.toThrow()
  }
  expect(isOcrLanguageList(['por', 'eng', 'deu', 'chi_sim'])).toBe(true)
  for (const input of [[], new Array(2), 'spa', ['eng', 'eng'], ['fra', 'por', 'eng', 'hin', 'jpn'], ['../fra'], ['constructor']])
    expect(isOcrLanguageList(input)).toBe(false)
  await expect(changeOcrModel(root, '../fra', true)).rejects.toThrow()
  await expect(changeOcrModel(root, 'constructor', false)).rejects.toThrow()
  await expect(changeOcrModel(root, 'fra', 'false' as never)).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
})

test('baixa a versão fixa, valida os bytes no uso e preserva a cópia se uma transferência falhar', async () => {
  const bytes = await bundled('por')
  request.mockResolvedValueOnce(new Response(bytes))
  expect(await changeOcrModel(root, 'spa', true)).toEqual(['por', 'eng', 'spa'])
  expect(request).toHaveBeenCalledWith('https://cdn.jsdelivr.net/npm/@tesseract.js-data/spa@1.0.0/4.0.0_best_int/spa.traineddata.gz',
    expect.objectContaining({ redirect: 'error', credentials: 'omit' }))
  const corrupt = Buffer.alloc(bytes.length)
  for (const value of [corrupt, Buffer.alloc(1), Buffer.alloc(bytes.length + 1)]) {
    request.mockResolvedValueOnce(new Response(value))
    await expect(changeOcrModel(root, 'spa', true)).rejects.toThrow()
    expect((await readOcrModel(root, 'spa')).equals(bytes)).toBe(true)
  }
  expect(await readdir(directory)).toEqual(['spa.traineddata.gz'])
  await writeFile(join(directory, 'spa.traineddata.gz'), corrupt)
  await expect(readOcrModel(root, 'spa')).rejects.toThrow('Baixe novamente')
  expect(await ocrModels(root)).toEqual(['por', 'eng'])
  expect(await changeOcrModel(root, 'spa', false)).toEqual(['por', 'eng'])
  expect(await readdir(directory)).toEqual([])
})

test('interrompe downloads cancelados ou acima do tamanho previsto mesmo sem Content-Length', async () => {
  const controller = new AbortController()
  controller.abort()
  await expect(changeOcrModel(root, 'fra', true, controller.signal)).rejects.toHaveProperty('name', 'AbortError')
  expect(request).not.toHaveBeenCalled()
  const cancel = vi.fn()
  request.mockResolvedValueOnce(new Response(new ReadableStream({
    start(writer) { writer.enqueue(new Uint8Array(ocrModelCatalog.fra.bytes + 1)) }, cancel,
  })))
  await expect(changeOcrModel(root, 'fra', true)).rejects.toThrow()
  expect(cancel).toHaveBeenCalledOnce()
  expect(await readdir(directory)).toEqual([])
})

test.skipIf(process.platform === 'win32')('recusa links simbólicos no diretório e nos modelos locais', async () => {
  const target = join(root, 'outra-pasta')
  await mkdir(target)
  await symlink(target, directory)
  await expect(changeOcrModel(root, 'eng', false)).rejects.toThrow()
  await expect(changeOcrModel(root, 'spa', true)).rejects.toThrow()
  await rm(directory)
  await mkdir(directory)
  await symlink(target, join(directory, 'spa.traineddata.gz'))
  await expect(changeOcrModel(root, 'spa', false)).rejects.toThrow()
  await expect(changeOcrModel(root, 'spa', true)).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
})
