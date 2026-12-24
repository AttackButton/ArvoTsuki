import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { editorExtensions } from '../src/editor/schema'
import { afterEach, expect, it, vi } from 'vitest'
import { createMarkdownVisual, mapMarkdownOffset, markdownAddress, reloadMarkdownVisual, visualMarkdown } from '../src/editor/markdown-visual'

const editors: Editor[] = []
function visual(source: string) {
  const editor = createMarkdownVisual(document.createElement('div'), source)
  editors.push(editor)
  return editor
}
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

it('atualiza tarefas externas mantendo a seleção inversa e o mesmo editor, sem emitir uma alteração local', () => {
  const editor = visual('# Plano\n\n- [ ] Começar\n- [ ] Revisar texto\n- [ ] Publicar')
  const { view, state } = editor
  const root = view.dom
  let at = -1
  state.doc.descendants((node, pos) => { if (node.text === 'Revisar texto') at = pos })
  expect(at).toBeGreaterThan(0)
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at + 7, at)))
  const onChange = vi.fn()
  const onUpdate = vi.fn()
  editor.on('transaction', onChange)
  editor.on('update', onUpdate)
  const next = '# Plano\n\n- [x] Começar\n- [ ] Nova\n- [X] Revisar texto\n- [ ] Publicar\n\nFim'
  reloadMarkdownVisual(editor, next)
  expect(onChange).not.toHaveBeenCalled()
  expect(onUpdate).toHaveBeenCalledOnce()
  expect(onUpdate.mock.calls[0][0].transaction.docChanged).toBe(false)
  expect(editor.view.dom).toBe(root)
  expect(root.querySelectorAll('input:checked')).toHaveLength(2)
  const { selection, doc } = editor.state
  expect(selection.head).toBeGreaterThan(at)
  expect(selection.head).toBeLessThan(selection.anchor)
  expect(doc.textBetween(selection.from, selection.to)).toBe('Revisar')
  expect(visualMarkdown(editor)).toBe(next)
})

it('reinicia o histórico na revisão externa e usa sua grafia ao editar ou desfazer', () => {
  const editor = visual('Antes')
  editor.commands.insertContentAt(6, '!')
  expect(visualMarkdown(editor)).toBe('Antes!')
  expect(editor.can().undo()).toBe(true)
  const next = '\ufeff---\r\ntags: [a]\r\n---\r\n\r\n__Antes!__\r\n\r\n[[Arquivo]]\r\n'
  reloadMarkdownVisual(editor, next)
  expect(editor.can().undo()).toBe(false)
  expect(editor.can().redo()).toBe(false)
  expect(visualMarkdown(editor)).toBe(next)
  editor.commands.insertContentAt(2, 'A')
  expect(visualMarkdown(editor)).toBe(next.replace('Antes', 'AAntes'))
  editor.commands.undo()
  expect(visualMarkdown(editor)).toBe(next)
  reloadMarkdownVisual(editor, '')
  expect(editor.can().redo()).toBe(false)
  expect(editor.state.selection.head).toBe(1)
})

it('mantém o documento, a seleção e o histórico se falhar a substituição externa', () => {
  const editor = visual('Texto')
  editor.commands.insertContentAt(6, '!')
  const state = editor.state
  const update = editor.view.updateState.bind(editor.view)
  vi.spyOn(editor.view, 'updateState').mockImplementationOnce(next => {
    update(next)
    throw Error('Falha ao atualizar')
  })
  expect(() => reloadMarkdownVisual(editor, 'Novo')).toThrow(/modo fonte/)
  expect(editor.state).toBe(state)
  expect(visualMarkdown(editor)).toBe('Texto!')
  expect(editor.commands.undo()).toBe(true)
  expect(visualMarkdown(editor)).toBe('Texto')
})

it('acompanha a linha selecionada no código-fonte e limita o cursor após uma exclusão', () => {
  const before = 'Antes\nTexto 😀\nDepois'
  const after = 'Começo\nNova\nTexto 😀\nFim'
  const start = before.indexOf('Texto')
  const end = before.indexOf('\nDepois')
  expect(after.slice(mapMarkdownOffset(before, after, start), mapMarkdownOffset(before, after, end))).toBe('Texto 😀')
  expect(mapMarkdownOffset('Igual\nIgual', 'Igual\nNova\nIgual', 8)).toBe(13)
  expect(mapMarkdownOffset('Igual\nIgual', 'Igual\nNova\nIgual', 6)).toBe(11)
  expect(mapMarkdownOffset('Texto', '', 4)).toBe(0)
  expect(mapMarkdownOffset('abc', '😀', 1)).toBe(0)
})

