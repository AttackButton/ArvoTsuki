import { Step } from '@tiptap/pm/transform'
import type { Transaction } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { t } from '../i18n'
import { parseDocument, serializeMarkdown } from '../editor/codec'
import { documentLinks, linkDraftRevision } from '../editor/link-occurrences'
import { citationText } from '../editor/pdf-citation-edit'
import type { PdfEdit, PdfPosition, PdfWorkspace, PdfSend } from '../editor/pdf-workspace'
import type { Reading } from '../editor/attachment-reading'
import type { PageFolds } from '../shared/api'
import { pdfDestination, pdfHref } from '../shared/pdf-link'
import { attachmentId } from '../shared/attachment-identity'
import type { ReadingMark } from '../shared/attachment-state'
import type { LibraryOccurrence } from '../shared/link-occurrences'
import { resolveOccurrence } from '../shared/link-occurrences'
import { readOnlyMessage } from '../shared/read-only'
import { refreshLinkIndex } from './use-link-index'
import { pdfLocations } from './pdf-locations'
import { readPageForEdit, type PageEditSnapshot } from './page-edit'
import { mapPageFolds, savePageFolds } from './page-folds'
import type { PageSession } from './PageSession'

type Host = Omit<PdfWorkspace, 'edit' | 'undo' | 'links' | 'positions' | 'locate'> & { sessions: Map<string, PageSession> }
type Change = { page: PageEditSnapshot; tr: Transaction; revision?: string }
type Reverse = PageFolds & { pageId: string; expected: PMNode; steps: unknown[] }
type Undo = { before: ReadingMark[]; after: ReadingMark[]; pages: Reverse[] }
const stale = () => Error(t('A nota mudou durante a operação. Confira a versão atual antes de repetir.'))

function citation(reading: Reading, mark: ReadingMark, origin: string, send: PdfSend) {
  const color = send.color === 'mark' ? mark.color : send.color
  const href = pdfHref({
    reading: reading.id,
    file: attachmentId(reading.ref.src)!,
    origin,
    mark: mark.id,
    page: mark.page,
    occurrence: crypto.randomUUID(),
    format: send.format,
    color: color?.replace('#', '') || 'none',
  })
  return { href, ...citationText(reading.ref.name, mark, send.format) }
}

function removeLink({ tr, page }: Change, row: LibraryOccurrence) {
  const { doc } = page.state
  const revision = row.revision?.startsWith('draft:') ? linkDraftRevision(doc) : page.revision
  const link = resolveOccurrence(documentLinks(doc), row, revision)
  if (!link || link.isMedia || !pdfDestination(link.href)) throw stale()
  const start = doc.resolve(link.from)
  const ownBlock =
    start.depth === 1 &&
    start.parent.type.name === 'paragraph' &&
    !start.parentOffset &&
    link.to === start.end() &&
    doc.childCount > 1
  const from = tr.mapping.map(ownBlock ? start.before() : link.from, 1)
  const to = tr.mapping.map(ownBlock ? start.after() : link.to, -1)
  if (from >= to) throw stale()
  tr.delete(from, to)
  return doc.slice(link.from, link.to).content.toJSON()
}

function insert(change: Change, target: PdfPosition, entries: unknown[][]) {
  const { page, tr } = change
  if (target.revision && target.revision !== page.revision) throw stale()
  const { schema } = page.state
  const blocks = entries.map((entry) =>
    schema.nodes.paragraph.create(
      null,
      entry.map((node) => schema.nodeFromJSON(node))
    )
  )
  let pos = tr.doc.content.size
  if (typeof target.at === 'number') pos = tr.mapping.map(target.at)
  else if (target.at === 'start') pos = 0
  else if (target.at === 'cursor') {
    if (!page.session) throw stale()
    const point = tr.doc.resolve(tr.mapping.map(page.state.selection.to))
    if (!point.parent.inlineContent || point.parent.type.spec.code) throw stale()
    tr.insert(
      point.pos,
      blocks.flatMap((block, i) => [...(i ? [schema.nodes.hardBreak.create()] : []), ...block.content.content])
    )
    return
  }
  if (tr.doc.childCount === 1 && tr.doc.firstChild?.type.name === 'paragraph' && !tr.doc.firstChild.content.size)
    tr.replaceWith(0, tr.doc.content.size, blocks)
  else tr.insert(pos, blocks)
}

