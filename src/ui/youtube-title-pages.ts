import type { Node as PMNode } from '@tiptap/pm/model'
import { toMarkdown } from 'mdast-util-to-markdown'
import { parseDocument, serializeMarkdown } from '../editor/codec'
import { thumbnailURL } from '../editor/schema'
import { isGenericYoutubeTitle } from '../editor/youtube-title'
import { t } from '../i18n'
import type { DesktopAPI, TreeItem } from '../shared/api'
import { escapeHTML } from '../shared/escape-html'
import { FIND_LIMITS } from '../shared/find-apply'
import { readOnlyWarning } from '../shared/read-only'
import { namesakeLabels } from '../shared/tree'
import { commitPageFormat, type FormatResult } from './format-pages'
import { itemPathLabel } from './Library'
import { bytes, fingerprint, readPagePreview, verifyPagePreview } from './page-preview'
import type { PageSession } from './PageSession'

export interface YoutubeTitleContext {
  api: Pick<DesktopAPI, 'readPageForSearch' | 'readPage' | 'savePage' | 'saveHeadingFolds'>
  sessions: Map<string, PageSession>
  items?: readonly TreeItem[]
  readOnlyPageIds: readonly string[]
  progress(message: string): void
}

export interface YoutubeTitleCard {
  pos: number
  videoId: string
  title: string
  start: number
}

export interface YoutubeTitlePage {
  id: string
  name: string
  path: string
  cards: YoutubeTitleCard[]
  revision: string
  draftHash?: string
}

export const youtubeTitleKey = (pageId: string, pos: number) => pageId + ':' + pos
const detail = (err: unknown) => err instanceof Error ? err.message : String(err)

function genericCards(doc: PMNode) {
  const cards: YoutubeTitleCard[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'youtubeCard') {
      const { videoId, title, start } = node.attrs
      if (/^[\w-]{11}$/.test(videoId) && isGenericYoutubeTitle(title))
        cards.push({ pos, videoId, title, start })
    }
    return !node.isTextblock
  })
  return cards
}

export async function scanYoutubeTitles(context: YoutubeTitleContext, items: readonly TreeItem[], signal: AbortSignal) {
  signal.throwIfAborted()
  const tree = context.items ?? items
  const byId = new Map(tree.map(item => [item.id, item]))
  const labels = namesakeLabels(tree)
  const protectedIds = new Set(context.readOnlyPageIds)
  const pages: YoutubeTitlePage[] = []
  const errors: string[] = []
  let readOnly = 0, total = 0
  const notes = items.filter(item => item.kind === 'page')
  for (const [i, item] of notes.entries()) {
    signal.throwIfAborted()
    if (protectedIds.has(item.id) || context.sessions.get(item.id)?.readOnly) {
      readOnly++
      continue
    }
    context.progress(t('Lendo nota {0} de {1}', i + 1, notes.length))
    const path = itemPathLabel(item, byId, labels, ' / ')
    try {
      const page = await readPagePreview(context, item.id)
      signal.throwIfAborted()
      const cards = genericCards(page.state.doc)
      if (!cards.length) continue
      if (total + cards.length > FIND_LIMITS.batchHits) {
        errors.push(t('O lote excede 10.000 ocorrências. Reduza o alcance.'))
        break
      }
      total += cards.length
      pages.push({ id: item.id, name: item.name, path, cards: structuredClone(cards), revision: page.revision,
        draftHash: page.dirty ? await fingerprint(page.markdown) : undefined })
    } catch (err) {
      signal.throwIfAborted()
      errors.push(path + ' — ' + detail(err))
    }
  }
  signal.throwIfAborted()
  return { pages, errors, readOnly }
}

// Keep the user's original Markdown (including Shorts URLs, spacing and line
// endings) when the image labels can be changed in place. An identical image
// could occur in a code sample, so only accept a full document round trip.
function withTitles(markdown: string, doc: PMNode, cards: YoutubeTitleCard[]) {
  let index = 0
  const images = /!\[([^\[\]\r\n]*)\]\(([^)\s]+)\)|src="([^"]+)" alt="([^"]*)"/g
  const patched = markdown.replace(images, (match, label, url, src, alt) => {
    const card = cards[index]
    if (!card || (url ?? src) !== thumbnailURL(card.videoId) || (label ?? alt) !== card.title) return match
    index++
    const title = doc.nodeAt(card.pos)!.attrs.title
    if (title === card.title) return match
    return url ? toMarkdown({ type: 'image', url, alt: title }).trimEnd() : 'src="' + src + '" alt="' + escapeHTML(title) + '"'
  })
  if (index === cards.length && doc.eq(parseDocument(patched, doc.type.schema))) return patched
  return serializeMarkdown(doc)
}

export async function applyYoutubeTitles(context: YoutubeTitleContext, pages: readonly YoutubeTitlePage[],
  changes: ReadonlyMap<string, string>): Promise<FormatResult> {
  const result: FormatResult = { changed: 0, errors: [], undo: [] }
  let remaining: number = FIND_LIMITS.batchBytes
  const selected = pages.filter(page => page.cards.some(card => changes.has(youtubeTitleKey(page.id, card.pos))))
  for (const [i, planned] of selected.entries()) {
    const { id, name, path } = planned
    context.progress(t('Aplicando à nota {0} de {1}', i + 1, selected.length))
    try {
      if (context.readOnlyPageIds.includes(id) || context.sessions.get(id)?.readOnly) throw Error(readOnlyWarning())
      // The full read also supplies the collapsed positions for closed notes.
      const read = () => context.api.readPage(id)
      let page = await verifyPagePreview(context, planned, read)
      if (page.session) {
        await page.session.flushMedia()
        await page.session.writer.flush()
        page = await verifyPagePreview(context, planned, read)
      }
      const tr = page.state.tr
      for (const card of planned.cards) {
        const title = changes.get(youtubeTitleKey(id, card.pos))
        if (!title || isGenericYoutubeTitle(title) || /[\0\r\n\u2028\u2029]/.test(title)) continue
        const node = page.state.doc.nodeAt(card.pos)
        if (node?.type.name !== 'youtubeCard' || !isGenericYoutubeTitle(node.attrs.title) ||
          node.attrs.videoId !== card.videoId || node.attrs.start !== card.start || node.attrs.title !== card.title)
          throw Error(t('A nota mudou desde a prévia. Gere uma nova prévia.'))
        tr.setNodeAttribute(card.pos, 'title', title.trim())
      }
      if (!tr.docChanged) continue
      const markdown = withTitles(page.markdown, tr.doc, planned.cards)
      const cost = bytes(page.markdown) + bytes(markdown)
      if (cost > remaining) throw Error(t('O lote excede 32 MiB de alterações e dados de desfazer. Reduza o alcance.'))
      await commitPageFormat(context, result, { ...page, item: { id, name } }, tr, markdown, { protectPrevious: true })
      remaining -= cost
    } catch (err) { result.errors.push(path + ' — ' + detail(err)) }
  }
  return result
}