it('preserva o original, metadados, BOM, espaçamento, finais de linha e blocos sem edição', () => {
  const header = '\ufeff---\r\ntags: [a, b]\r\n...\r\n\r\n'
  const rest = '\r\n\r\n\r\nTítulo\r\n======\r\n\r\n*   lista\r\n\r\n<!-- conteúdo futuro -->\r\n\r\n[site][1]\r\n\r\n[1]: ../site'
  const source = header + 'texto' + rest
  const editor = visual(source)
  expect(visualMarkdown(editor)).toBe(source)
  expect(editor.can().undo()).toBe(false)
  editor.chain().setTextSelection({ from: 1, to: 6 }).toggleBold().run()
  expect(visualMarkdown(editor)).toBe(header + '**texto**' + rest)
  expect(editor.commands.undo()).toBe(true)
  expect(visualMarkdown(editor)).toBe(source)
  expect(editor.commands.redo()).toBe(true)
  expect(visualMarkdown(editor)).toBe(header + '**texto**' + rest)
  expect(visual(source).can().undo()).toBe(false)
})

it('edita o entorno de links e imagens relativos sem carregar recursos, inclusive na serialização', () => {
  const source = 'Texto [guia](<../guia local.md#t> "Título") ![mapa](./mapa.png) [site](https://example.org) ![](https://example.org/foto.jpg)'
  const editor = visual(source)
  expect(editor.view.dom.querySelectorAll('.markdown-link')).toHaveLength(2)
  expect(editor.view.dom.querySelectorAll('.markdown-image')).toHaveLength(2)
  expect(editor.view.dom.querySelector('img[src], a, iframe, [src], [href]')).toBeNull()
  editor.chain().setTextSelection({ from: 1, to: 6 }).toggleItalic().run()
  expect(visualMarkdown(editor)).toBe(source.replace('Texto', '*Texto*'))
  expect(editor.getHTML()).not.toMatch(/<img|<a[ >]| src=| href=/)
})

it('segue links da web com Ctrl sem abrir caminhos locais ou enviar âncoras ao navegador', () => {
  const openLink = vi.fn()
  const editor = createMarkdownVisual(document.createElement('div'),
    '[Site](https://example.org) [Arquivo](../guia.md) [Interno](#ação)\n\n## Ação', { openLink })
  editors.push(editor)
  const [site, file, anchor] = editor.view.dom.querySelectorAll<HTMLElement>('.markdown-link')
  const click = (link: HTMLElement, ctrlKey = true, shiftKey = false) =>
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, ctrlKey, shiftKey }))
  click(site, false)
  click(site, true, true)
  click(file)
  expect(openLink).not.toHaveBeenCalled()
  click(site)
  expect(openLink).toHaveBeenCalledWith('https://example.org/')
  const heading = editor.view.dom.querySelector('h2')!
  heading.scrollIntoView = vi.fn()
  click(anchor)
  expect(heading.scrollIntoView).toHaveBeenCalledOnce()
  expect(openLink).toHaveBeenCalledOnce()
})

it('insere links e imagens relativos pelo editor sem metadados da biblioteca', () => {
  const editor = visual('Guia')
  editor.chain().setTextSelection({ from: 1, to: 5 }).setLink({ href: '../docs/a b.md' }).run()
  expect(visualMarkdown(editor)).toBe('[Guia](<../docs/a b.md>)')
  editor.chain().setTextSelection(5).setImage({ src: 'fotos/1.png' }).run()
  expect(visualMarkdown(editor)).toBe('[Guia](<../docs/a b.md>)![](fotos/1.png)')
})

