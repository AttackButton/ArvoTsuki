import { frameCommand } from '../src/shared/media-keys'
import { getLanguage, languageForLocale, setLanguage, t } from '../src/i18n'
import {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  Menu,
  MessageChannelMain,
  net,
  powerMonitor,
  protocol,
  screen,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { once } from 'node:events'
import { existsSync, mkdirSync, watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { profileLayout, profileEnvironment } from './profile'
import { pathToFileURL } from 'node:url'
import { LibraryCatalog } from './library-catalog'
import { libraryActions, lockLibrary, openLibrarySession, type LibrarySession } from './library-session'
import { websitePartition } from '../src/shared/website'
import { ocrModels, changeOcrModel } from './ocr-models'
import { validOcrRegions } from '../src/shared/ocr'
import { NativeLibrarySource, NoteTransfers } from './note-transfers'
import { RestoreSession } from './restore-session'
import { PluginStore } from './plugins'
import { pluginPermissions } from '../src/shared/plugins'
import { Backups } from './backups'
import { atomicWrite } from './storage'
import { parseSettings, readSettingsFile, serializeSettings, settingsDestination, settingsFileName } from './settings-file'
import { SessionShutdown } from './session-shutdown'
import type { WindowBounds } from './preferences'
import { restoreScaledBounds, windowPlacement } from './window-placement'
import { exportNoteImage } from './image-export'
import { AnnotatedPdfExporter } from './pdf-export'
import { attachmentFilename, copyOpenedFile, exportMediaFile, mediaFilename, type MediaInput } from './av-file'
import { DocumentReads, importAttachment, openDocumentAsset } from './document-file'
import { MarkdownFiles } from './markdown-file'
import { attachmentLocations, changeAttachmentFile, externalPath, importLocalFiles, localFilePath, projectInfo } from './project-file'
import { fileChoices } from './file-choices'
import { externalProjectPath, projectSource } from '../src/shared/project-file'
import { documentAssetPath, documentExtension, documentFormat } from '../src/shared/document-file'
import { attachmentDialog, selectedExtensions } from './attachment-picker'
import type { AttachmentMode } from '../src/shared/attachment-formats'
import { avFormats } from '../src/shared/av-media'
import { mediaResponse } from './av-protocol'
import { CompatibleVideos } from './mkv-compatibility'
import { VideoFrameTimes } from './video-frame-times'
import { MkvThumbnails } from './mkv-thumbnail'
import { MediaCache } from './av-cache'
import { openDefaultMedia, pruneExternalMedia } from './open-default-media'
import { canPasteInNote, importClipboardImages, writeImageClipboard } from './clipboard-images'
import { readAnimationSource, readNoteImage, type FetchImage } from './image-import'
import { ConversationFiles } from './conversation-file'
import { importFlag, importUsage, readTreeFile, runImport, writeCommandOutput } from './import-command'
import { externalURL } from './links'
import { allowWebsiteCards } from './website-session'
import { playerOrigin, youtubeEmbed, youtubeExternalLink, youtubePlayerResponse } from './youtube-player'
import { fetchYoutubeTitle } from './youtube-title'
import { displayName, executableName } from '../src/shared/branding'
import identity from '../config/identity.json' with { type: 'json' }
import type { DesktopAPI, LibraryEntry, Preferences, TabSession } from '../src/shared/api'
import { assetURL } from '../src/shared/image-asset'
import { isLibraryId, libraryDestination, notebookLink, noteLink } from '../src/shared/note-link'
import { escapeHTML } from '../src/shared/escape-html'

const commandIndex = process.argv.indexOf(importFlag)
const importing = commandIndex !== -1
if (process.platform === 'linux') {
  // Earlier file chooser portals ignore defaultPath. Their native GTK/KDE
  // fallback supports opening the attachment picker in the user's home folder.
  if (!app.commandLine.hasSwitch('xdg-portal-required-version'))
    app.commandLine.appendSwitch('xdg-portal-required-version', '4')
  if (importing) {
    app.commandLine.appendSwitch('ozone-platform', 'headless')
    app.disableHardwareAcceleration()
  }
  const ozone = app.commandLine.getSwitchValue('ozone-platform')
  const wayland = ozone && ozone !== 'auto' ? ozone === 'wayland' :
    process.env.XDG_SESSION_TYPE === 'wayland' || (!process.env.XDG_SESSION_TYPE && !!process.env.WAYLAND_DISPLAY)
  // Chromium can decode 10-bit frames but display black through NVIDIA's
  // Wayland GPU memory buffers (https://issues.chromium.org/issues/548711898).
  // Choose the frame upload path before the GPU process starts.
  if (wayland && existsSync('/proc/driver/nvidia/version'))
    app.commandLine.appendSwitch('disable-gpu-memory-buffer-video-frames')
}
app.setName(displayName)
if (process.platform === 'win32') app.setAppUserModelId(identity.applicationId)
if (process.platform === 'linux') app.setDesktopName(executableName + '.desktop')
const profile = profileLayout(app.getPath('appData'), app.getPath('home'), process.env)
app.setPath('userData', profile.userData)
if (profile.xdg) {
  const { state, cache } = profile.xdg
  for (const path of [profile.userData, profile.data, state])
    mkdirSync(path, { recursive: true, mode: 0o700 })
  try { mkdirSync(cache, { recursive: true, mode: 0o700 }) } catch { /* Optional, like the OCR cache. */ }
  app.setPath('sessionData', join(state, 'chromium'))
  app.setPath('crashDumps', join(state, 'Crashpad'))
  app.setAppLogsPath(join(state, 'logs'))
}

function openCatalog() {
  return LibraryCatalog.open(profile.data, { separateOriginal: !!profile.xdg })
}

function libraryCache(id: string) {
  return profile.xdg && join(profile.xdg.cache, 'libraries', id)
}

function startLibrary(entry: LibraryEntry, reviewingBackup = false) {
  return openLibrarySession(entry, reviewingBackup, libraryCache(entry.id))
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'folio-asset', privileges: { standard: true, secure: true } },
  { scheme: 'folio-player', privileges: { standard: true, secure: true } },
  { scheme: 'folio-media', privileges: { standard: true, secure: true, stream: true } },
])
const entry = join(__dirname, '../dist/index.html')
let window: BrowserWindow | null = null
let handoff: { quit: boolean } | undefined

function validSender(event: IpcMainEvent | IpcMainInvokeEvent) {
  return (
    window &&
    event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame &&
    event.senderFrame.url === pathToFileURL(entry).href
  )
}

