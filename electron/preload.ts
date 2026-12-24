import { baseLanguage, isLanguage, setLanguage, t } from '../src/i18n'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { MAX_AV_CLIPBOARD_BYTES } from '../src/shared/av-media'
import { MAX_IMAGE_BYTES, type BackupStatus, type DesktopAPI } from '../src/shared/api'
import { validOcrRegions } from '../src/shared/ocr'

async function mediaInput(file: File | string) {
  if (typeof file === 'string') return file
  const path = webUtils.getPathForFile(file)
  if (path) return path
  if (file.size > MAX_AV_CLIPBOARD_BYTES) throw Error(t('Para anexos com mais de 64 MB, selecione o arquivo em disco.'))
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
}

function exitPreview() {
  const card = document.fullscreenElement
  if (!card?.matches('.website-card, .document-file, .reading-body:has(.website-card[data-fullscreen])') ||
    document.querySelector('dialog[open], :popover-open:not(.markdown-copy-feedback)') ||
    card.matches('.markdown-card') && card.querySelector('.markdown-search:not([hidden])')) return
  void document.exitFullscreen().catch(() => {})
}
ipcRenderer.on('notes:preview-escape', exitPreview)
// A card, split and separate editor can all display the same link.
// Keep one subscription per reference and a single IPC listener per window.
const markdownListeners = new Map<string, Set<() => void>>()
ipcRenderer.on('notes:markdown-file-changed', (_event, src: string) => {
  markdownListeners.get(src)?.forEach(notify => notify())
})

// Let clicks reach the card behind a player or embedded browser surface.
// A focused website keeps its own keyboard input.
let selectionWatch: AbortController | undefined
function setMediaSelectionModifier(active: boolean) {
  if (active === !!selectionWatch) return
  document.documentElement?.toggleAttribute('data-media-selection-modifier', active)
  selectionWatch?.abort()
  selectionWatch = undefined
  if (!active) return

  // A different window or guest can receive keyup. The next real mouse
  // event knows which keys are still held, even when the editor does not.
  selectionWatch = new AbortController()
  const options = { capture: true, passive: true, signal: selectionWatch.signal }
  function reconcile(event: MouseEvent) {
    if (event.isTrusted && !(event.ctrlKey || event.metaKey || event.shiftKey))
      setMediaSelectionModifier(false)
  }
  window.addEventListener('pointermove', reconcile, options)
  window.addEventListener('pointerdown', reconcile, options)
  window.addEventListener('wheel', reconcile, options)
}
function selectionModifier(event: KeyboardEvent) {
  if (!event.repeat && ['Control', 'Meta', 'Shift', 'Alt'].includes(event.key))
    setMediaSelectionModifier(!event.altKey && (event.ctrlKey || event.metaKey || event.shiftKey))
}
ipcRenderer.on('notes:youtube-step', (_event, command: { direction: -1 | 1; pausedOnly: boolean }) => {
  const target = document.activeElement
  if (target instanceof HTMLIFrameElement && target.src.startsWith('folio-player://youtube/player.html?'))
    target.contentWindow?.postMessage({ type: 'folio-youtube-step', ...command }, 'folio-player://youtube')
})
ipcRenderer.on('notes:frame-selection-modifier', (_event, active: boolean) => setMediaSelectionModifier(active))
window.addEventListener('keydown', selectionModifier, true)
window.addEventListener('keyup', selectionModifier, true)
window.addEventListener('blur', () => setMediaSelectionModifier(false))
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.isComposing) exitPreview()
}, true)

// Allow the native clipboard fallback once, during a paste dispatched by Chromium.
let nativePaste = false
let clipboardHasSVG = false
window.addEventListener('paste', event => {
  if (!event.isTrusted) return
  nativePaste = true
  clipboardHasSVG = event.clipboardData?.types.includes('image/svg+xml') ?? false
  setTimeout(() => { nativePaste = false }, 0)
}, true)