it('mantém o retorno fora do Markdown e acompanha títulos editados, desfeitos ou recarregados', () => {
  const source = 'Notas\n\n[Ver](#revis%C3%A3o)\n\n## Revisão'
  const editor = visual(source)
  const back = () => editor.view.dom.querySelector('h2 button.markdown-return')
  expect(back()).not.toBeNull()
  expect(editor.can().undo()).toBe(false)
  expect(editor.getHTML()).not.toContain('button')
  expect(visualMarkdown(editor)).toBe(source)
  editor.commands.insertContentAt(6, ' novas')
  expect(back()).not.toBeNull()
  expect(visualMarkdown(editor)).toBe(source.replace('Notas', 'Notas novas'))
  editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' final')
  expect(back()).toBeNull()
  editor.commands.undo()
  expect(back()).not.toBeNull()
  reloadMarkdownVisual(editor, source.replace('#revis%C3%A3o', 'outro.md#revisão'))
  expect(back()).toBeNull()
  reloadMarkdownVisual(editor, source)
  expect(back()).not.toBeNull()
  expect(visualMarkdown(editor)).toBe(source)
})

it('preserva blocos movidos por uma nova linha e o cabeçalho TOML', () => {
  const header = '+++\ntitle = "A"\n+++\n\n'
  const tail = '*  Lista\n\n~~~txt\nLiteral\n~~~\n'
  const editor = visual(header + 'Original\n\n' + tail)
  editor.chain().setTextSelection(9).splitBlock().insertContent('Novo').run()
  expect(visualMarkdown(editor)).toBe(header + 'Original\n\nNovo\n\n' + tail)
})

it('usa Markdown comum para títulos, listas, tarefas, tachado e realce', () => {
  const editor = visual('Texto')
  editor.commands.toggleHeading({ level: 2 })
  expect(visualMarkdown(editor)).toBe('## Texto')
  editor.commands.setParagraph()
  editor.commands.toggleBulletList()
  expect(visualMarkdown(editor)).toBe('- Texto')
  editor.commands.toggleBulletList()
  editor.commands.toggleOrderedList()
  expect(visualMarkdown(editor)).toBe('1. Texto')
  editor.commands.toggleOrderedList()
  editor.commands.toggleTaskList()
  expect(visualMarkdown(editor)).toBe('- [ ] Texto')
  editor.commands.toggleTaskList()
  editor.chain().setTextSelection({ from: 1, to: 6 }).toggleStrike().run()
  expect(visualMarkdown(editor)).toBe('~~Texto~~')
  editor.chain().toggleStrike().toggleHighlight().run()
  expect(visualMarkdown(editor)).toMatch(/^<mark[^>]*>Texto<\/mark>$/)
})

it('preserva sintaxe incompatível e bloqueia a perda acidental de trechos opacos', () => {
  const raw = '<script>alert("x")</script>\n\n[ruim](javascript:alert)\n\n```js {foo}\nx\n```'
  const editor = visual('Bom\n\n' + raw)
  expect(editor.view.dom.querySelector('script, a, [src]')).toBeNull()
  editor.commands.insertContentAt(4, '!')
  expect(visualMarkdown(editor)).toBe('Bom!\n\n' + raw)
  editor.commands.clearContent()
  expect(() => visualMarkdown(editor)).toThrow(/modo fonte/)
})

it('recusa endereços perigosos sem impedir referências locais', () => {
  for (const address of ['javascript:alert(0)', 'data:image/svg+xml,x', 'file:///tmp/x', '//site', 'C:\\temp', 'a\nb'])
    expect(markdownAddress(address)).toBe(false)
  for (const address of ['foto.png', '../ABC def/', '#secao', 'https://exemplo.org/imagem.png'])
    expect(markdownAddress(address)).toBe(true)
  expect(markdownAddress('mailto:a@b.com', true)).toBe(false)
  expect(markdownAddress('mailto:a@b.com')).toBe(true)
  const editor = visual('')
  expect(editor.commands.setLink({ href: 'javascript:alert(0)' })).toBe(false)
  editor.commands.setImage({ src: 'file:///tmp/foto.png' })
  expect(editor.view.dom.querySelector('img[src]')).toBeNull()
  expect(() => visualMarkdown(editor)).toThrow(/modo fonte/)
})

