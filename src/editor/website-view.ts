import { t } from '../i18n'
import { reportLiveMedia } from './live-media'
import { blockResize } from './block-resize'
import { mountWebsiteGuest } from './website-guest'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView, NodeView } from '@tiptap/pm/view'
import type { WebviewTag } from 'electron'
import type { WebsiteViewOptions } from './website-card'
import { webAddress } from '../shared/web-links'
import { sameWebsiteSession, websiteAlias } from './website-link'
import { websitePartition } from '../shared/website'
import { pastedWebsites } from './pasted-website'
import { browserTooltip, cardFullscreen, previewLinkTooltip, type PreviewAction } from './card-fullscreen'
import { updatePreviewSize } from './preview-size'
import './website-view.css'

export function websiteView(node: PMNode, view: EditorView, getPos: () => number | undefined, options?: WebsiteViewOptions): NodeView {
  const dom = document.createElement('figure')
  dom.className = 'website-card'
  dom.toggleAttribute('data-half-size', !!node.attrs.halfSize)
  dom.contentEditable = 'false'
  const caption = dom.appendChild(document.createElement('figcaption'))
  const title = caption.appendChild(document.createElement('strong'))
  title.textContent = node.attrs.name
  const source = webAddress(node.attrs.src)
  if (!source || !options) return { dom }
  let { href: original, host } = source
  const domain = caption.appendChild(document.createElement('span'))
  domain.className = 'website-domain'
  let alias = websiteAlias(node)

  const sizing = blockResize(view, dom, getPos, node)
  const controls = caption.appendChild(document.createElement('span'))
  controls.className = 'media-file-actions'
  const nav = dom.appendChild(document.createElement('div'))
  nav.className = 'website-nav'
  const status = dom.appendChild(document.createElement('span'))
  status.className = 'media-file-status'
  status.setAttribute('role', 'status')

  function command(parent: HTMLElement, name: string, run: () => void, text = name) {
    const button = parent.appendChild(document.createElement('button'))
    button.type = 'button'
    button.textContent = text
    button.title = name
    button.setAttribute('aria-label', name)
    button.onclick = run
    return button
  }
  function message(text: string) {
    status.textContent = text
    status.hidden = !text
  }
  function navButton(name: string, run: () => void, path: string) {
    const button = command(nav, name, run, '')
    const icon = button.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    icon.setAttribute('viewBox', '0 0 24 24')
    icon.setAttribute('aria-hidden', 'true')
    icon.appendChild(document.createElementNS(icon.namespaceURI!, 'path')).setAttribute('d', path)
    return button
  }

  let guest: WebviewTag | undefined
  let unmount: (() => void) | undefined
  // Browsing is transient. Only the editor command changes the saved source.
  let current = original
  const open = command(controls, t('Abrir site na nota'), expand)
  function updateCaption() {
    title.textContent = node.attrs.name
    title.title = original
    domain.hidden = !alias
    domain.textContent = alias ? host : ''
    open.title = t('Abrir site na nota ·') + ' ' + original
    guest?.setAttribute('aria-label', t('Navegação em {0}', host))
  }
  updateCaption()
  const back = navButton(t('Voltar no site'), () => guest?.goBack(), 'M11 5l-7 7 7 7M4 12h16')
  const forward = navButton(t('Avançar no site'), () => guest?.goForward(), 'M13 5l7 7-7 7M20 12H4')
  const reload = navButton(t('Recarregar site'), () => guest?.reload(), 'M20 10a8 8 0 1 0-.6 5M20 4v6h-6')
  const home = navButton(t('Voltar ao endereço original'), () => { if (guest) guest.src = original },
    'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10')
  const address = nav.appendChild(document.createElement('input'))
  address.type = 'url'
  address.setAttribute('aria-label', t('Endereço do site'))
  address.title = t('Pressione Enter para navegar. Para salvar o endereço da página atual, use o menu …')
  address.autocomplete = 'off'
  address.spellcheck = false
  address.dir = 'ltr'
  address.onfocus = () => address.select()
  address.onblur = () => { address.value = current; address.scrollLeft = 0 }
  address.onkeydown = event => {
    event.stopPropagation()
    if (event.isComposing) return
    if (event.key === 'Escape') {
      address.value = current
      address.select()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      navigate()
    }
  }
  function navigate() {
    if (!guest) return
    const input = address.value.trim()
    const hostOnly = !input.includes(':') || /^[^/:]+:\d+(?:\/|$)/.test(input)
    const url = webAddress(hostOnly ? 'https://' + input : input)
    if (!url) {
      message(t('Digite um endereço HTTP ou HTTPS válido.'))
      address.select()
      return
    }
    address.blur()
    guest.src = url.href
  }
  const go = command(nav, t('Ir para o endereço'), navigate, t('Ir'))
  go.className = 'website-go'
  go.onmousedown = event => event.preventDefault()
  const more = command(nav, t('Opções do site'), () => {
    const rect = more.getBoundingClientRect()
    siteMenu(rect.left, rect.bottom)
  }, '…')
  nav.oncontextmenu = event => {
    event.preventDefault()
    event.stopPropagation()
    siteMenu(event.clientX, event.clientY)
  }
  const fullscreen = cardFullscreen(dom, controls, status, view, getPos)
  const external = () => options.openLink(current)
  const externalButton = command(controls, t('Abrir no navegador'), external)
  externalButton.className = 'website-external'
  externalButton.title = browserTooltip
  const close = command(controls, t('Recolher site'), collapse)

  function siteMenu(x: number, y: number, commands: PreviewAction[] = []) {
    if (!guest) return
    const edit = options?.editLink
    if (view.editable && edit) {
      const request = (url?: string) => {
        const pos = getPos()
        if (pos !== undefined && guest && view.editable && view.state.doc.nodeAt(pos) === node) edit(pos, url)
      }
      if (current !== original) commands.push([t('Atualizar link original…'), () => request(current),
        t('Substituir o endereço salvo na nota pelo da página atual')])
      commands.push([t('Editar link original…'), () => request(), previewLinkTooltip])
    }
    commands.push([t('Abrir no navegador'), external, browserTooltip],
      [t('Recolher site'), collapse, t('Encerrar a navegação e manter o cartão do site na nota')])
    fullscreen.contextMenu(x, y, commands)
  }

  function refresh() {
    open.hidden = !!guest
    nav.hidden = close.hidden = !guest
    if (document.activeElement !== address) address.value = current
    home.disabled = current === original
    const browser = guest
    const currentHost = webAddress(current)?.host ?? host
    const name = alias || host
    reportLiveMedia(dom, browser ? {
      kind: 'site', title: name, playing: false, position: getPos,
      status: currentHost === name ? t('Aberto') : t('Aberto ·') + ' ' + currentHost,
      close() { if (guest === browser) collapse() },
    } : undefined)
  }
  function collapse() {
    fullscreen.exit()
    unmount?.()
    unmount = undefined
    guest = undefined
    current = original
    message('')
    refresh()
  }
  function expand() {
    if (guest || !dom.isConnected) return
    const browser = document.createElement('webview') as WebviewTag
    guest = browser
    browser.setAttribute('aria-label', t('Navegação em {0}', host))
    browser.partition = websitePartition
    browser.src = original
    back.disabled = forward.disabled = reload.disabled = true
    function navigated(url: string) {
      if (browser !== guest || !webAddress(url)) return
      current = url
      back.disabled = !browser.canGoBack()
      forward.disabled = !browser.canGoForward()
      reload.disabled = false
      refresh()
    }
    browser.addEventListener('did-navigate', event => navigated(event.url))
    browser.addEventListener('did-navigate-in-page', event => { if (event.isMainFrame) navigated(event.url) })
    browser.addEventListener('did-start-loading', () => {
      if (browser === guest) message(t('Carregando site…'))
    })
    browser.addEventListener('dom-ready', () => {
      if (browser !== guest) return
      navigated(browser.getURL())
    })
    browser.addEventListener('did-stop-loading', () => {
      if (browser === guest && status.textContent === t('Carregando site…')) message('')
    })
    browser.addEventListener('did-fail-load', event => {
      if (browser !== guest || !event.isMainFrame || event.errorCode === -3) return
      navigated(event.validatedURL)
      message(t('Não foi possível carregar o site. Tente recarregar ou abrir no navegador.'))
    })
    browser.addEventListener('render-process-gone', () => {
      if (browser !== guest) return
      collapse()
      message(t('A navegação foi interrompida. Abra o site novamente.'))
    })
    browser.addEventListener('context-menu', ({ params }) => {
      if (browser !== guest) return
      const rect = browser.getBoundingClientRect()
      const commands: PreviewAction[] = []
      if (params.selectionText) commands.push([t('Copiar'), () => browser.copy(), t('Copiar o texto selecionado no site')])
      const link = webAddress(params.linkURL)
      if (link) commands.push([t('Abrir link aqui'), () => { browser.src = link.href }, t('Seguir o link sem alterar o endereço salvo na nota')])
      siteMenu(rect.left + params.x, rect.top + params.y, commands)
    })
    refresh()
    message(t('Carregando site…'))
    unmount = mountWebsiteGuest(dom, browser)
  }

  fullscreen.button.addEventListener('click', expand, true)
  dom.addEventListener('open-preview', expand)
  dom.addEventListener('close-preview', collapse)
  collapse()
  if (pastedWebsites.delete(node)) queueMicrotask(() => {
    const pos = getPos()
    if (pos !== undefined && !view.isDestroyed && view.state.doc.nodeAt(pos) === node) expand()
  })
  return {
    dom,
    update(next) {
      if (!updatePreviewSize(dom, node, next)) {
        if (!guest || !sameWebsiteSession(node, next)) return false
        const url = webAddress(next.attrs.src)
        if (!url) return false
        original = url.href
        host = url.host
        alias = websiteAlias(next)
        node = next
        updateCaption()
        refresh()
      } else node = next
      sizing?.update(next)
      if (guest) dom.dispatchEvent(new Event('object-resized'))
      return true
    },
    stopEvent: event => event.target instanceof Element && !!event.target.closest('button, webview, .website-nav, .preview-menu'),
    ignoreMutation: mutation => mutation.type !== 'selection' || nav.contains(mutation.target),
    destroy() {
      sizing?.destroy()
      dom.removeEventListener('open-preview', expand)
      dom.removeEventListener('close-preview', collapse)
      collapse()
    },
  }
}
