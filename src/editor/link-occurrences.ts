import { t } from '../i18n'
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { findInlineLinks, webAutoLinkEnabled } from './plain-web-links'
import { destinationKey, CARD_HEADING_LIMIT, type DocumentLink, type MediaCard, type PdfCard } from '../shared/link-occurrences'
import { isLocalPdf } from '../shared/document-file'
import { attachmentId } from '../shared/attachment-identity'
import { avKind } from '../shared/av-media'
import { assetPath } from '../shared/image-asset'
import { webAddress } from '../shared/web-links'
import { videoURL } from './schema'
import { isBlockMedia } from './media-range-selection'

const draftRevisions = new WeakMap<PMNode, string>()
export function linkDraftRevision(doc: PMNode) {
  let revision = draftRevisions.get(doc)
  if (!revision) {
    revision = 'draft:' + crypto.randomUUID()
    draftRevisions.set(doc, revision)
  }
  return revision
}

const blockCache = new WeakMap<PMNode, { links: DocumentLink[]; images: Omit<MediaCard, 'heading'>[] }>()
const headingCache = new WeakMap<PMNode, string>()
const documentCache = new WeakMap<PMNode, { links: DocumentLink[]; pdfCards: Required<PdfCard>[]; mediaCards: MediaCard[] }>()

function cardIdentity(src: string, documentId?: string | null) {
  const file = attachmentId(src)
  if (!file) return
  const reading = documentId == null ? file : attachmentId(src, documentId)
  if (reading) return { file, reading }
}

export function pdfCard(src: string, documentId?: string | null): PdfCard | undefined {
  if (isLocalPdf(src)) return cardIdentity(src, documentId)
}

export function mediaCard(src: string, documentId?: string | null): Omit<MediaCard, 'heading' | 'pos'> | undefined {
  const card = cardIdentity(src, documentId)
  if (!card) return
  if (assetPath.test(src)) return { ...card, kind: 'image' }
  const kind = avKind(src)
  if (kind) return { ...card, kind }
}

function cardHeading(node?: PMNode) {
  if (!node) return ''
  const cached = headingCache.get(node)
  if (cached !== undefined) return cached
  const text = node.textBetween(0, node.content.size, '', ' ').replace(/\s+/g, ' ').trim()
  const label = text.length <= CARD_HEADING_LIMIT ? text : text.slice(0, CARD_HEADING_LIMIT - 1).replace(/[\uD800-\uDBFF]$/, '') + '…'
  headingCache.set(node, label)
  return label
}

function blockReferences(block: PMNode) {
  const cached = blockCache.get(block)
  if (cached) return cached
  const ranges: Array<Pick<DocumentLink, 'from' | 'to' | 'href' | 'isMedia'>> = []
  const images: Omit<MediaCard, 'heading'>[] = []
  // ProseMirror can split a single hyperlink across inline formatting marks.
  block.forEach((node, from) => {
    if (node.type.name === 'image') {
      const card = mediaCard(node.attrs.src, node.attrs.documentId)
      if (card?.kind === 'image') images.push({ ...card, pos: from })
    }
    const href = node.marks.find(mark => mark.type.name === 'link')?.attrs.href
    if (!href) return
    const last = ranges.at(-1)
    if (last && last.href === href && last.to === from) {
      last.to += node.nodeSize
      if (!node.isText) last.isMedia = true
    } else ranges.push({ from, to: from + node.nodeSize, href, ...(!node.isText && { isMedia: true }) })
  })
  ranges.push(...findInlineLinks(block.content, 'protocol'))
  const text = (from: number, to: number) => block.textBetween(from, to, '', node =>
    node.type.name === 'hardBreak' ? ' ' : String(node.attrs.alt ?? ''))
  const links = ranges.sort((a, b) => a.from - b.from).map(link => ({
    ...link, label: text(link.from, link.to) || link.href,
    before: text(Math.max(0, link.from - 42), link.from),
    after: text(link.to, Math.min(block.content.size, link.to + 42)),
  }))
  const result = { links, images }
  blockCache.set(block, result)
  return result
}

