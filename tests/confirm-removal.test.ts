import { Editor, getSchema } from '@tiptap/core'
import { EditorState } from '@tiptap/pm/state'
import { expect, it } from 'vitest'
import { removedObjects, type RemovalRequest } from '../src/editor/confirm-removal'
import { changeContextMedia } from '../src/editor/media-actions'
import { editorExtensions } from '../src/editor/schema'

const schema = getSchema(editorExtensions())
const image = (suffix: string) => schema.node('image', { src: 'https://example.org/a.' + suffix })
const paragraph = schema.node('paragraph', null, [image('png'), image('png'), image('gif'), image('jpg?format=gif')])
const video = schema.node('mediaFile', { src: 'https://example.org/a.mp4' })
const audio = schema.node('mediaFile', { src: 'https://example.org/a.mp3' })
const pdf = schema.node('documentFile', { src: 'https://example.org/a.pdf' })
const website = schema.node('websiteCard', { src: 'https://example.org' })
const doc = schema.node('documentFile', { src: 'https://example.org/a.md' })
const youtube = schema.node('youtubeCard', { videoId: 'abcdefghijk' })
const table = (row: typeof paragraph) => schema.node('table', null, [
  schema.node('tableRow', null, [schema.node('tableCell', null, [row])]),
])
const state = (...blocks: typeof paragraph[]) => EditorState.create({ doc: schema.node('doc', null, blocks) })

it('conta ocorrências, distingue os tipos e trata uma tabela inteira como uma unidade', () => {
  const all = state(paragraph, video, audio, youtube, pdf, doc, website, table(paragraph))
  expect(removedObjects(all.tr.delete(0, all.doc.content.size))).toEqual({
    count: 11, media: true, filledTable: true, singleMedia: false,
    summary: '2 imagens, 2 GIFs, 1 vídeo, 1 áudio, 1 vídeo do YouTube, 1 PDF, 1 documento, 1 site e 1 tabela.',
  })
})

it('distingue tabela vazia, tabela com imagem e remoção de imagem dentro de uma célula', () => {
  const empty = state(table(schema.node('paragraph', null, [schema.node('hardBreak'), schema.text(' ')])))
  expect(removedObjects(empty.tr.delete(0, empty.doc.content.size))).toMatchObject({ count: 1, filledTable: false, media: false })
  const filled = state(table(paragraph))
  expect(removedObjects(filled.tr.delete(0, filled.doc.content.size))).toMatchObject({ count: 1, filledTable: true, media: false })
  expect(removedObjects(filled.tr.delete(4, 5))).toEqual({ count: 1, filledTable: false, media: true, singleMedia: true, summary: '1 imagem.' })
})

it('só permite dispensar o aviso quando a remoção se limita ao próprio objeto', () => {
  for (const item of [video, audio, youtube, pdf, doc, website]) {
    expect(removedObjects(state(item).tr.delete(0, item.nodeSize))?.singleMedia).toBe(true)
  }
  const mixed = state(schema.node('paragraph', null, [schema.text('A'), image('png'), schema.node('hardBreak')]))
  expect(removedObjects(mixed.tr.delete(1, 3))?.singleMedia).toBe(false)
  expect(removedObjects(mixed.tr.delete(2, 4))?.singleMedia).toBe(false)
  expect(removedObjects(mixed.tr.replaceWith(1, 3, schema.text('B')))?.singleMedia).toBe(false)
  const grid = state(table(paragraph))
  expect(removedObjects(grid.tr.delete(0, grid.doc.content.size))?.singleMedia).toBe(false)
})

it('desconta mídias preservadas em substituições e em outros passos da transação', () => {
  const before = state(video, audio, paragraph)
  expect(removedObjects(before.tr.delete(0, 1).insert(1, video))).toBeUndefined()
  expect(removedObjects(before.tr.replaceWith(0, 2, video))).toMatchObject({ count: 1, singleMedia: false, summary: '1 áudio.' })
  expect(removedObjects(before.tr.setNodeAttribute(0, 'loop', false))).toBeUndefined()
})

it('não aplica uma exclusão pendente se o documento já mudou', () => {
  const editor = new Editor({ extensions: editorExtensions(), content: state(paragraph).doc.toJSON() })
  try {
    let pending: RemovalRequest | undefined
    editor.view.dom.addEventListener('remove-objects', event => {
      event.preventDefault()
      pending = (event as CustomEvent<RemovalRequest>).detail
    })
    editor.commands.setNodeSelection(1)
    changeContextMedia(editor.view, undefined, { type: 'remove' })
    expect(pending?.count).toBe(1)
    editor.commands.insertContentAt(1, 'novo')
    const updated = editor.state.doc
    pending!.run()
    expect(editor.state.doc).toBe(updated)
    expect(updated.firstChild?.childCount).toBe(5)
  } finally {
    editor.destroy()
  }
})
