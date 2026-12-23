import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { ListEditing, listKindAtSelection } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts } from '../src/editor/shortcuts'

let editor: Editor
function open(markdown: string, renumber = true) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing.configure({ autoRenumberFollowing: () => renumber }), EditorShortcuts],
    content: parseMarkdown(markdown),
  })
}
afterEach(() => editor.destroy())

function caret(text: string, end = false) {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) at = pos + (end ? node.nodeSize - 1 : 1)
  })
  expect(at).toBeGreaterThan(0)
  editor.commands.setTextSelection(at)
}

function press(key: 'Delete' | 'Backspace' | 'Escape' | ' ' | 'z' | 'y') {
  const event = new KeyboardEvent('keydown', { key, ctrlKey: key === 'z' || key === 'y', bubbles: true, cancelable: true })
  editor.view.dom.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
}

function removeHeading() {
  const { doc, selection } = editor.state
  const marker = listKindAtSelection(editor.state)
  const title = selection.$from.parent
  for (let level = title.attrs.level; level > 0; level--) {
    press('Backspace')
    expect(editor.view.dom.querySelector('[data-heading-prefix]')?.getAttribute('data-heading-prefix')).toBe('#'.repeat(level))
    expect(editor.state.doc).toBe(doc)
  }
  press('Backspace')
  expect(editor.view.dom.querySelector('[data-heading-prefix]')).toBeNull()
  expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
  expect(editor.state.selection.$from.parent.content.eq(title.content)).toBe(true)
  expect(listKindAtSelection(editor.state)).toBe(marker)
}

function join(key: 'Delete' | 'Backspace', expected: string, offset: number) {
  if (key === 'Backspace' && editor.state.selection.$from.parent.type.name === 'heading') removeHeading()
  const { doc, selection } = editor.state
  press(key)
  const joined = editor.state.doc
  const at = editor.state.selection.$from
  expect([at.parent.textContent, at.parentOffset]).toEqual([expected, offset])
  press('z')
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
  press('y')
  expect(editor.state.doc.eq(joined)).toBe(true)
  expect(editor.state.selection.from).toBe(at.pos)
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(joined))).eq(joined)).toBe(true)
  return at.parent
}

for (const key of ['Delete', 'Backspace'] as const) {
  it.each([
    ['<p data-indent="2"></p>', '### *Detalhe*', 'paragraph', 0],
    ['<h2 data-indent="2"></h2>', '*Detalhe*', 'heading', 2],
    ['<h2 data-indent="2"></h2>', '### *Detalhe*', 'heading', 2],
  ] as const)(key + ' mantém o bloco da linha superior vazia %s ao receber %s', (upper, lower, type, level) => {
    open(upper + '\n\n' + lower)
    caret(key === 'Delete' ? '' : 'Detalhe')
    const head = join(key, 'Detalhe', 0)
    expect(head.type.name).toBe(type)
    expect(head.attrs.level ?? 0).toBe(level)
    expect(head.attrs.indent).toBe(2)
    expect(head.firstChild!.marks[0].type.name).toBe('italic')
  })

  it.each([
    ['7. ## **Plano**', '*Detalhe*', 'orderedList', 2],
    ['- **Plano**', '### *Detalhe*', 'bulletList', 0],
    ['- ## **Plano**', '### *Detalhe*', 'bulletList', 2],
    ['**Plano**', '### *Detalhe*', null, 0],
    ['## **Plano**', '*Detalhe*', null, 2],
  ] as const)(key + ' junta %s e %s sem alterar o marcador nem o nível do primeiro bloco', (upper, lower, list, level) => {
    open(upper + '\n\n' + lower)
    caret(key === 'Delete' ? 'Plano' : 'Detalhe', key === 'Delete')
    const head = join(key, 'PlanoDetalhe', 5)
    expect(listKindAtSelection(editor.state)).toBe(list)
    expect(head.attrs.level ?? 0).toBe(level)
    expect(head.content.content.map(node => [node.text, node.marks[0].type.name])).toEqual([['Plano', 'bold'], ['Detalhe', 'italic']])
  })
}

const markers = () => [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')].map(li => li.dataset.listMarker)

it.each([true, false])('Delete retira o título numerado inferior, conserva seus filhos e respeita a renumeração (%s)', auto => {
  open('7. **Plano**\n8. ### *Detalhe*\n   - Filho\n9. Entrega', auto)
  caret('Plano', true)
  const childMarker = markers()[2]
  const head = join('Delete', 'PlanoDetalhe', 5)
  expect(head.type.name).toBe('paragraph')
  expect(markers()).toEqual(['7.', childMarker, auto ? '8.' : '9.'])
  expect(editor.view.dom.querySelector('ul > li > p')?.textContent).toBe('Filho')
})

it('Backspace retira primeiro o número, depois o título e o recuo antes da junção', () => {
  open('7. ## Plano\n8. ### *Detalhe*\n   - Filho\n9. Entrega')
  caret('Detalhe')
  expect(markers()).toEqual(['7.', '8.', '◦', '9.'])
  press('Backspace')
  expect(listKindAtSelection(editor.state)).toBeNull()
  expect(editor.state.selection.$from.parent.type.name).toBe('heading')
  expect(markers()).toEqual(['7.', '◦', '8.'])
  removeHeading()
  expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
  press('Backspace')
  expect(editor.state.selection.$from.parent.textContent).toBe('Detalhe')
  const head = join('Backspace', 'PlanoDetalhe', 5)
  expect(head.attrs.level).toBe(2)
  expect(markers()).toEqual(['7.', '•', '8.'])
  expect(editor.view.dom.querySelector('ul > li > p')?.textContent).toBe('Filho')
})

it('no início da nota, Esc cancela a prévia e Espaço confirma o novo nível em um passo', () => {
  open('### *Plano*\n\nCorpo')
  caret('Plano')
  const initial = editor.state.doc
  press('Backspace')
  press('Backspace')
  expect(editor.view.dom.querySelector('h3')?.getAttribute('data-heading-prefix')).toBe('##')
  press('Escape')
  expect(editor.view.dom.querySelector('[data-heading-prefix]')).toBeNull()
  expect(editor.state.doc).toBe(initial)
  expect(editor.can().undo()).toBe(false)
  press('Backspace')
  press('Backspace')
  press(' ')
  const changed = editor.state.doc
  expect(changed.firstChild!.attrs.level).toBe(2)
  expect(changed.firstChild!.content.eq(initial.firstChild!.content)).toBe(true)
  expect(editor.state.selection.from).toBe(1)
  press('z')
  expect(editor.state.doc.eq(initial)).toBe(true)
  press('y')
  expect(editor.state.doc.eq(changed)).toBe(true)
})

it('Delete no parágrafo comum recebe o texto do título numerado sem ganhar o marcador ou o estilo do título', () => {
  open('Plano\n\n7. ### *Detalhe*\n   - Filho\n8. Entrega')
  caret('Plano', true)
  const head = join('Delete', 'PlanoDetalhe', 5)
  expect(listKindAtSelection(editor.state)).toBeNull()
  expect(head.type.name).toBe('paragraph')
  expect(head.lastChild!.marks[0].type.name).toBe('italic')
  expect(markers()).toEqual(['◦', '7.'])
})

it('Delete em linha vazia preserva o título com seu próprio marcador e a sequência seguinte', () => {
  open('<p></p>\n\n7. ## Detalhe\n8. Entrega')
  caret('')
  const head = join('Delete', 'Detalhe', 0)
  expect(head.attrs.level).toBe(2)
  expect(markers()).toEqual(['7.', '8.'])
})
