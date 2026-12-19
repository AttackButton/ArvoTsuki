import { t } from '../i18n'
import { DOMParser as ModelParser, type ResolvedPos } from '@tiptap/pm/model'
import { parseImageDimension } from '../shared/image-size'
import { joplinResourceId } from '../shared/joplin-resource'
import type { ImportedImage } from '../shared/api'
import type { MediaInputOptions, ReadSlice } from './media-input'
import { animationData, dataImage, imageSource, joplinImageSource, linkedImage, webAddress, isImageAddress } from './pasted-image-source'
import { canonicalImage, safeImage, safeLink, sanitizeClipboardHTML, videoURL, youtubeId, youtubeThumbnailId } from './schema'
import { pastedMediaSlice, youtubePreviewHref, type PasteCards } from './pasted-youtube'
import { websiteAddress } from './pasted-website'
import type { TablePasteWidths } from './table-paste-width'
import { prepareClipboardImages, relativeImageFile } from './clipboard-html-images'
import { avSource } from '../shared/av-media'
import { documentSource } from '../shared/document-file'
import { mediaName, readMediaFigure } from './media-file'

function prepareMediaPlayers(template: HTMLTemplateElement, linksOnly: boolean) {
  let changed = false
  if (linksOnly) {
    for (const figure of template.content.querySelectorAll('figure[data-notarium="media"]')) {
      const media = readMediaFigure(figure)
      if (media && webAddress(media.src)) {
        figure.replaceWith(figure.firstElementChild!)
        changed = true
      }
    }
  }
  for (const player of template.content.querySelectorAll('audio,video')) {
    if (player.closest('pre,code')) continue
    const sources = [player.getAttribute('src'), ...Array.from(player.querySelectorAll('source[src]'), el => el.getAttribute('src'))]
    const src = sources.find((value): value is string => !!value && !!webAddress(value) && avSource(value))
    if (!src) continue
    const doc = player.ownerDocument
    const link = doc.createElement('a')
    link.setAttribute('href', src)
    link.textContent = player.getAttribute('title')?.trim() || mediaName(src)
    if (linksOnly) player.replaceWith(link)
    else {
      const figure = doc.createElement('figure')
      figure.dataset.notarium = 'media'
      figure.append(link)
      player.replaceWith(figure)
    }
    changed = true
  }
  return changed
}

function addSourceLine(image: HTMLImageElement, source: string) {
  const doc = image.ownerDocument
  const link = doc.createElement('a')
  link.setAttribute('href', source)
  link.textContent = source
  const anchor = image.closest('a') ?? image
  const line = anchor.parentElement
  if (line?.tagName === 'P' && line.children.length === 1 && !line.textContent?.trim()) {
    const p = doc.createElement('p')
    p.append(link)
    line.after(p)
  } else {
    const follows = anchor.nextSibling
    anchor.after(doc.createElement('br'), link)
    if (follows) link.after(doc.createElement('br'))
  }
}

function linkedFigureCaption(image: HTMLImageElement, imageURL: string) {
  const figure = image.closest('figure')
  if (!figure || figure.querySelectorAll('img').length !== 1) return
  const caption = figure.querySelector(':scope > figcaption')
  if (!caption || caption.contains(image)) return
  const links = caption.querySelectorAll('a[href]')
  if (links.length !== 1) return
  const label = links[0].textContent?.trim()
  const destination = webAddress(links[0].getAttribute('href') ?? '')
  if (label && caption.textContent?.trim() === label && destination && destination.href !== imageURL) return label
}

function retainImageLink(image: HTMLImageElement, url: string, includeSource: boolean) {
  const label = image.alt.trim() || image.title.trim()
  const anchor = image.closest('a')
  const href = anchor?.getAttribute('href')?.trim() ?? ''
  const source = image.ownerDocument.createElement('a')
  source.href = url
  source.textContent = t('Abrir imagem')
  if (anchor && safeLink(href) && webAddress(href)?.href !== source.href) {
    image.replaceWith(label || (anchor.textContent?.trim() ? '' : href))
    if (includeSource) anchor.after(' (', source, ')')
    return
  }
  const caption = linkedFigureCaption(image, source.href)
  const keepSource = includeSource || !caption
  const anchorText = anchor?.textContent?.trim()
  const description = label !== url && label !== caption && label !== anchorText ? label : ''
  if (anchor && anchorText) {
    image.replaceWith(description ? description + ' ' : '')
    if (keepSource) anchor.after(' (', source, ')')
    anchor.replaceWith(...anchor.childNodes)
    return
  }
  if (anchor) anchor.replaceWith(...anchor.childNodes)
  if (!keepSource) image.replaceWith(description)
  else if (description) image.replaceWith(description + ' (', source, ')')
  else image.replaceWith(source)
}