function reverse({ page, tr }: Change): Reverse {
  const steps = tr.steps.map((step, i) => step.invert(tr.docs[i]).toJSON()).reverse()
  return { pageId: page.item.id, expected: tr.doc, steps,
    headingFolds: page.headingFolds, headingFoldEnds: page.headingFoldEnds }
}

// Validate the complete plan before writing. Every write goes through the
// session's normal revision checks. Keep inverses for failure recovery and
// Ctrl+Z instead of replacing the text of a potentially modified note.
export function createPdfWorkspace(host: Host): PdfWorkspace {
  const { api, sessions } = host
  const history = new Map<string, Undo[]>()
  let tail = Promise.resolve()
  function enqueue(run: () => Promise<void>) {
    const result = tail.then(run)
    tail = result.catch(() => {})
    return result
  }
  async function pageFor(id: string) {
    const item = host.pages().find((p) => p.kind === 'page' && p.id === id)
    if (!item) throw Error(t('Nota de destino indisponível.'))
    if (host.preferences()?.readOnlyPageIds.includes(id)) throw Error(readOnlyMessage)
    return readPageForEdit(item, host)
  }
  async function undoChange(reverse: Reverse) {
    const page = await pageFor(reverse.pageId)
    const { schema, doc, tr } = page.state
    if (!doc.eq(reverse.expected) && JSON.stringify(doc.toJSON()) !== JSON.stringify(reverse.expected.toJSON()))
      throw stale()
    for (const step of reverse.steps) tr.step(Step.fromJSON(schema, step))
    return { page, tr }
  }
  async function write(change: Change, onSaved?: () => void, restoreFolds?: PageFolds) {
    const { page, tr } = change
    const id = page.item.id
    if (sessions.get(id) !== page.session || host.preferences()?.readOnlyPageIds.includes(id)) throw stale()
    const markdown = serializeMarkdown(tr.doc)
    // Do not register the same edit twice, in PDF history and note history.
    tr.setMeta('addToHistory', false).setMeta('preserveReadingPosition', true)
    const revision = page.session
      ? await page.session.writeTransaction(tr, markdown, page.revision, true)
      : await api.savePage(id, markdown, page.revision, true)
    // Fold metadata is keyed by the new revision. If it cannot be written,
    // the Markdown already contains the citation and must also be rolled back.
    change.revision = revision
    onSaved?.()
    if (!page.session) await savePageFolds(api, id, revision, restoreFolds ?? mapPageFolds(tr, page))
  }
  async function apply(
    reading: Reading,
    before: ReadingMark[],
    after: ReadingMark[],
    changes: Change[],
    copy?: string
  ) {
    const written: Reverse[] = []
    let marked = false
    try {
      if (before.length || after.length) {
        await reading.change({ type: 'editMarks', before, after })
        marked = true
      }
      for (const change of changes) {
        const inverse = reverse(change)
        await write(change, () => written.push(inverse))
      }
      if (copy) await api.copyDraft(copy)
      return written
    } catch (error) {
      let failed = false,
        unmatched = false
      for (const inverse of written.reverse()) {
        let restored = false
        try {
          await write(
            await undoChange(inverse),
            () => {
              restored = true
            },
            inverse
          )
        } catch {
          failed = true
          if (!restored) unmatched = true
        }
      }
      if (marked) {
        // Keep new anchors if some notes still point to them. Restore deleted
        // or modified marks even when a note rejected the rollback.
        const revert = unmatched ? after.filter((m) => before.some((b) => b.id === m.id)) : after
        if (revert.length || before.length) {
          try {
            await reading.change({ type: 'editMarks', before: revert, after: before })
          } catch {
            failed = true
          }
        }
      }
      if (failed) throw Error(t('A operação ficou incompleta. Confira as marcações e as notas de destino.'))
      throw error
    }
  }
  async function edit(reading: Reading, edit: PdfEdit) {
    const { before, after, send, remove = [], moveTo } = edit
    const origin = host.current()
    const ids = new Set([
      ...(send?.targets.map((p) => p.pageId) ?? []),
      ...(moveTo ? [moveTo.pageId] : []),
      ...remove.map((r) => r.pageId),
    ])
    const changes = new Map<string, Change>()
    for (const id of ids) {
      const page = await pageFor(id)
      changes.set(id, { page, tr: page.state.tr })
    }
    const moved = remove.map((row) => removeLink(changes.get(row.pageId)!, row))
    if (moveTo) insert(changes.get(moveTo.pageId)!, moveTo, moved)
    let copy: string | undefined
    if (send) {
      if (!origin) throw stale()
      const entries = () =>
        send.marks.map((mark) => {
          const { href, title, label } = citation(reading, mark, origin, send)
          return [{ type: 'text', text: label, marks: [{ type: 'link', attrs: { href, title } }] }]
        })
      for (const target of send.targets) insert(changes.get(target.pageId)!, target, entries())
      if (send.copy) {
        const doc = parseDocument('')
        const schema = doc.type.schema
        copy = serializeMarkdown(
          schema.nodes.doc.create(
            null,
            entries().map((entry) =>
              schema.nodes.paragraph.create(
                null,
                entry.map((n) => schema.nodeFromJSON(n))
              )
            )
          )
        )
      }
    }
    const pages = await apply(reading, before, after, [...changes.values()], copy)
    for (const target of send?.targets ?? []) {
      if (typeof target.at !== 'number') continue
      const change = changes.get(target.pageId)!
      target.at = change.tr.mapping.map(target.at)
      target.revision = change.revision
    }
    if (pages.length || before.length || after.length) {
      const stack = history.get(reading.id) ?? []
      stack.push({ before, after, pages })
      if (stack.length > 80) stack.shift()
      history.set(reading.id, stack)
    }
  }
  return {
    ...host,
    edit: (reading, change) => enqueue(() => edit(reading, change)),
    undo: (reading) =>
      enqueue(async () => {
        const stack = history.get(reading.id)
        const last = stack?.at(-1)
        if (!last) throw Error(t('Nenhuma alteração do PDF para desfazer.'))
        const changes = await Promise.all(last.pages.map(undoChange))
        await apply(reading, last.after, last.before, changes)
        stack!.pop()
      }),
    async positions(pageId) {
      const { revision, state } = await pageFor(pageId)
      const blocks: { at: number; label: string }[] = []
      state.doc.forEach((node, pos) => {
        const label = node.textContent || node.attrs.name || node.attrs.alt || '…'
        blocks.push({ at: pos + node.nodeSize, label: String(label).slice(0, 140) })
      })
      return { revision, blocks }
    },
    async locate(dest) {
      await refreshLinkIndex(api)
      const locate = await pdfLocations(api, sessions)
      return locate(dest)
    },
    async links(pdfId) {
      await refreshLinkIndex(api)
      const drafts = [...sessions.values()]
        .filter((s) => !s.editor.isDestroyed)
        .map(({ id, editor }) => ({
          id,
          revision: linkDraftRevision(editor.state.doc),
          links: documentLinks(editor.state.doc).filter((l) => pdfDestination(l.href)?.reading === pdfId),
        }))
      const { rows } = await api.queryLinks({ pdfId, drafts })
      return rows
    },
  }
}