it('insere tabela GFM sem atributos da nota e mantém o alinhamento ao editar uma existente', () => {
  const editor = visual('')
  editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true })
  editor.commands.insertContent('Título')
  const generated = visualMarkdown(editor)
  expect(generated).toContain('Título')
  expect(generated).toContain('|')
  expect(generated).not.toContain('<')
  const table = visual('| A | B |\n| :- | -: |\n| 1 | 2 |')
  table.commands.insertContentAt(5, 'A')
  const changed = visualMarkdown(table)
  expect(changed).toMatch(/AA/)
  expect(changed).toMatch(/:-+.*-+:/)
})

it('converte para parágrafo um título sem linha vazia antes do texto', () => {
  const editor = visual('# Título\nTexto')
  editor.commands.setParagraph()
  expect(visualMarkdown(editor)).toBe('Título\n\nTexto')
})

it('evita gravar atributos da nota ao interpretar HTML existente', () => {
  const raw = '<h1 data-heading-id="d28e7857-80d8-425d-9f6a-e89e796e06b6">Cabeçalho</h1>'
  const editor = visual(raw + '\n\nFim')
  expect(editor.state.doc.firstChild?.type.name).toBe('rawMarkdown')
  editor.commands.insertContentAt(editor.state.doc.content.size - 1, '!')
  expect(visualMarkdown(editor)).toBe(raw + '\n\nFim!')
})

it('mantém células e parágrafos vazios sem confundir a estrutura com um documento apagado', () => {
  const editor = visual('')
  editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true })
  expect(visualMarkdown(editor)).toContain('|')
  const blank = visual('linha')
  blank.commands.clearContent()
  expect(visualMarkdown(blank)).toBe('')
  blank.commands.splitBlock()
  expect(visualMarkdown(blank)).toContain('<p></p>')
})

function pasteText(editor: Editor, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { types: ['text/plain'], getData: (type: string) => type === 'text/plain' ? text : '' },
  })
  editor.view.dom.dispatchEvent(event)
}

it.each([
  ['**Ação** `[A] *B*`', '[Ação \\[A\\] \\*B\\*](#ação-a-b)'],
  ['Uso de `{{nome}}`', '[`Uso de {{nome}}`](#uso-de-nome)'],
])('cola o link da seção %s sem mudar a sintaxe do título ao salvar', (title, link) => {
  const editor = visual('Índice\n\n## ' + title)
  editor.commands.setTextSelection({ from: 1, to: 7 })
  pasteText(editor, link)
  expect(editor.view.dom.querySelector('.markdown-return')).not.toBeNull()
  expect(visualMarkdown(editor)).toBe(link + '\n\n## ' + title)
  expect(visual(visualMarkdown(editor)).getJSON()).toEqual(editor.getJSON())
})

it('mantém como texto a colagem em código ou sem correspondência exata com a seção', () => {
  for (const text of ['[Ver](#ação)', '[Ação](#outra)', '[Ação](guia.md#ação)', '[Ação](#ação)\nFim']) {
    const editor = visual('Índice\n\n## Ação')
    pasteText(editor, text)
    expect(editor.view.dom.querySelector('.markdown-link')).toBeNull()
    expect(editor.state.doc.textContent).toBe(text.replace('\n', '') + 'ÍndiceAção')
  }
  const code = visual('`ab`\n\n## Ação')
  code.commands.setTextSelection(2)
  pasteText(code, '[Ação](#ação)')
  expect(visualMarkdown(code)).toBe('`a[Ação](#ação)b`\n\n## Ação')
})

it('cola o texto simples disponível sem interpretar recursos de HTML externo', () => {
  const editor = visual('')
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      types: ['text/plain', 'text/html'],
      getData: (type: string) => type === 'text/plain' ? 'Texto seguro' :
        type === 'text/html' ? '<img src="https://site.exemplo/pixel">' : '',
    },
  })
  editor.view.dom.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  expect(editor.view.dom.querySelector('[src]')).toBeNull()
  expect(visualMarkdown(editor)).toBe('Texto seguro')
})

it('preserva referências wiki e expressões de modelos que o CommonMark trataria como texto', () => {
  const raw = 'Ver [[Guia|manual]] e {{nota.assunto}}'
  const editor = visual(raw + '\n\nFim')
  expect(editor.state.doc.firstChild?.type.name).toBe('rawMarkdown')
  editor.commands.insertContentAt(editor.state.doc.content.size - 1, '.')
  expect(visualMarkdown(editor)).toBe(raw + '\n\nFim.')
})

