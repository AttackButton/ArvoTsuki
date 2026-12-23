import { EditorState } from '@tiptap/pm/state'
import { parseDocument, serializeMarkdown } from '../editor/codec'
import { t } from '../i18n'
import type { DesktopAPI, PageSnapshot } from '../shared/api'
import { FIND_LIMITS } from '../shared/find-apply'
import type { PageSession } from './PageSession'

interface Context {
  api: Pick<DesktopAPI, 'readPageForSearch'>
  sessions: Map<string, PageSession>
}

const encoder = new TextEncoder()
export const bytes = (value: string) => encoder.encode(value).byteLength
const stale = () => Error(t('A nota mudou desde a prévia. Gere uma nova prévia.'))

export async function fingerprint(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

// Preview uses drafts without forcing a save. The disk revision and optional
// draft fingerprint allow natural autosave or reopening the same draft later.
export async function readPagePreview({ api, sessions }: Context, id: string, read = () => api.readPageForSearch(id)) {
  const before = sessions.get(id)?.writer.baseRevision
  let disk = await read()
  let session = sessions.get(id)
  // A queued autosave may finish while the read is returning to the renderer.
  if (session && before !== session.writer.baseRevision && disk.revision !== session.writer.baseRevision) {
    disk = await read()
    session = sessions.get(id)
  }
  if (session && session.writer.baseRevision !== disk.revision) throw stale()
  const state = session?.editor.state ?? EditorState.create({ doc: parseDocument(disk.markdown) })
  const dirty = !!session && session.writer.savedRevision === null
  if (dirty && state.doc.content.size > FIND_LIMITS.pageBytes) throw Error(t('O rascunho excede 4 MiB.'))
  const markdown = dirty ? serializeMarkdown(state.doc) : disk.markdown
  if (dirty && bytes(markdown) > FIND_LIMITS.pageBytes) throw Error(t('O rascunho excede 4 MiB.'))
  return { session, state, dirty, markdown, revision: disk.revision,
    headingFolds: disk.headingFolds, headingFoldEnds: disk.headingFoldEnds }
}

export async function verifyPagePreview(context: Context, planned: { id: string; revision: string; draftHash?: string },
  read?: () => Promise<PageSnapshot>) {
  const page = await readPagePreview(context, planned.id, read)
  if (planned.draftHash ? await fingerprint(page.markdown) !== planned.draftHash :
    (page.dirty || page.revision !== planned.revision)) throw stale()
  return page
}
