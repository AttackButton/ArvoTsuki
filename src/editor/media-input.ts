import { t } from '../i18n'
import { Fragment, Slice, type Node as PMNode, type ResolvedPos, type Schema } from '@tiptap/pm/model'
import type { ImportedImage, DesktopAPI } from '../shared/api'
import type { ImportedMedia } from '../shared/av-media'
import { documentFormat } from '../shared/document-file'
import { fileExtension } from '../shared/file-associations'
import { attachmentNodeType } from './attachment-node'
import type { PasteCards } from './pasted-youtube'
import { youtubeLinkCard } from './youtube-title'
import { pastedWebsite, websiteAddress } from './pasted-website'
import { mediaName } from './media-file'
import { animationData, dataImage, imageSource, linkedImage, webAddress, isImageAddress, imageExtension, type Image } from './pasted-image-source'
import { htmlMediaInput, needsMarkdownAttachments } from './html-media-paste'
import { markdownMediaInput } from './markdown-media-paste'
import { hasTableDelimiter, markdownTableSource } from './clipboard-structured-text'
import { videoURL, youtubeCardAttrs, youtubeId, youtubeThumbnailId } from './schema'
import type { TablePasteWidths } from './table-paste-width'

export interface MediaInputOptions extends Pick<DesktopAPI, 'importImage'> {
  cacheMedia?: DesktopAPI['cacheMedia']
  cancelMediaCache?: DesktopAPI['cancelMediaCache']
  finishMediaCache?: DesktopAPI['finishMediaCache']
  importClipboardImages?: DesktopAPI['importClipboardImages']
  importMedia?: DesktopAPI['importMedia']
  importLocalFiles?: DesktopAPI['importLocalFiles']
  importClipboardFiles?: DesktopAPI['importClipboardFiles']
  copyNoteImage?: DesktopAPI['copyNoteImage']
  preferences(): { includeImageSourceLink: boolean } & PasteCards
  notify(error: unknown): void
}
export type ReadSlice = (context: ResolvedPos) => Promise<Slice | null>
type Entry = (Image | { video: string; href: string; title?: string }) & { linked?: boolean }

