import { t } from '../src/i18n'
import { ClipboardItem, clipboard, dialog, net, type BrowserWindow } from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readNoteImage } from './image-import'
import { atomicWrite } from './storage'

function imageFilename(alt: string | undefined, ext: string) {
  let stem = typeof alt === 'string' ? alt.normalize('NFC').trim().replace(/\.(png|jpe?g|gif|webp|svg)$/i, '') : ''
  stem = stem.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_').slice(0, 60).replace(/^[. ]+|[. ]+$/g, '')
  if (!stem || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = t('Imagem')
  return stem + '.' + ext
}

export async function exportNoteImage(win: BrowserWindow, dataRoot: string, src: string,
  action: 'copyFile' | 'saveAs', alt: string | undefined, currentCopy: () => boolean) {
  if (action !== 'copyFile' && action !== 'saveAs') throw Error(t('Operação de imagem inválida.'))
  const { bytes, ext } = await readNoteImage(dataRoot, src, (url, init) => net.fetch(url, init))
  const filename = imageFilename(alt, ext)
  if (action === 'saveAs') {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: t('Salvar imagem como'), defaultPath: filename,
      filters: [{ name: ext === 'jpg' ? 'JPEG' : ext.toUpperCase(), extensions: ext === 'jpg' ? ['jpg', 'jpeg'] : [ext] }],
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    })
    if (!canceled && filePath) await atomicWrite(filePath, bytes)
    return
  }

  // Clipboard managers may keep this file reference after the app quits.
  // Give the recipient its own copy so edits cannot overwrite the attachment.
  if (!currentCopy()) return
  const folder = await mkdtemp(join(tmpdir(), 'folio-clipboard-'))
  let copied = false
  try {
    const file = join(folder, filename)
    await writeFile(file, bytes, { mode: 0o600, flag: 'wx' })
    if (!currentCopy()) return
    const uri = pathToFileURL(file).href
    const formats: Record<string, string> = { 'text/uri-list': uri }
    if (process.platform === 'linux') formats['electron application/osclipboard;format="x-special/gnome-copied-files"'] = 'copy\n' + uri
    await clipboard.write([new ClipboardItem(formats)])
    copied = true
  } finally {
    if (!copied) await rm(folder, { recursive: true, force: true })
  }
}
