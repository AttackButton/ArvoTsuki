import { session, type WebContents } from 'electron'
import { webAddress } from '../src/shared/web-links'
import { websitePartition } from '../src/shared/website'

/** Web browsing has no access to the editor preload, asset protocols or disk profile. */
export function allowWebsiteCards(host: WebContents, entry: string) {
  const sites = session.fromPartition(websitePartition)
  sites.setPermissionCheckHandler(() => false)
  sites.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  sites.setDevicePermissionHandler(() => false)
  function blockDownload(event: Electron.Event) { event.preventDefault() }
  sites.on('will-download', blockDownload)
  host.once('destroyed', () => sites.removeListener('will-download', blockDownload))
  sites.webRequest.onBeforeRequest(({ url, resourceType }, done) => {
    const allowed = resourceType === 'mainFrame' ? webAddress(url) : /^(https?|wss?|data|blob):/i.test(url)
    done({ cancel: !allowed })
  })

  host.on('will-attach-webview', (event, prefs, params) => {
    if (host.getURL() !== entry || params.partition !== websitePartition || !webAddress(params.src) ||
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
  })
  host.on('did-attach-webview', (_event, guest) => {
    if (guest.session !== sites) { guest.close(); return }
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
}
