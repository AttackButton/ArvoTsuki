import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { finishTypedTag, typingTagQuery } from '../src/editor/tag-entry'

let editor: Editor
afterEach(() => editor?.destroy())

function atEnd(html: string) {
  editor = new Editor({ extensions: editorExtensions(), content: html })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return editor.state
}

const tag = { id: 'f2178b0b-81af-41d6-bd6c-ca04e86e712b', path: 'Estudos/Direito Civil' }
const resolved = async () => tag

describe('sugestões de tags durante a escrita', () => {
  it.each(['', 'Veja (', 'Leia [', '📚 “', 'Antes {', 'Lembrete '])(
    'delimita a tag pelo cursor após o prefixo %j', prefix => {
      const text = '#Saúde/Física_2-α'
      const state = atEnd('<p>' + prefix + text + '</p>')
      expect(typingTagQuery(state)).toEqual({
        from: 1 + prefix.length, to: state.selection.from, text, path: text.slice(1),
        quoted: false, closed: false, complete: true,
      })
    })

  it.each(['#"Direito Civil', '#“Direito Civil', '#"Área/Lei de ação'])(
    'mantém a consulta aberta ao digitar espaços em %s', text => {
      const state = atEnd('<p>Veja ' + text + '</p>')
      expect(typingTagQuery(state)).toMatchObject({
        from: 6, text, path: text.slice(2), quoted: true, closed: false, complete: false,
      })
    })

  it.each(['#"Estudos/Direito Civil"', '#“Estudos/Direito Civil”'])(
    'reconhece o fechamento de aspas em %s sem incluir as aspas no caminho', text => {
      const state = atEnd('<p>Veja ' + text + '</p>')
      expect(typingTagQuery(state)).toEqual({
        from: 6, to: 6 + text.length, text, path: tag.path, quoted: true, closed: true, complete: true,
      })
    })

  it.each(['#', '#123', '#""', '#" "', '#A/', '#A//B', '#/A', '#A/B/C/D/E/F/G', '#' + 'a'.repeat(201)])(
    'não confirma automaticamente o prefixo ou caminho incompleto %s', text => {
      expect(typingTagQuery(atEnd('<p>' + text + '</p>'))).toMatchObject({ text, complete: false })
    })

  it.each([
    '<p>##Título</p>', '<p>C#Linguagem</p>', '<p>\\#Literal</p>', '<p>[[Nota #Capítulo</p>',
    '<p>https://example.org/guia#Sumário</p>', '<p>[Título](#Ancora</p>',
    '<p><a href="https://example.org">#Site</a></p>', '<p><a href="https://example.org">#ta</a>g</p>',
    '<p><code>#Código</code></p>', '<p><code>#ta</code>g</p>', '<pre><code>#Exemplo</code></pre>',
  ])('ignora marcação, fragmentos de endereços e código em %s', html => {
    expect(typingTagQuery(atEnd(html))).toBeUndefined()
  })

  it('deixa o espaço do título Markdown intacto e só consulta a palavra junto ao cursor', () => {
    const state = atEnd('<p># Título #Tag</p>')
    expect(typingTagQuery(state)).toMatchObject({ from: 10, text: '#Tag', complete: true })
    editor.commands.setTextSelection(3)
    expect(typingTagQuery(editor.state)).toBeUndefined()
    expect(typingTagQuery(editor.state, true)).toMatchObject({ text: '#', complete: false })
    editor.commands.setTextSelection({ from: 10, to: 14 })
    expect(typingTagQuery(editor.state)).toBeUndefined()
  })

  it('não atravessa uma quebra de linha nem inclui o espaço final enviado pelo teclado virtual', () => {
    atEnd('<p>Antes<br>#Estudos</p>')
    expect(typingTagQuery(editor.state, true)).toBeUndefined()
    editor.commands.insertContent(' ')
    expect(typingTagQuery(editor.state)).toBeUndefined()
    expect(typingTagQuery(editor.state, true)).toMatchObject({ from: 7, to: 15, text: '#Estudos', complete: true })
  })
})

