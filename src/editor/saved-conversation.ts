import { t } from '../i18n'
import compatibility from '../../config/compatibility.json' with { type: 'json' }
import identity from '../../config/identity.json' with { type: 'json' }
import { htmlMediaInput, type ImportRelativeImage } from './html-media-paste'
import type { MediaInputOptions, ReadSlice } from './media-input'
import { webAddress } from './pasted-image-source'
import { youtubeId } from './schema'

const localSources = ['../assets/', ...[identity.internalName, ...compatibility.protocols].map(name => name + '-asset:')]
const authorAttributes = ['data-message-author-role', 'data-author-role', 'data-turn']
const author = authorAttributes.flatMap(attr => ['user', 'assistant'].map(role => `[${attr}="${role}"]`)).join(',')
const turnsAndMessages = '[data-turn-id],[data-testid^="conversation-turn-"],' + author

function outermost(root: DocumentFragment, selector: string) {
  return [...root.querySelectorAll<HTMLElement>(selector)].filter(el => !el.parentElement?.closest(selector))
}

function webHref(value: string, base?: URL) {
  if (!value.trim() || value.trim().startsWith('#')) return
  try { return webAddress(new URL(value, base).href)?.href } catch { /* No web base for this link. */ }
}

function frameContents(root: DocumentFragment, base?: URL) {
  // srcdoc already supplies the content. Read only a single embedded level.
  for (const frame of root.querySelectorAll('iframe[srcdoc]')) {
    const srcdoc = frame.getAttribute('srcdoc')!
    if (srcdoc.trim() && srcdoc.length <= 2 * 1024 * 1024) {
      const content = document.createElement('template')
      content.innerHTML = srcdoc
      frame.replaceWith(content.content)
    }
  }
  for (const frame of root.querySelectorAll('iframe')) {
    const src = webHref(frame.getAttribute('src') ?? '', base)
    if (!frame.parentElement || frame.parentElement.matches('div,section,article,main,figure,li,td,th')) {
      const block = document.createElement('p')
      frame.replaceWith(block)
      block.append(frame)
    }
    if (src && youtubeId(src)) {
      frame.setAttribute('src', src)
    } else if (src) {
      const link = document.createElement('a')
      link.href = src
      link.textContent = frame.title || src
      frame.replaceWith(link)
    } else {
      frame.replaceWith(frame.title || '')
    }
  }
}

function contentTemplate(html: string) {
  const input = document.createElement('template')
  input.innerHTML = html
  const root = input.content
  const base = [root.querySelector('base[href]')?.getAttribute('href'), root.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    root.querySelector('meta[property="og:url"]')?.getAttribute('content')].map(url => webAddress(url ?? '')).find(Boolean)
  frameContents(root, base)
  for (const el of root.querySelectorAll('script,style,title,meta,base,link,object,embed,template,noscript,nav,[role="navigation"],[role="toolbar"],[role="banner"],[role="contentinfo"],[data-sidebar],.sr-only,[hidden]')) {
    // An SVG's internal styles and its title belong to the drawing.
    if (!el.closest('svg') || el.localName === 'script') el.remove()
  }
  for (const control of root.querySelectorAll('button,[role="button"]')) {
    if (control.closest('svg') || control.matches('a[href]')) continue
    if (control.querySelector('a[href],img,canvas,svg[role="img"],[role="img"]')) control.replaceWith(...control.childNodes)
    else control.remove()
  }
  const turns = outermost(root, turnsAndMessages)
  let selected: Element[] = turns
  if (!turns.length) {
    selected = outermost(root, 'main,[role="main"]')
    if (!selected.length) selected = outermost(root, 'article')
    if (!selected.length) {
      root.querySelectorAll('aside,footer').forEach(el => el.remove())
    }
  }
  const output = document.createElement('template')
  if (selected.length) {
    for (const el of selected) {
      if (turns.length) {
        const owner = el.matches(author) ? el : el.querySelector(author)
        const who = authorAttributes.map(attr => owner?.getAttribute(attr)).find(role => role === 'user' || role === 'assistant')
        if (who) {
          const label = document.createElement('p')
          const bold = document.createElement('strong')
          bold.textContent = who === 'user' ? 'Você' : 'Assistente'
          label.append(bold)
          output.content.append(label)
        }
      }
      output.content.append(el)
    }
  } else output.content.append(root)

  const content = output.content
  for (const el of content.querySelectorAll('[data-pm-slice],[data-video-id],[data-resource-id],[data-notarium]')) {
    for (const attr of ['data-pm-slice', 'data-video-id', 'data-resource-id', 'data-notarium']) el.removeAttribute(attr)
  }
  for (const image of content.querySelectorAll<HTMLImageElement>('img[src]')) {
    if (image.closest('pre,code')) image.replaceWith(image.alt)
    else if (localSources.some(prefix => image.getAttribute('src')!.trim().toLowerCase().startsWith(prefix)))
      image.removeAttribute('src')
  }
  for (const el of content.querySelectorAll('.whitespace-pre-wrap,[style*="white-space"]')) {
    if (el.closest('pre,code,svg') || !(el.classList.contains('whitespace-pre-wrap') ||
        /white-space:\s*(?:pre-wrap|pre-line|break-spaces)/i.test(el.getAttribute('style') ?? ''))) continue
    for (const text of [...el.childNodes]) {
      if (text.nodeType !== Node.TEXT_NODE || !text.textContent?.includes('\n')) continue
      const lines = text.textContent.split(/\r?\n/)
      text.replaceWith(...lines.flatMap((line, i) => i ? [document.createElement('br'), line] : [line]))
    }
  }
  if (base) {
    for (const anchor of content.querySelectorAll('a[href]')) {
      if (anchor.closest('svg')) continue
      const absolute = webHref(anchor.getAttribute('href')!, base)
      if (absolute) anchor.setAttribute('href', absolute)
    }
    const node = document.createElement('base')
    node.setAttribute('href', base.href)
    content.prepend(node)
  }
  return output
}

export function savedConversationInput(html: string, options: MediaInputOptions, importRelative: ImportRelativeImage, downloadExternal = false): ReadSlice {
  const template = contentTemplate(html)
  const read = htmlMediaInput(template, [], [], options, undefined, importRelative, downloadExternal)!
  return async context => {
    const result = await read(context)
    let visible = false
    result?.content.descendants(node => {
      if (node.isText ? node.text?.trim() : node.isAtom && node.type.name !== 'hardBreak') visible = true
      return !visible
    })
    if (!visible) throw Error(t('O arquivo HTML não contém mensagens ou imagens disponíveis para inserir.'))
    return result
  }
}
