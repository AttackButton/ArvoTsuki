import { plural, t } from '../i18n'
import type { SelectionBookmark } from '@tiptap/pm/state'
import { Step } from '@tiptap/pm/transform'
import { parseDocument, serializeMarkdown } from '../editor/codec'
import { mapHeadingFolds, readHeadingFolds, restoreHeadingFolds } from '../editor/heading-fold'
import {
  combineSize, measureMedia, mediaKinds, mediaRows, mediaSizeTransaction, referenceSize,
  type MediaKind, type MediaMeasurements, type SizeChoice,
} from '../editor/page-media-sizes'
import { removeBlankLinesTransaction } from '../editor/remove-blank-lines'
import { textCaseTransaction, type TextCaseMode } from '../editor/text-case'
import type { DesktopAPI, Preferences, TreeItem } from '../shared/api'
import { readPageForEdit, writePageEdit, type PageEditContext, type PageEditSnapshot } from './page-edit'
import { measurePageMedia, waitForImageSizes } from './measure-page-media'

export type FormatOperation = { kind: 'case'; mode: TextCaseMode } | { kind: MediaKind; choice: SizeChoice } | { kind: 'blankLines' }
export type FormatScope = 'selection' | 'lines' | 'page' | 'tabs' | 'folder' | 'notebook' | 'library' | 'custom' | 'selected'
type Context = PageEditContext & {
  api: Partial<Pick<DesktopAPI, 'saveHeadingFolds'>>
  prefs: Preferences; viewport: HTMLElement; progress: (message: string) => void
}
export interface UndoPage {
  item: Pick<TreeItem, 'id' | 'name'>; markdown: string; revision: string; inverse?: ReturnType<Step['toJSON']>[]
  bookmark?: SelectionBookmark
  headingFolds?: number[]
}
export interface FormatResult {
  changed: number; errors: string[]; undo: UndoPage[]
  removedLines?: number
}
export function formatSummary({ changed, errors, removedLines, undone }: FormatResult & { undone?: boolean }) {
  if (!changed) return removedLines === 0 && !errors.length ? t('Nenhuma linha em branco para apagar.') : t('Nenhuma nota alterada.')
  if (removedLines) {
    const notes = plural(changed, '{0} nota', '{0} notas')
    return plural(removedLines, '{0} linha em branco apagada em {1}.', '{0} linhas em branco apagadas em {1}.', notes)
  }
  if (undone) return plural(changed, '{0} nota restaurada.', '{0} notas restauradas.')
  return plural(changed, '{0} nota alterada.', '{0} notas alteradas.')
}
const message = (err: unknown) => err instanceof Error ? err.message : String(err)
const stale = () => Error(t('A nota mudou durante a operação. Confira a versão atual antes de repetir.'))

// The Markdown has already been committed. A failure to update the separate
// view preferences must not count as a failed edit or offer a stale undo.
async function saveFolds(context: Context, result: FormatResult, item: UndoPage['item'], revision: string, positions: number[]) {
  try { await context.api.saveHeadingFolds?.(item.id, revision, positions) }
  catch (err) { result.errors.push(item.name + ' ' + t('— Não foi possível salvar os títulos recolhidos.') + ' ' + message(err)) }
}