it('muda um item de uma lista longa e insere um parágrafo sem reformatar os demais itens', () => {
  const lines = Array.from({ length: 70 }, (_, i) => '+  [X] __Item ' + i + ' (tarefa)__ · [guia](<./Guia.md>)')
  const source = '# Plano\r\n\r\n' + lines.join('\r\n\r\n') + '\r\n'
  const editor = visual(source)
  const list = editor.state.doc.child(1)
  const start = editor.state.doc.firstChild!.nodeSize + 1
  const item = editor.state.doc.resolve(start).posAtIndex(35)
  editor.commands.insertContentAt(item + 2, 'Novo ')
  const expected = source.replace('Item 35', 'Novo Item 35')
  expect(visualMarkdown(editor)).toBe(expected)
  editor.commands.setTextSelection(start - 2)
  editor.commands.enter()
  editor.commands.insertContent('Introdução')
  expect(visualMarkdown(editor)).toBe(expected.replace('Plano', 'Plano\r\n\r\nIntrodução'))
  expect(list.childCount).toBe(70)
})

it('preserva itens vizinhos e delimitadores ao escrever, formatar e conferir uma tarefa', () => {
  const head = 'Título\n=======\n\n'
  const first = '*  [X] __Primeiro__ e [site](<../A.md> "Info")\n\n'
  const second = '*  [ ] __Segundo__\n'
  const last = '*  [x] _Último_\n    *   Subitem\n'
  const editor = visual(head + first + second + last)
  editor.commands.insertContentAt(7, ' atualizado')
  const changedHead = head.replace('Título', 'Título atualizado')
  expect(visualMarkdown(editor)).toBe(changedHead + first + second + last)
  const list = editor.state.doc.child(1)
  const start = editor.state.doc.firstChild!.nodeSize + list.firstChild!.nodeSize + 3
  editor.commands.insertContentAt(start + 7, ' item')
  const changed = second.replace('Segundo', 'Segundo item')
  expect(visualMarkdown(editor)).toBe(changedHead + first + changed + last)
  editor.commands.updateAttributes('taskItem', { checked: true })
  expect(visualMarkdown(editor)).toBe(changedHead + first + changed.replace('[ ]', '[x]') + last)
  editor.chain().setTextSelection({ from: start, to: start + 7 }).toggleItalic().run()
  const formatted = visualMarkdown(editor)
  expect(formatted.startsWith(changedHead + first + '*  [x] ')).toBe(true)
  expect(formatted.endsWith(last)).toBe(true)
  expect(visual(formatted).getJSON()).toEqual(editor.getJSON())
})

it('mantém as marcas de uma lista mista e de seus itens após Enter', () => {
  const first = '+ [X] [`código`](../a.md)\n'
  const rest = '+  _Comum_\n+ [ ] **Outra**\n'
  const editor = visual(first + rest)
  expect(editor.state.doc.childCount).toBe(3)
  expect(editor.state.doc.firstChild?.type.name).toBe('taskList')
  editor.commands.setTextSelection(3 + 'código'.length)
  editor.commands.enter()
  editor.commands.insertContent('Nova')
  const result = visualMarkdown(editor)
  expect(result).toBe(first + '+ [ ] Nova\n' + rest)
})

it('preserva o delimitador numérico ao editar o segundo item e inserir outro', () => {
  const source = '7)  __Um__\n8)  Dois\n9)  __Três__\n'
  const editor = visual(source)
  editor.commands.setTextSelection(editor.state.doc.firstChild!.firstChild!.nodeSize + 3)
  editor.commands.insertContent('Texto ')
  expect(visualMarkdown(editor)).toBe(source.replace('Dois', 'Texto Dois'))
  editor.commands.setTextSelection(editor.state.doc.firstChild!.firstChild!.nodeSize + 3 + 'Texto Dois'.length)
  editor.commands.enter()
  editor.commands.insertContent('Novo')
  expect(visualMarkdown(editor)).toBe(source.replace('Dois', 'Texto Dois\n9)  Novo'))
})