// A private reply port keeps a delayed answer from completing a later retry.
async function savePlaybackForBackup(win: BrowserWindow, shutdown: AbortSignal, ready: () => boolean) {
  const signal = AbortSignal.any([shutdown, AbortSignal.timeout(30_000)])
  // An overdue backup can fire during a slow startup. App registers the
  // playback listener just before signalling that it can handle close requests.
  try {
    while (!ready()) await once(ipcMain, 'notes:close-ready', { signal })
  } catch { return false }
  if (signal.aborted || win.isDestroyed() || win.webContents.isCrashed()) return false
  const { port1, port2 } = new MessageChannelMain()
  try {
    return await new Promise<boolean>(resolve => {
      signal.addEventListener('abort', () => resolve(false), { once: true })
      port1.once('close', () => resolve(false))
      port1.once('message', event => resolve(event.data === true))
      port1.start()
      win.webContents.postMessage('notes:save-playback-for-backup', null, [port2])
    })
  } finally { port1.close() }
}

async function initialize() {
  setLanguage(languageForLocale(profileEnvironment(process.env, 'LANGUAGE') || app.getLocale()))
  const catalog = await openCatalog()
  const active = await startLibrary(catalog.current).catch(error => {
    if (catalog.current.original) throw error
    return startLibrary(catalog.fallbackToOriginal())
  })
  await openWindow(catalog, active)
}