export async function formatPages(context: Context & { api: Pick<DesktopAPI, 'readAnimation'> },
  operation: FormatOperation, scope: FormatScope, pages: TreeItem[]) {
  const result: FormatResult = { changed: 0, errors: [], undo: [] }
  if (operation.kind === 'blankLines') result.removedLines = 0
  // Only media sizes require measuring the other notes first. Read and
  // release text documents one at a time, even for whole notebooks.
  const candidates: (TreeItem | PageEditSnapshot)[] = []
  const measurements = new Map<string, MediaMeasurements>()
  let reference: number | undefined
  for (const [i, item] of pages.entries()) {
    if (!('choice' in operation)) {
      candidates.push(item)
      continue
    }
    context.progress(t('Lendo nota {0} de {1}', i + 1, pages.length))
    try {
      const page = await readPageForEdit(item, context)
      if (!mediaRows(page.state.doc, operation.kind).length) continue
      if (operation.choice !== 'auto') {
        const view = page.session?.editor.view
        const visible = view && context.viewport.contains(view.dom)
        let size: number | undefined
        if (visible) {
          if (mediaKinds(operation.kind).includes('image')) await waitForImageSizes(view)
          const sizes = measureMedia(view, operation.kind)
          measurements.set(item.id, sizes)
          size = referenceSize(sizes, operation.choice)
        } else {
          const measured = await measurePageMedia(page.state, operation.kind, operation.choice, context.viewport,
            context.prefs, item.id, context.api.readAnimation)
          if (measured) {
            measurements.set(item.id, measured.sizes)
            size = measured.reference
          }
        }
        if (size !== undefined) reference = reference === undefined ? size : combineSize(reference, size, operation.choice)
      }
      candidates.push(page)
    } catch (err) { result.errors.push(item.name + ' — ' + message(err)) }
  }
  if ('choice' in operation && operation.choice !== 'auto' && reference === undefined && candidates.length) {
    result.errors.push(t('Nenhuma mídia pôde ser medida nas notas escolhidas.'))
    return result
  }
  const local = scope === 'selection' || scope === 'lines' || scope === 'page'
  for (const [i, candidate] of candidates.entries()) {
    const item = 'state' in candidate ? candidate.item : candidate
    context.progress(t('Aplicando à nota {0} de {1}', i + 1, candidates.length))
    try {
      const page = 'state' in candidate ? candidate : await readPageForEdit(candidate, context)
      const state = page.session?.editor.state ?? page.state
      if (state.doc !== page.state.doc) throw stale()
      const { tr, count } = operation.kind === 'blankLines' ? removeBlankLinesTransaction(state) : {
        tr: operation.kind === 'case' ? textCaseTransaction(state, operation.mode, local ? scope : 'page')
          : mediaSizeTransaction(state, operation.kind, operation.choice, reference, measurements.get(item.id)),
        count: 0,
      }
      if (!tr.docChanged) continue
      const markdown = serializeMarkdown(tr.doc)
      const headingFolds = page.session ? readHeadingFolds(state) : page.headingFolds
      const revision = await writePageEdit(context, page, tr, markdown)
      result.changed++
      if (result.removedLines !== undefined) result.removedLines += count
      if (!local) result.undo.push({ item, revision, markdown: page.markdown, headingFolds,
        bookmark: page.session ? state.selection.getBookmark() : undefined,
        inverse: page.session ? tr.steps.map((step, i) => step.invert(tr.docs[i]).toJSON()).reverse() : undefined })
      if (!page.session && headingFolds?.length)
        await saveFolds(context, result, item, revision, mapHeadingFolds(tr, headingFolds))
    } catch (err) { result.errors.push(item.name + ' — ' + message(err)) }
  }
  return result
}

export async function undoPageFormatting(context: Context, pages: UndoPage[]) {
  const result: FormatResult = { changed: 0, errors: [], undo: [] }
  for (const change of pages) {
    try {
      const page = await readPageForEdit(change.item, context)
      if (page.revision !== change.revision) throw stale()
      if (page.session) {
        const tr = page.state.tr
        if (change.inverse) {
          for (const step of change.inverse) tr.step(Step.fromJSON(page.state.schema, step))
        } else {
          // A closed note may have been opened since the batch was applied.
          const original = parseDocument(change.markdown, page.state.schema)
          tr.replaceWith(0, tr.doc.content.size, original.content)
        }
        if (change.bookmark) tr.setSelection(change.bookmark.resolve(tr.doc))
        await writePageEdit(context, page, tr, change.markdown)
        if (change.headingFolds?.length) restoreHeadingFolds(page.session.editor.view, change.headingFolds)
      } else {
        const revision = await context.api.savePage(change.item.id, change.markdown, change.revision)
        if (change.headingFolds?.length)
          await saveFolds(context, result, change.item, revision, change.headingFolds)
      }
      result.changed++
    } catch (err) { result.errors.push(change.item.name + ' — ' + message(err)); result.undo.push(change) }
  }
  return result
}
