import { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import { commitYoutubeStart, commitYoutubeTitle } from '../src/editor/youtube-start'
import { formatMediaTime, parseMediaTime } from '../src/shared/web-media'

it('o campo de início aceita zero, segundos ou minutos e horas sem aceitar um tempo inválido', () => {
  for (const [input, seconds, label] of [
    ['0', 0, '0:00'], [' 0:00 ', 0, '0:00'], ['191', 191, '3:11'], ['03:11', 191, '3:11'],
    ['1:03:11', 3791, '1:03:11'], ['63:11', 3791, '1:03:11'],
  ] as const) {
    expect(parseMediaTime(input, true)).toBe(seconds)
    expect(formatMediaTime(seconds)).toBe(label)
  }
  for (const text of ['', ' ', '3:60', '1:60:03', '3:1', '-3', '3.5', '3:11s', '1e3', '9007199254740992'])
    expect(parseMediaTime(text, true)).toBeUndefined()
})

it('edita só o cartão escolhido e recusa uma edição antiga ou em modo somente leitura', () => {
  const attrs = { videoId: 'M7lc1UVf-VE', title: 'Aula', start: 191, width: 286 }
  const editor = new Editor({ extensions: editorExtensions(), content: {
    type: 'doc', content: [1, 2].map(() => ({ type: 'youtubeCard', attrs })),
  } })
  try {
    const { view } = editor
    const initial = editor.state.doc
    const card = { pos: 1, node: initial.child(1) }
    expect(commitYoutubeStart(view, card, 191, true)).toBe(true)
    expect(editor.state.doc).toBe(initial)
    editor.setEditable(false)
    expect(commitYoutubeStart(view, card, 0, false)).toBe(false)
    editor.setEditable(true)
    expect(commitYoutubeStart(view, card, 0, false)).toBe(true)
    expect(editor.state.doc.child(0)).toBe(initial.child(0))
    expect(editor.state.doc.child(1).attrs).toMatchObject({ ...attrs, start: 0, resume: false })
    expect(commitYoutubeStart(view, card, 25, true)).toBe(false)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(initial)).toBe(true)
  } finally {
    editor.destroy()
  }
})

it.each([{}, { width: 286, resume: false }])('salva o título de uma única ocorrência em Markdown e preserva os demais ajustes %j', options => {
  const attrs = { videoId: 'M7lc1UVf-VE', title: 'Aula', start: 191, ...options }
  const editor = new Editor({ extensions: editorExtensions(), content: {
    type: 'doc', content: [1, 2].map(() => ({ type: 'youtubeCard', attrs })),
  } })
  try {
    const { view } = editor
    const initial = view.state.doc
    const card = { pos: 1, node: initial.child(1) }
    const figure = view.dom.querySelectorAll('figure')[1]
    for (const invalid of ['', '   ', 'Aula\n1', 'Aula\r1', 'Aula\u20281', 'Aula\u00001'])
      expect(commitYoutubeTitle(view, card, invalid)).toBe(false)
    expect(commitYoutubeTitle(view, card, ' Aula ')).toBe(true)
    editor.setEditable(false)
    expect(commitYoutubeTitle(view, card, 'Não editar')).toBe(false)
    editor.setEditable(true)
    expect(view.state.doc).toBe(initial)
    const title = 'Física [2] & Óptica <img> 🎥'
    expect(commitYoutubeTitle(view, card, ' ' + title + ' ')).toBe(true)
    const changed = view.state.doc
    expect(changed.child(0)).toBe(initial.child(0))
    expect(changed.child(1).attrs).toEqual({ ...card.node.attrs, title })
    expect(figure.dataset.title).toBe(title)
    expect(figure.querySelector('strong')?.textContent).toBe(title)
    expect(figure.querySelector('strong img')).toBeNull()
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(changed))).eq(changed)).toBe(true)
    expect(commitYoutubeTitle(view, card, 'Resposta tardia')).toBe(false)
    expect(editor.commands.undo()).toBe(true)
    expect(view.state.doc.eq(initial)).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    expect(view.state.doc.eq(changed)).toBe(true)
  } finally {
    editor.destroy()
  }
})
