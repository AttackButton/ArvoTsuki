import { t } from '../i18n'
import { EditorState, type Transaction } from '@tiptap/pm/state'
import { parseDocument } from '../editor/codec'
import type { DesktopAPI, PageFolds, TreeItem } from '../shared/api'
import type { PageSession } from './PageSession'

export type PageEditContext = {
  api: Pick<DesktopAPI, 'readPage' | 'savePage'>
  sessions: Map<string, PageSession>
}

export interface PageEditSnapshot extends PageFolds {
  item: Pick<TreeItem, 'id' | 'name'>
  markdown: string
  revision: string
  state: EditorState
  session?: PageSession
}

export async function readPageForEdit(item: PageEditSnapshot['item'], { api, sessions }: PageEditContext): Promise<PageEditSnapshot> {
  const session = sessions.get(item.id)
  if (session) {
    await session.flushMedia()
    await session.writer.flush()
  }
  const { markdown, revision, headingFolds, headingFoldEnds } = await api.readPage(item.id)
  if (session && revision !== session.writer.savedRevision)
    throw Error(t('A nota mudou durante a operação. Confira a versão atual antes de repetir.'))
  return { item, markdown, revision, session, headingFolds, headingFoldEnds,
    state: session?.editor.state ?? EditorState.create({ doc: parseDocument(markdown) }) }
}

// Preserve the undo history and writer of an open tab, even when it is inactive.
export function writePageEdit(context: PageEditContext, page: PageEditSnapshot, tr: Transaction, markdown: string,
  protectPrevious?: boolean) {
  return page.session ? page.session.writeTransaction(tr, markdown, page.revision, protectPrevious)
    : context.api.savePage(page.item.id, markdown, page.revision, protectPrevious)
}
