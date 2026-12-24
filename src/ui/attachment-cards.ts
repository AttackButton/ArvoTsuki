import { documentReferences } from '../editor/link-occurrences'
import type { AttachmentKind } from '../editor/attachment-counts'
import type { DesktopAPI } from '../shared/api'
import { readingKey, type AttachmentCard, type LinkQuery, type LinkResponse } from '../shared/link-occurrences'
import type { PageSession } from './PageSession'

export type CountOptions = Record<AttachmentKind, boolean>
export type CardSnapshot = Pick<LinkResponse, 'pdfCards' | 'mediaCards'>
export type LocatedCard = AttachmentCard & { kind: AttachmentKind }

// An empty draft masks the saved cards immediately after a cut. Main still
// excludes trashed notes even if their tabs are in the process of closing.
export function queryAttachmentCards(api: DesktopAPI, sessions: Map<string, PageSession>,
  request: Pick<LinkQuery, 'pdfCards' | 'mediaCards'>): Promise<CardSnapshot> {
  const drafts = [...sessions.values()].filter(tab => !tab.editor.isDestroyed).map(({ id, editor }) => {
    const refs = documentReferences(editor.state.doc)
    return { id, revision: null, links: [], ...(request.pdfCards && { pdfCards: refs.pdfCards }),
      ...(request.mediaCards && { mediaCards: refs.mediaCards }) }
  })
  return api.queryLinks({ ...request, drafts }).then(({ pdfCards, mediaCards }) => ({ pdfCards, mediaCards }))
}

export function matchingCards({ editor }: PageSession, target: LocatedCard): LocatedCard[] {
  const refs = documentReferences(editor.state.doc)
  const key = readingKey(target)
  return target.kind === 'pdf'
    ? refs.pdfCards.filter(card => readingKey(card) === key).map(card => ({ ...card, kind: 'pdf' }))
    : refs.mediaCards.filter(card => card.kind === target.kind && readingKey(card) === key)
}