it('limita teclado, formatação, seleção e histórico ao editor dentro do cartão', () => {
  const outer = new Editor({
    extensions: editorExtensions(),
    content: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Nota' }] },
      { type: 'documentFile', attrs: { src: '../assets/11111111-1111-1111-1111-111111111111.md', name: 'Guia' } },
    ] },
  })
  editors.push(outer)
  const figure = outer.view.dom.querySelector<HTMLElement>('figure.document-file')!
  expect(figure.contentEditable).toBe('false')
  const note = outer.state.doc
  const selection = outer.state.selection
  const inner = createMarkdownVisual(figure, 'Arquivo')
  editors.push(inner)
  const root = inner.view.dom
  expect(root.hasAttribute('data-markdown-visual')).toBe(true)
  expect(root.getAttribute('contenteditable')).toBe('true')
  const received: string[] = []
  const events = ['beforeinput', 'input', 'keydown', 'keyup', 'compositionstart', 'compositionend', 'copy', 'cut', 'paste', 'drop']
  for (const type of events) figure.addEventListener(type, event => received.push(event.type))
  inner.commands.setTextSelection({ from: 1, to: 8 })
  const key = new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', ctrlKey: true, bubbles: true, cancelable: true })
  root.dispatchEvent(key)
  expect(key.defaultPrevented).toBe(true)
  expect(visualMarkdown(inner)).toBe('**Arquivo**')
  for (const modifiers of [{ ctrlKey: true }, { shiftKey: true }]) {
    // Observe the note's capture handlers without asking jsdom for coordinates.
    root.addEventListener('mousedown', e => e.stopImmediatePropagation(), { capture: true, once: true })
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...modifiers })
    root.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(false)
  }
  expect(outer.state.doc).toBe(note)
  expect(outer.state.selection.eq(selection)).toBe(true)
  for (const type of events) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    event.preventDefault()
    root.dispatchEvent(event)
  }
  expect(received).toEqual([])
  expect(outer.can().undo()).toBe(false)
  expect(inner.commands.undo()).toBe(true)
  expect(visualMarkdown(inner)).toBe('Arquivo')
})

it('escapa texto que passaria a constituir uma lista e mantém a tarefa vazia após Enter', () => {
  const paragraph = visual('Texto')
  paragraph.commands.insertContentAt(1, '1. ')
  expect(visualMarkdown(paragraph)).toBe('1\\. Texto')
  const item = visual('- [x] Feito')
  item.commands.setTextSelection(8)
  item.commands.enter()
  expect(item.state.doc.firstChild?.childCount).toBe(2)
  expect(visual(visualMarkdown(item)).getJSON()).toEqual(item.getJSON())
})

it('permite digitar colchetes literais sem criar um link de nota interna', () => {
  const editor = visual('')
  editor.commands.insertContent('[[guia]]')
  const text = visualMarkdown(editor)
  expect(text).not.toContain('arvotsuki:')
  expect(visual(text).getJSON()).toEqual(editor.getJSON())
})

it('formata a linha principal de um item sem mexer nos seus subitens', () => {
  const tail = '\n    + [X] __Interna__\n    + [ ] _Intacta_\n*  [ ] Vizinha'
  const editor = visual('*  [ ] Tarefa' + tail)
  editor.chain().setTextSelection({ from: 3, to: 9 }).toggleBold().run()
  expect(visualMarkdown(editor)).toBe('*  [ ] **Tarefa**' + tail)
})

function reorder(editor: Editor, start: number, order: number[]) {
  const { doc, tr } = editor.state
  const parent = doc.resolve(start).parent
  const siblings = order.map(index => parent.child(index))
  editor.view.dispatch(tr.replaceWith(start, start + parent.content.size, siblings))
}

function roundTrip(editor: Editor, expected: string) {
  const result = visualMarkdown(editor)
  expect(result).toBe(expected)
  const reopened = visual(result)
  expect(reopened.getJSON()).toEqual(editor.getJSON())
  expect(visualMarkdown(reopened)).toBe(result)
}