// A switch gets a new renderer and a fresh set of per-library services.
// Keep the old bindings local: a late result cannot mutate the next library.
async function openWindow(catalog: LibraryCatalog, active: LibrarySession, inherited?: WindowBounds) {
  const { library } = active
  let listening = false
  let closing = false
  const release: Array<() => void> = []
  const current = catalog.current
  const ses = current.original ? session.defaultSession : session.fromPartition('persist:library-' + current.id)
  const cache = libraryCache(current.id)
  if (cache) ses.setCodeCachePath(join(cache, 'code'))
  const initialPreferences = await library.preferences()
  setLanguage(initialPreferences.language)
  let frameKeys = initialPreferences.mediaFrameKeys
  const dataRoot = library.root
  void pruneExternalMedia(dataRoot).catch(error => console.warn('Limpeza de mídias temporárias:', error))
  const compatibleVideos = new CompatibleVideos(dataRoot)
  const frameTimes = new VideoFrameTimes(dataRoot, compatibleVideos)
  const thumbnails = new MkvThumbnails(dataRoot)
  ses.protocol.handle('folio-asset', async request => {
    if (request.url.startsWith('folio-asset://video-thumbnail/frame?'))
      return closing || !window ? new Response(null, { status: 410 }) : thumbnails.response(request)
    const name = assetURL.exec(request.url)?.[1]
    if (!name) return new Response(null, { status: 404 })
    if (name.endsWith('.svg')) {
      try {
        const image = await readNoteImage(dataRoot, '../assets/' + name)
        if (image.ext !== 'svg') return new Response(null, { status: 415 })
        return new Response(new Uint8Array(image.bytes), { headers: {
          'Content-Type': 'image/svg+xml',
          'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'none'",
          'X-Content-Type-Options': 'nosniff',
        } })
      } catch { return new Response(null, { status: 404 }) }
    }
    return net.fetch(pathToFileURL(join(dataRoot, 'assets', name)).href)
  })
  ses.protocol.handle('folio-player', request => youtubePlayerResponse(request, () =>
    net.fetch(pathToFileURL(join(__dirname, 'youtube-bridge.js')).href)))
  ses.protocol.handle('folio-media', request => new URL(request.url).hostname === 'compatible'
    ? compatibleVideos.response(request) : mediaResponse(dataRoot, request))
  function clearSession() {
    for (const scheme of ['folio-asset', 'folio-player', 'folio-media']) ses.protocol.unhandle(scheme)
    ses.webRequest.onBeforeRequest(null)
    ses.webRequest.onBeforeSendHeaders(null)
    ses.setPermissionCheckHandler(null)
    ses.setPermissionRequestHandler(null)
  }
  // Chromium supplies a resource type here even for custom-scheme requests.
  // A vector attachment may only be loaded in its isolated image mode.
  ses.webRequest.onBeforeRequest({ urls: ['folio-asset://local/*.svg', 'folio-asset://video-thumbnail/*', 'folio-media://*/*'] }, (details, done) => {
    if (details.url.startsWith('folio-media:') || details.url.startsWith('folio-asset://video-thumbnail/')) {
      const expectedType = details.url.startsWith('folio-media:') ? 'media' : 'image'
      done({ cancel: details.resourceType !== expectedType || !window || details.webContentsId !== window.webContents.id ||
        details.frame?.url !== pathToFileURL(entry).href })
    } else done({ cancel: details.resourceType !== 'image' })
  })
  const fullscreenOrigin = (isMain: boolean, url: string) => isMain ? url === pathToFileURL(entry).href : youtubeEmbed(url)
  ses.setPermissionCheckHandler((wc, permission, _origin, details) =>
    !!window && wc === window.webContents && permission === 'fullscreen' &&
    fullscreenOrigin(details.isMainFrame, details.requestingUrl ?? ''))
  ses.setPermissionRequestHandler((wc, permission, callback, details) =>
    callback(!!window && wc === window.webContents && permission === 'fullscreen' &&
      fullscreenOrigin(details.isMainFrame, details.requestingUrl)))
  // Chromium omits the HTTP Referer for a custom-scheme parent. YouTube asks
  // desktop clients to identify themselves with their registered application ID.
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube-nocookie.com/embed/*'] }, (details, done) => {
    if (!window || details.webContentsId !== window.webContents.id || details.initiatorOrigin !== playerOrigin ||
        details.resourceType !== 'subFrame' || !youtubeEmbed(details.url)) return done({})
    const headers = { ...details.requestHeaders }
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'referer') delete headers[key]
    }
    headers.Referer = 'https://' + identity.applicationId + '/'
    done({ requestHeaders: headers })
  })
  Menu.setApplicationMenu(null)
  // Still validate the destination's settings on a switch, so damaged files
  // are recovered before the next save. Only a cold start uses its geometry.
  const saved = await library.getBounds()
  const bounds = inherited ?? saved
  const placement = windowPlacement(bounds, screen.getPrimaryDisplay().workArea, screen.getAllDisplays().map(d => d.workArea))
  const scaled = !Number.isInteger(screen.getDisplayMatching(placement).scaleFactor)
  const win = new BrowserWindow({
    ...placement,
    show: false,
    minWidth: 640,
    minHeight: 480,
    title: displayName,
    icon: join(__dirname, 'icon.png'),
    backgroundColor: '#181a1d',
    webPreferences: {
      // A hidden replacement needs to paint at the foreground frame rate.
      backgroundThrottling: !inherited,
      session: ses,
      preload: join(__dirname, 'preload.cjs'),
      additionalArguments: ['--folio-ui=' + getLanguage()],
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  })
  window = win
  // Keep the source's permission checks in force until its renderer is gone.
  win.once('closed', clearSession)
  if (scaled) restoreScaledBounds(win, placement)
  function showWindow() {
    if (bounds.maximized) win.maximize()
    win.show()
  }
  if (!inherited) showWindow()
  const backupKey = catalog.localBackupKey
  const localBackup = profile.xdg && backupKey ? {
    config: join(profile.userData, 'backups', backupKey),
    state: join(profile.xdg.state, 'reminders', backupKey),
  } : undefined
  const backups = new Backups(library, message => {
    if (!win.isDestroyed()) win.webContents.send('notes:backup-error', message)
  }, status => {
    if (!win.isDestroyed()) win.webContents.send('notes:backup-status', status)
  }, signal => savePlaybackForBackup(win, signal, () => listening), localBackup)
  await backups.open()
  win.webContents.setWindowOpenHandler(({ url, referrer }) => {
    const link = youtubeExternalLink(url, referrer.url)
    // The editor can pause and sample the active video before opening its watch page.
    if (link) win.webContents.send('notes:youtube-link', link)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  // Keyboard events in the embedded player never bubble to the note. Forward
  // only a directional command from our YouTube frames, never arbitrary keys.
  win.webContents.on('before-input-event', (event, input) => {
    const host = win.webContents
    const command = input.type === 'keyDown' && !input.control && !input.alt && !input.meta && !input.isComposing &&
      frameCommand(frameKeys, input.key, input.shift)
    if (command) {
      const frame = host.focusedFrame
      const wrapper = frame && youtubeEmbed(frame.url) ? frame.parent : frame
      if (wrapper?.parent === host.mainFrame && wrapper.url.startsWith(playerOrigin + '/player.html?')) {
        event.preventDefault()
        host.send('notes:youtube-step', command)
        return
      }
    }
    if (input.isAutoRepeat || !['Control', 'Meta', 'Shift', 'Alt'].includes(input.key)) return
    if (host.focusedFrame && host.focusedFrame !== host.mainFrame)
      host.send('notes:frame-selection-modifier', !input.alt && (input.control || input.meta || input.shift))
  })
  const stopWebsiteCards = allowWebsiteCards(win.webContents, pathToFileURL(entry).href)

  let search: AbortController | undefined
  let previousTabs: Promise<TabSession> | undefined
  let copyGeneration = 0
  let imageTextCopy: AbortController | undefined
  let imageExtraction: AbortController | undefined
  const pdfOcr = new Map<string, AbortController>()
  let modelChange: AbortController | undefined
  const conversations = new ConversationFiles(source => library.importImage(source))
  const restores = new RestoreSession(catalog, () => backups.pauseForLibrarySwitch())
  const noteTransfers = new NoteTransfers(library, async options => {
    const result = await dialog.showOpenDialog(win, options)
    return result.canceled ? [] : result.filePaths
  })
  const plugins = new PluginStore(dataRoot)
  // Node fetch exposes each Location before following it. Use the same user
  // agent for preview and download so CDNs negotiate the same image variant.
  const fetchWebImage: FetchImage = (url, init) => {
    const headers = new Headers(init.headers)
    headers.set('User-Agent', win.webContents.getUserAgent())
    return fetch(url, { ...init, headers })
  }
  const mediaCache = new MediaCache(dataRoot, fetch, fetchWebImage)
  const documentReads = new DocumentReads(dataRoot)
  const markdownFiles = new MarkdownFiles(library, profile.data)
  let externalOpens = new AbortController()
  function listen(channel: string, listener: (event: IpcMainEvent, ...args: unknown[]) => void) {
    ipcMain.on(channel, listener)
    release.push(() => ipcMain.off(channel, listener))
  }
  listen('notes:watch-markdown', (event, src, subscribe) => {
    if (!validSender(event) || typeof src !== 'string' || !externalProjectPath.test(src)) return
    if (subscribe === false) { void markdownFiles.unwatch(src); return }
    if (subscribe !== true || closing) return
    const notify = () => {
      if (!host.isDestroyed() && !host.isCrashed()) host.send('notes:markdown-file-changed', src)
    }
    void markdownFiles.watch(src, notify).catch(notify)
  })
  listen('notes:begin-copy', event => {
    if (validSender(event)) {
      copyGeneration++
      imageTextCopy?.abort(Error(t('Leitura da imagem cancelada por uma cópia mais recente.')))
    }
  })
  const clearMedia = (keepRevisions = false) => {
    for (const task of pdfOcr.values()) task.abort()
    modelChange?.abort()
    documentReads.clear()
    externalOpens.abort()
    externalOpens = new AbortController()
    return Promise.all([keepRevisions ? markdownFiles.idle() : markdownFiles.clear(),
      mediaCache.cancelAll(), frameTimes.clear().then(() => compatibleVideos.clear()), thumbnails.clear()])
  }
  let pageWatcher: FSWatcher | undefined
  try {
    pageWatcher = watch(join(dataRoot, 'pages'), { persistent: false }, (_event, filename) => {
      if (win.isDestroyed()) return
      const id = typeof filename === 'string' && filename.endsWith('.md') && filename.slice(0, -3)
      if (!filename || isLibraryId(id)) win.webContents.send('notes:link-files-changed', id ? [id] : undefined)
    })
    pageWatcher.on('error', () => pageWatcher?.close())
  } catch { /* Focus and opening the panel also reconcile external changes. */ }
  let cleanup: Promise<void> | undefined
  function closeLibrary(interactive = false) {
    if (cleanup) return cleanup
    copyGeneration++
    pageWatcher?.close()
    search?.abort()
    imageTextCopy?.abort()
    imageExtraction?.abort()
    conversations.close()
    cleanup = Promise.all([clearMedia(), restores.close(), backups.close()]).finally(() => active.close(interactive)).then(() => {})
    return cleanup
  }
  win.webContents.on('render-process-gone', () => {
    if (cleanup) return
    void restores.close()
    imageExtraction?.abort()
    void clearMedia()
    void library.rendererGone()
  })
  async function copyLibraryLink(href: string, label?: string) {
    const target = libraryDestination(href)
    if (!target || label !== undefined && typeof label !== 'string') throw Error(t('Link da biblioteca inválido.'))
    const generation = copyGeneration
    const item = (await library.list()).find(item => item.id === target.id &&
      item.kind === (target.kind === 'notebook' ? 'notebook' : 'page'))
    // A copied broken link can still carry its own text and original UUID.
    const name = label || item?.name || (target.kind === 'note' ? (await library.preferences()).pendingNoteLinks[target.id] : undefined)
    if (!name) throw Error(t('O destino já não está na biblioteca.'))
    if (generation !== copyGeneration) return
    const html = '<a href="' + href + '">' + escapeHTML(name) + '</a>'
    await clipboard.write([new ClipboardItem({
      'text/plain': href,
      'text/html': new Blob([html], { type: 'text/html' }),
    })])
  }
  library.onInlineTagsChanged = () => {
    if (!host.isDestroyed() && !host.isCrashed()) host.send('notes:inline-tags-changed')
  }
  library.onPageVersionWarning = message => {
    if (!host.isDestroyed() && !host.isCrashed()) host.send('notes:page-version-warning', message)
  }
  const notifyRules = (rules: Preferences['fileAssociations']) => {
    // The file batch has committed. A closing renderer will read the saved rules at startup.
    try {
      if (!host.isDestroyed() && !host.isCrashed()) host.send('notes:file-associations-changed', rules)
    } catch (error) { console.warn(error) }
  }
  const chooseFiles = fileChoices(win)
  const insertFiles = (files: MediaInput[], allowed?: string[], mode?: AttachmentMode) =>
    importLocalFiles(library, files, chooseFiles, notifyRules, allowed && new Set(allowed), mode)
  const pdfExporter = new AnnotatedPdfExporter(library, documentReads, async defaultPath => {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: t('Exportar cópia anotada'), defaultPath, filters: [{ name: 'PDF', extensions: ['pdf'] }],
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    })
    if (!canceled) return filePath
  })
  const ops: Omit<DesktopAPI, 'interfaceLanguage' | 'libraryReady' | 'onInlineTagsChanged' | 'onLinkFilesChanged' | 'onMarkdownFileChanged' | 'onCloseRequest' | 'onSuspend' | 'onYoutubeLink' | 'copyNoteImage' | 'readAnimation' | 'pickImage' | 'importMedia' | 'importLocalFiles' | 'onFileAssociationsChanged' | 'setSaveDelayed' | 'onBeforeBackup' | 'onBackupError' | 'onBackupStatus' | 'onPageVersionWarning'> = {
    libraryCatalog: async () => catalog.state(),
    libraryAction: libraryActions(catalog, {
      checkReady(switching) {
        if (handoff || closing || win.isDestroyed() || saveDelayed || !listening)
          throw Error(t('Aguarde o salvamento das notas antes de trocar de biblioteca.'))
        if (switching) backups.assertConfigurable()
      },
      async chooseFolder(create) {
        const defaultPath = create === 'restore' ? await backups.restoreFolder() ?? app.getPath('home') : undefined
        if (closing || win.isDestroyed()) return
        const result = await dialog.showOpenDialog(win, {
          title: create === 'restore' ? t('Escolha a pasta do backup que deseja restaurar') :
            create ? t('Escolha onde criar a biblioteca') : t('Abrir biblioteca'),
          ...(defaultPath && { defaultPath }),
          properties: create === true ? ['openDirectory', 'createDirectory'] : ['openDirectory'],
        })
        if (!result.canceled) return result.filePaths[0]
      },
      async confirmOpen(path) {
        const { response } = await dialog.showMessageBox(win, {
          type: 'question',
          message: t('Você confia nesta biblioteca?'),
          detail: path + '\n\n' + t('Abra apenas bibliotecas de origem conhecida. Mídias vinculadas podem acessar a internet e backups configurados podem ser retomados.'),
          buttons: [t('Cancelar'), t('Abrir')],
          defaultId: 0, cancelId: 0,
        })
        return response === 1
      },
      async showFolder(path) {
        const error = await shell.openPath(path)
        if (error) throw Error(error)
      },
      switchTo,
    }, restores),
    list: () => library.list(),
    headers: () => library.headers(),
    updateHeaders: (revision, action) => library.updateHeaders(revision, action),
    noteTemplates: forNotebook => library.noteTemplates(forNotebook),
    updateNoteTemplates: (revision, action) => library.updateNoteTemplates(revision, action),
    createFromTemplate: (...args) => library.createFromTemplate(...args),
    tags: () => library.tags(),
    updateTags: (revision, action) => library.updateTags(revision, action),
    changedLinkPages: ids => library.changedLinkPages(ids),
    indexLinkPages: updates => library.indexLinkPages(updates),
    queryLinks: query => library.queryLinks(query),
    listSearchCandidates: (scope, period) => library.listSearchCandidates(scope, period),
    readPageForSearch: id => library.readPageForSearch(id),
    searchPages(query) {
      search?.abort()
      search = new AbortController()
      return library.searchPages(query, search.signal)
    },
    async cancelPageSearch() { search?.abort() },
    reserveNoteLink: name => library.reserveNoteLink(name),
    createLinkedNote: (...args) => library.createLinkedNote(...args),
    linkTargetInfo: id => library.linkTargetInfo(id),
    createReplacementNote: (...args) => library.createReplacementNote(...args),
    createMarkdownNote: (...args) => library.createMarkdownNote(...args),
    create: (...args) => library.create(...args),
    removeMany: (...args) => library.removeMany(...args),
    trashHistory: () => library.trashHistory(),
    undoTrash: (token) => library.undoTrash(token),
    redoTrash: (token) => library.redoTrash(token),
    listTrash: () => library.listTrash(),
    restore: (...args) => library.restore(...args),
    purgeTrash: (id) => library.purgeTrash(id),
    moveMany: (...args) => library.moveMany(...args),
    stepSiblings: (...args) => library.stepSiblings(...args),
    sortSiblings: (...args) => library.sortSiblings(...args),
    move: (...args) => library.move(...args),
    remove: (id) => library.remove(id),
    rename: (...args) => library.rename(...args),
    readPage: (id) => library.readPage(id),
    listPageVersions: pageId => library.listPageVersions(pageId),
    readPageVersion: (pageId, versionId) => library.readPageVersion(pageId, versionId),
    savePageVersion: (...args) => library.savePageVersion(...args),
    restorePageVersion: (pageId, versionId) => library.restorePageVersion(pageId, versionId),
    deletePageVersion: (pageId, versionId) => library.deletePageVersion(pageId, versionId),
    savePage: (...args) => library.savePage(...args),
    protectPage: (...args) => library.protectPage(...args),
    // Must work even if a filesystem operation has stalled Library.run.
    async copyDraft(text) {
      if (typeof text !== 'string' || !text) throw Error(t('Nenhum conteúdo para copiar.'))
      await clipboard.writeText(text)
    },
    checkpointPage: (...args) => library.checkpointPage(...args),
    backupStatus: async () => backups.status(),
    backupNotice: () => backups.notice(),
    async chooseBackupFolder(recentFolder) {
      for (;;) {
        backups.assertConfigurable()
        let path = recentFolder
        if (path === undefined) {
          const { canceled, filePaths } = await dialog.showOpenDialog(win, {
            title: t('Escolher pasta para backups da biblioteca'),
            properties: ['openDirectory', 'createDirectory'],
          })
          if (canceled || !filePaths.length) return backups.status()
          path = filePaths[0]
        }
        const { target, relation } = await backups.checkFolder(path, recentFolder !== undefined)
        if (relation === 'same-volume' || relation === 'same-disk') {
          const { response } = await dialog.showMessageBox(win, {
            type: 'warning', title: t('Backup da biblioteca'),
            message: relation === 'same-volume'
              ? t('Esta pasta fica no mesmo volume da biblioteca.')
              : t('Esta pasta fica no mesmo disco físico da biblioteca.'),
            detail: t('Uma falha na unidade pode afetar as notas e as cópias. Se possível, escolha uma pasta em outro disco.'),
            buttons: [t('Usar esta pasta'), t('Escolher outra pasta…'), t('Cancelar')],
            defaultId: 1, cancelId: 2, noLink: true,
          })
          if (response === 1) {
            recentFolder = undefined
            continue
          }
          if (response !== 0) return backups.status()
        }
        return backups.configure(target)
      }
    },
    forgetBackupFolder: folder => backups.forgetFolder(folder),
    backupNow: async () => backups.start(),
    recheckBackupFolder: async () => {
      // Do not hold the editor's action queue while a remote volume responds.
      void backups.recheck()
      return backups.status()
    },
    dismissBackupFolderWarning: async () => backups.dismissDestinationWarning(),
    disableBackup: () => backups.configure(null),
    listRecoveries: () => library.listRecoveries(),
    readRecovery: id => library.readRecovery(id),
    restoreRecovery: id => library.restoreRecovery(id),
    discardRecovery: id => library.discardRecovery(id),
    saveYoutubePositions: (...args) => library.saveYoutubePositions(...args),
    fetchYoutubeTitle,
    mediaBookmarks: (...args) => library.mediaBookmarks(...args),
    mediaSpeed: (...args) => library.mediaSpeed(...args),
    attachmentDocument: (...args) => library.attachmentDocument(...args),
    exportAnnotatedPdf: (ref, includeComments) => pdfExporter.save(ref, includeComments),
    saveHeadingFolds: (...args) => library.saveHeadingFolds(...args),
    beginTabSession() {
      return previousTabs ??= library.beginTabSession().catch(error => {
        previousTabs = undefined
        throw error
      })
    },
    preferences: () => library.preferences(),
    async exportSettings(settings) {
      const content = serializeSettings(settings)
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: t('Exportar configurações…'), defaultPath: settingsFileName,
        filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['showOverwriteConfirmation', 'createDirectory'],
      })
      if (canceled || !filePath) return false
      const target = await settingsDestination(filePath)
      await atomicWrite(target, content).catch(() => { throw Error(t('Não foi possível gravar o arquivo de configurações.')) })
      return true
    },
    async importSettings(backupToken) {
      if (backupToken !== undefined) return parseSettings(restores.settings(backupToken), await ocrModels(dataRoot))
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: t('Importar configurações…'), properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
      })
      if (canceled || !filePaths.length) return null
      const text = await readSettingsFile(filePaths[0])
      return parseSettings(text, await ocrModels(dataRoot))
    },
    async preferenceWarning() {
      const { folder, error } = backups.status()
      return [library.preferenceWarning, !folder && error].filter(Boolean).join(' ') || null
    },
    exportNoteImage: (src, action, name) => {
      const generation = copyGeneration
      return exportNoteImage(win, dataRoot, src, action, name, () => generation === copyGeneration)
    },
    async setPreferences(patch) {
      await library.setPreferences(patch)
      if (patch.mediaFrameKeys != null) frameKeys = (await library.preferences()).mediaFrameKeys
    },
    listPlugins: () => plugins.list(),
    async installPlugin() {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: t('Instalar plugin local'),
        properties: ['openFile'],
        filters: [{ name: t('Manifesto de plugin em JSON'), extensions: ['json'] }],
      })
      if (canceled || !filePaths.length) return null
      return plugins.install(filePaths[0], async (previous, next) => {
        const permissions = next.permissions.map(key => pluginPermissions[key]).join('\n') || t('Nenhuma permissão.')
        const { response } = await dialog.showMessageBox(win, {
          type: 'question', title: t('Substituir plugin'),
          message: t('Substituir “{0}” {1} por “{2}” {3}?', previous.name, previous.version, next.name, next.version),
          detail: t('Ambos usam o identificador {0}. A nova versão ficará desativada.\n\nPermissões solicitadas\n{1}', next.id, permissions),
          buttons: [t('Cancelar'), t('Substituir')], defaultId: 0, cancelId: 0, noLink: true,
        })
        return response === 1
      })
    },
    uninstallPlugin: id => plugins.uninstall(id, async manifest => {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', title: t('Desinstalar plugin'),
        message: t('Desinstalar “{0}” {1}?', manifest.name, manifest.version),
        detail: t('A cópia local de {0} será removida agora. Suas notas e os arquivos originais serão preservados.', manifest.id),
        buttons: [t('Cancelar'), t('Desinstalar')], defaultId: 0, cancelId: 0, noLink: true,
      })
      return response === 1
    }),
    importImage: source => library.importImage(source, (url, init) => net.fetch(url, init)),
    canPasteInNote,
    async pasteInNote(plain?: boolean) {
      if (plain === true) win.webContents.pasteAndMatchStyle()
      else win.webContents.paste()
    },
    importClipboardImages: () => importClipboardImages(dataRoot, source => library.importImage(source)),
    importClipboardFiles: () => importClipboardImages(dataRoot, source => library.importImage(source), insertFiles),
    attachmentLocations: sources => attachmentLocations(library, sources),
    projectInfo: src => projectInfo(library, src, path =>
      app.getFileIcon(path, { size: 'normal' }).then(icon => icon.isEmpty() ? undefined : icon.toDataURL()).catch(() => undefined)),
    async copyAttachmentPath(src) {
      if (!projectSource(src)) throw Error(t('Arquivo indisponível'))
      await clipboard.writeText(await (externalProjectPath.test(src) ? externalPath(library, src) : localFilePath(library, src)))
    },
    changeAttachmentFile: (src, action) => changeAttachmentFile(library, src, action, async ext => {
      const result = await dialog.showOpenDialog(win, {
        title: t('Localizar arquivo…'), properties: ['openFile'], filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      })
      return result.canceled ? undefined : result.filePaths[0]
    }, notifyRules),
    async showInFolder(src) { shell.showItemInFolder(await localFilePath(library, src)) },
    readDocument(src, id) {
      if (closing) throw Error(t('A janela está fechando.'))
      return documentReads.read(src, id, async () => {
        const prefs = await library.preferences()
        const format = documentFormat(src)
        return format === 'pdf' ? prefs.previewPdf : format === 'md' ? prefs.previewMarkdown : format === 'txt' && prefs.previewText
      })
    },
    async cancelDocumentRead(id) { documentReads.cancel(id) },
    openMarkdownFile(src) {
      if (closing) throw Error(t('A janela está fechando.'))
      return markdownFiles.open(src)
    },
    saveMarkdownFile: (src, revision, text) => markdownFiles.save(src, revision, text),
    readMarkdownDraft: src => markdownFiles.readDraft(src),
    writeMarkdownDraft: (src, draft) => markdownFiles.writeDraft(src, draft),
    cacheMedia: (url, id) => {
      if (closing) throw Error(t('A janela está fechando.'))
      return mediaCache.start(url, id)
    },
    finishMediaCache: id => mediaCache.finish(id),
    cancelMediaCache: id => mediaCache.cancel(id),
    async pickFiles(formats, mode = 'copy') {
      if (mode !== 'copy' && mode !== 'link' && mode !== 'rules') throw Error(t('Operação inválida.'))
      const extensions = formats === 'all' ? undefined : selectedExtensions(formats, (await library.projectPreferences()).fileAssociations)
      const { canceled, filePaths } = await dialog.showOpenDialog(win, attachmentDialog(app.getPath('home'), extensions ?? ['*']))
      return canceled ? [] : insertFiles(filePaths, extensions, mode)
    },
    async pickMedia() {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: t('Inserir áudio ou vídeo'), properties: ['openFile', 'multiSelections'],
        filters: [{ name: t('Áudio e vídeo'), extensions: avFormats }],
      })
      return canceled ? [] : insertFiles(filePaths, avFormats)
    },
    prepareCompatibleVideo: (src, id) => compatibleVideos.prepare(src, id),
    releaseCompatibleVideo: id => compatibleVideos.release(id),
    videoFrameTimes: (src, around) => closing ? Promise.resolve([]) : frameTimes.read(src, around),
    async openMediaInDefaultApp(src) {
      const signal = externalOpens.signal
      if (closing) throw Error(t('A janela está fechando.'))
      if (projectSource(src)) {
        const error = await shell.openPath(await localFilePath(library, src))
        if (error) throw Error(t('Não foi possível abrir a mídia no aplicativo padrão. {0}', error))
        return
      }
      if (!(await library.preferences()).showOpenMediaInDefaultApp) throw Error(t('A abertura no aplicativo padrão está desativada.'))
      await openDefaultMedia(dataRoot, src, path => shell.openPath(path), signal, fetch, fetchWebImage)
    },
    async saveMedia(src, name) {
      const doc = documentAssetPath.test(src) && documentExtension(src)
      const filename = doc ? attachmentFilename(name, doc) : mediaFilename(src, name)
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: doc ? t('Salvar documento') : t('Salvar arquivo de mídia'), defaultPath: filename, properties: ['showOverwriteConfirmation', 'createDirectory'],
      })
      if (canceled || !filePath) return
      if (doc) await copyOpenedFile(await openDocumentAsset(dataRoot, src), filePath)
      else await exportMediaFile(dataRoot, src, filePath)
    },
    ocrModels: () => ocrModels(dataRoot),
    async changeOcrModel(code, install) {
      if (closing || modelChange || typeof install !== 'boolean') throw Error(t('Operação inválida.'))
      const request = modelChange = new AbortController()
      try {
        // Network access must never occupy the library's serialized save queue.
        return install === true ? await changeOcrModel(dataRoot, code, true, request.signal)
          : await library.removeOcrModel(code, request.signal)
      } finally { modelChange = undefined }
    },
    clearOcrCache: () => library.clearOcrCache(),
    noteOcrSources: id => library.noteOcrSources(id),
    inspectImageOcr: src => library.inspectImageOcr(src),
    inspectPdfOcrPages: hashes => library.inspectPdfOcrPages(hashes),
    clearOcrSources: (images, pageHashes) => library.clearOcrSources(images, pageHashes),
    async recognizePdfPage(bytes, id, rescan = false) {
      if (typeof rescan !== 'boolean') throw Error(t('Operação inválida.'))
      if (closing || !isLibraryId(id) || pdfOcr.has(id) || pdfOcr.size >= 4)
        throw Error(t('Identificador de leitura de documento inválido.'))
      const controller = new AbortController()
      pdfOcr.set(id, controller)
      try { return await library.recognizePdfPage(bytes, controller.signal, rescan) }
      finally { pdfOcr.delete(id) }
    },
    async cancelPdfOcr(id) { pdfOcr.get(id)?.abort() },
    async extractImageText(src, rescan = false, regions) {
      if (typeof rescan !== 'boolean' || (regions !== undefined && !validOcrRegions(regions)))
        throw Error(t('Operação inválida.'))
      imageExtraction?.abort()
      const controller = new AbortController()
      imageExtraction = controller
      try {
        return await library.reviewImageText(src, controller.signal, rescan, regions)
      } finally {
        if (imageExtraction === controller) imageExtraction = undefined
      }
    },
    async cancelImageExtraction() { imageExtraction?.abort() },
    imageOcrReview: (src, action) => library.imageOcrReview(src, action),
    async copyImageText(src) {
      const controller = new AbortController()
      imageTextCopy = controller
      try {
        const text = await library.readImageText(src, controller.signal)
        controller.signal.throwIfAborted()
        if (!text.trim()) return false
        await clipboard.writeText(text)
        return true
      } finally {
        if (imageTextCopy === controller) imageTextCopy = undefined
      }
    },
    copyNoteLink: id => copyLibraryLink(noteLink(id)),
    async copyLink(href, label) {
      if (libraryDestination(href)) return copyLibraryLink(href, label)
      // Validate with the same rules as opening the link, then keep its spelling.
      externalURL(href)
      await clipboard.writeText(href)
    },
    async copyFavoriteTargets(ids) {
      if (!Array.isArray(ids) || !ids.length || !ids.every(isLibraryId)) throw Error(t('Seleção de favoritos inválida.'))
      const generation = copyGeneration
      const tree = new Map((await library.list()).map(item => [item.id, item]))
      const links = Array.from(new Set(ids), id => {
        const item = tree.get(id)
        if (!item) throw Error(t('O item selecionado já não está na biblioteca.'))
        return item.kind === 'page' ? noteLink(id) : notebookLink(id)
      })
      if (generation === copyGeneration) await clipboard.writeText(links.join('\n'))
    },
    async readFavoriteTargets() {
      const text = await clipboard.readText()
      const available = new Map((await library.list()).map(item => [item.id, item.kind]))
      const ids = new Set<string>()
      for (const line of text.trim().split(/\r?\n/)) {
        const target = libraryDestination(line)
        if (target?.kind === 'note' && available.get(target.id) === 'page' ||
            target?.kind === 'notebook' && available.get(target.id) === 'notebook') ids.add(target.id)
      }
      if (!ids.size) throw Error(t('Copie uma nota ou um caderno da biblioteca para colar nos Favoritos.'))
      return [...ids]
    },
    async openLink(value) {
      const url = externalURL(value)
      if (await library.shouldConfirmExternalLinks()) {
        const { response } = await dialog.showMessageBox(win, {
          type: 'question', title: t('Abrir link externo'), message: t('Abrir este link fora do {app}?'),
          detail: url, buttons: [t('Cancelar'), t('Abrir link')], defaultId: 0, cancelId: 0, noLink: true,
        })
        if (response !== 1) return false
      }
      await shell.openExternal(url)
      return true
    },
    async previewNoteTransfer(request) {
      try { return await noteTransfers.preview(request) }
      catch (error) {
        if (!(error instanceof NativeLibrarySource)) throw error
        const restore = await restores.preview(error.root)
        if (!restore) throw error
        return { restore }
      }
    },
    finishNoteTransfer: (...args) => noteTransfers.finish(...args),
    async importTreeFile() {
      const selection = await dialog.showOpenDialog(win, {
        title: t('Importar estrutura'),
        properties: ['openFile'],
        filters: [{ name: t('Estrutura de cadernos em JSON'), extensions: ['json'] }],
      })
      if (selection.canceled || !selection.filePaths.length) return null
      const manifest = await readTreeFile(selection.filePaths[0])
      const { created, reused } = await library.importTree(manifest)
      return { created, reused }
    },
    async pickConversationHTML() {
      if (!(await library.preferences()).enableConversationImport)
        throw Error(t('Ative a importação de conversas HTML nas preferências.'))
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: t('Importar conversa de arquivo HTML'),
        properties: ['openFile'],
        filters: [{ name: t('Página web salva'), extensions: ['html', 'htm'] }],
      })
      return canceled || !filePaths.length ? null : conversations.open(filePaths[0])
    },
    importConversationImage: (token, reference) => conversations.image(token, reference),
    async finishConversationImport(token) { conversations.finish(token) },
    async pickImages(multiple = true) {
      const result = await dialog.showOpenDialog(win, {
        title: multiple ? t('Inserir imagens') : t('Inserir imagem'),
        properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
        filters: [{ name: t('Imagens'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }],
      })
      if (multiple) return result.canceled ? [] : insertFiles(result.filePaths, ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'])
      const images = []
      if (!result.canceled) for (const path of result.filePaths) images.push(await library.importImage({ kind: 'file', path }))
      return images
    },
  }
  const preloadOps = {
    importLocalFiles: (files: MediaInput[]) => insertFiles(files),
    importMediaFile: (input: MediaInput) => importAttachment(dataRoot, input),
    readNoteImage: (src: string) => readNoteImage(dataRoot, src, (url, init) => net.fetch(url, init)),
    readAnimationSource: (src: string) => readAnimationSource(dataRoot, src, fetchWebImage),
    writeImageClipboard,
  }
  for (const [key, method] of Object.entries({ ...ops, ...preloadOps })) {
    ipcMain.handle('notes:' + key, (event, ...args: unknown[]) => {
      if (!validSender(event)) throw Error(t('Origem inválida.'))
      return Reflect.apply(method, undefined, args)
    })
    release.push(() => ipcMain.removeHandler('notes:' + key))
  }
  const host = win.webContents
  let lastBounds: WindowBounds = { ...win.getNormalBounds(), maximized: !!bounds.maximized }
  let approved = false
  let saveConfirmed = false
  let saveDelayed = false
  let disabled = false
  let generation = 0
  let requestId = 0
  let awaiting: number | undefined
  let transition: {
    entry: LibraryEntry
    reviewingBackup: boolean
    resumeBackups(): void
    resolve(): void
    reject(error: unknown): void
  } | undefined

  function switchTo(entry: LibraryEntry, reviewingBackup = false) {
    const resumeBackups = backups.pauseForLibrarySwitch()
    return new Promise<void>((resolve, reject) => {
      transition = { entry, reviewingBackup, resumeBackups, resolve, reject }
      startClose()
    })
  }

  function resume(reason?: unknown) {
    if (transition) {
      transition.resumeBackups()
      transition.reject(reason ?? Error(t('Não foi possível salvar as notas. A biblioteca atual continua aberta.')))
      transition = undefined
      saveConfirmed = false
    }
    if (awaiting !== undefined && !host.isDestroyed() && !host.isCrashed())
      host.send('notes:close-cancelled', awaiting)
    awaiting = undefined
    closing = false
    if (disabled && !win.isDestroyed()) win.setEnabled(true)
    disabled = false
  }
  function requestSave() {
    // Reuse any interactive save already in flight. A late reply from a
    // timed-out request must never approve the next attempt to close.
    if (awaiting !== undefined) return
    if (saveConfirmed || !listening || host.isDestroyed() || host.isCrashed()) {
      if (shutdown.active) shutdown.saved(true)
      else void finishClose(generation)
      return
    }
    awaiting = ++requestId
    host.send('notes:close-request', awaiting)
  }

  // Keep a recent geometry snapshot. During logout the compositor can
  // disappear before the renderer finishes saving, particularly on Wayland.
  function rememberBounds() {
    if (closing || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
    const normal = win.getNormalBounds()
    const maximized = win.isMaximized()
    // Moving a maximized window to another monitor can leave its restore
    // rectangle on the previous one. Keep the current monitor in that case.
    if (maximized) {
      const area = screen.getDisplayMatching(win.getBounds()).workArea
      lastBounds = { ...windowPlacement(normal, area, [area]), maximized }
    } else lastBounds = { ...normal, maximized }
  }
  win.on('move', rememberBounds)
  win.on('resize', rememberBounds)
  win.on('maximize', rememberBounds)
  win.on('unmaximize', rememberBounds)
  win.on('restore', rememberBounds)
  const shutdown = new SessionShutdown({
    requestSave,
    resume,
    async close() {
      if (!cleanup) await library.saveBounds(lastBounds).catch(error => console.warn('Posição da janela:', error))
      await closeLibrary()
    },
    exit: code => app.exit(code),
  })
  function endSession(committed: boolean) {
    if (!shutdown.active) {
      generation++
      closing = true
      void mediaCache.cancelActive().catch(error => console.warn('Cancelamento de mídia:', error))
    }
    shutdown.start(committed)
  }
  const onQuerySessionEnd = (event: Electron.Event) => {
    if (approved) return
    event.preventDefault()
    endSession(false)
  }
  const onSessionEnd = () => endSession(true)
  win.on('query-session-end', onQuerySessionEnd)
  win.on('session-end', onSessionEnd)
  // Electron 45 declares a zero-argument listener, but passes the cancellable
  // event on platforms that can delay shutdown.
  const onShutdown = (event?: Electron.Event) => {
    event?.preventDefault()
    endSession(true)
  }
  const onSuspend = () => {
    if (!closing && listening && !host.isDestroyed() && !host.isCrashed()) host.send('notes:suspend')
  }
  powerMonitor.on('shutdown', onShutdown)
  powerMonitor.on('suspend', onSuspend)
  release.push(() => {
    win.off('query-session-end', onQuerySessionEnd)
    win.off('session-end', onSessionEnd)
    powerMonitor.off('shutdown', onShutdown)
    powerMonitor.off('suspend', onSuspend)
  })
  if (process.platform !== 'win32') {
    const onSignal = () => endSession(false)
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
      process.on(signal, onSignal)
      release.push(() => process.off(signal, onSignal))
    }
  }

  function interactive(id: number) {
    return generation === id && !shutdown.active && !win.isDestroyed()
  }
  async function finishClose(id: number) {
    let next: LibrarySession | undefined
    try {
      // A failed library switch resumes this renderer and its open files.
      // Invalidate the revisions only when the old window actually goes away.
      await clearMedia(!!transition)
      await library.idle()
      if (!interactive(id)) return
      if (transition) {
        const { entry } = transition
        if (!saveConfirmed || !listening || host.isCrashed()) return resume()
        // Keep the current window alive until the new database is usable
        // and the selection has been durably recorded.
        next = await startLibrary(await catalog.resolve(entry.id), transition.reviewingBackup)
        if (!interactive(id)) return await next.close(false)
        await catalog.activate(entry.id)
        if (!interactive(id)) return await next.close(false)
        // An early reply would put the new library's name above the old notes.
        const { resolve } = transition
        transition = undefined
        void replaceWindow(next).finally(resolve).catch(openError)
        return
      }
    } catch (error) {
      if (next) await next.close(false).catch(console.error)
      if (!interactive(id)) return
      if (transition) return resume(error)
      console.warn('Limpeza de mídia pendente.', error)
    }
    approved = true
    win.close()
  }
  async function prepareClose(id: number) {
    // Give the renderer's close handshake a chance to confirm files already applied.
    try { await mediaCache.cancelActive() }
    catch (error) {
      if (transition && interactive(id)) return resume(error)
      console.warn('Cancelamento de mídia:', error)
    }
    if (!interactive(id)) return
    try {
      await library.saveBounds(lastBounds)
    } catch (error) {
      if (!interactive(id)) return
      if (transition) return resume(error)
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        title: t('Posição da janela'),
        message: t('Ocorreu um erro ao gravar a posição da janela.'),
        detail: String(error),
        buttons: [t('Continuar no {app}'), t('Fechar mesmo assim')],
        defaultId: 0,
        cancelId: 0,
      })
      if (!interactive(id)) return
      if (response === 0) {
        resume()
        return
      }
    }
    if (interactive(id)) requestSave()
  }
  listen('notes:close-ready', (event, value) => {
    if (validSender(event)) listening = value === true
  })
  listen('notes:close-result', (event, saved, id) => {
    if (!validSender(event) || !closing || awaiting === undefined || id !== awaiting) return
    if (!transition || shutdown.active) awaiting = undefined
    saveConfirmed = saved === true
    if (shutdown.active) return shutdown.saved(saved === true)
    const attempt = generation
    if (saved === true) void finishClose(attempt)
    // A file editor waiting for a user decision already has its own dialog.
    // Do not offer to discard the entire session as a failed note save.
    else if (transition || saved === 'cancel') resume()
    else {
      resume()
      void dialog
        .showMessageBox(win, {
          type: 'warning',
          title: t('Alterações pendentes'),
          message: t('O salvamento falhou. Você pode voltar à nota e copiar suas alterações.'),
          buttons: [t('Voltar à nota'), t('Fechar e descartar alterações')],
          defaultId: 0,
          cancelId: 0,
        })
        .then(({ response }) => {
          if (response === 1 && interactive(attempt)) void finishClose(attempt)
        })
    }
  })
  // An interactive close disables the window even while saveBounds is
  // waiting behind a stalled note. Keep the emergency copy accessible.
  listen('notes:save-delayed', (event, delayed) => {
    if (!validSender(event) || typeof delayed !== 'boolean') return
    saveDelayed = delayed
    if (delayed && closing && !approved && !saveConfirmed && !shutdown.active) {
      generation++
      resume()
    }
  })
  function startClose() {
    if (handoff) {
      handoff.quit = true
      return
    }
    if (closing || (saveDelayed && !host.isCrashed())) return
    rememberBounds()
    closing = true
    win.setEnabled(false)
    disabled = true
    void prepareClose(++generation)
  }
  win.on('close', (event) => {
    if (approved) return
    event.preventDefault()
    startClose()
  })
  win.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) { listening = false; saveDelayed = false; void clearMedia() }
  })
  win.once('closed', () => {
    if (window === win) window = null
  })
  // app.quit() can bypass window-all-closed. Let the normal window close
  // handle the save first, then quit once the storage queue has drained.
  const onQuit = (event: Electron.Event) => {
    if (!window) return
    event.preventDefault()
    startClose()
  }
  app.on('before-quit', onQuit)
  release.push(() => app.off('before-quit', onQuit))
  function onAllClosed() {
    if (handoff || shutdown.active) return
    for (const dispose of release) dispose()
    void closeLibrary(saveConfirmed).then(() => app.quit()).catch(openError)
  }
  app.once('window-all-closed', onAllClosed)
  async function replaceWindow(next: LibrarySession) {
    // The save and catalog change have committed. Keep only the disabled
    // source window on screen while switching the per-library services.
    handoff = { quit: false }
    window = null
    host.setAudioMuted(true)
    for (const dispose of release) dispose()
    try {
      await stopWebsiteCards().catch(error => {
        console.warn(error)
        if (!win.isDestroyed()) win.destroy()
      })
      await closeLibrary(true)
      const sites = session.fromPartition(websitePartition)
      await sites.closeAllConnections()
      await Promise.all([sites.clearStorageData(), sites.clearCache(), sites.clearAuthCache()])
      await openWindow(catalog, next, lastBounds)
    } finally {
      if (!win.isDestroyed()) win.destroy()
      app.off('window-all-closed', onAllClosed)
      const { quit } = handoff
      handoff = undefined
      if (quit) app.quit()
    }
  }
  if (!inherited) return win.loadFile(entry)
  const painted = new Promise<void>(resolve => {
    listen('notes:library-ready', event => { if (validSender(event)) resolve() })
  })
  // Never strand the user behind a disabled window if startup stalls.
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>(resolve => { timer = setTimeout(resolve, 8000) })
  try {
    await Promise.race([win.loadFile(entry).then(() => painted), deadline])
    const visible = new Promise<void>(resolve => win.once('show', () => resolve()))
    showWindow()
    host.setBackgroundThrottling(true)
    await Promise.race([visible, deadline])
  } finally { clearTimeout(timer) }
}

