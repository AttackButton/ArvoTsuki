import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { t } from '../src/i18n'
import {
  defaultOcrLanguages, isOcrModel, ocrModelCatalog, ocrModelCodes, type OcrModelCode,
} from '../src/shared/ocr-models'
import { checkedDownload } from './media-fetch'
import { hash, writeExclusive } from './recovery'

function optionalModel(code: string): asserts code is OcrModelCode {
  if (!isOcrModel(code) || defaultOcrLanguages.includes(code))
    throw Error(t('Modelo de OCR inválido ou integrado ao aplicativo.'))
}

async function modelPath(root: string, code: OcrModelCode, create = false) {
  const directory = join(root, 'ocr-models')
  if (create) await mkdir(directory, { recursive: true, mode: 0o700 })
  if (!(await lstat(directory)).isDirectory()) throw Error(t('Pasta de idiomas de OCR inválida.'))
  const path = join(directory, code + '.traineddata.gz')
  const file = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  if (file && !file.isFile()) throw Error(t('Arquivo de idioma de OCR inválido.'))
  return { path, file }
}

function verify(code: OcrModelCode, bytes: Buffer) {
  const entry = ocrModelCatalog[code]
  if (bytes.length !== entry.bytes || hash(bytes) !== entry.sha256)
    throw Error(t('O modelo de OCR está incompleto ou corrompido. Baixe o idioma novamente.'))
  return bytes
}

// Only pass verified bytes into the engine, including when restoring a profile
// from another machine. A damaged model is available for download again.
export async function readOcrModel(root: string, code: string) {
  optionalModel(code)
  try {
    const { path, file } = await modelPath(root, code)
    if (file?.size === ocrModelCatalog[code].bytes) return verify(code, await readFile(path))
  } catch { /* Report the recovery action without exposing a filesystem path. */ }
  throw Error(t('Baixe novamente o idioma {0} nas preferências de OCR.', code))
}

export async function ocrModels(root: string): Promise<string[]> {
  const installed = [...defaultOcrLanguages]
  for (const code of ocrModelCodes) {
    if (defaultOcrLanguages.includes(code)) continue
    if (await readOcrModel(root, code).catch(() => undefined)) installed.push(code)
  }
  return installed
}

async function download(code: OcrModelCode, signal?: AbortSignal) {
  const url = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/' + code + '@1.0.0/4.0.0_best_int/' + code + '.traineddata.gz'
  const timeout = AbortSignal.timeout(45_000)
  const active = signal ? AbortSignal.any([timeout, signal]) : timeout
  const blocks: Uint8Array[] = []
  try {
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: active })
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel()
      throw Error()
    }
    const limit = (size: number) => { if (size > ocrModelCatalog[code].bytes) throw Error() }
    for await (const block of checkedDownload(response, active, () => {}, limit)) blocks.push(block)
  } catch {
    signal?.throwIfAborted()
    throw Error(t('Não foi possível baixar o idioma. Verifique a conexão e tente novamente.'))
  }
  return verify(code, Buffer.concat(blocks))
}

export async function changeOcrModel(root: string, code: string, install: boolean, signal?: AbortSignal) {
  optionalModel(code)
  if (typeof install !== 'boolean') throw Error(t('Operação inválida.'))
  signal?.throwIfAborted()
  const { path, file } = await modelPath(root, code, install)
  if (install) {
    const bytes = await download(code, signal)
    const staging = path + '.' + randomUUID() + '.part'
    await writeExclusive(staging, bytes)
    try {
      signal?.throwIfAborted()
      await rename(staging, path)
    } catch (error) {
      await unlink(staging).catch(() => {})
      throw error
    }
  } else if (file) {
    signal?.throwIfAborted()
    await unlink(path)
  }
  return ocrModels(root)
}
