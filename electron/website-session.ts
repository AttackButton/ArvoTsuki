import { session, type WebContents } from 'electron'
import { webAddress } from '../src/shared/web-links'
import { websitePartition } from '../src/shared/website'

/** Web browsing has no access to the editor preload, asset protocols or disk profile. */
export function allowWebsiteCards(host: WebContents, entry: string) {
  const sites = session.fromPartition(websitePartition)
  const guests = new Set<WebContents>()
  let attaching = 0
  let stopping: Promise<void> | undefined
  let checkIdle: (() => void) | undefined
  sites.setPermissionCheckHandler(() => false)
  sites.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  sites.setDevicePermissionHandler(() => false)
  function blockDownload(event: Electron.Event) { event.preventDefault() }
  sites.on('will-download', blockDownload)
  host.once('destroyed', () => sites.removeListener('will-download', blockDownload))
  sites.webRequest.onBeforeRequest(({ url, resourceType }, done) => {
    const allowed = resourceType === 'mainFrame' ? webAddress(url) : /^(https?|wss?|data|blob):/i.test(url)
    done({ cancel: !!stopping || !allowed })
  })

  host.on('will-attach-webview', (event, prefs, params) => {
    if (stopping || host.getURL() !== entry || params.partition !== websitePartition || !webAddress(params.src) ||
        params.preload || params.webpreferences || params.allowpopups || params.nodeintegration ||
        params.nodeintegrationinsubframes || params.disablewebsecurity || params.plugins) {
      event.preventDefault()
      return
    }
    delete prefs.preload
    Object.assign(prefs, {
      partition: websitePartition, sandbox: true, contextIsolation: true,
      nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false,
      webviewTag: false, webSecurity: true, allowRunningInsecureContent: false,
      plugins: false, disableDialogs: true, navigateOnDragDrop: false,
    })
    attaching++
  })
  host.on('did-attach-webview', (_event, guest) => {
    if (attaching) attaching--
    if (guest.isDestroyed()) { checkIdle?.(); return }
    guests.add(guest)
    guest.once('destroyed', () => {
      guests.delete(guest)
      checkIdle?.()
    })
    if (stopping || guest.session !== sites) { guest.close(); return }
    guest.setWindowOpenHandler(() => ({ action: 'deny' }))
    // The host document owns fullscreen, even while the guest has keyboard focus.
    guest.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape' && !host.isDestroyed())
        host.send('notes:preview-escape')
    })
    guest.on('will-navigate', event => { if (!webAddress(event.url)) event.preventDefault() })
    guest.on('will-redirect', event => { if (event.isMainFrame && !webAddress(event.url)) event.preventDefault() })
    guest.on('will-attach-webview', event => event.preventDefault())
    guest.on('will-prevent-unload', event => event.preventDefault())
  })

  // The old window may still be visible when the shared website partition
  // is cleared for the next library. Include attaches already in flight.
  async function stop() {
    if (!attaching && !guests.size) return
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await new Promise<void>((resolve, reject) => {
        // On failure the caller must destroy the old host before continuing.
        timer = setTimeout(() => reject(Error('Website views did not close in time')), 1000)
        checkIdle = () => {
          if (!attaching && !guests.size) resolve()
        }
        for (const guest of guests) guest.close()
      })
    } finally {
      clearTimeout(timer)
      checkIdle = undefined
    }
  }
  return () => stopping ??= Promise.resolve().then(stop)
}
