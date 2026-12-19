import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { finishBracketLink, insertLabeledLinks, typingLinkQuery } from '../src/editor/link-entry'
import { noteLink } from '../src/shared/note-link'

let editor: Editor
afterEach(() => editor?.destroy())
function atEnd(html: string) {
  editor = new Editor({ extensions: editorExtensions(), content: html })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return editor.state
}
const any = () => true
const href = noteLink('d59f1200-a492-4fa4-b179-f00ee18c351a')
describe('consultas de links durante a escrita', () => {
  it('localiza os colchetes e reconhece uma expressão com espaços e acentos', () => {
    expect(typingLinkQuery(atEnd('<p>Veja [[Órgão especial</p>'), true, true, any))
      .toEqual({ from: 6, to: 22, term: 'Órgão especial', explicit: true })
  })
  it('encontra o sufixo mais longo do título e conserva as palavras que o antecedem', () => {
    expect(typingLinkQuery(atEnd('<p>Leia sobre Órgão especial</p>'), true, true, term => ['Órgão especial', 'especial'].includes(term))?.term)
      .toBe('Órgão especial')
  })
  it.each(['<code>[[programa</code>', '<a href="https://example.org">edital</a>',
    'https://example.org/edital', 'nome@dominio', 'al'])('preserva texto literal em %s', html => {
    expect(typingLinkQuery(atEnd('<p>' + html + '</p>'), true, true, any)).toBeUndefined()
  })
  it('respeita a desativação separada do gatilho explícito', () => {
    expect(typingLinkQuery(atEnd('<p>[[Destino</p>'), false, true, any)).toBeUndefined()
    expect(typingLinkQuery(atEnd('<p>[[Destino]]</p>'), false, true, any)).toBeUndefined()
  })
  it.each(['#estudos', 'Veja (#estudos/direito', 'Veja #"Direito Civil', 'Veja #“Direito Civil'])(
    'deixa %s para o seletor de tags fora de colchetes', text => {
      expect(typingLinkQuery(atEnd('<p>' + text + '</p>'), true, true, any)).toBeUndefined()
      expect(typingLinkQuery(atEnd('<p>[[' + text + '</p>'), true, true, any))
        .toMatchObject({ explicit: true, term: text })
    })
  it('só completa a consulta no segundo colchete e ignora código e URLs', () => {
    expect(typingLinkQuery(atEnd('<p>Veja [[Data]</p>'), true, true, any))
      .toEqual({ from: 6, to: 13, term: 'Data', explicit: true })
    expect(typingLinkQuery(atEnd('<p>Veja [[Data]]</p>'), true, true, any))
      .toEqual({ from: 6, to: 14, term: 'Data', explicit: true, closed: true })
    expect(typingLinkQuery(atEnd('<p>https://site.org/[[Data]]</p>'), true, true, any)).toBeUndefined()
    expect(typingLinkQuery(atEnd('<p><code>[[Data]]</code></p>'), true, true, any)).toBeUndefined()
  })
  it('preserva a formatação interna, termina fora do link e desfaz até os colchetes', async () => {
    const query = typingLinkQuery(atEnd('<p>Veja [[ Nova <strong>nota</strong> ]]</p>'), true, false, any)!
    expect(await finishBracketLink(editor, query, async () => href)).toBe(true)
    expect(editor.state.doc.textContent).toBe('Veja Nova nota')
    expect(editor.view.dom.querySelector('strong')?.textContent).toBe('nota')
    expect(editor.view.dom.querySelector('a')?.getAttribute('href')).toBe(href)
    editor.commands.insertContent(' depois')
    expect(editor.state.doc.textContent).toBe('Veja Nova nota depois')
    expect(editor.state.doc.firstChild!.lastChild!.marks).toHaveLength(0)
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('Veja Nova nota')
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('Veja [[ Nova nota ]]')
  })
  it('mapeia o trecho após digitação rápida e não traz o cursor de volta', async () => {
    const query = typingLinkQuery(atEnd('<p>[[Nota]]</p>'), true, false, any)!
    const resolving = finishBracketLink(editor, query, async () => href)
    editor.commands.insertContent(' depois')
    expect(await resolving).toBe(true)
    expect(editor.state.doc.textContent).toBe('Nota depois')
    expect(editor.view.dom.querySelector('a')?.textContent).toBe('Nota')
    editor.commands.insertContent('!')
    expect(editor.state.doc.textContent).toBe('Nota depois!')
    editor.commands.undo()
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('[[Nota]] depois')
  })
  it('não altera uma consulta editada enquanto o destino era reservado', async () => {
    const query = typingLinkQuery(atEnd('<p>[[Nota]]</p>'), true, false, any)!
    const resolving = finishBracketLink(editor, query, async () => href)
    editor.commands.insertContentAt(7, ' 2')
    expect(await resolving).toBe(false)
    expect(editor.state.doc.textContent).toBe('[[Nota 2]]')
    expect(editor.view.dom.querySelector('a')).toBeNull()
  })
  it('insere um lote em um passo, mantém os separadores sem links e termina fora da marca', () => {
    atEnd('<p>Texto [[abc</p>')
    const links = [{ href: 'https://exemplo.org/a', label: 'Primeira' }, { href: 'https://exemplo.org/b', label: 'Segunda' }]
    expect(insertLabeledLinks(editor, { from: 7, to: 12 }, links)).toBe(true)
    expect(editor.view.dom.querySelectorAll('a')).toHaveLength(2)
    expect(editor.state.doc.textContent).toBe('Texto Primeira, Segunda')
    editor.commands.insertContent(' fim')
    expect(editor.view.dom.querySelectorAll('a')[1].textContent).toBe('Segunda')
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('Texto Primeira, Segunda')
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('Texto [[abc')
  })
  it('conserva a imagem selecionada ao vincular um destino ou vários', () => {
    const src = 'https://exemplo.org/foto.png'
    editor = new Editor({ extensions: editorExtensions(), content: {
      type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { src, alt: 'Foto' } }] }],
    } })
    editor.commands.setNodeSelection(1)
    const links = [{ href: 'https://exemplo.org/a', label: 'Primeira' }, { href: 'https://exemplo.org/b', label: 'Segunda' }]
    expect(insertLabeledLinks(editor, { from: 1, to: 2 }, links)).toBe(true)
    expect(editor.state.doc.nodeAt(1)?.attrs.src).toBe(src)
    expect(editor.state.doc.nodeAt(1)?.marks[0].attrs.href).toBe(links[0].href)
    expect(editor.state.doc.textContent).toBe(', Segunda')
  })

})
