import { t } from '../i18n'
import type { Nodes, Paragraph, PhrasingContent, RootContent } from 'mdast'
import type { ImportedImage } from '../shared/api'
import { parseImageDimension } from '../shared/image-size'
import { parseWidthPercent } from './media-size-attributes'
import { isPlaybackMode } from '../shared/playback-mode'
import type { PlaybackMode } from '../shared/api'
import { joplinResourceId } from '../shared/joplin-resource'
import { frontMatterEnd } from '../shared/markdown-frontmatter'
import { libraryDestination } from '../shared/note-link'
import { pdfDestination } from '../shared/pdf-link'
import { readInlineTagLink } from '../shared/inline-tag'
import { avSource } from '../shared/av-media'
import { documentSource } from '../shared/document-file'
import { attachmentSourceURL } from '../shared/media-source-url'
import { readDocumentId } from './attachment-node'
import { documentFromMarkdownBlocks } from './codec'
import { pastedMarkdownBlocks } from './clipboard-structured-text'
import { inlineSvgSource } from './clipboard-html-images'
import type { MediaInputOptions, ReadSlice } from './media-input'
import { dataImage, imageSource, joplinImageSource, linkedImage, webAddress } from './pasted-image-source'
import { pastedMediaSlice } from './pasted-youtube'
import { canonicalImage, safeImage, thumbnailURL, videoURL, youtubeId, youtubeThumbnailId } from './schema'

const filename = /^[a-f\d]{32}\.(?:png|jpe?g|gif|webp|svg)$/i
const candidate = /!\[|\]\(|^[\t ]*\[[^\]\n]+\]:|<(?:img|svg|figure)\b|(?:youtu\.be|youtube(?:-nocookie)?\.com)\/|https?:\/\/\S+\.(?:m4a|mp3|mp4|mkv|webm)\b|[a-f\d]{32}\.(?:png|jpe?g|gif|webp|svg)/im
const inlineTagHTML = /<span\b[^<>]*\bdata-notarium-tag\s*=/i
type Picture = {
  src: string; alt?: string | null; title?: string | null; documentId?: string | null; sourceUrl?: string | null; playbackMode?: PlaybackMode
  width?: number | null; height?: number | null; widthPercent?: number | null
}
type Import = (picture: Picture) => Promise<PhrasingContent[]>

function htmlPictures(source: string) {
  if (!/^\s*<(?:img\b|svg\b[\s\S]*<\/svg>)/i.test(source)) return
  const template = document.createElement('template')
  template.innerHTML = source
  const pictures: Picture[] = []
  for (const node of template.content.childNodes) {
    if (node.nodeType === 3 && !node.textContent?.trim()) continue
    if (!(node instanceof Element)) return
    if (node.localName === 'svg') {
      const { source, alt } = inlineSvgSource(node)
      pictures.push({ src: source, alt })
      continue
    }
    if (node.tagName !== 'IMG') return
    const src = node.getAttribute('src') ?? ''
    const id = joplinResourceId(node.getAttribute('data-resource-id') ?? '')
    const mode = node.getAttribute('data-playback-mode')
    pictures.push({ src: id ? ':/' + id : src, alt: node.getAttribute('alt'), title: node.getAttribute('title'),
      documentId: id ? null : readDocumentId(node, canonicalImage(src)),
      width: parseImageDimension(node.getAttribute('width')), height: parseImageDimension(node.getAttribute('height')),
      widthPercent: parseWidthPercent(node.getAttribute('data-width-percent')),
      sourceUrl: attachmentSourceURL(src, node.getAttribute('data-source-url')), ...(isPlaybackMode(mode) && { playbackMode: mode }) })
  }
  return pictures
}

function markdownImage(picture: Picture, imported: ImportedImage): PhrasingContent {
  const alt = picture.alt ?? imported.alt
  if (!picture.width && !picture.height && !picture.widthPercent && !picture.sourceUrl && !picture.playbackMode && !picture.documentId)
    return { type: 'image', url: imported.src, alt, title: picture.title }
  const image = document.createElement('template').content.ownerDocument.createElement('img')
  image.setAttribute('src', imported.src)
  image.alt = alt
  if (picture.title) image.title = picture.title
  if (picture.width || picture.height) image.setAttribute(picture.width ? 'width' : 'height', String(picture.width ?? picture.height))
  else if (picture.widthPercent) image.setAttribute('data-width-percent', String(picture.widthPercent))
  if (picture.sourceUrl) image.setAttribute('data-source-url', picture.sourceUrl)
  if (picture.documentId) image.setAttribute('data-document-id', picture.documentId)
  if (picture.playbackMode) image.setAttribute('data-playback-mode', picture.playbackMode)
  return { type: 'html', value: image.outerHTML }
}

