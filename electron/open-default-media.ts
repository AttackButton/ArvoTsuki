import { t } from '../src/i18n'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { chmod, copyFile, lstat, mkdir, readFile, readdir, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { avAssetPath } from '../src/shared/av-media'
import { documentAssetPath } from '../src/shared/document-file'
import { canOpenDefaultMedia } from '../src/shared/default-media'
import { assetPath } from '../src/shared/image-asset'
import { isLibraryId } from '../src/shared/note-link'
import { downloadWebMedia } from './av-cache'
import { openMediaAsset } from './av-file'
import { openDocumentAsset } from './document-file'
import { readNoteImage, type FetchImage } from './image-import'

const cacheName = 'external-media-cache'
const retention = 24 * 60 * 60 * 1000
const marker = '.notarium-preview'

async function fingerprint(path: string) {
  const f = await lstat(path, { bigint: true })
  if (!f.isFile()) throw Error(t('Anexo de mídia inválido.'))
  return [basename(path), f.dev, f.ino, f.mode, f.size, f.mtimeNs, f.ctimeNs].join(':')
}

// External editors can replace a read-only file or create sidecars. Keep
// changed files and any other user-created files, including after a restart.
async function removeUnchangedPreview(folder: string) {
  const entries = await readdir(folder, { withFileTypes: true })
  if (entries.length !== 2 || !entries.every(entry => entry.isFile())) return
  const target = entries.find(entry => entry.name !== marker)
  if (!target || !entries.some(entry => entry.name === marker)) return
  const preview = join(folder, target.name)
  const metadata = join(folder, marker)
  if ((await lstat(metadata)).size > 2048 || await readFile(metadata, 'utf8') !== await fingerprint(preview)) return
  await rm(preview, { force: true })
  await unlink(metadata)
  await rmdir(folder)
}

// A viewer can still need the file after the app closes, particularly on
// Windows. Clean up older downloads at a subsequent startup.
export async function pruneExternalMedia(root: string) {
  const cache = join(root, cacheName)
  const info = await lstat(cache).catch(() => null)
  if (!info?.isDirectory()) return
  const cutoff = Date.now() - retention
  for (const entry of await readdir(cache, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const preview = entry.name.startsWith('preview-') && isLibraryId(entry.name.slice(8))
    if (!preview && !isLibraryId(entry.name)) continue
    const path = join(cache, entry.name)
    const item = await lstat(path).catch(() => null)
    if (item?.isDirectory() && item.mtimeMs < cutoff) {
      const cleanup = preview ? removeUnchangedPreview(path) : rm(path, { recursive: true, force: true })
      await cleanup.catch(() => {}) // An external viewer may hold it open.
    }
  }
}

export async function openDefaultMedia(root: string, src: string, openPath: (path: string) => Promise<string>,
  signal: AbortSignal, fetchMedia = fetch, fetchImage: FetchImage = fetchMedia) {
  if (!canOpenDefaultMedia(src)) throw Error(t('Escolha uma imagem, um áudio, um vídeo ou um documento compatível.'))
  signal.throwIfAborted()
  const av = avAssetPath.exec(src)?.[1]
  const doc = documentAssetPath.exec(src)?.[1]
  const asset = av || doc || assetPath.exec(src)?.[1]
  let temporary: string | undefined
  let handedOff = false
  try {
    let path: string
    if (av) {
      path = join(root, 'assets', av)
      if (!(await lstat(path)).isFile()) throw Error(t('Anexo de mídia inválido.'))
      await (await openMediaAsset(root, src)).file.close()
    } else {
      const cache = join(root, cacheName)
      await mkdir(cache, { recursive: true, mode: 0o700 })
      if (!(await lstat(cache)).isDirectory()) throw Error(t('Diretório temporário de mídia inválido.'))
      const folder = join(cache, 'preview-' + randomUUID())
      await mkdir(folder, { mode: 0o700 })
      temporary = folder
      if (asset) {
        const source = join(root, 'assets', asset)
        const before = await fingerprint(source)
        if (doc) await (await openDocumentAsset(root, src)).file.close()
        else {
          const { ext } = await readNoteImage(root, src)
          if (!asset.endsWith('.' + ext)) throw Error(t('O conteúdo do anexo não corresponde ao formato da imagem.'))
        }
        path = join(folder, asset)
        // Prefer a filesystem clone, never a hard link to the managed bytes.
        await copyFile(source, path, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL)
        if (before !== await fingerprint(source)) throw Error(t('O arquivo foi alterado durante a leitura.'))
      } else path = (await downloadWebMedia(folder, src, signal, fetchMedia, fetchImage, 'external')).path
      await chmod(path, 0o400)
      await writeFile(join(folder, marker), await fingerprint(path), { mode: 0o600, flag: 'wx' })
    }
    signal.throwIfAborted()
    handedOff = true
    const error = await openPath(path)
    if (error) throw Error(t('Não foi possível abrir a mídia no aplicativo padrão. {0}', error))
  } catch (error) {
    if (temporary) {
      if (handedOff) await removeUnchangedPreview(temporary).catch(() => {})
      else await rm(temporary, { recursive: true, force: true })
    }
    throw error
  }
}
