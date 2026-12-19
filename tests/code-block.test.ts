import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import { codeTokens } from '../src/editor/code-syntax'

let editor: Editor
function open(markdown: string) {
  editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(markdown) })
  return editor.view.dom
}
afterEach(() => editor?.destroy())

it('o realce acompanha edições sem introduzir HTML, controles ou cores no Markdown', async () => {
  const source = '```js\nconst texto = "🌳 <img src=x>"\n```\n'
  const dom = open(source)
  const keyword = () => dom.querySelector('code .hljs-keyword')?.textContent
  await vi.waitFor(() => expect(keyword()).toBe('const'))
  expect(dom.querySelector('img')).toBeNull()
  expect(dom.querySelector('select')?.value).toBe('js')
  expect(editor.getHTML()).not.toMatch(/hljs-|<select|<button|<img/)
  expect(serializeMarkdown(editor.state.doc)).toBe(source)
  editor.view.dispatch(editor.state.tr.insertText('let', 1, 6))
  await vi.waitFor(() => expect(keyword()).toBe('let'))
  expect(serializeMarkdown(editor.state.doc)).toBe(source.replace('const', 'let'))
  editor.commands.undo()
  expect(serializeMarkdown(editor.state.doc)).toBe(source)
})

it('conserva linguagens desconhecidas até a escolha explícita de texto simples', () => {
  const source = '```meu-dialeto\n  # texto\n```\n'
  const dom = open(source)
  const language = dom.querySelector('select')!
  expect(language.value).toBe('meu-dialeto')
  expect(serializeMarkdown(editor.state.doc)).toBe(source)
  language.value = ''
  language.dispatchEvent(new Event('change'))
  expect(serializeMarkdown(editor.state.doc)).toBe(source.replace('meu-dialeto', ''))
  editor.commands.undo()
  expect(serializeMarkdown(editor.state.doc)).toBe(source)
})

it('um bloco extenso preserva o texto integral sem criar realces no editor', () => {
  const text = 'const x = 42;\n'.repeat(2600)
  const source = '```javascript\n' + text + '```\n'
  const dom = open(source)
  expect(dom.querySelector('code')?.textContent).toBe(text.slice(0, -1))
  expect(serializeMarkdown(editor.state.doc)).toBe(source)
  expect(codeTokens('javascript', 'var n = 1;\n'.repeat(1200))).toEqual([])
})
