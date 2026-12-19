import { dataImage, isImageAddress, webAddress } from './pasted-image-source'

const excluded = 'pre,code,figure[data-video-id]'
const decoration = '[hidden],[aria-hidden="true"],[role="presentation"],[role="none"]'

function accessibleName(el: Element) {
  const ids = el.getAttribute('aria-labelledby')?.trim().split(/\s+/)
  const root = el.getRootNode() as DocumentFragment
  return ids?.map(id => root.getElementById(id)?.textContent?.trim()).filter(Boolean).join(' ') ||
    el.getAttribute('aria-label')?.trim() || el.getAttribute('title')?.trim() || ''
}

export function inlineSvgSource(svg: Element) {
  return {
    source: 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)),
    alt: accessibleName(svg) || svg.querySelector(':scope > title')?.textContent?.trim() || 'Imagem SVG',
  }
}

// Only the saved-HTML picker can authorize a relative file. Clipboard HTML
// continues to supply bytes or public URLs.
export function relativeImageFile(src: string) {
  if (!src || /^[a-z][\w+.-]*:|^[:/?#]|[\\\u0000-\u001f]/i.test(src)) return false
  try {
    const path = decodeURIComponent(src.split(/[?#]/, 1)[0])
    return !!path && !/^[a-z][\w+.-]*:|^\/|[\\\u0000-\u001f]/i.test(path) && !path.split('/').includes('..')
  } catch { return false }
}

function imageAddress(value: string | null, base?: URL, saved = false) {
  if (!value) return
  const src = value.trim()
  if (dataImage.test(src) || webAddress(src) || saved && relativeImageFile(src)) return src
  if (!base || !src || /^[a-z][\w+.-]*:|^[#?]|\\/i.test(src)) return
  try { return webAddress(new URL(src, base).href)?.href } catch { /* Unsupported reference. */ }
}

type Resolve = (reference: string | null) => string | undefined

function srcsetAddress(el: Element, resolve: Resolve, saved: boolean) {
  const srcset = el.getAttribute('data-srcset') || el.getAttribute('srcset') || ''
  // URLs may contain commas (notably data URLs). The descriptor, when present,
  // is separated by whitespace. Prefer the largest supplied variant.
  let best: { value: string; rank: number; local: boolean } | undefined
  const token = /[\s,]*([^\s]+)/gy
  while (token.lastIndex < srcset.length) {
    const match = token.exec(srcset)
    if (!match) break
    const url = match[1].replace(/,+$/, '')
    let rank = 1
    if (url === match[1]) {
      const comma = srcset.indexOf(',', token.lastIndex)
      const descriptor = srcset.slice(token.lastIndex, comma < 0 ? srcset.length : comma).trim()
      token.lastIndex = comma < 0 ? srcset.length : comma + 1
      if (descriptor && !/^(?:\d+|\d*\.\d+)[wx]$/.test(descriptor)) continue
      if (descriptor) rank = Number.parseFloat(descriptor)
    }
    const value = resolve(url)
    if (!value) continue
    const local = saved && !webAddress(value)
    if (!best || local && !best.local || local === best.local && rank > best.rank) best = { value, rank, local }
  }
  return best?.value
}

function backgroundSource(el: HTMLElement, resolve: Resolve) {
  const style = el.style.backgroundImage
  const match = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()]*))\s*\)$/i.exec(style)
  return match && resolve(match[1] ?? match[2] ?? match[3])
}

// The template is inert. Convert visual content to ordinary image sources before
// the editor's HTML allowlist runs. The SVG itself never enters the editor DOM.
export function prepareClipboardImages(template: HTMLTemplateElement, fallbacks: Map<HTMLImageElement, string>, fileCount: number, saved = false) {
  const root = template.content
  const base = webAddress(root.querySelector('base[href]')?.getAttribute('href') ?? '')
  const resolve: Resolve = value => imageAddress(value, base, saved)
  let changed = false
  for (const svg of root.querySelectorAll('svg')) {
    if (!root.contains(svg) || svg.closest(excluded) || svg.parentElement?.closest('svg')) continue
    if (svg.closest(decoration) || svg.closest('button,[role="button"]') && !accessibleName(svg) && !svg.querySelector('title')) {
      svg.remove()
      continue
    }
    const figure = inlineSvgSource(svg)
    const image = svg.ownerDocument.createElement('img')
    image.setAttribute('src', figure.source)
    image.alt = figure.alt
    svg.replaceWith(image)
    changed = true
  }
  const bitmapSlots = [...root.querySelectorAll('img,canvas')].filter(el => !el.closest(excluded + ',' + decoration))
  const hasCanvasFiles = fileCount > 0 && fileCount === bitmapSlots.length
  for (const el of root.querySelectorAll<HTMLElement>('figure,[role="img"],canvas')) {
    if (el.closest(excluded + ',' + decoration) || el.matches('img') || el.querySelector('img,picture')) continue
    const plainPanel = [...el.children].find(child => child.matches('div[style],span[style]') &&
      !child.textContent?.trim() && !child.children.length) as HTMLElement | undefined
    const source = backgroundSource(el, resolve) || (plainPanel && backgroundSource(plainPanel, resolve))
    const title = accessibleName(el)
    if (source || el.tagName === 'CANVAS' && hasCanvasFiles) {
      const image = el.ownerDocument.createElement('img')
      if (source) image.setAttribute('src', source)
      image.alt = title || el.querySelector('figcaption')?.textContent?.trim() || ''
      if (el.tagName === 'CANVAS') el.replaceWith(image)
      else el.prepend(image)
      changed = true
    } else if (el.tagName === 'CANVAS' || el.matches('[role="img"]') && !el.textContent?.trim()) {
      const label = el.textContent?.trim() || title || accessibleName(el.closest('a') ?? el)
      if (label) {
        el.replaceWith(label)
        changed = true
      }
    }
  }
  for (const image of root.querySelectorAll('img')) {
    if (image.closest(excluded)) continue
    const anchor = image.closest('a[href]')
    const href = imageAddress(anchor?.getAttribute('href') ?? null, base)
    if (anchor && href && webAddress(href)) anchor.setAttribute('href', href)
    const picture = image.closest('picture')
    const sources = picture ? [...picture.querySelectorAll('source')].filter(el => {
      const type = el.getAttribute('type')
      const media = el.getAttribute('media')
      return (!type || /^image\/(?:svg\+xml|png|jpeg|webp|gif)$/i.test(type)) &&
        (!media || !window.matchMedia || window.matchMedia(media).matches)
    }).map(el => srcsetAddress(el, resolve, saved)) : []
    const src = resolve(image.getAttribute('src'))
    const choices = [...new Set([...sources, resolve(image.getAttribute('data-src')), srcsetAddress(image, resolve, saved), src])]
      .filter((value): value is string => !!value)
    const candidate = (saved && choices.find(value => !webAddress(value))) || choices[0]
    if (candidate) {
      const fallback = choices.find(value => value !== candidate)
      if (fallback) fallbacks.set(image, fallback)
      else if (saved && relativeImageFile(candidate)) {
        const remote = imageAddress(candidate, base)
        if (remote) fallbacks.set(image, remote)
      }
      image.setAttribute('src', candidate)
    }
    else {
      const url = href && webAddress(href)
      if (url && isImageAddress(url)) image.setAttribute('src', url.href)
    }
  }
  return changed
}
