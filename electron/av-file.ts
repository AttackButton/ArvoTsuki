import { t } from '../src/i18n'
import { constants } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { avAssetPath, avFormat, MAX_AV_CLIPBOARD_BYTES, type AVFormat, type ImportedMedia } from '../src/shared/av-media'
import { atomicWrite } from './storage'
import { storeAsset } from './asset-store'

export type MediaInput = string | { bytes: Uint8Array; name: string }

function vintWidth(first: number | undefined) {
  // The first set bit marks the encoded width: 1xxxxxxx, 01xxxxxx, …
  const leadingZeroBits = Math.clz32(first ?? 0) - 24
  return leadingZeroBits < 8 ? leadingZeroBits + 1 : 0
}

// EBML prefixes each element with a variable-width ID and a variable-width
// payload length. Read the DocType child (0x4282) of the file header.
function ebmlDocType(header: Buffer) {
  if (header.length < 8 || header.readUInt32BE(0) !== 0x1a45dfa3) return
  function payload(offset: number) {
    const width = vintWidth(header[offset])
    const start = offset + width
    if (!width || start > header.length) return
    let size = header[offset] & (0xff >> width)
    for (let i = offset + 1; i < start; i++) size = size * 256 + header[i]
    return { start, end: start + size }
  }
  const container = payload(4)
  if (!container) return
  const limit = Math.min(header.length, container.end)
  let pos = container.start
  while (pos < limit) {
    const idWidth = vintWidth(header[pos])
    if (!idWidth || idWidth > 4) return
    const child = payload(pos + idWidth)
    if (!child || child.end > limit) return
    if (idWidth === 2 && header.readUInt16BE(pos) === 0x4282)
      return header.toString('latin1', child.start, child.end).replace(/\0+$/, '')
    pos = child.end
  }
}

export function checkMediaHeader(header: Buffer, size: number, format: AVFormat) {
  let valid: boolean
  if (format === 'mkv' || format === 'webm') {
    const docType = ebmlDocType(header)
    valid = docType === 'webm' || (format === 'mkv' && docType === 'matroska')
  } else if (format === 'mp3') {
    const id3 = header.length >= 10 && header.toString('ascii', 0, 3) === 'ID3' && [2, 3, 4].includes(header[3]) &&
      header.subarray(6, 10).every(byte => byte < 128)
    const frame = header.length >= 4 && header[0] === 0xff && (header[1] & 0xe6) === 0xe2 &&
      (header[1] & 0x18) !== 8 && (header[2] & 0x0c) !== 0x0c && (header[2] >> 4) !== 15
    valid = id3 || frame
  } else {
    valid = header.length >= 16 && header.toString('ascii', 4, 8) === 'ftyp' &&
      header.readUInt32BE(0) >= 16 && header.readUInt32BE(0) <= size
  }
  if (!valid) throw Error(t('O conteúdo do arquivo não corresponde ao formato {0}.', format.toUpperCase()))
}

export async function openMedia(path: string, format: AVFormat, libraryFile = false) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (libraryFile ? constants.O_NOFOLLOW : 0))
  try {
    const info = await file.stat()
    if (!info.isFile() || !Number.isSafeInteger(info.size) || info.size <= 0) throw Error(t('Escolha um arquivo de áudio ou vídeo com tamanho válido.'))
    const header = Buffer.alloc(Math.min(info.size, 4096))
    const { bytesRead } = await file.read(header, 0, header.length, 0)
    checkMediaHeader(header.subarray(0, bytesRead), info.size, format)
    return { file, size: info.size, mtimeMs: info.mtimeMs, format }
  } catch (error) {
    await file.close()
    throw error
  }
}

export async function copyOpenedFile(source: { file: FileHandle; size: number; mtimeMs: number }, destination: string) {
  const { file, size, mtimeMs } = source
  try {
    const content = size ? file.createReadStream({ start: 0, end: size - 1, autoClose: false }) : Buffer.alloc(0)
    await atomicWrite(destination, content, async () => {
      const current = await file.stat()
      if (current.size !== size || current.mtimeMs !== mtimeMs) throw Error(t('A origem mudou durante a cópia. Insira o arquivo novamente.'))
    })
  } finally {
    await file.close()
  }
}

export async function importMediaFile(root: string, input: MediaInput): Promise<ImportedMedia> {
  const fromDisk = typeof input === 'string'
  const path = fromDisk && /^file:/i.test(input) ? fileURLToPath(input) : fromDisk ? input : ''
  if (fromDisk && (!isAbsolute(path) || path.includes('\0'))) throw Error(t('Caminho de mídia inválido.'))
  const name = fromDisk ? basename(path) : input?.name
  const ext = avFormat(name)
  if (!ext) throw Error(t('Escolha um arquivo MP4, MKV, WebM, MP3 ou M4A.'))
  if (fromDisk) return { src: await storeAsset(root, ext, await openMedia(path, ext)), name }
  if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength > MAX_AV_CLIPBOARD_BYTES)
    throw Error(t('Para clipes com mais de 64 MB, selecione o arquivo em disco.'))
  const bytes = Buffer.from(input.bytes.buffer, input.bytes.byteOffset, input.bytes.byteLength)
  checkMediaHeader(bytes.subarray(0, 4096), bytes.byteLength, ext)
  return { src: await storeAsset(root, ext, bytes), name }
}

export function openMediaAsset(root: string, src: string) {
  const asset = typeof src === 'string' && avAssetPath.exec(src)?.[1]
  if (!asset) throw Error(t('Anexo de mídia inválido.'))
  return openMedia(join(root, 'assets', asset), avFormat(asset)!, true)
}

export function mediaFilename(src: string, name: string) {
  if (!avAssetPath.test(src)) throw Error(t('Anexo de mídia inválido.'))
  return attachmentFilename(name, avFormat(src)!)
}

export function attachmentFilename(name: string, ext: string) {
  let label = typeof name === 'string' ? name.normalize('NFC').replace(/\.(mp4|mkv|webm|mp3|m4a|gifv?|webp|png|jpe?g|pdf|md|markdown|txt)$/i, '') : ''
  label = label.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_').slice(0, 96).trim().replace(/^[. ]+|[. ]+$/g, '')
  if (!label || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(label)) label = t('Mídia')
  return label + '.' + ext
}

export async function exportMediaFile(root: string, src: string, destination: string) {
  await copyOpenedFile(await openMediaAsset(root, src), destination)
}