async function importSystemClipboardImages(includeMedia = false) {
  if (!nativePaste) return []
  nativePaste = false
  if (clipboardHasSVG) {
    // Chromium grants this read during the paste gesture. On Linux the SVG
    // may be listed with an empty payload by both DataTransfer and Electron.
    const vector = await navigator.clipboard.read().then(async items => {
      const item = items.find(item => item.types.includes('image/svg+xml'))
      return item?.getType('image/svg+xml')
    }).catch(() => undefined)
    if (vector?.size) {
      if (vector.size > MAX_IMAGE_BYTES) throw Error(t('Escolha uma imagem de até 32 MB.'))
      const source = { kind: 'bytes', bytes: new Uint8Array(await vector.arrayBuffer()), name: t('Imagem.svg') }
      return [await ipcRenderer.invoke('notes:importImage', source)]
    }
  }
  return ipcRenderer.invoke(includeMedia ? 'notes:importClipboardFiles' : 'notes:importClipboardImages')
}

let copyGeneration = 0
function beginCopy() {
  ipcRenderer.send('notes:begin-copy')
  return ++copyGeneration
}
for (const type of ['copy', 'cut']) {
  window.addEventListener(type, event => { if (event.isTrusted) beginCopy() }, true)
}

type ImageSize = { width: number; height: number }

async function drawPNG(image: HTMLImageElement | ImageBitmap, { width, height }: ImageSize) {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw Error(t('Não foi possível copiar os pixels da imagem.'))
  context.drawImage(image, 0, 0, width, height)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

async function svgPNG(bytes: Uint8Array<ArrayBuffer>, viewBoxSize?: ImageSize) {
  // Chromium's detached <img> uses SVG image mode. A data URL keeps the
  // canvas readable for diagrams with HTML labels inside foreignObject.
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(new Blob([bytes], { type: 'image/svg+xml' }))
  })
  const image = new Image()
  image.src = data
  await image.decode()
  const { width, height } = viewBoxSize ?? { width: image.naturalWidth, height: image.naturalHeight }
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)))
    throw Error(t('O SVG não tem dimensões válidas para copiar como pixels.'))
  // Vector coordinates are unbounded. Limit the pixel buffer to 64 MiB and
  // 8192 pixels per side without changing the stored drawing.
  const scale = Math.min(1, 8192 / Math.max(width, height), 4096 / Math.sqrt(width) / Math.sqrt(height))
  const size = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
  return { ...size, bytes: await drawPNG(image, size) }
}

async function clipboardPNG(bytes: Uint8Array<ArrayBuffer>, ext: string, viewBoxSize?: ImageSize) {
  if (ext === 'png') return bytes
  if (ext === 'svg') return (await svgPNG(bytes, viewBoxSize)).bytes
  // Use the source bitmap independent of zoom and of the size in the note.
  const bitmap = await createImageBitmap(new Blob([bytes], { type: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext }))
  try { return await drawPNG(bitmap, bitmap) } finally { bitmap.close() }
}