function matchesImageReference(source: string, candidate: URL) {
  if (!source || source.startsWith('blob:')) return isImageAddress(candidate)
  if (/^[a-z][\w+.-]*:|\\/i.test(source) || /^[?#]/.test(source)) return false
  try {
    const reference = new URL(source, candidate.origin)
    if (reference.origin !== candidate.origin || (reference.search && reference.search !== candidate.search)) return false
    // With no document base in the drag HTML, only the path suffix is known
    // for a relative reference. A leading slash specifies the complete path.
    return source.startsWith('/') ? candidate.pathname === reference.pathname : candidate.pathname.endsWith(reference.pathname)
  } catch { return false }
}

const filename = /^[a-f\d]{32}\.(?:png|jpe?g|webp|gif|svg)$/i
const row = 'p,div,li,blockquote,td,th,h1,h2,h3,h4,h5,h6'
const excluded = 'pre,code,figure[data-video-id]'

function aloneOnLine(node: ChildNode, related?: (sibling: ChildNode) => boolean) {
  for (const direction of ['previousSibling', 'nextSibling'] as const) {
    let part: ChildNode = node
    let boundary = false
    while (!boundary) {
      for (let sibling = part[direction]; sibling; sibling = sibling[direction]) {
        if (sibling instanceof Element && sibling.matches('br,' + row)) { boundary = true; break }
        if (related?.(sibling)) continue
        if (sibling.textContent?.trim() || sibling instanceof Element &&
            (sibling.matches('img,iframe,figure') || sibling.querySelector('img,iframe,figure'))) return false
      }
      const parent = part.parentElement
      if (!parent || parent.matches(row)) break
      part = parent
    }
  }
  return true
}

function attachmentSource(image: HTMLImageElement) {
  const source = image.getAttribute('src') ?? ''
  const resource = joplinImageSource(image.closest('[data-resource-id]')?.getAttribute('data-resource-id') ?? '') || joplinImageSource(source)
  if (resource && !resource.filename || webAddress(source) || dataImage.test(source)) return resource
  return joplinImageSource(image.closest('a[href]')?.getAttribute('href') ?? '') ?? resource
}

export function needsMarkdownAttachments(template: HTMLTemplateElement, files: File[]) {
  const images = [...template.content.querySelectorAll('img')]
  if (files.length && files.length === images.length) return false
  return !images.length || images.some(image => {
    const src = image.getAttribute('src') ?? ''
    const resource = attachmentSource(image)
    if (resource) return !!resource.filename
    return !webAddress(src) && !dataImage.test(src) && !safeImage(src)
  })
}

function prepareJoplinAttachments(template: HTMLTemplateElement) {
  const root = template.content
  for (const anchor of root.querySelectorAll('a[href]')) {
    if (anchor.closest(excluded)) continue
    const href = anchor.getAttribute('href')!
    const img = anchor.querySelector('img')
    const label = anchor.textContent?.trim() ?? ''
    if (!img && joplinResourceId(href) && /\.(?:png|jpe?g|gif|webp|svg)$/i.test(label)) {
      const image = anchor.ownerDocument.createElement('img')
      image.setAttribute('src', href)
      image.alt = label
      anchor.replaceWith(image)
    }
  }
  // A Joplin attachment can be exposed only as its filename in the rendered
  // clipboard. Treat it as a resource only when it occupies a line by itself.
  const labels: Text[] = []
  const walker = template.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = walker.currentNode as Text
    if (filename.test(text.data.trim()) && !text.parentElement?.closest(excluded + ',a,style,script') && aloneOnLine(text))
      labels.push(text)
  }
  for (const text of labels) {
    const label = text.data.trim()
    const image = text.ownerDocument.createElement('img')
    image.setAttribute('src', label)
    image.alt = label
    text.replaceWith(image)
  }
}

function prepareMarkup(template: HTMLTemplateElement, cards: boolean) {
  const root = template.content
  let converted = false
  for (const frame of root.querySelectorAll<HTMLIFrameElement>('iframe[src]')) {
    const src = frame.getAttribute('src')!
    if (!youtubeId(src) || frame.closest(excluded)) continue
    const link = frame.ownerDocument.createElement('a')
    link.setAttribute('href', src)
    link.textContent = frame.title.trim() || src
    frame.replaceWith(link)
  }
  if (cards) for (const image of root.querySelectorAll('img')) {
    if (image.closest(excluded + ',h1,h2,h3,h4,h5,h6')) continue
    const anchor = image.closest('a[href]')
    const id = anchor ? youtubeId(anchor.getAttribute('href')!) : youtubeThumbnailId(image.getAttribute('src') ?? '')
    if (!id || (anchor && anchor.querySelectorAll('img').length !== 1)) continue
    const original = anchor ?? image
    let href = anchor?.getAttribute('href') ?? videoURL(id)
    const otherLabels: ChildNode[] = []
    if (!aloneOnLine(original, sibling => {
      const text = sibling.textContent?.trim()
      if (!text) return false
      if (sibling instanceof Element && sibling.matches('a[href]')) {
        const caption = sibling.getAttribute('href')!
        if (sibling.querySelector('img,br,code') || youtubeId(caption) !== id) return false
        href = youtubePreviewHref(href, caption)
      } else {
        if (sibling instanceof Element && sibling.querySelector('a,code,br,img')) return false
        if (!(sibling instanceof Element && sibling.matches('figcaption')) && text !== image.alt.trim()) return false
      }
      otherLabels.push(sibling)
      return true
    })) continue
    const link = image.ownerDocument.createElement('a')
    link.setAttribute('href', href)
    link.textContent = anchor?.textContent?.trim() || otherLabels.map(label => label.textContent?.trim()).join(' ').trim() ||
      image.alt || anchor?.getAttribute('title') || videoURL(id)
    original.replaceWith(link)
    for (const label of otherLabels) label.remove()
    converted = true
  }
  return converted
}

function retainedSlice(template: HTMLTemplateElement, context: ResolvedPos, cards: PasteCards, widths?: TablePasteWidths, wholeDocument = false) {
  const holder = document.createElement('template')
  holder.innerHTML = sanitizeClipboardHTML(template.innerHTML, widths)
  const { schema } = context.doc.type
  const parser = ModelParser.fromSchema(schema)
  const parsed = wholeDocument ? parser.parse(holder.content) : parser.parseSlice(holder.content, { context })
  return pastedMediaSlice(parsed.content, schema, cards,
    !!template.content.querySelector('[data-pm-slice]'), !wholeDocument)
}

export type ImportRelativeImage = (reference: string) => Promise<ImportedImage>

export function htmlMediaInput(template: HTMLTemplateElement, files: File[], addresses: URL[], options: MediaInputOptions,
  tableWidths?: () => TablePasteWidths, importRelative?: ImportRelativeImage, downloadExternal = true): ReadSlice | undefined {
  const internal = !importRelative && !!template.content.querySelector('[data-pm-slice]')
  const localOnly = !!importRelative && !downloadExternal
  const players = !internal && prepareMediaPlayers(template, localOnly)
  const preferences = options.preferences()
  const cards: PasteCards = localOnly ? { pasteYoutubeCards: false, autoLinkWebUrls: preferences.autoLinkWebUrls } : preferences
  // Keep each supplied file paired with its original image, including when
  // a preceding poster becomes a card before we import the remaining photos.
  const originalImages = files.length ? [...template.content.querySelectorAll('img')].filter(img => !img.closest(excluded)) : []
  const originalFiles = new Map(originalImages.length === files.length ? originalImages.map((img, i) => [img, files[i]]) : [])
  const fallbacks = new Map<HTMLImageElement, string>()
  const visualContent = !internal && prepareClipboardImages(template, fallbacks, files.length, !!importRelative)
  if (visualContent && files.length) {
    const prepared = [...template.content.querySelectorAll('img')].filter(img => !img.closest(excluded))
    if (prepared.length === files.length) prepared.forEach((img, i) => originalFiles.set(img, files[i]))
  }
  if (!internal && !importRelative) prepareJoplinAttachments(template)
  const previews = !internal && prepareMarkup(template, cards.pasteYoutubeCards !== false || localOnly)
  const images = [...template.content.querySelectorAll('img')].filter(img => !img.closest(excluded))
  const external = importRelative ? images : images.filter(img => {
    const src = img.getAttribute('src') ?? ''
    return !(canonicalImage(src).startsWith('../assets/') && safeImage(src) || internal && linkedImage(src))
  })
  if (!external.length) {
    const label = template.content.textContent?.trim() ?? ''
    const anchor = template.content.querySelector('a[href]')
    const website = !internal && !importRelative && cards.pasteWebsiteCards && !template.content.querySelector('figure') &&
      (anchor ? anchor.textContent?.trim() === label && websiteAddress(label, anchor.getAttribute('href')!) : websiteAddress(label))
    // A bare document URL can have styling in HTML and no text/plain flavor.
    // Let the line parser keep those marks when a card is not requested.
    const mediaLink = !internal && (documentSource(label) || [...template.content.querySelectorAll('a[href]')].some(link => {
      const href = link.getAttribute('href')!
      return avSource(href) || documentSource(href)
    }))
    if (!importRelative && !players && !mediaLink && !website && !visualContent && !previews && (internal || !/(?:youtu\.be|youtube(?:-nocookie)?\.com)\//i.test(template.innerHTML) ||
        template.content.querySelector('figure[data-video-id]'))) return
    // Ordinary external HTML keeps its formatting even when a linked video
    // shares the clipboard with passages that do not contain any images.
    const widths = template.content.querySelector('table') ? tableWidths?.() : undefined
    return async context => retainedSlice(template, context, cards, widths, !!importRelative)
  }
  const widths = !internal && template.content.querySelector('table') ? tableWidths?.() : undefined
  return async context => {
    const singleImage = !importRelative && images.length === 1 && !template.content.textContent?.trim() &&
      !template.content.querySelector('figure[data-video-id], hr, table')
    const cache = new Map<string | File, Promise<ImportedImage>>()
    const errors = new Set<string>()
    function load(source: string, file?: File, resource?: ReturnType<typeof joplinImageSource>) {
      const key = file ?? (resource ? resource.filename ?? ':/' + resource.id : source)
      let task = cache.get(key)
      if (!task) {
        if (importRelative && relativeImageFile(source)) task = importRelative(source)
        else if (resource && !file) task = options.importImage(resource)
        else task = imageSource({ file, source }).then(options.importImage)
        cache.set(key, task)
      }
      return task
    }
    for (const [index, image] of external.entries()) {
      let source = image.getAttribute('src') ?? ''
      const file = originalFiles.get(image) ?? (!originalFiles.size && files.length === external.length ? files[index] : undefined)
      const originalAlt = image.closest('[data-resource-id]')?.getAttribute('data-original-alt')
      if (originalAlt) image.alt = originalAlt
      const resource = importRelative ? null : attachmentSource(image) ||
        (!webAddress(source) && !dataImage.test(source) && filename.test(image.alt) ? joplinImageSource(image.alt) : null)
      if (localOnly && webAddress(source)) {
        retainImageLink(image, source, options.preferences().includeImageSourceLink)
        continue
      }
      if (!resource && !webAddress(source) && !dataImage.test(source)) {
        const match = addresses.find(candidate => matchesImageReference(source, candidate))
        if (match && (source && !source.startsWith('blob:') || external.length === 1)) source = match.href
      }
      // External HTML may name an arbitrary local path. Only attachments
      // identified by their Joplin ID or supplied as clipboard bytes can
      // access local image data here.
      if (!file && !resource && !webAddress(source) && !dataImage.test(source) && !(importRelative && relativeImageFile(source))) {
        image.replaceWith(image.alt || t('Imagem indisponível'))
        continue
      }
      let imported: ImportedImage
      // A dragged image can supply its URL alongside HTML and a bitmap.
      // Keep images imported with a rich passage attached to that passage.
      const remote = webAddress(source)
      const direct = singleImage && !!remote && addresses.some(url => url.href === remote.href)
      const linked = !importRelative && !resource && linkedImage(source, file, direct)
      try {
        // A browser may attach a flattened bitmap alongside original data.
        const useOriginal = animationData.test(source) || /^data:image\/svg\+xml[;,]/i.test(source) || /\.svg$/i.test(webAddress(source)?.pathname ?? '')
        imported = linked || await load(source, useOriginal ? undefined : file, resource ?? undefined).catch(error => {
          if (useOriginal && file) return load(source, file)
          const fallback = fallbacks.get(image)
          if (!fallback || localOnly && webAddress(fallback)) throw error
          source = fallback
          return !importRelative && linkedImage(fallback, undefined, direct) || load(fallback)
        })
      } catch (err) {
        if (singleImage) throw err
        errors.add(err instanceof Error ? err.message : String(err))
        const remote = webAddress(source) || webAddress(fallbacks.get(image) ?? '')
        if (importRelative && remote) {
          retainImageLink(image, remote.href, options.preferences().includeImageSourceLink)
          continue
        }
        image.replaceWith(image.alt || (resource ? ':/' + resource.id : webAddress(source)?.href) || t('Imagem indisponível'))
        continue
      }
      image.setAttribute('src', imported.src)
      image.removeAttribute('data-document-id')
      image.removeAttribute('data-source-url')
      if (!linked && !file && !resource && !importRelative && webAddress(source))
        image.setAttribute('data-source-url', source)
      const width = (resource || linked) && parseImageDimension(image.getAttribute('width'))
      const height = (resource || linked) && parseImageDimension(image.getAttribute('height'))
      if (!(resource || linked)) image.removeAttribute('data-width-percent')
      image.removeAttribute('width')
      image.removeAttribute('height')
      image.removeAttribute('style')
      if (width) image.setAttribute('width', String(width))
      else if (height) image.setAttribute('height', String(height))
      if (!image.alt) image.alt = imported.alt
      if (options.preferences().includeImageSourceLink && !resource && webAddress(source)) addSourceLine(image, source)
    }
    if (errors.size) options.notify(new Error(t('Algumas imagens não puderam ser importadas.') + ' ' + [...errors].slice(0, 3).join(' ')))
    return retainedSlice(template, context, cards, widths, !!importRelative)
  }
}
