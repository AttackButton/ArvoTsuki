import { t } from '../i18n'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { Selection, type EditorState } from '@tiptap/pm/state'
import { serializeMarkdown } from '../editor/codec'
import { pickedLinePositions } from '../editor/line-selection'
import { isMedia } from '../editor/media-range-selection'
import { selectedMedia, type MediaOccurrence } from '../editor/media-actions'
import type { TreeItem } from '../shared/api'
import { readPageForEdit, writePageEdit, type PageEditContext } from './page-edit'

export type TransferMode = 'copy' | 'move'
export class DestinationSavedError extends Error {}

export function hasSelectedLines(state: EditorState) {
  if (pickedLinePositions(state).length) return false
  return state.selection.ranges.some(({ $from, $to }) => {
    let found = false
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (node.isText || node.type.name === 'hardBreak' ||
          node.isTextblock && !node.content.size && pos > $from.pos && pos + node.nodeSize < $to.pos) found = true
      return !found
    })
    return found
  })
}

function objectBlocks(state: EditorState, objects: MediaOccurrence[]) {
  const blocks: PMNode[] = []
  for (const { node } of objects) {
    blocks.push(node.isInline ? state.schema.nodes.paragraph.create(null, node) : node)
  }
  return Fragment.from(blocks)
}

function removeObjects(state: EditorState, objects: MediaOccurrence[], includeLines: boolean) {
  const tr = state.tr
  if (includeLines) tr.deleteSelection()
  else {
    for (const { pos, node } of objects.toReversed()) {
      const $pos = tr.doc.resolve(pos)
      // Drop a stand-alone image's empty paragraph, but never take its
      // neighbouring prose, a list marker or the required head of a cell.
      if (node.isInline && $pos.depth === 1 && $pos.parent.type.name === 'paragraph' && $pos.parent.childCount === 1)
        tr.delete($pos.before(), $pos.after())
      else tr.delete(pos, pos + node.nodeSize)
    }
  }
  tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(objects[0].pos))))
  return tr.setMeta('preserveReadingPosition', true)
}

// Each note has its own schema, writer and revision. Validate both edits
// before writing, and never remove the source before the destination commits.
export async function transferSelection(context: PageEditContext, source: TreeItem, destination: TreeItem,
  snapshot: EditorState, mode: TransferMode, includeLines: boolean) {
  if (destination.kind !== 'page' || source.id === destination.id) throw Error(t('Escolha outra nota como destino.'))
  const objects = selectedMedia(snapshot)
  if (objects.length < 2) throw Error(t('Selecione pelo menos dois objetos.'))
  const origin = await readPageForEdit(source, context)
  const target = await readPageForEdit(destination, context)
  const current = origin.session?.editor
  if (!current || current.isDestroyed || current.state.doc !== snapshot.doc ||
    !current.state.selection.eq(snapshot.selection) || context.sessions.get(source.id) !== origin.session ||
    context.sessions.get(destination.id) !== target.session)
    throw Error(t('A seleção ou a nota mudou. Selecione novamente os objetos.'))
  includeLines = includeLines && hasSelectedLines(snapshot)
  const content = includeLines ? snapshot.selection.content().content : objectBlocks(snapshot, objects)
  const { doc, schema } = target.state
  const blocks = Fragment.fromJSON(schema, content.toJSON())
  const empty = doc.childCount === 1 && doc.firstChild!.eq(schema.nodes.paragraph.create())
  const start = empty ? 0 : doc.content.size
  const add = target.state.tr.replaceWith(start, doc.content.size, blocks)
  if (!add.doc.content.eq(doc.content.cut(0, start).append(blocks)))
    throw Error(t('Não foi possível preservar a estrutura da seleção no destino.'))
  const markdown = serializeMarkdown(add.doc)
  const remove = mode === 'move' ? removeObjects(snapshot, objects, includeLines) : undefined
  const remaining = remove && serializeMarkdown(remove.doc)
  if (remove) {
    const count = (doc: PMNode) => {
      let total = 0
      doc.descendants(node => { if (isMedia(node)) total++ })
      return total
    }
    if (count(snapshot.doc) - count(remove.doc) !== objects.length || count(add.doc) - count(doc) !== objects.length)
      throw Error(t('Os objetos selecionados mudaram. Confira a nota antes de mover.'))
  }
  await writePageEdit(context, target, add, markdown)
  if (remove && remaining !== undefined) {
    try {
      await writePageEdit(context, origin, remove, remaining)
    } catch (error) {
      throw new DestinationSavedError(t('A cópia foi salva em “') + destination.name +
        t('”, mas não foi possível concluir a remoção na origem.') + ' ' + (error instanceof Error ? error.message : String(error)))
    }
  }
  return objects.length
}