/** Shared by the live editor and background indexing of the canonical Markdown codec's output. */
export function documentReferences(doc: PMNode) {
  const cached = documentCache.get(doc)
  if (cached) return cached
  const links: DocumentLink[] = []
  const pdfs: Required<PdfCard>[] = []
  const mediaCards: MediaCard[] = []
  // As in the outline, a heading in a table cell only applies inside that cell.
  function walk(parent: PMNode, start: number, heading?: PMNode) {
    parent.forEach((node, offset) => {
      const pos = start + offset
      if (isBlockMedia(node)) {
        if (node.type.name === 'documentFile') {
          const card = pdfCard(node.attrs.src, node.attrs.documentId)
          if (card) pdfs.push({ ...card, pos, heading: cardHeading(heading) })
        } else if (node.type.name === 'mediaFile') {
          const card = mediaCard(node.attrs.src, node.attrs.documentId)
          if (card && card.kind !== 'image') mediaCards.push({ ...card, pos, heading: cardHeading(heading) })
        }
        const youtube = node.type.name === 'youtubeCard'
        const href = youtube ? videoURL(node.attrs.videoId, node.attrs.start) : webAddress(node.attrs.src)?.href
        if (href) links.push({ from: pos, to: pos + node.nodeSize, href,
          label: (youtube ? node.attrs.title : node.attrs.name) || href, before: '', after: '' })
      } else if (node.isTextblock) {
        if (node.type.name === 'heading') heading = node
        if (!node.type.spec.code) {
          const block = blockReferences(node)
          for (const link of block.links) links.push({ ...link, from: pos + 1 + link.from, to: pos + 1 + link.to })
          for (const image of block.images) mediaCards.push({ ...image, pos: pos + 1 + image.pos, heading: cardHeading(heading) })
        }
      } else if (!node.isLeaf) {
        walk(node, pos + 1, heading)
      }
    })
  }
  walk(doc, 0)
  const result = { links, pdfCards: pdfs, mediaCards }
  documentCache.set(doc, result)
  return result
}

export function documentLinks(doc: PMNode) {
  return documentReferences(doc).links
}

type BadgeCounts = number | Record<string, number> | null
const badgeKey = new PluginKey<{ count: BadgeCounts; decorations: DecorationSet }>('libraryLinkCounts')
export const linkCountEvent = 'folio-open-link-occurrences'
function badges(doc: PMNode, counts: BadgeCounts, autoLinkWebUrls: boolean) {
  if (counts === null) return DecorationSet.empty
  const widgets: Decoration[] = []
  const global = typeof counts === 'number'
  const title = global ? t('Todos os links da biblioteca') : t('Quem cita este destino')
  let cardNumber = 0
  for (const link of documentLinks(doc)) {
    const node = doc.nodeAt(link.from)
    const card = node?.isBlock
    // A position-dependent node decoration can cause ProseMirror to replace
    // a live player when the paragraph before it is deleted. Only the button
    // needs to track the exact document offset for its click handler.
    const titleAnchor = card ? '--link-card-' + ++cardNumber : ''
    const count = global ? counts : counts[destinationKey(link.href)]
    // A new destination may appear in the editor before the batched query returns.
    if (count === undefined) continue
    // A plain address can still be found in the library index. Don't leave
    // a clickable counter beside it when literal URL recognition is off.
    if (!autoLinkWebUrls && !card && !node?.marks.some(mark => mark.type.name === 'link') && webAddress(link.href)) continue
    if (card) widgets.push(Decoration.node(link.from, link.to, {
      class: 'link-counted-card', style: '--link-card-title: ' + titleAnchor + '; --link-card-count-space: ' + (String(count).length + 1) * .8 + 'rem',
    }))
    widgets.push(Decoration.widget(link.to, view => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'link-occurrence-count'
      if (card) {
        button.classList.add('link-card-count')
        button.style.setProperty('position-anchor', titleAnchor)
      }
      button.dataset.count = String(count)
      button.setAttribute('aria-label', (global ? t('Ver todos os links da biblioteca') : title) + ' (' + count + '), ' + link.label)
      button.title = global ? title + ' (' + count + ')' : title + ' (' + count + t(') · Abrir todos os links da biblioteca')
      button.setAttribute('aria-description', t('Abre o painel em Todos os links da biblioteca.'))
      button.addEventListener('mousedown', event => event.preventDefault())
      button.addEventListener('click', event => {
        event.preventDefault()
        event.stopPropagation()
        view.dom.dispatchEvent(new CustomEvent(linkCountEvent, { detail: link }))
      })
      return button
    }, { side: -1, marks: [], ignoreSelection: true, stopEvent: () => true,
      key: JSON.stringify([link.from, link.to, link.label, link.href, titleAnchor, global, count]) }))
  }
  return DecorationSet.create(doc, widgets)
}

export function setLinkCount(view: EditorView, count: BadgeCounts) {
  if (badgeKey.getState(view.state)?.count !== count)
    view.dispatch(view.state.tr.setMeta(badgeKey, count).setMeta('addToHistory', false))
}

export const LinkCountBadges = Extension.create({
  name: 'linkCountBadges',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: badgeKey,
      state: {
        init: () => ({ count: null as BadgeCounts, decorations: DecorationSet.empty }),
        apply(tr, old, state) {
          const value = tr.getMeta(badgeKey)
          const count = value === undefined ? old.count : value
          const enabled = webAutoLinkEnabled(state, tr)
          if (count === old.count && (count === null || !tr.docChanged && enabled === webAutoLinkEnabled(state))) return old
          return { count, decorations: badges(tr.doc, count, enabled) }
        },
      },
      props: { decorations: state => badgeKey.getState(state)?.decorations },
    })]
  },
})