// Capture replacements in the Markdown tree, so code samples and escaped
// syntax are left alone and the original source spans remain available.
export function markdownMediaInput(source: string, options: MediaInputOptions): ReadSlice | undefined {
  if (!candidate.test(source) && !inlineTagHTML.test(source)) return
  const metadataEnd = frontMatterEnd(source)
  const body = source.slice(metadataEnd)
  const preferences = options.preferences()
  const blocks = pastedMarkdownBlocks(body, preferences.autoLinkWebUrls)
  const replacements = new Map<Nodes, (load: Import) => Promise<Nodes[]>>()
  const definitions = new Map(blocks.filter(node => node.type === 'definition').map(node => [node.identifier, node]))
  const usedDefinitions = new Set<string>()
  let hasLink = false
  let imageCount = 0
  const { includeImageSourceLink, pasteYoutubeCards } = preferences
  const linkFor = (node: Nodes) => node.type === 'link' ? node : node.type === 'linkReference' ? definitions.get(node.identifier) : undefined
  type Context = { paragraph: Paragraph; owner: Nodes }
  // A title linked to the same video may sit beside its image. Any other
  // prose on that line keeps the original inline image and formatting.
  function previewLine({ paragraph, owner }: Context, id: string) {
    if (!['link', 'linkReference', 'image', 'imageReference', 'html'].includes(owner.type)) return false
    if ('children' in owner && owner.children.filter(child => child.type === 'image' || child.type === 'imageReference').length !== 1) return false
    const line = paragraph.children
    const at = line.indexOf(owner as PhrasingContent)
    for (const step of [-1, 1]) {
      for (let i = at + step; i >= 0 && i < line.length; i += step) {
        const node = line[i]
        if (node.type === 'break') break
        if (node.type === 'text') {
          const parts = node.value.split('\n')
          if ((step < 0 ? parts.at(-1)! : parts[0]).trim()) return false
          if (parts.length > 1) break
        } else {
          const link = linkFor(node)
          if (!link || youtubeId(link.url) !== id || !('children' in node) ||
              !node.children.every(child => child.type === 'text' || child.type === 'strong' || child.type === 'emphasis')) return false
        }
      }
    }
    return true
  }
  function visit(node: Nodes, parent?: Nodes, enclosingLink?: string, context?: Context) {
    if (parent?.type === 'paragraph') context = { paragraph: parent, owner: node }
    const link = linkFor(node)
    if (node.type === 'link' && readInlineTagLink(node)) hasLink = true
    // Resolve named Markdown links (including reference-style citations) with
    // their enclosing formatting. Bare addresses follow the normal text paste.
    if (link && (webAddress(link.url) || libraryDestination(link.url) || pdfDestination(link.url)) && (node.type === 'linkReference' || body[node.position!.start.offset!] === '['))
      hasLink = true
    if (link && (youtubeId(link.url) || avSource(link.url) || documentSource(link.url))) hasLink = true
    if (node.type === 'linkReference' && link) usedDefinitions.add(node.identifier)
    let pictures: Picture[] | undefined
    if (node.type === 'image') pictures = [{ src: node.url, alt: node.alt, title: node.title }]
    if (node.type === 'link' && joplinResourceId(node.url) && node.children.length === 1) {
      const child = node.children[0]
      if (child.type === 'text' && /\.(?:png|jpe?g|gif|webp|svg)$/i.test(child.value))
        pictures = [{ src: node.url, alt: child.value, title: node.title }]
    }
    if (node.type === 'imageReference') {
      const ref = definitions.get(node.identifier)
      if (ref) {
        pictures = [{ src: ref.url, alt: node.alt, title: ref.title }]
        usedDefinitions.add(node.identifier)
      }
    }
    if (node.type === 'html') {
      if (inlineTagHTML.test(node.value)) hasLink = true
      if (/<figure\b[^>]*\b(?:data-notarium=["'](?:media|document|website)["']|data-video-id=["'][\w-]{11}["'])/i.test(node.value)) hasLink = true
      pictures = htmlPictures(node.value)
    }
    // A compact SVG on its own line may be tokenized as several inline HTML
    // fragments instead of one HTML block. Read that paragraph as a whole.
    if (node.type === 'paragraph' && node.children[0]?.type === 'html' && /^<svg\b/i.test(node.children[0].value))
      pictures = htmlPictures(body.slice(node.position!.start.offset!, node.position!.end.offset!))
    if (node.type === 'text' && parent?.type === 'paragraph') {
      const lines = node.value.split('\n')
      // With GFM autolinks disabled a media URL is a text node. Keep the
      // standalone-line pass so the separate card preferences still apply.
      if (!hasLink && preferences.autoLinkWebUrls === false && lines.some(line => {
        const url = line.trim()
        return webAddress(url) && (youtubeId(url) || avSource(url) || documentSource(url))
      })) hasLink = true
      const index = parent.children.indexOf(node)
      const standalone = lines.map((line, i) => filename.test(line.trim()) &&
        (i > 0 || !index || parent.children[index - 1].type === 'break') &&
        (i < lines.length - 1 || index === parent.children.length - 1 || parent.children[index + 1].type === 'break'))
      if (standalone.some(Boolean)) {
        imageCount += standalone.filter(Boolean).length
        replacements.set(node, async load => {
          const children: PhrasingContent[] = []
          for (const [i, line] of lines.entries()) {
            if (i) children.push({ type: 'text', value: '\n' })
            if (standalone[i]) children.push(...await load({ src: line.trim(), alt: line.trim() }))
            else if (line) children.push({ type: 'text', value: line })
          }
          return children
        })
        return
      }
    }
    if (pictures?.length) {
      imageCount += pictures.length
      const images = pictures
      const block = !parent || parent.type === 'listItem' || parent.type === 'blockquote'
      replacements.set(node, async load => {
        const children: PhrasingContent[] = []
        for (const image of images) {
          const id = pasteYoutubeCards !== false && (enclosingLink ? youtubeId(enclosingLink) : youtubeThumbnailId(image.src))
          if (id && images.length === 1 && (context ? previewLine(context, id) : block)) {
            const poster: PhrasingContent = { type: 'image', url: thumbnailURL(id), alt: image.alt || 'Vídeo do YouTube' }
            children.push(enclosingLink ? poster : { type: 'link', url: videoURL(id), children: [poster] })
          } else children.push(...await load(image))
        }
        return block ? [{ type: 'paragraph', children, position: node.position }] : children
      })
    } else if ('children' in node) for (const child of node.children) visit(child, node, link?.url ?? enclosingLink, context)
  }
  blocks.forEach(node => visit(node))
  if (!replacements.size && !hasLink) return
  return async context => {
    const schema = context.doc.type.schema
    const cache = new Map<string, Promise<ImportedImage>>()
    const errors = new Set<string>()
    const singleImage = imageCount === 1 && blocks.length === 1 && (replacements.has(blocks[0]) ||
      blocks[0].type === 'paragraph' && blocks[0].children.length === 1 && replacements.has(blocks[0].children[0]) &&
        (blocks[0].children[0].type !== 'text' || filename.test(blocks[0].children[0].value.trim())))
    const load = async (picture: Picture, captions?: PhrasingContent[]): Promise<PhrasingContent[]> => {
      const { src } = picture
      const resource = joplinImageSource(src)
      const url = webAddress(src)
      if (!resource && canonicalImage(src).startsWith('../assets/') && safeImage(src))
        return [markdownImage(picture, { src: canonicalImage(src), alt: picture.alt ?? '' })]
      try {
        if (!resource && !url && !dataImage.test(src)) throw Error(t('A imagem não tem uma origem acessível.'))
        const key = resource ? resource.filename ?? ':/' + resource.id : src
        let job = cache.get(key)
        if (!job) {
          const linked = linkedImage(src)
          if (linked) job = Promise.resolve(linked)
          else if (resource) job = options.importImage(resource)
          else job = imageSource({ source: src }).then(options.importImage)
          cache.set(key, job)
        }
        const inline = [markdownImage(picture, await job)]
        if (includeImageSourceLink && url) (captions ?? inline).push({ type: 'break' },
          { type: 'link', url: src, children: [{ type: 'text', value: src }] })
        return inline
      } catch (error) {
        if (singleImage) throw error
        errors.add(error instanceof Error ? error.message : String(error))
        return [{ type: 'text', value: picture.alt || src || 'Imagem indisponível' }]
      }
    }
    async function rewrite(node: Nodes, captions?: PhrasingContent[]): Promise<Nodes[]> {
      const replace = replacements.get(node)
      if (replace) return replace(picture => load(picture, captions))
      if ('children' in node) {
        const children: Nodes[] = []
        // A caption is a separate hyperlink. Keep it outside the original
        // anchor so that an image can link to an article while citing its CDN.
        const after: PhrasingContent[] | undefined = node.type === 'link' || node.type === 'linkReference' ? [] : undefined
        for (const child of node.children) children.push(...await rewrite(child, after ?? captions))
        if (node.type === 'linkReference') {
          const ref = definitions.get(node.identifier)
          if (ref) return [{ type: 'link', url: ref.url, title: ref.title, children: children as PhrasingContent[] }, ...after!]
        }
        // Block images become paragraphs and inline images remain phrasing content.
        return [{ ...node, children } as Nodes, ...(after ?? [])]
      }
      return [node]
    }
    const rewritten: RootContent[] = []
    for (const block of blocks) {
      if (block.type === 'definition' && usedDefinitions.has(block.identifier)) continue
      rewritten.push(...await rewrite(block) as RootContent[])
    }
    const header = metadataEnd ? [schema.node('rawMarkdown', { source: source.slice(0, metadataEnd) })] : []
    const parsed = documentFromMarkdownBlocks(body, rewritten, schema, header)
    if (errors.size) options.notify(new Error(t('Algumas imagens não puderam ser importadas.') + ' ' + [...errors].slice(0, 3).join(' ')))
    return pastedMediaSlice(parsed.content, schema, preferences)
  }
}