async function importFromCommandLine(args: string[]) {
  try {
    if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
      await writeCommandOutput(importUsage)
      return 0
    }
    if (args.length !== 1 || !args[0]) throw Error(importUsage.trim())
    if (!app.requestSingleInstanceLock({ folioCommand: importFlag })) {
      throw Error(
        'Esta biblioteca está em uso. Feche o ' + displayName + ' para importar pelo terminal ou use Arquivo → Importar estrutura… na janela aberta.',
      )
    }
    await app.whenReady()
    const catalog = await openCatalog()
    const { warning } = catalog.state()
    if (warning) throw Error(warning)
    const release = await lockLibrary(catalog.current.path)
    try {
      const result = await runImport(catalog.current.path, args[0])
      await writeCommandOutput(JSON.stringify(result) + '\n')
    } finally { release() }
    return 0
  } catch (error) {
    await writeCommandOutput((error instanceof Error ? error.message : String(error)) + '\n', true)
    return 1
  }
}
function openError(error: unknown) {
  dialog.showErrorBox(t('Não foi possível abrir o {app}'), String(error))
  app.exit(1)
}

if (importing) {
  void importFromCommandLine(process.argv.slice(commandIndex + 1)).then(
    (code) => app.exit(code),
    () => app.exit(1),
  )
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('before-quit', event => {
    if (handoff) {
      event.preventDefault()
      handoff.quit = true
    }
  })
  app.on('second-instance', (_event, _argv, _directory, data) => {
    if (handoff) return
    if (
      data &&
      typeof data === 'object' &&
      'folioCommand' in data &&
      data.folioCommand === importFlag
    )
      return
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app
    .whenReady()
    .then(initialize)
    .catch(openError)
}
