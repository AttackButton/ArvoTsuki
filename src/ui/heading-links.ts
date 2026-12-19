import { t } from '../i18n'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { outlineHeadings, type OutlineHeading } from '../editor/heading-anchors'
import { revealHeadingPosition } from '../editor/heading-fold'
import { serializeMarkdown } from '../editor/codec'
import { headingLink } from '../shared/note-link'
import type { TreeItem } from '../shared/api'
import { readPageForEdit, writePageEdit, type PageEditContext } from './page-edit'
import { focusSelection } from '../editor/selection-focus'

type Page = Pick<TreeItem, 'id' | 'name'>
export interface HeadingTarget extends OutlineHeading { revision: string | null; ordinal: number; original?: PMNode }

export async function listPageHeadings(context: PageEditContext, item: Page): Promise<HeadingTarget[]> {
  // While the user types [[#…, a new keystroke can invalidate a disk read.
  // Preview the live outline. ensureHeadingLinks still checks the revision before writing.
  const session = context.sessions.get(item.id)
  const page = session
    ? { state: session.editor.state, revision: session.writer.savedRevision, session }
    : await readPageForEdit(item, context)
  return outlineHeadings(page.state.doc).map((heading, index) => ({ ...heading, ordinal: index + 1, revision: page.revision,
    original: page.session ? page.state.doc.nodeAt(heading.pos) ?? undefined : undefined }))
}

export async function ensureHeadingLinks(context: PageEditContext, item: Page, targets: readonly HeadingTarget[]): Promise<string[]> {
  if (!targets.length) return []
  const page = await readPageForEdit(item, context)
  const headings = outlineHeadings(page.state.doc)
  const tr = page.state.tr.setMeta('addToHistory', false)
  const urls = targets.map(target => {
    if (target.anchorId) {
      if (!headings.some(entry => entry.anchorId === target.anchorId))
        throw Error(t('O título já saiu desta nota. Atualize a lista de títulos.'))
      return headingLink(item.id, target.anchorId)
    }
    let pos = target.pos
    if (page.revision !== target.revision) {
      // The query itself can advance the revision of the currently edited page.
      const matches = headings.filter(entry => page.state.doc.nodeAt(entry.pos) === target.original)
      if (matches.length !== 1) throw Error(t('O título mudou. Atualize a lista de títulos antes de criar o link.'))
      pos = matches[0].pos
    }
    const heading = tr.doc.nodeAt(pos)
    if (heading?.type.name !== 'heading' || (heading.textContent.trim() || t('Título sem texto')) !== target.label)
      throw Error(t('O título mudou. Atualize a lista de títulos antes de criar o link.'))
    const anchorId = heading.attrs.headingId || crypto.randomUUID()
    if (!heading.attrs.headingId) tr.setNodeAttribute(pos, 'headingId', anchorId)
    return headingLink(item.id, anchorId)
  })
  if (tr.docChanged) await writePageEdit(context, page, tr, serializeMarkdown(tr.doc))
  return urls
}

export async function ensureHeadingLink(context: PageEditContext, item: Page, target: HeadingTarget) {
  return (await ensureHeadingLinks(context, item, [target]))[0]
}

export function jumpToHeading(view: EditorView, pos: number) {
  if (view.state.doc.nodeAt(pos)?.type.name !== 'heading') return
  revealHeadingPosition(view, pos + 1)
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1)).scrollIntoView())
  focusSelection(view)
}
