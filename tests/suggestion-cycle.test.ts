import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { cycleSuggestion, suggestionCycle } from '../src/editor/suggestion-cycle'
import { typingTagQuery } from '../src/editor/tag-entry'
import { typingLinkQuery } from '../src/editor/link-entry'
import { typingMathQuery } from '../src/editor/math-entry'
import { keyboardAction, shortcutLabel } from '../src/editor/shortcut-map'

let editor: Editor
afterEach(() => editor?.destroy())

function open(content: string) {
  editor = new Editor({ extensions: editorExtensions(), content: '<p>' + content + '</p>' })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return typingTagQuery(editor.state) ?? typingLinkQuery(editor.state, true, true, () => true)!
}

it.each([
  ['#', '[['],
  ['[[', '#'],
  ['#"teste teste/Direito Civil"', '[[teste teste/Direito Civil'],
  ['#“Direito Civil”', '[[Direito Civil'],
  ['#"Direito Civil', '[[Direito Civil'],
  ['#“', '[['],
  ['#"simples"', '[[simples'],
  ['#A/B/', '[[A/B/'],
  ['[[Emenda]', '#Emenda'],
  ['[[artigo #"Direito Civil"', '#“artigo #"Direito Civil"”'],
  ['[[Artigo #“Direito Civil”', '#"Artigo #“Direito Civil”"'],
  ['[[Página#Título', '#"Página#Título"'],
  ['[[123', '#"123"'],
  ['[[Árvore_2/Pós-graduação', '#Árvore_2/Pós-graduação'],
  ['[[1 + 2 = 3', '#"1 + 2 = 3"'],
  ['#' + Array(6).fill('a'.repeat(200)).join('/'), '[[' + Array(6).fill('a'.repeat(200)).join('/')],
])('alterna o rascunho %s e restaura a sintaxe exata', (source, target) => {
  const query = open('📚 ' + source)
  const first = cycleSuggestion(editor.state, query)!
  expect(first.doc.textContent).toBe('📚 ' + target)
  const next = suggestionCycle(first)!
  editor.view.dispatch(first)
  const second = cycleSuggestion(editor.state, next.link ?? next.tag ?? next.math)!
  expect(second.doc.textContent).toBe('📚 ' + source)
  expect(second.selection.from).toBe(second.doc.content.size - 1)
})

it.each([
  ['[[x^2', '#"x^2"', '$x^2'],
  ['[[teste teste/Direito Civil', '#"teste teste/Direito Civil"', '$teste teste/Direito Civil'],
  ['[[artigo #"Direito Civil"', '#“artigo #"Direito Civil"”', '$artigo #"Direito Civil"'],
  ['[[', '#', '$'],
  ['[[Emenda]', '#Emenda', '$Emenda'],
])('percorre link, tag e fórmula voltando ao início sem criar nenhum objeto em %s', (source, tag, math) => {
  const query = open(source)
  const first = cycleSuggestion(editor.state, query, 'tag')!
  editor.view.dispatch(first)
  expect(editor.getText()).toBe(tag)
  const second = cycleSuggestion(editor.state, suggestionCycle(first)!.tag!, 'math')!
  editor.view.dispatch(second)
  expect(editor.getText()).toBe(math)
  const last = cycleSuggestion(editor.state, suggestionCycle(second)!.math!, 'link')!
  editor.view.dispatch(last)
  expect(editor.getText()).toBe(source)
  expect(editor.state.selection.from).toBe(source.length + 1)
})

it.each(['$$', '$$x', '$$x$', '$\\frac{a}{b}'])('recupera os delimitadores de %s após passar por outros modos', source => {
  open(source)
  const first = cycleSuggestion(editor.state, typingMathQuery(editor.state)!, 'link')!
  editor.view.dispatch(first)
  const second = cycleSuggestion(editor.state, suggestionCycle(first)!.link!, 'tag')!
  editor.view.dispatch(second)
  const third = cycleSuggestion(editor.state, suggestionCycle(second)!.tag!, 'math')!
  editor.view.dispatch(third)
  expect(editor.getText()).toBe(source)
})

it('trocar diretamente para fórmula preserva marcas e aspas de uma tag', () => {
  const tag = open('Veja #“<strong>Direito</strong> <em>Civil</em>”')
  const first = cycleSuggestion(editor.state, tag, 'math')!
  editor.view.dispatch(first)
  expect(editor.getHTML()).toContain('Veja $<strong>Direito</strong> <em>Civil</em>')
  const second = cycleSuggestion(editor.state, suggestionCycle(first)!.math!, 'tag')!
  editor.view.dispatch(second)
  expect(editor.getHTML()).toContain('Veja #“<strong>Direito</strong> <em>Civil</em>”')
  expect(suggestionCycle(second)).toMatchObject({ returning: true })
})

it('preserva as marcas de cada palavra no trecho alternado', () => {
  const query = open('Antes [[<strong>Direito</strong> <em>Civil</em>')
  const tr = cycleSuggestion(editor.state, query)!
  editor.view.dispatch(tr)
  expect(editor.getHTML()).toContain('Antes #"<strong>Direito</strong> <em>Civil</em>')
  expect(editor.getText()).toBe('Antes #"Direito Civil"')
})

it.each(['prosa', 'SemEspaço[[Nota', '[[Destino]]', '#"a[b]"', '[[“exemplo” "teste"'])(
  'mantém %s quando a troca não é segura', source => {
    const query = open(source)
    expect(query).toBeDefined()
    expect(cycleSuggestion(editor.state, query)).toBeUndefined()
    expect(editor.getText()).toBe(source)
  })

it('recusa uma sugestão antiga após outra edição ou movimento do cursor', () => {
  const query = open('[[Civil')
  editor.commands.setTextSelection(2)
  expect(cycleSuggestion(editor.state, query)).toBeUndefined()
  editor.commands.insertContentAt({ from: 3, to: 8 }, 'Penal')
  editor.commands.setTextSelection(8)
  expect(cycleSuggestion(editor.state, query)).toBeUndefined()
  expect(editor.getText()).toBe('[[Penal')
})

it('preserva Ctrl+Espaço na árvore e respeita uma atribuição anterior do editor', () => {
  const key = new KeyboardEvent('keydown', { key: ' ', ctrlKey: true })
  expect(keyboardAction(key)).toBe('cycleSuggestion')
  expect(keyboardAction(key, {}, 'library')).toBe('treeToggle')
  const bindings = { bold: 'Ctrl+Space' }
  expect(shortcutLabel('cycleSuggestion', bindings)).toBe('')
  expect(keyboardAction(key, bindings)).toBe('bold')
  expect(keyboardAction(key, bindings, 'library')).toBe('treeToggle')
})