const requestedLanguage = process.argv.find(arg => arg.startsWith('--folio-ui='))?.split('=')[1]
const interfaceLanguage = isLanguage(requestedLanguage) ? requestedLanguage : baseLanguage
setLanguage(interfaceLanguage)
const api: DesktopAPI = {
  interfaceLanguage,
  libraryReady: () => ipcRenderer.send('notes:library-ready'),
  libraryCatalog: () => ipcRenderer.invoke('notes:libraryCatalog'),
  libraryAction: action => ipcRenderer.invoke('notes:libraryAction', action),
  list: () => ipcRenderer.invoke('notes:list'),
  headers: () => ipcRenderer.invoke('notes:headers'),
  updateHeaders: (revision, action) => ipcRenderer.invoke('notes:updateHeaders', revision, action),
  noteTemplates: forNotebook => ipcRenderer.invoke('notes:noteTemplates', forNotebook),
  updateNoteTemplates: (revision, action) => ipcRenderer.invoke('notes:updateNoteTemplates', revision, action),
  createFromTemplate: (...args) => ipcRenderer.invoke('notes:createFromTemplate', ...args),
  tags: () => ipcRenderer.invoke('notes:tags'),
  updateTags: (revision, action) => ipcRenderer.invoke('notes:updateTags', revision, action),
  changedLinkPages: ids => ipcRenderer.invoke('notes:changedLinkPages', ids),
  indexLinkPages: updates => ipcRenderer.invoke('notes:indexLinkPages', updates),
  queryLinks: query => ipcRenderer.invoke('notes:queryLinks', query),
  onInlineTagsChanged(callback) {
    const listener = () => callback()
    ipcRenderer.on('notes:inline-tags-changed', listener)
    return () => { ipcRenderer.removeListener('notes:inline-tags-changed', listener) }
  },
  onLinkFilesChanged(callback) {
    const listener = (_event: unknown, ids?: string[]) => callback(ids)
    ipcRenderer.on('notes:link-files-changed', listener)
    return () => { ipcRenderer.removeListener('notes:link-files-changed', listener) }
  },
  searchPages: (query) => ipcRenderer.invoke('notes:searchPages', query),
  cancelPageSearch: () => ipcRenderer.invoke('notes:cancelPageSearch'),
  listSearchCandidates: (scope, period) => ipcRenderer.invoke('notes:listSearchCandidates', scope, period),
  readPageForSearch: id => ipcRenderer.invoke('notes:readPageForSearch', id),
  reserveNoteLink: name => ipcRenderer.invoke('notes:reserveNoteLink', name),
  createLinkedNote: (...args) => ipcRenderer.invoke('notes:createLinkedNote', ...args),
  linkTargetInfo: id => ipcRenderer.invoke('notes:linkTargetInfo', id),
  createReplacementNote: (...args) => ipcRenderer.invoke('notes:createReplacementNote', ...args),
  createMarkdownNote: (...args) => ipcRenderer.invoke('notes:createMarkdownNote', ...args),
  create: (...args) => ipcRenderer.invoke('notes:create', ...args),
  rename: (...args) => ipcRenderer.invoke('notes:rename', ...args),
  remove: (id) => ipcRenderer.invoke('notes:remove', id),
  removeMany: (...args) => ipcRenderer.invoke('notes:removeMany', ...args),
  trashHistory: () => ipcRenderer.invoke('notes:trashHistory'),
  undoTrash: (token) => ipcRenderer.invoke('notes:undoTrash', token),
  redoTrash: (token) => ipcRenderer.invoke('notes:redoTrash', token),
  listTrash: () => ipcRenderer.invoke('notes:listTrash'),
  restore: (...args) => ipcRenderer.invoke('notes:restore', ...args),
  purgeTrash: (id) => ipcRenderer.invoke('notes:purgeTrash', id),
  moveMany: (...args) => ipcRenderer.invoke('notes:moveMany', ...args),
  stepSiblings: (...args) => ipcRenderer.invoke('notes:stepSiblings', ...args),
  sortSiblings: (...args) => ipcRenderer.invoke('notes:sortSiblings', ...args),
  move: (...args) => ipcRenderer.invoke('notes:move', ...args),
  readPage: (id) => ipcRenderer.invoke('notes:readPage', id),
  listPageVersions: pageId => ipcRenderer.invoke('notes:listPageVersions', pageId),
  readPageVersion: (pageId, versionId) => ipcRenderer.invoke('notes:readPageVersion', pageId, versionId),
  savePageVersion: (...args) => ipcRenderer.invoke('notes:savePageVersion', ...args),
  restorePageVersion: (pageId, versionId) => ipcRenderer.invoke('notes:restorePageVersion', pageId, versionId),
  deletePageVersion: (pageId, versionId) => ipcRenderer.invoke('notes:deletePageVersion', pageId, versionId),
  onPageVersionWarning(callback) {
    const listener = (_event: Electron.IpcRendererEvent, message: string) => callback(message)
    ipcRenderer.on('notes:page-version-warning', listener)
    return () => { ipcRenderer.removeListener('notes:page-version-warning', listener) }
  },
  savePage: (...args) => ipcRenderer.invoke('notes:savePage', ...args),
  protectPage: (...args) => ipcRenderer.invoke('notes:protectPage', ...args),
  copyDraft: text => {
    beginCopy()
    return ipcRenderer.invoke('notes:copyDraft', text)
  },
  checkpointPage: (...args) => ipcRenderer.invoke('notes:checkpointPage', ...args),
  backupStatus: () => ipcRenderer.invoke('notes:backupStatus'),
  backupNotice: () => ipcRenderer.invoke('notes:backupNotice'),
  chooseBackupFolder: recentFolder => ipcRenderer.invoke('notes:chooseBackupFolder', recentFolder),
  forgetBackupFolder: folder => ipcRenderer.invoke('notes:forgetBackupFolder', folder),
  backupNow: () => ipcRenderer.invoke('notes:backupNow'),
  recheckBackupFolder: () => ipcRenderer.invoke('notes:recheckBackupFolder'),
  dismissBackupFolderWarning: () => ipcRenderer.invoke('notes:dismissBackupFolderWarning'),
  disableBackup: () => ipcRenderer.invoke('notes:disableBackup'),
  onBeforeBackup(callback) {
    const listener = async (event: Electron.IpcRendererEvent) => {
      const [reply] = event.ports
      try {
        reply.postMessage(await callback() === true)
      } catch {
        reply.postMessage(false)
      } finally { reply.close() }
    }
    ipcRenderer.on('notes:save-playback-for-backup', listener)
    return () => { ipcRenderer.removeListener('notes:save-playback-for-backup', listener) }
  },
  onBackupStatus(callback) {
    const listener = (_event: Electron.IpcRendererEvent, status: BackupStatus) => callback(status)
    ipcRenderer.on('notes:backup-status', listener)
    return () => { ipcRenderer.removeListener('notes:backup-status', listener) }
  },
  onBackupError(callback) {
    const listener = (_event: Electron.IpcRendererEvent, message: string) => callback(message)
    ipcRenderer.on('notes:backup-error', listener)
    return () => { ipcRenderer.removeListener('notes:backup-error', listener) }
  },
  listRecoveries: () => ipcRenderer.invoke('notes:listRecoveries'),
  readRecovery: id => ipcRenderer.invoke('notes:readRecovery', id),
  restoreRecovery: id => ipcRenderer.invoke('notes:restoreRecovery', id),
  discardRecovery: id => ipcRenderer.invoke('notes:discardRecovery', id),
  saveYoutubePositions: (...args) => ipcRenderer.invoke('notes:saveYoutubePositions', ...args),
  fetchYoutubeTitle: videoId => ipcRenderer.invoke('notes:fetchYoutubeTitle', videoId),
  mediaBookmarks: (...args) => ipcRenderer.invoke('notes:mediaBookmarks', ...args),
  mediaSpeed: (...args) => ipcRenderer.invoke('notes:mediaSpeed', ...args),
  attachmentDocument: (...args) => ipcRenderer.invoke('notes:attachmentDocument', ...args),
  exportAnnotatedPdf: (...args) => ipcRenderer.invoke('notes:exportAnnotatedPdf', ...args),
  saveHeadingFolds: (...args) => ipcRenderer.invoke('notes:saveHeadingFolds', ...args),
  beginTabSession: () => ipcRenderer.invoke('notes:beginTabSession'),
  preferences: () => ipcRenderer.invoke('notes:preferences'),
  exportSettings: settings => ipcRenderer.invoke('notes:exportSettings', settings),
  importSettings: token => ipcRenderer.invoke('notes:importSettings', token),
  preferenceWarning: () => ipcRenderer.invoke('notes:preferenceWarning'),
  setPreferences: (patch) => ipcRenderer.invoke('notes:setPreferences', patch),
  listPlugins: () => ipcRenderer.invoke('notes:listPlugins'),
  installPlugin: () => ipcRenderer.invoke('notes:installPlugin'),
  uninstallPlugin: id => ipcRenderer.invoke('notes:uninstallPlugin', id),
  previewNoteTransfer: request => ipcRenderer.invoke('notes:previewNoteTransfer', request),
  finishNoteTransfer: (...args) => ipcRenderer.invoke('notes:finishNoteTransfer', ...args),
  importTreeFile: () => ipcRenderer.invoke('notes:importTreeFile'),
  pickConversationHTML: () => ipcRenderer.invoke('notes:pickConversationHTML'),
  importConversationImage: (...args) => ipcRenderer.invoke('notes:importConversationImage', ...args),
  finishConversationImport: token => ipcRenderer.invoke('notes:finishConversationImport', token),
  pickImage: async () => (await ipcRenderer.invoke('notes:pickImages', false))[0] ?? null,
  pickImages: () => ipcRenderer.invoke('notes:pickImages'),
  pickMedia: () => ipcRenderer.invoke('notes:pickMedia'),
  pickFiles: (formats, mode) => ipcRenderer.invoke('notes:pickFiles', formats, mode),
  readDocument: (src, id) => ipcRenderer.invoke('notes:readDocument', src, id),
  openMarkdownFile: src => ipcRenderer.invoke('notes:openMarkdownFile', src),
  onMarkdownFileChanged(src, listener) {
    let clients = markdownListeners.get(src)
    if (!clients) {
      clients = new Set()
      markdownListeners.set(src, clients)
      ipcRenderer.send('notes:watch-markdown', src, true)
    }
    const notify = () => listener()
    clients.add(notify)
    return () => {
      if (!clients.delete(notify) || clients.size) return
      markdownListeners.delete(src)
      ipcRenderer.send('notes:watch-markdown', src, false)
    }
  },
  saveMarkdownFile: (src, revision, text) => ipcRenderer.invoke('notes:saveMarkdownFile', src, revision, text),
  readMarkdownDraft: src => ipcRenderer.invoke('notes:readMarkdownDraft', src),
  writeMarkdownDraft: (src, draft) => ipcRenderer.invoke('notes:writeMarkdownDraft', src, draft),
  cancelDocumentRead: id => ipcRenderer.invoke('notes:cancelDocumentRead', id),
  saveMedia: (src, name) => ipcRenderer.invoke('notes:saveMedia', src, name),
  openMediaInDefaultApp: src => ipcRenderer.invoke('notes:openMediaInDefaultApp', src),
  prepareCompatibleVideo: (src, id) => ipcRenderer.invoke('notes:prepareCompatibleVideo', src, id),
  releaseCompatibleVideo: id => ipcRenderer.invoke('notes:releaseCompatibleVideo', id),
  videoFrameTimes: (src, around) => ipcRenderer.invoke('notes:videoFrameTimes', src, around),
  cacheMedia: (url, id) => ipcRenderer.invoke('notes:cacheMedia', url, id),
  finishMediaCache: id => ipcRenderer.invoke('notes:finishMediaCache', id),
  cancelMediaCache: id => ipcRenderer.invoke('notes:cancelMediaCache', id),
  canPasteInNote: () => ipcRenderer.invoke('notes:canPasteInNote'),
  async pasteInNote(plain) {
    if (!navigator.userActivation.isActive) throw Error(t('Escolha Colar no menu da nota.'))
    await ipcRenderer.invoke('notes:pasteInNote', plain)
  },
  importClipboardFiles: () => importSystemClipboardImages(true),
  importMedia: async file => ipcRenderer.invoke('notes:importMediaFile', await mediaInput(file)),
  importLocalFiles: async files => ipcRenderer.invoke('notes:importLocalFiles', await Promise.all(files.map(mediaInput))),
  onFileAssociationsChanged(callback) {
    const listener = (_event: Electron.IpcRendererEvent, rules: Parameters<typeof callback>[0]) => callback(rules)
    ipcRenderer.on('notes:file-associations-changed', listener)
    return () => { ipcRenderer.off('notes:file-associations-changed', listener) }
  },
  copyAttachmentPath: src => ipcRenderer.invoke('notes:copyAttachmentPath', src),
  changeAttachmentFile: (src, action) => ipcRenderer.invoke('notes:changeAttachmentFile', src, action),
  projectInfo: src => ipcRenderer.invoke('notes:projectInfo', src),
  attachmentLocations: sources => ipcRenderer.invoke('notes:attachmentLocations', sources),
  showInFolder: src => ipcRenderer.invoke('notes:showInFolder', src),
  async copyNoteImage(src, html, text, token) {
    const generation = beginCopy()
    const { bytes, ext, viewBoxSize } = await ipcRenderer.invoke('notes:readNoteImage', src)
    if (generation !== copyGeneration) return
    const png = await clipboardPNG(bytes, ext, viewBoxSize)
    if (generation === copyGeneration) await ipcRenderer.invoke('notes:writeImageClipboard', png, html, text, token)
  },
  exportNoteImage: (src, action, suggestedName) => {
    if (action === 'copyFile') beginCopy()
    return ipcRenderer.invoke('notes:exportNoteImage', src, action, suggestedName)
  },
  importImage: source => ipcRenderer.invoke('notes:importImage', source),
  async readAnimation(src) {
    if (src.startsWith('../assets/') && src.endsWith('.svg')) {
      const source = await ipcRenderer.invoke('notes:readNoteImage', src)
      if (source.ext !== 'svg') throw Error(t('O anexo não é um SVG válido.'))
      return { ...await svgPNG(source.bytes, source.viewBoxSize), mime: 'image/png', animated: false }
    }
    const { bytes, mime, width, height } = await ipcRenderer.invoke('notes:readAnimationSource', src)
    if (mime === 'image/png' || mime === 'image/jpeg') return { bytes, mime, width, height, animated: false }
    const decoder = new ImageDecoder({ data: bytes, type: mime, preferAnimation: true })
    try {
      await decoder.tracks.ready
      const track = decoder.tracks.selectedTrack
      if (!track) throw Error(t('Não foi possível ler os quadros da imagem.'))
      // Chromium can report an animated GIF track even for a single still frame.
      return { bytes, mime, animated: track.animated && track.frameCount > 1, frameCount: track.frameCount, width, height }
    } finally {
      decoder.close()
    }
  },
  importClipboardImages: () => importSystemClipboardImages(),
  ocrModels: () => ipcRenderer.invoke('notes:ocrModels'),
  changeOcrModel: (code, install) => ipcRenderer.invoke('notes:changeOcrModel', code, install),
  clearOcrCache: () => ipcRenderer.invoke('notes:clearOcrCache'),
  noteOcrSources: id => ipcRenderer.invoke('notes:noteOcrSources', id),
  inspectImageOcr: src => ipcRenderer.invoke('notes:inspectImageOcr', src),
  inspectPdfOcrPages: hashes => ipcRenderer.invoke('notes:inspectPdfOcrPages', hashes),
  clearOcrSources: (images, pageHashes) => ipcRenderer.invoke('notes:clearOcrSources', images, pageHashes),
  async recognizePdfPage(bytes, id, rescan = false) {
    if (typeof rescan !== 'boolean') throw Error(t('Operação inválida.'))
    return ipcRenderer.invoke('notes:recognizePdfPage', bytes, id, rescan)
  },
  cancelPdfOcr: id => ipcRenderer.invoke('notes:cancelPdfOcr', id),
  copyImageText: src => {
    beginCopy()
    return ipcRenderer.invoke('notes:copyImageText', src)
  },
  async extractImageText(src, rescan = false, regions) {
    if (!navigator.userActivation.isActive) throw Error(t('Escolha Extrair texto no menu da imagem.'))
    if (typeof rescan !== 'boolean' || (regions !== undefined && !validOcrRegions(regions)))
      throw Error(t('Operação inválida.'))
    return ipcRenderer.invoke('notes:extractImageText', src, rescan, regions)
  },
  cancelImageExtraction: () => ipcRenderer.invoke('notes:cancelImageExtraction'),
  imageOcrReview: (src, action) => ipcRenderer.invoke('notes:imageOcrReview', src, action),
  copyNoteLink: id => {
    beginCopy()
    return ipcRenderer.invoke('notes:copyNoteLink', id)
  },
  copyFavoriteTargets: ids => {
    beginCopy()
    return ipcRenderer.invoke('notes:copyFavoriteTargets', ids)
  },
  readFavoriteTargets: () => ipcRenderer.invoke('notes:readFavoriteTargets'),
  copyLink: (href, libraryLabel) => {
    beginCopy()
    return ipcRenderer.invoke('notes:copyLink', href, libraryLabel)
  },
  openLink: (url) => ipcRenderer.invoke('notes:openLink', url),
  onYoutubeLink(callback) {
    const listener = (_event: Electron.IpcRendererEvent, url: string) => callback(url)
    ipcRenderer.on('notes:youtube-link', listener)
    return () => { ipcRenderer.removeListener('notes:youtube-link', listener) }
  },
  onSuspend(callback) {
    const listener = () => callback()
    ipcRenderer.on('notes:suspend', listener)
    return () => { ipcRenderer.removeListener('notes:suspend', listener) }
  },
  setSaveDelayed: delayed => ipcRenderer.send('notes:save-delayed', delayed),
  onCloseRequest: (callback, cancelled) => {
    let latest: number | undefined
    const listener = async (_event: Electron.IpcRendererEvent, requestId: number) => {
      latest = requestId
      let saved: boolean | 'cancel' = false
      try {
        saved = await callback()
      } catch (error) {
        console.error('Falha ao concluir o salvamento da nota:', error)
      }
      ipcRenderer.send('notes:close-result', saved === 'cancel' ? saved : saved === true, requestId)
    }
    const cancel = (_event: Electron.IpcRendererEvent, requestId: number) => {
      if (requestId === latest) cancelled()
    }
    ipcRenderer.on('notes:close-request', listener)
    ipcRenderer.on('notes:close-cancelled', cancel)
    ipcRenderer.send('notes:close-ready', true)
    return () => {
      ipcRenderer.removeListener('notes:close-request', listener)
      ipcRenderer.removeListener('notes:close-cancelled', cancel)
      ipcRenderer.send('notes:close-ready', false)
    }
  },
}
contextBridge.exposeInMainWorld('desktop', api)
