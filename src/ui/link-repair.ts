import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'
import { serializeMarkdown } from '../editor/codec'
import { mapHeadingFolds } from '../editor/heading-fold'
import { documentLinks, linkDraftRevision } from '../editor/link-occurrences'
import type { DesktopAPI, TreeItem } from '../shared/api'
import { destinationKey, type DocumentLink, type LibraryOccurrence } from '../shared/link-occurrences'
import { libraryDestination, noteIdFromLink } from '../shared/note-link'
import { readPageForEdit, type PageEditContext, type PageEditSnapshot } from './page-edit'
import { refreshLinkIndex } from './use-link-index'

export type RepairSource = { pageId: string; href: string; pos: number; label: string }
type RepairPage = { item: TreeItem; revision: string; starts: Set<number> }
type WriteContext = PageEditContext & { api: Partial<Pick<DesktopAPI, 'saveHeadingFolds'>> }
type EditResult = { changed: number; errors: string[] }
export interface RepairPlan {
  source: RepairSource
  count: number
  unreadable: number
  pages: RepairPage[]
}

const stale = () => Error(t('A nota ou o link mudou. Abra novamente o link para conferir o destino.'))
const detail = (error: unknown) => error instanceof Error ? error.message : String(error)

function isSource(link: DocumentLink, source: RepairSource) {
  return link.from <= source.pos && source.pos <= link.to && link.label === source.label && link.href === source.href
}

// Keep only the confirmed positions and revisions. Even if more references
// appear before confirmation, they are never included in this operation.
export async function prepareLinkRepair(
  { api, sessions }: PageEditContext & { api: Pick<DesktopAPI, 'changedLinkPages' | 'indexLinkPages' | 'queryLinks'> },
  items: TreeItem[], source: RepairSource, signal?: AbortSignal,
): Promise<RepairPlan> {
  const target = libraryDestination(source.href)
  if (!target || target.kind === 'notebook') throw Error(t('Escolha um link de nota.'))
  signal?.throwIfAborted()
  await refreshLinkIndex(api, undefined, () => !!signal?.aborted)
  signal?.throwIfAborted()
  // A save can complete during indexing. Always prefer the live versions,
  // including tabs whose latest save has not reached the index yet.
  const key = destinationKey(source.href)
  const drafts = [...sessions.values()].filter(tab => !tab.editor.isDestroyed)
    .map(({ id, editor, writer }) => ({
      id, revision: writer.savedRevision ?? linkDraftRevision(editor.state.doc),
      links: documentLinks(editor.state.doc).filter(link => destinationKey(link.href) === key),
    }))
  const itemsById = new Map(items.map(item => [item.id, item]))
  const pages = new Map<string, RepairPage>()
  const { rows, unreadable } = await api.queryLinks({ href: source.href, review: true, drafts })
  signal?.throwIfAborted()
  for (const row of rows) {
    const item = itemsById.get(row.pageId)
    if (item?.kind !== 'page' || !row.revision) throw stale()
    const page = pages.get(item.id) ?? { item, revision: row.revision, starts: new Set<number>() }
    page.starts.add(row.from)
    pages.set(item.id, page)
  }
  const selected = pages.get(source.pageId)
  if (!selected || !rows.some(row => row.pageId === source.pageId && isSource(row, source))) throw stale()
  pages.delete(source.pageId)
  return { source, count: rows.length, unreadable, pages: [selected, ...pages.values()] }
}

function matchesRevision(page: PageEditSnapshot, revision: string | null) {
  // Autosaving the exact same draft while the dialog was open is harmless.
  return page.revision === revision || (!!revision?.startsWith('draft:') && linkDraftRevision(page.state.doc) === revision)
}

async function checkedPage(context: PageEditContext, planned: RepairPage, source: RepairSource) {
  const page = await readPageForEdit(planned.item, context)
  if (!matchesRevision(page, planned.revision)) throw stale()
  const key = destinationKey(source.href)
  const links = documentLinks(page.state.doc).filter(link => destinationKey(link.href) === key)
  if (links.length !== planned.starts.size || links.some(link => !planned.starts.has(link.from))) throw stale()
  if (page.item.id === source.pageId && !links.some(link => isSource(link, source))) throw stale()
  return { page, links }
}

export async function validateRepairSource(context: PageEditContext, plan: RepairPlan): Promise<void> {
  await checkedPage(context, plan.pages[0], plan.source)
}

async function saveEdit(context: WriteContext, page: PageEditSnapshot, tr: Transaction,
  count: number, protect: boolean, result: EditResult) {
  const markdown = serializeMarkdown(tr.doc)
  const revision = page.session
    ? await page.session.writeTransaction(tr, markdown, page.revision, protect)
    : await context.api.savePage(page.item.id, markdown, page.revision, true)
  result.changed += count
  if (!page.session && page.headingFolds?.length)
    await context.api.saveHeadingFolds?.(page.item.id, revision, mapHeadingFolds(tr, page.headingFolds))
}

