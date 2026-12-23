import { Fragment, Slice, type Node as PMNode, type Schema } from '@tiptap/pm/model'
import { thumbnailURL, youtubeCardAttrs, youtubeId } from './schema'
import { youtubeLinkCard } from './youtube-title'
import { linkPastedWebAddresses } from './pasted-web-links'
import { attachmentNodeType } from './attachment-node'
import { webAddress } from '../shared/web-links'
import { mediaStartTime } from '../shared/web-media'
import { documentFormat } from '../shared/document-file'
import type { Preferences } from '../shared/api'
import { mediaName } from './media-file'
import { pastedWebsite, websiteAddress } from './pasted-website'

interface Line { nodes: PMNode[]; separator?: PMNode }

export type PasteCards = Partial<Pick<Preferences, 'pasteYoutubeCards' | 'pastePdfCards' | 'pasteWebsiteCards' | 'autoLinkWebUrls'>>

export function pastedMediaSlice(content: Fragment, schema: Schema, cards: PasteCards, internal = false, promoteFiles = true) {
  const nodes = internal ? content : promotePastedMediaLines(content, schema, cards, promoteFiles)
  const open = Slice.maxOpen(nodes)
  // Join boundary paragraphs with adjacent text while keeping whole headings,
  // list markers and quotes when pasting into an existing paragraph.
  const slice = new Slice(nodes, nodes.firstChild?.type === schema.nodes.paragraph ? open.openStart : 0,
    nodes.lastChild?.type === schema.nodes.paragraph ? open.openEnd : 0)
  return internal ? slice : linkPastedWebAddresses(slice, schema.marks.link, false, cards.autoLinkWebUrls)
}

function paragraphLines(block: PMNode): Line[] {
  const lines: Line[] = [{ nodes: [] }]
  block.forEach(node => {
    if (node.type.name === 'hardBreak') lines.push({ separator: node, nodes: [] })
    else if (node.isText && node.text!.includes('\n')) {
      node.text!.split('\n').forEach((part, index) => {
        if (index) lines.push({ separator: block.type.schema.text('\n', node.marks), nodes: [] })
        if (part) lines.at(-1)!.nodes.push(block.type.schema.text(part, node.marks))
      })
    } else lines.at(-1)!.nodes.push(node)
  })
  return lines
}

// A preview may have a generic thumbnail link and a timed caption for the same video.
export function youtubePreviewHref(poster: string, caption: string) {
  return !mediaStartTime(poster) && mediaStartTime(caption) ? caption : poster
}

function mediaLine(nodes: PMNode[], promoteFiles: boolean, cards: PasteCards, single: boolean) {
  const visible = nodes.filter(node => !node.isText || node.text!.trim().length)
  if (visible.some(node => node.marks.some(mark => mark.type.name === 'noAutoLink'))) return
  const image = visible.find(node => node.type.name === 'image')
  if (image) {
    let href = image.marks.find(mark => mark.type.name === 'link')?.attrs.href
    const id = href && youtubeId(href)
    if (!id || image.attrs.src !== thumbnailURL(id)) return
    for (const node of visible) {
      if (node === image) continue
      const link = node.marks.find(mark => mark.type.name === 'link')
      if (!node.isText || !link || youtubeId(link.attrs.href) !== id || node.marks.some(mark => mark.type.spec.code)) return
      href = youtubePreviewHref(href, link.attrs.href)
    }
    const title = nodes.map(node => node.text ?? '').join('').trim()
    return { id, href, linked: true, title: title || image.attrs.alt || 'Vídeo do YouTube' }
  }
  if (!visible.length || visible.some(node => !node.isText || node.marks.some(mark => mark.type.spec.code))) return
  const hrefs = visible.map(node => node.marks.find(mark => mark.type.name === 'link')?.attrs.href as string | undefined)
  if (hrefs.some(href => href !== hrefs[0])) return
  const label = nodes.map(node => node.text).join('').trim()
  const href = hrefs[0] ?? label
  if (/\s/.test(href)) return
  const id = youtubeId(href)
  if (id) return { id, href, linked: !!hrefs[0], title: href === label || youtubeId(label) === id ? 'Vídeo do YouTube' : label }
  const attachment = promoteFiles && webAddress(href) && attachmentNodeType(href)
  if (attachment) {
    if (cards.pastePdfCards === false && documentFormat(href) === 'pdf') return
    return { attachment, href, linked: !!hrefs[0], title: href === label ? mediaName(href) : label }
  }
  if (single && cards.pasteWebsiteCards) {
    const src = websiteAddress(label, hrefs[0])
    if (src) return { website: pastedWebsite(visible[0].type.schema, label, src) }
  }
}

/** Only media occupying a whole paragraph or a line of its own becomes a
 * block card. In particular, links in sentences, headings and code stay put. */
function promotePastedMediaLines(content: Fragment, schema: Schema, cards: PasteCards, promoteFiles: boolean): Fragment {
  function paragraph(block: PMNode): PMNode[] {
    const lines = paragraphLines(block)
    const single = promoteFiles && lines.length === 1 && (content.firstChild?.isInline ||
      content.childCount === 1 && content.firstChild === block)
    const videos = lines.map(line => mediaLine(line.nodes, promoteFiles, cards, single))
    if (!videos.some(Boolean)) return [block]
    const blocks: PMNode[] = []
    let pending: PMNode[] | undefined
    function flush() {
      if (pending) blocks.push(block.copy(Fragment.fromArray(pending)))
      pending = undefined
    }
    lines.forEach((line, index) => {
      const video = videos[index]
      if (video?.website) {
        blocks.push(video.website)
      } else if (video && (video.attachment || cards.pasteYoutubeCards !== false)) {
        flush()
        blocks.push(video.attachment ? schema.nodes[video.attachment].create({ src: video.href, name: video.title })
          : youtubeLinkCard(schema, youtubeCardAttrs(video.id, video.href, video.title)))
      } else {
        if (pending && line.separator) pending.push(line.separator)
        pending ??= []
        for (const node of line.nodes) {
          if (video && !video.linked && node.isText && cards.autoLinkWebUrls !== false)
            pending.push(node.mark(schema.marks.link.create({ href: video.href }).addToSet(node.marks)))
          else pending.push(node)
        }
      }
    })
    flush()
    return blocks
  }
  function walk(node: PMNode): PMNode[] {
    if (node.type === schema.nodes.paragraph) return paragraph(node)
    if (node.isLeaf || node.isTextblock) return [node]
    const children = node.content.content.flatMap(walk)
    if (children.length === node.childCount && children.every((child, i) => child === node.child(i))) return [node]
    // List items with a video as their first line require an empty textblock
    // head, the same representation used by an inserted or indented card.
    return [node.type.createAndFill(node.attrs, children, node.marks) ?? node]
  }
  if (content.firstChild?.isInline && content.content.every(node => node.isInline)) {
    const block = schema.nodes.paragraph.create(null, content)
    const next = paragraph(block)
    if (next.length === 1 && next[0].type === block.type) return next[0].content
    return Fragment.fromArray(next)
  }
  const nodes = content.content.flatMap(walk)
  return nodes.length === content.childCount && nodes.every((node, i) => node === content.child(i)) ? content : Fragment.fromArray(nodes)
}