it('troca blocos preservando separadores, sintaxe e histórico', () => {
  const header = '\ufeff---\r\ntitle: Exemplo\r\n---\r\n\r\n'
  const title = 'Título\r\n======='
  const paragraph = '__Texto__ [guia](<./caminho A.md>)'
  const code = '~~~js\r\n1 + 2\r\n~~~\r\n'
  const blank = '\r\n \r\n\r\n'
  const source = header + title + '\r\n' + paragraph + blank + code
  const editor = visual(source)
  reorder(editor, 0, [1, 0, 2])
  const expected = header + paragraph + '\r\n\r\n' + title + blank + code
  roundTrip(editor, expected)
  editor.commands.undo()
  expect(visualMarkdown(editor)).toBe(source)
  editor.commands.redo()
  expect(visualMarkdown(editor)).toBe(expected)
})

it('mantém a quebra simples entre títulos trocados e o espaço entre blocos', () => {
  const editor = visual('## Um\n# Dois\n\n\nProsa')
  reorder(editor, 0, [1, 0, 2])
  roundTrip(editor, '# Dois\n## Um\n\n\nProsa')
})

it.each([
  ['3)', '4)', '5)'],
  ['1.', '1.', '1.'],
  ['07.', '08.', '09.'],
])('preserva os números por posição numa lista iniciada por %s', (first, second, third) => {
  const source = first + ' __A__\n\n' + second + ' [B](<./b.md>)\n' + third + ' _C_\n'
  const editor = visual(source)
  reorder(editor, 1, [1, 2, 0])
  roundTrip(editor, first + ' [B](<./b.md>)\n\n' + second + ' _C_\n' + third + ' __A__\n')
  editor.commands.undo()
  expect(visualMarkdown(editor)).toBe(source)
})

it('move o item de tarefa com seus subitens e mantém as linhas vazias em suas posições', () => {
  const one = '+  [X] __Uma__\r\n    *  _A_\r\n    *  B'
  const two = '+  [ ] [Duas](../b)'
  const three = '+  [x] Três'
  const editor = visual(one + '\r\n' + two + '\r\n\r\n' + three)
  reorder(editor, 1, [2, 0, 1])
  roundTrip(editor, three + '\r\n' + one + '\r\n\r\n' + two)
})

it('distingue nós visualmente idênticos por sua sintaxe de origem ao mover', () => {
  const editor = visual('__Um__\n\n**Um**\n\n- _Dois_\n- *Dois*')
  reorder(editor, 0, [1, 0, 2])
  reorder(editor, editor.state.doc.resolve(0).posAtIndex(2) + 1, [1, 0])
  roundTrip(editor, '**Um**\n\n__Um__\n\n- *Dois*\n- _Dois_')
})

it('troca os itens de uma sublista numerada sem reformatar a tarefa externa', () => {
  const head = '*  [X] __Tarefa__\n\n'
  const first = '    3) _Um_'
  const second = '    4) __Dois__'
  const editor = visual(head + first + '\n' + second)
  let start = 0
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'orderedList') start = pos + 1
  })
  expect(start).toBeGreaterThan(0)
  reorder(editor, start, [1, 0])
  roundTrip(editor, head + '    3) __Dois__\n    4) _Um_')
})

it('lê quebras simples no mesmo parágrafo e distingue as quebras explícitas', () => {
  const source = 'Um\nDois\n__Três__\n\nQuatro  \nCinco'
  const editor = visual(source)
  const { doc } = editor.state
  expect(doc.childCount).toBe(2)
  expect(doc.child(0).firstChild?.text).toBe('Um\nDois\n')
  expect(doc.child(0).textContent).toBe('Um\nDois\nTrês')
  expect(doc.child(1).child(1).type.name).toBe('hardBreak')
  const tr = editor.state.tr.insertText('Dois\nUm\n', 1, 9)
  editor.view.dispatch(tr)
  roundTrip(editor, source.replace('Um\nDois', 'Dois\nUm'))
})

it('mantém o subitem na posição correta ao passar de 9 para 10', () => {
  const editor = visual('9. Um\n   * _Subitem_\n10. Dois')
  reorder(editor, 1, [1, 0])
  roundTrip(editor, '9. Dois\n10. Um\n    * _Subitem_')
})

it('move dois parágrafos de uma citação sem reescrever suas marcas', () => {
  const editor = visual('> __Um__\n>\n> _Dois_')
  reorder(editor, 1, [1, 0])
  roundTrip(editor, '> _Dois_\n>\n> __Um__')
})