describe('confirmação de uma tag durante a escrita', () => {
  it('troca o prefixo pela sugestão escolhida, conserva negrito e deixa o cursor após um único espaço', async () => {
    const query = typingTagQuery(atEnd('<p>Veja <strong>#Est</strong></p>'))!
    await finishTypedTag(editor, query, false, resolved)
    const line = editor.state.doc.firstChild!
    expect(line.child(0).text).toBe('Veja ')
    expect(line.child(1).toJSON()).toMatchObject({ type: 'inlineTag', attrs: tag, marks: [{ type: 'bold' }] })
    expect(line.child(2).text).toBe(' ')
    expect(editor.state.selection.from).toBe(line.nodeSize - 1)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.textContent).toBe('Veja #Est ')
    expect(editor.commands.redo()).toBe(true)
    expect(editor.state.doc.firstChild?.eq(line)).toBe(true)
  })

  it('mantém o texto digitado durante a resolução e a seleção deslocada por uma edição anterior', async () => {
    const query = typingTagQuery(atEnd('<p>Veja #"Estudos/Direito Civil"</p>'))!
    const pending = finishTypedTag(editor, query, false, resolved)
    editor.commands.insertContent('depois')
    editor.view.dispatch(editor.state.tr.insertText('Nota. ', 1))
    const before = editor.state.selection.from
    await pending
    const line = editor.state.doc.firstChild!
    expect(line.child(0).text).toBe('Nota. Veja ')
    expect(line.child(1).attrs).toEqual(tag)
    expect(line.child(2).text).toBe(' depois')
    expect(editor.state.selection.from).toBe(before - query.text.length + 1)
    editor.commands.insertContent('!')
    expect(editor.state.doc.lastChild!.lastChild!.text).toBe(' depois!')
    editor.commands.undo()
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('Nota. Veja #"Estudos/Direito Civil" depois')
  })

  it('usa o espaço já enviado pelo teclado e apaga apenas a consulta e o separador no modo de cabeçalho', async () => {
    atEnd('<p>Veja #estudos</p>')
    editor.commands.insertContent(' ')
    const query = typingTagQuery(editor.state, true)!
    const pending = finishTypedTag(editor, query, true, resolved, true)
    editor.commands.insertContent('depois')
    await pending
    expect(editor.state.doc.textContent).toBe('Veja depois')
    expect(editor.state.selection.from).toBe(editor.state.doc.content.size - 1)
    expect(editor.view.dom.querySelector('.inline-tag')).toBeNull()
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('Veja #estudos depois')
  })

  it('não sobrescreve uma consulta editada enquanto o catálogo responde', async () => {
    const query = typingTagQuery(atEnd('<p>Veja #Estudos</p>'))!
    const pending = finishTypedTag(editor, query, false, resolved)
    editor.commands.insertContentAt(query.from + 1, 'Meus')
    await pending
    expect(editor.state.doc.textContent).toBe('Veja #MeusEstudos ')
    expect(editor.view.dom.querySelector('.inline-tag')).toBeNull()
  })

  it('não restaura o gatilho desfeito enquanto o catálogo responde', async () => {
    atEnd('<p>Antes</p>')
    editor.commands.insertContent(' #Estudos')
    const pending = finishTypedTag(editor, typingTagQuery(editor.state)!, false, resolved)
    expect(editor.commands.undo()).toBe(true)
    await pending
    expect(editor.state.doc.textContent).toBe('Antes')
    expect(editor.view.dom.querySelector('.inline-tag')).toBeNull()
  })

  it('cancela a conversão se a pessoa desfizer apenas o espaço de confirmação', async () => {
    const query = typingTagQuery(atEnd('<p>Antes #Estudos</p>'))!
    const pending = finishTypedTag(editor, query, false, resolved)
    expect(editor.commands.undo()).toBe(true)
    await pending
    expect(editor.state.doc.textContent).toBe('Antes #Estudos')
    expect(editor.view.dom.querySelector('.inline-tag')).toBeNull()
  })

  it('desfaz a digitação após a confirmação no cabeçalho separadamente do atalho', async () => {
    const query = typingTagQuery(atEnd('<p>Antes #Estudos</p>'))!
    await finishTypedTag(editor, query, true, resolved)
    editor.commands.insertContent('depois')
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('Antes ')
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe('Antes #Estudos ')
  })

  it('ignora uma consulta desatualizada antes de pedir a criação e preserva a digitação em caso de erro', async () => {
    const query = typingTagQuery(atEnd('<p>#Estudos</p>'))!
    editor.view.dispatch(editor.state.tr.insertText('X', 1))
    const resolve = vi.fn(resolved)
    await finishTypedTag(editor, query, false, resolve)
    expect(resolve).not.toHaveBeenCalled()
    editor.view.dispatch(editor.state.tr.delete(1, 2))
    await expect(finishTypedTag(editor, query, false, async () => { throw Error('Erro ao salvar') }))
      .rejects.toThrow('Erro ao salvar')
    expect(editor.state.doc.textContent).toBe('#Estudos ')
  })
})
