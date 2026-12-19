import { Editor } from '@tiptap/core'
import { Slice } from '@tiptap/pm/model'
import { expect, it } from 'vitest'
import { serializeMarkdown } from '../src/editor/codec'
import { ReadingColors } from '../src/editor/reading-colors'
import { editorExtensions } from '../src/editor/schema'

it('mantém as cores de leitura fora do Markdown e do HTML copiado', () => {
  const editor = new Editor({
    extensions: [...editorExtensions(), ReadingColors],
    content: '<p><span style="color:#123456">Azul</span></p>' +
      '<table><tr><th style="background-color:#ffeeaa"><p>Claro</p></th></tr>' +
      '<tr><td style="background-color:#ddeeaa"><p>Outra</p></td></tr></table>',
  })
  try {
    const { doc } = editor.state
    const { view } = editor
    expect(view.dom.querySelector('[data-night-ink]')?.textContent).toBe('Azul')
    expect(view.dom.querySelectorAll('[data-night-fill]')).toHaveLength(2)
    const { dom } = view.serializeForClipboard(new Slice(doc.content, 0, 0))
    expect(dom.innerHTML).not.toContain('data-night-')
    expect(dom.querySelector('span')?.style.color).toBe('rgb(18, 52, 86)')
    expect(dom.querySelector('td')?.style.backgroundColor).toBe('rgb(221, 238, 170)')
    expect(serializeMarkdown(doc)).not.toContain('data-night-')
  } finally {
    editor.destroy()
  }
})