export async function applyLinkRepair(
  context: WriteContext, plan: RepairPlan, newHref: string, all: boolean,
) {
  if (!noteIdFromLink(newHref) || destinationKey(plan.source.href) === destinationKey(newHref))
    throw Error(t('Escolha outra nota de destino.'))
  const result: EditResult = { changed: 0, errors: [] }
  for (const planned of all ? plan.pages : plan.pages.slice(0, 1)) {
    try {
      const { page, links } = await checkedPage(context, planned, plan.source)
      const targets = all ? links : links.filter(link => isSource(link, plan.source))
      if (!all && targets.length !== 1) throw stale()
      const { doc, tr, schema } = page.state
      // Replacing just the mark preserves mixed formatting, aliases, images
      // and the optional Markdown link title, with no position changes.
      for (const link of targets) {
        doc.nodesBetween(link.from, link.to, (node, pos) => {
          if (!node.isInline) return
          const mark = schema.marks.link.isInSet(node.marks)
          if (!mark || mark.attrs.href !== link.href) throw stale()
          const end = pos + node.nodeSize
          tr.removeMark(pos, end, mark).addMark(pos, end, mark.type.create({ ...mark.attrs, href: newHref }))
        })
      }
      if (!tr.docChanged) throw stale()
      await saveEdit(context, page, tr, targets.length, all, result)
    } catch (cause) {
      result.errors.push(planned.item.name + ' — ' + detail(cause))
      // Never change other notes if the clicked link could not be repaired.
      if (!result.changed) break
    }
  }
  return result
}

// Keep unchanged portions of a styled title in place. Compare code points so
// a replacement can never split the surrogate pair of an emoji.
function replaceLabel(tr: Transaction, link: DocumentLink, name: string) {
  const { from, to, label } = link
  if (link.isMedia || name === label || tr.before.textBetween(from, to) !== label || label.length !== to - from) return false
  const before = Array.from(label), after = Array.from(name)
  let prefix = 0, suffix = 0
  const limit = Math.min(before.length, after.length)
  while (prefix < limit && before[prefix] === after[prefix]) prefix++
  while (suffix < limit - prefix && before.at(-1 - suffix) === after.at(-1 - suffix)) suffix++
  const first = from + before.slice(0, prefix).join('').length
  const last = to - before.slice(before.length - suffix).join('').length
  const text = after.slice(prefix, after.length - suffix).join('')
  const marks = tr.before.nodeAt(Math.min(first, to - 1))!.marks
  if (text) tr.replaceWith(first, last, tr.doc.type.schema.text(text, marks))
  else tr.delete(first, last)
  return true
}

export function updateLinkLabel(editor: Editor, source: RepairSource, name: string): boolean {
  if (editor.isDestroyed || !editor.isEditable || !name || name === source.label || !noteIdFromLink(source.href)) return false
  const { state } = editor
  const link = documentLinks(state.doc).find(candidate => isSource(candidate, source))
  const tr = closeHistory(state.tr)
  if (!link || !replaceLabel(tr, link, name)) return false
  editor.view.dispatch(tr)
  editor.view.dispatch(closeHistory(editor.state.tr))
  return true
}

export async function applyLabelUpdates(context: WriteContext, items: TreeItem[], rows: LibraryOccurrence[]) {
  const result: EditResult = { changed: 0, errors: [] }
  const pages = new Map(items.filter(item => item.kind === 'page').map(item => [item.id, item]))
  const selected = new Map<string, LibraryOccurrence[]>()
  for (const row of rows) {
    const group = selected.get(row.pageId) ?? []
    group.push(row)
    selected.set(row.pageId, group)
  }
  for (const [id, group] of selected) {
    const item = pages.get(id)
    try {
      if (!item) throw stale()
      const page = await readPageForEdit(item, context)
      const links = new Map(documentLinks(page.state.doc).map(link => [link.from, link]))
      const tr = page.state.tr
      let count = 0
      // Work backwards so earlier selections retain their original positions.
      for (const row of group.sort((a, b) => b.from - a.from)) {
        const link = links.get(row.from)
        const target = pages.get(noteIdFromLink(row.href) ?? '')
        if (!matchesRevision(page, row.revision) || !link || link.href !== row.href || link.to !== row.to ||
          link.label !== row.label || !target) throw stale()
        links.delete(row.from)
        if (replaceLabel(tr, link, target.name)) count++
      }
      if (count) await saveEdit(context, page, tr, count, true, result)
    } catch (cause) {
      result.errors.push(group[0].sourcePath + ' — ' + detail(cause))
    }
  }
  return result
}