function entryFor(text: string, youtubeCards: boolean): Entry | undefined {
  const markdown = /^!\[([^\]\n]*)\]\((?:<([^>\n]+)>|([^\s]+?))(?:\s+"[^"\n]*")?\)$/.exec(text)
  const source = (markdown ? markdown[2] ?? markdown[3] : text).replace(/^(['"])(.*)\1$/, '$2')
  const url = webAddress(source)
  if (url && !markdown) {
    const video = youtubeId(source)
    if (video) return { video, href: source }
    const thumbnail = youtubeCards && youtubeThumbnailId(source)
    if (thumbnail) return { video: thumbnail, href: videoURL(thumbnail) }
  }
  if (url && (markdown || isImageAddress(url) || attachmentNodeType(source))) return { source, alt: markdown?.[1] }
  if (dataImage.test(source)) return { source, alt: markdown?.[1] }
  if (/^(?:file:\/\/|\/|[a-z]:[\\/]|\\\\)/i.test(source) && (imageExtension.test(source) || attachmentNodeType(source)))
    return { source, alt: markdown?.[1] }
}

function transferFiles(data: DataTransfer) {
  const files = Array.from(data.files ?? [])
  if (!files.length) {
    for (const item of Array.from(data.items ?? [])) {
      const file = item.kind === 'file' && item.getAsFile()
      if (file) files.push(file)
    }
  }
  return files.filter(file => file.type.startsWith('image/') || imageExtension.test(file.name) || attachmentNodeType(file.name))
}

function blocksForImage(schema: Schema, image: ImportedImage, source?: string) {
  const { paragraph } = schema.nodes
  const result = [paragraph.create(null, schema.nodes.image.create(image))]
  if (source) result.push(paragraph.create(null, schema.text(source, [schema.marks.link.create({ href: source })])))
  return result
}

function blocksForFile(schema: Schema, file: ImportedMedia | ImportedImage) {
  if (!('name' in file)) return blocksForImage(schema, file)
  const type = attachmentNodeType(file.src)
  if (!type) throw Error(t('Formato de anexo incompatível:') + ' ' + file.name)
  return [schema.nodes[type].create(file)]
}

function entriesSlice(entries: Entry[], options: MediaInputOptions, caption: boolean, attachWebImage = false): ReadSlice {
  const { pasteYoutubeCards, pastePdfCards, autoLinkWebUrls } = options.preferences()
  return async context => {
    const { schema } = context.doc.type
    const blocks: PMNode[] = []
    function address(href: string, label?: string, linked?: boolean) {
      const marks = linked || autoLinkWebUrls !== false ? [schema.marks.link.create({ href })] : []
      return schema.nodes.paragraph.create(null, schema.text(label || href, marks))
    }
    // Ask once for a mixed drop. Cancelling must leave the selection intact.
    const local = new Map<Entry, File | string>()
    if (options.importLocalFiles && !attachWebImage) {
      for (const entry of entries) {
        if ('video' in entry || webAddress(entry.source) || dataImage.test(entry.source)) continue
        const source = entry.file ?? entry.source
        if (fileExtension(entry.file?.name ?? entry.source)) local.set(entry, source)
      }
    }
    const imported = local.size ? await options.importLocalFiles!([...local.values()]) : []
    if (imported.length !== local.size) return null
    let index = 0
    for (const entry of entries) {
      if (local.has(entry)) {
        const file = imported[index++]
        if ('alt' in file && 'alt' in entry && entry.alt) file.alt = entry.alt
        blocks.push(...blocksForFile(schema, file))
        continue
      }
      if ('video' in entry) {
        if (pasteYoutubeCards === false) blocks.push(address(entry.href, entry.title, entry.linked))
        else blocks.push(youtubeLinkCard(schema, youtubeCardAttrs(entry.video, entry.href, entry.title || 'Vídeo do YouTube')))
        continue
      }
      const attachment = !attachWebImage && attachmentNodeType(entry.file?.name ?? entry.source)
      if (attachment) {
        let media: ImportedMedia
        if (!entry.file && webAddress(entry.source)) {
          if (pastePdfCards === false && documentFormat(entry.source) === 'pdf') {
            blocks.push(address(entry.source, entry.alt, entry.linked))
            continue
          }
          media = { src: entry.source, name: entry.alt || mediaName(entry.source) }
        } else {
          if (!options.importMedia) throw Error(t('O importador de arquivos está indisponível.'))
          media = await options.importMedia(entry.file ?? entry.source)
        }
        blocks.push(schema.nodes[attachment].create(media))
      } else {
        const linked = !attachWebImage && linkedImage(entry.source, entry.file)
        const imported = linked || await options.importImage(await imageSource(entry))
        const image = { ...imported, alt: entry.alt || imported.alt,
          ...(attachWebImage && { sourceUrl: entry.source }) }
        blocks.push(...blocksForImage(schema, image, caption && webAddress(entry.source) ? entry.source : undefined))
      }
    }
    return Slice.maxOpen(Fragment.from(blocks))
  }
}

export function importedFilesSlice(read: DesktopAPI['importClipboardFiles'], fallbackText = '', fallbackFiles?: ReadSlice): ReadSlice {
  // The preload's paste gesture expires after this event. Start the read now.
  const files = read()
  void files.catch(() => {}) // The import may wait for an earlier paste.
  return async context => {
    const result = await files
    if (result === null) return null
    const { schema } = context.doc.type
    if (result.length) return Slice.maxOpen(Fragment.from(result.flatMap(file => blocksForFile(schema, file))))
    if (fallbackFiles) return fallbackFiles(context)
    if (!fallbackText) return null
    return Slice.maxOpen(Fragment.from(fallbackText.split(/\r?\n/).map(line => schema.nodes.paragraph.create(null, line ? schema.text(line) : null))))
  }
}

export function imageFromWeb(source: string, options: MediaInputOptions) {
  if (!webAddress(source)) throw Error(t('Informe um endereço HTTP ou HTTPS para a imagem.'))
  return entriesSlice([{ source }], options, options.preferences().includeImageSourceLink, true)
}

// Read transient DataTransfer fields before the native event returns. The
// detached template keeps external images inert while processing the paste.
export function mediaInput(data: DataTransfer, options: MediaInputOptions, nativePaste: boolean, tableWidths?: () => TablePasteWidths,
  overText = false): ReadSlice | undefined {
  const files = transferFiles(data)
  const html = data.getData('text/html')
  const plain = data.getData('text/plain')
  const markdownType = data.getData('text/markdown') || data.getData('text/x-markdown')
  const text = (plain || markdownType).trim()
  const markdown = markdownType || markdownTableSource(html, plain)
  const moz = data.getData('text/x-moz-url').split(/\r?\n/)[0].trim()
  const uris = data.getData('text/uri-list') || data.getData('x-special/gnome-copied-files')
  const sources = uris.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#') && !/^(?:copy|cut)$/.test(s))
  const addresses = [...sources, moz, text].map(webAddress).filter((url): url is URL => !!url)
  const preferences = options.preferences()
  const { includeImageSourceLink: caption, pasteYoutubeCards: youtubeCards = true } = preferences
  const readClipboard = options.importClipboardFiles ?? options.importClipboardImages
  // A file manager may offer an HTML thumbnail alongside its selected files.
  if (files.some(file => attachmentNodeType(file.name)) && !/\bdata-pm-slice\s*=/i.test(html))
    return entriesSlice(files.map(file => ({ file, source: '' })), options, false)
  // Let the regular link paste use the selection as the label.
  if (overText && !files.length && !html && webAddress(text) && documentFormat(text) === 'pdf') return
  if (html) {
    const template = document.createElement('template')
    template.innerHTML = html
    if (overText && !files.length && webAddress(template.content.textContent?.trim() ?? '') &&
        !template.content.querySelector('img,table,figure,video,audio,iframe,svg')) return
    // Source editors sometimes supply syntax-coloured HTML or a filename-only
    // preview as well as Markdown containing the actual attachment IDs.
    const sourceEditor = !template.content.querySelector('table') && (
      template.content.querySelector('.cm-line, .CodeMirror-line, .CodeMirror-code, pre.language-markdown, code.language-markdown') ||
      markdownType && template.content.firstElementChild?.tagName === 'PRE' && template.content.children.length === 1)
    if (!template.content.querySelector('[data-pm-slice]') && (sourceEditor ||
        !template.content.querySelector('table, img, svg') && hasTableDelimiter(markdown) ||
        /!\[|<img\b/i.test(markdown) && /:\/[0-9a-f]{32}/i.test(markdown) && needsMarkdownAttachments(template, files))) {
      const read = markdownMediaInput(markdown, options)
      if (read) return read
    }
    const importHTML = htmlMediaInput(template, files, addresses, options, tableWidths)
    if (importHTML) return importHTML
    // Internal attachments/cards should take the normal rich clipboard path,
    // including its relative indentation and the original markers.
    if (template.content.querySelector('[data-pm-slice], table, img, figure[data-video-id], span[data-notarium-no-auto-link="true"]')) return
    const link = template.content.querySelector('a[href]')
    if (link && link.textContent?.trim() === template.content.textContent?.trim()) {
      const single = entryFor(link.getAttribute('href') ?? '', youtubeCards)
      if (single && ('video' in single || webAddress(single.source))) {
        single.linked = true
        if (!webAddress(link.textContent.trim())) {
          if ('video' in single) single.title = link.textContent.trim()
          else single.alt = link.textContent.trim()
        }
        return entriesSlice([single], options, caption)
      }
    }
    if (template.content.textContent?.trim() !== text && !files.length && !sources.length) return
  }
  if (!html && !sources.length) {
    const svg = Array.from(data.types ?? []).find(type => /^(?:image\/svg\+xml|image\/x-inkscape-svg)$/i.test(type))
    if (svg) {
      const xml = data.getData(svg)
      if (xml) return entriesSlice([{ source: '', file: new File([xml], 'Imagem.svg', { type: 'image/svg+xml' }) }], options, false)
      // Chromium may expose only a PNG file or a text label even when the
      // vector is present on the system clipboard.
      if (nativePaste && readClipboard) return importedFilesSlice(readClipboard, plain)
    }
  }
  if (files.length) {
    // The drag payload of a web player can include only its poster and the
    // direct media URL. Keep the requested clip in that case.
    if (files.length === 1 && addresses[0] && attachmentNodeType(addresses[0].href))
      return entriesSlice([{ source: addresses[0].href }], options, false)
    if (files.length === 1 && animationData.test(text))
      return entriesSlice([{ source: text }], options, false)
    const fileSlice = entriesSlice(files.map(file => ({ file, source: files.length === 1 ? addresses[0]?.href ?? '' : '' })), options, caption)
    // Chromium sometimes exposes just image.png while the system clipboard
    // still holds a GIF, WebP, or copied file list in its original encoding.
    if (nativePaste && readClipboard && !html && !sources.length && !moz && !text &&
      files.length === 1 && files[0].type === 'image/png' && /^image\.png$/i.test(files[0].name))
      return importedFilesSlice(readClipboard, '', fileSlice)
    return fileSlice
  }
  const lines = sources.length ? sources : (moz || text).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const entries = lines.map(line => entryFor(line, youtubeCards))
  const directMedia = entries.length && entries.every(entry => entry !== undefined) && lines.every(line => !line.startsWith('!['))
  if (!html && !sources.length && !moz && (!directMedia || markdownType)) {
    const rich = markdownMediaInput(markdown, options)
    if (rich) return rich
  }
  if (entries.length && entries.every((entry): entry is Entry => entry !== undefined)) return entriesSlice(entries, options, caption)
  if (!html && !overText && preferences.pasteWebsiteCards && lines.length === 1) {
    const href = websiteAddress(lines[0])
    if (href) return async context => new Slice(Fragment.from(pastedWebsite(context.doc.type.schema, lines[0], href)), 0, 0)
  }
  if (!html && !markdownType && !lines.length && nativePaste && readClipboard) return importedFilesSlice(readClipboard)
}
