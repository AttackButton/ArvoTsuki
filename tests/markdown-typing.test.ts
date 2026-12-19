import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/schema'
import { PlainWebLinks } from '../src/editor/plain-web-links'
import { serializeMarkdown, parseMarkdown } from '../src/editor/codec'
import { changeIndent, ListEditing } from '../src/editor/lists'
import { lineDepth } from '../src/editor/list-depth'
import { encodeListFormat, LEGAL_LIST_FORMAT } from '../src/shared/list-format'
import { defaultMarkdownTrimSpaces, defaultMarkdownTyping, type MarkdownShortcut } from '../src/shared/markdown-typing'

let editor: Editor
let flags = { ...defaultMarkdownTyping, trimSpaces: { ...defaultMarkdownTrimSpaces } }
function start(autoRenumberFollowing?: () => boolean, listMarkersByLevel?: () => boolean) {
  flags = { ...defaultMarkdownTyping, trimSpaces: { ...defaultMarkdownTrimSpaces } }
  editor = new Editor({ extensions: [...editorExtensions(() => flags), ListEditing.configure({ autoRenumberFollowing, listMarkersByLevel })] })
}
afterEach(() => editor?.destroy())
function type(text: string) {
  for (const char of text) {
    const view = editor.view
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(char, from, to)
    const handled = view.someProp('handleTextInput', (f) => f(view, from, to, char, insert))
    if (!handled) view.dispatch(insert())
  }
}

function placeCaret(text: string, offset = 0) {
  let position: number | undefined
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) position = pos + 1 + offset
  })
  if (position === undefined) throw new Error('Linha ausente: ' + text)
  editor.commands.setTextSelection(position)
}

const labels = () => [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')].map(item => item.dataset.listMarker)

const cases: [MarkdownShortcut, string, string][] = [
  ['heading', '### ', 'h3'],
  ['bold', '**forte**', 'strong'],
  ['italic', '*ênfase*', 'em'],
  ['underline', '++sublinhado++', 'u'],
  ['strike', '~~corte~~', 's'],
  ['highlight', '==grifo==', 'mark'],
  ['code', '`codigo`', 'code'],
  ['bulletList', '- ', 'ul > li'],
  ['dotBullet', '. ', 'ul > li'],
  ['orderedList', '9. ', 'ol[start="9"] > li'],
  ['romanOrderedList', 'IX. ', 'ol[start="9"] > li[data-marker-style="upper-roman"]'],
  ['alphaOrderedList', 'B. ', 'ol[start="2"] > li[data-marker-style="upper-alpha"]'],
  ['taskItem', '[x] ', 'li[data-checked="true"]'],
  ['blockquote', '> ', 'blockquote'],
  ['codeBlock', '```ts ', 'pre code'],
  ['codeBlock', '~~~c++ ', 'pre code'],
  ['horizontalRule', '---', 'hr'],
  ['link', '[nome](https://example.org)', 'a[href="https://example.org"]'],
  ['image', '![foto](../assets/11111111-1111-1111-1111-111111111111.png)', 'img[alt="foto"]'],
]

describe('Markdown durante a digitação', () => {
  it('C. continua um B. herdado do primeiro nível quando a formatação por recuo está desligada', () => {
    start(undefined, () => false)
    const format = encodeListFormat({ ...LEGAL_LIST_FORMAT, numbers: ['upper-alpha', 'lower-roman', 'decimal'] })
    editor.commands.setContent(parseMarkdown('<ol data-list-format="' + format + '"><li><p>Pai</p><ol start="2">' +
      '<li><p>Antes</p></li><li><p>Alvo</p></li><li><p>Depois</p></li></ol></li></ol>'))
    placeCaret('Alvo')
    type('C. ')
    const labels = [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')].map(row => row.dataset.listMarker)
    expect(labels).toEqual(['A.', 'B.', 'C.', 'D.'])
    expect(serializeMarkdown(editor.state.doc)).toContain('data-marker-style="upper-alpha"')
  })

  it.each([true, false])('1. antes do texto mantém a caixa (%s), continua a lista e atualiza o ordinal do sucessor', checked => {
    start()
    editor.commands.setContent(parseMarkdown('7. Abrir\n8. Separar\n\n- [' + (checked ? 'x' : ' ') + '] **Revisar**\n\n9. Enviar'))
    const before = editor.state.doc
    editor.commands.setTextSelection(before.firstChild!.nodeSize + 3)
    const literal = editor.state.tr.insertText('1. ').doc
    type('1. ')
    expect(labels()).toEqual(['7.', '8.', '9.', '10.'])
    const item = editor.state.selection.$from.node(-1)
    expect(item.attrs.taskChecked).toBe(checked)
    expect(item.content.eq(before.child(1).firstChild!.content)).toBe(true)
    expect(editor.state.doc.lastChild!.lastChild!.eq(before.lastChild!.firstChild!)).toBe(true)
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    const converted = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(converted))).eq(converted)).toBe(true)
    editor.commands.undo()
    expect(editor.state.doc.eq(literal)).toBe(true)
    editor.commands.redo()
    expect(editor.state.doc.eq(converted)).toBe(true)
  })

  it.each([
    ['- ', 'bulletList', null, null],
    ['13. ', 'orderedList', 13, null],
    ['IX. ', 'orderedList', 9, 'upper-roman'],
    ['a) ', 'orderedList', 1, 'alpha-paren'],
  ] as const)('converte uma tarefa vazia em célula ao digitar %s', (prefix, kind, value, style) => {
    start()
    editor.commands.setContent('<table><tr><td><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p></p></li></ul></td><td><p>Vizinha</p></td></tr></table>')
    editor.commands.setTextSelection(6)
    type(prefix)
    const row = editor.state.doc.firstChild!.firstChild!
    const list = row.firstChild!.firstChild!
    expect(list.type.name).toBe(kind)
    if (value !== null) expect(list.attrs.start).toBe(value)
    expect(list.firstChild!.attrs).toMatchObject({ taskChecked: kind === 'bulletList' ? null : true, markerStyle: style })
    expect(row.lastChild!.textContent).toBe('Vizinha')
  })

  it('honra início explícito e preferências ao aplicar marcador diretamente na tarefa', () => {
    start()
    editor.commands.setContent(parseMarkdown('7. Sete\n\n- [x] Alvo\n- [ ] Vizinha'))
    const before = editor.state.doc
    editor.commands.setTextSelection(before.firstChild!.nodeSize + 3)
    flags.orderedList = false
    type('13. ')
    expect(editor.state.doc.child(1).firstChild!.textContent).toBe('13. Alvo')
    editor.commands.setContent(before.toJSON())
    editor.commands.setTextSelection(before.firstChild!.nodeSize + 3)
    flags.orderedList = true
    type('13. ')
    expect(editor.state.doc.child(0).eq(before.firstChild!)).toBe(true)
    expect(editor.state.doc.child(1).attrs.start).toBe(13)
    expect(editor.state.doc.child(1).firstChild!.attrs.taskChecked).toBe(true)
    expect(labels()).toEqual(['7.', '13.'])
    expect(editor.state.doc.lastChild!.lastChild!.eq(before.lastChild!.lastChild!)).toBe(true)
  })

  it.each([true, false])('digitar f) respeita a atualização automática (%s) e mantém o histórico', enabled => {
    start(() => enabled)
    const items = ['Abrir', 'Separar', 'Revisar', 'Enviar'].map(name => '<li data-marker-style="alpha-paren"><p>' + name + '</p></li>')
    editor.commands.setContent('<ol>' + items.join('') + '</ol>')
    placeCaret('Revisar')
    const literal = editor.state.tr.insertText('f) ').doc
    type('f) ')
    expect(labels()).toEqual(['a)', 'b)', 'f)', enabled ? 'g)' : 'd)'])
    expect(editor.state.selection.$from.parent.textContent).toBe('Revisar')
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    const converted = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(converted))).eq(converted)).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(literal)).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    expect(editor.state.doc.eq(converted)).toBe(true)
  })

  it.each([true, false])('inserir III. numa linha em branco continua os romanos conforme a preferência (%s)', enabled => {
    start(() => enabled)
    editor.commands.setContent(parseMarkdown('<p></p>\n\n<ol start="7">' +
      '<li data-marker-style="upper-roman"><p>Romano</p></li><li><p>Decimal</p></li>' +
      '<li data-marker-style="upper-roman"><p>Fora</p></li></ol>'))
    placeCaret('')
    type('III. ')
    expect(labels()).toEqual(['III.', enabled ? 'IV.' : 'VII.', '8.', 'IX.'])
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it('em linha sem marcador de segundo nível o número digitado é decimal, inclusive na continuação', () => {
    start()
    editor.commands.setContent(parseMarkdown('<p data-indent="2"></p>\n\n<ol start="7">' +
      '<li data-item-indent="1" data-marker-style="decimal"><p>Decimal</p></li>' +
      '<li data-item-indent="1"><p>Alfabético</p></li></ol>'))
    placeCaret('')
    type('5. ')
    expect(labels()).toEqual(['5.', '6.', 'h.'])
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it.each([
    ['2. ', 'orderedList', '2.'],
    ['i. ', 'romanOrderedList', 'i.'],
    ['a. ', 'alphaOrderedList', 'a.'],
    ['f) ', 'alphaOrderedList', 'f)'],
  ] as const)('troca o bullet de uma sublista com %j apenas no começo da linha e com a regra ativa', (prefix, key, first) => {
    start()
    const source = '<ol><li><p>Pai</p><ul><li><p>Alvo</p></li><li><p>Seguinte</p></li></ul></li><li><p>Tio</p></li></ol>'
    for (const [offset, enabled] of [[2, true], [0, false], [0, true]] as const) {
      editor.commands.setContent(source)
      placeCaret('Alvo', offset)
      flags[key] = enabled
      const literal = editor.state.tr.insertText(prefix).doc
      type(prefix)
      if (offset || !enabled) expect(editor.state.doc.eq(literal)).toBe(true)
      else expect(labels()).toEqual(['1.', first, '◦', '2.'])
    }
  })

  it('distingue C. alfabético de C. romano em uma linha já numerada', () => {
    start()
    editor.commands.setContent('<ol start="2"><li data-marker-style="upper-alpha"><p>Beta</p></li><li><p>Alvo</p></li></ol>')
    placeCaret('Alvo')
    type('C. ')
    expect(labels()).toEqual(['B.', 'C.'])
    placeCaret('Beta')
    type('C. ')
    expect(labels()).toEqual(['C.', 'C.'])
    expect(editor.view.dom.querySelectorAll('li[data-marker-style="upper-roman"]')).toHaveLength(1)
    expect(editor.view.dom.querySelectorAll('li[data-marker-style="upper-alpha"]')).toHaveLength(1)
  })

  it.each(['c', 'd', 'i', 'l', 'm', 'v', 'x', 'D'])(
    'redigitar %s. considera o marcador acima no mesmo recuo visual mesmo em sublistas', letter => {
      start()
      const value = letter.toUpperCase().charCodeAt(0) - 64
      const style = letter === 'D' ? 'upper-alpha' : 'lower-alpha'
      const attrs = 'data-marker-style="' + style + '"'
      editor.commands.setContent(parseMarkdown(
        '<ol start="' + (value - 1) + '"><li ' + attrs + '><p>Anterior</p>' +
        '<ol start="' + value + '"><li data-line-indent="-1" ' + attrs + '><p>Alvo</p></li>' +
        '<li data-line-indent="-1" ' + attrs + '><p>Seguinte</p></li></ol></li></ol>'))
      const original = labels()
      placeCaret('Alvo')
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }))
      expect(labels()).toEqual(original.slice(0, 2))
      type(letter + '. ')
      const { $from } = editor.state.selection
      expect($from.node(-2).attrs.start + $from.index(-2)).toBe(value)
      expect($from.node(-1).attrs.markerStyle).toBe(style)
      expect($from.parentOffset).toBe(0)
      expect(labels()).toEqual(original)
      const doc = editor.state.doc
      expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
    },
  )

  it('usa a primeira letra de baixo ao restaurar o início de uma sequência sem item anterior', () => {
    start()
    editor.commands.setContent('<p data-indent="1">Alvo</p><ol start="4"><li data-marker-style="lower-alpha"><p>Seguinte</p></li></ol>')
    placeCaret('Alvo')
    type('d. ')
    expect(labels()).toEqual(['d.', 'e.'])
  })

  it.each([
    ['d. ', ['c.', 'd.', 'e.']],
    ['g. ', ['c.', 'g.', 'h.']],
    ['7. ', ['c.', '7.', 'd.']],
    ['- ', ['c.', '•', 'd.']],
  ] as const)('adota o prefixo %j digitado no lugar de uma sugestão alfabética', (prefix, expected) => {
    start()
    editor.commands.setContent('<ol start="3"><li data-marker-style="lower-alpha"><p>Antes</p></li></ol>' +
      '<p><strong>xxxx</strong></p><ol start="4"><li data-marker-style="lower-alpha"><p>Depois</p></li></ol>')
    placeCaret('xxxx')
    changeIndent(editor, 1)
    expect(editor.view.dom.querySelector('[data-pending-marker]')?.getAttribute('data-pending-marker')).toBe('d.')
    type(prefix)
    expect(labels()).toEqual(expected)
    expect(editor.view.dom.querySelector('li > p strong')?.textContent).toBe('xxxx')
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    expect(editor.state.selection.$from.parent.textContent).toBe('xxxx')
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    expect(editor.state.doc.eq(doc)).toBe(true)
  })

  it('redigitar a primeira sugestão d. usa a letra de baixo mesmo sem item anterior', () => {
    start()
    editor.commands.setContent('<p>xxxx</p><ol start="4"><li data-marker-style="lower-alpha"><p>Depois</p></li></ol>')
    placeCaret('xxxx')
    changeIndent(editor, 1)
    type('d. ')
    expect(labels()).toEqual(['d.', 'e.'])
    expect(editor.state.selection.$from.node(-2).attrs.start).toBe(4)
  })

  it.each(['- ', '. '])('ao digitar %j sobre a sugestão de bullet só fica um marcador', prefix => {
    start()
    editor.commands.setContent('<ul><li><p>Antes</p></li></ul><p>xxxx</p>')
    placeCaret('xxxx')
    changeIndent(editor, 1)
    type(prefix)
    expect(labels()).toEqual(['•', '•'])
    expect(editor.state.selection.$from.parent.textContent).toBe('xxxx')
  })

  it('uma linha vazia separa a sequência alfabética do d. romano isolado', () => {
    start()
    editor.commands.setContent('<ol start="3"><li data-marker-style="lower-alpha"><p>Antes</p></li></ol>' +
      '<p></p><p>Alvo</p>')
    placeCaret('Alvo')
    type('d. ')
    expect(editor.state.selection.$from.node(-2).attrs.start).toBe(500)
    expect(editor.state.selection.$from.node(-1).attrs.markerStyle).toBe('lower-roman')
  })

  it('digitar um número ao lado de uma lista com modelo próprio preserva o estilo da sublista', () => {
    start()
    editor.commands.setContent('<ol start="6" data-list-format="' + encodeListFormat(LEGAL_LIST_FORMAT) +
      '"><li><p>Antes</p></li></ol><ul><li><p>Alvo</p><ol><li><p>Filha</p></li></ol></li><li><p>Irmã</p></li></ul>')
    expect(labels()).toEqual(['VI -', '•', 'a.', '•'])
    placeCaret('Alvo')
    type('7. ')
    expect(labels()).toEqual(['VI -', '7.', 'a.', '•'])
    editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.state.doc)))
    expect(labels()).toEqual(['VI -', '7.', 'a.', '•'])
  })

  it.each([
    '8. Oito\n\nParágrafo\n\n- [x] Alvo',
    '8. Oito\n\n- [ ] Tarefa anterior\n- [x] Alvo',
    '<ol start="8"><li data-item-indent="1"><p>Oito</p></li></ol>\n\n- [x] Alvo',
  ])('1. inicia uma nova sequência quando a lista anterior está separada ou em outro recuo', source => {
    start()
    editor.commands.setContent(parseMarkdown(source))
    let target = 0
    editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === 'Alvo') target = pos })
    editor.commands.setTextSelection(target)
    type('1. ')
    const targetList = editor.state.doc.lastChild!
    expect(targetList.type.name).toBe('orderedList')
    expect(targetList.attrs.start).toBe(1)
    expect(targetList.firstChild!.attrs.taskChecked).toBe(true)
    expect(editor.state.doc.firstChild!.attrs.start).toBe(8)
  })

  it('preserva o estilo alfabético de c. ao converter a tarefa após b.', () => {
    start()
    editor.commands.setContent('<ol start="2"><li data-marker-style="lower-alpha"><p>Beta</p></li></ol>'
      + '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Gama</p></li></ul>')
    editor.commands.setTextSelection(editor.state.doc.firstChild!.nodeSize + 3)
    type('c. ')
    const list = editor.state.doc.firstChild!
    expect(list.childCount).toBe(2)
    expect(list.lastChild!.attrs).toMatchObject({ markerStyle: 'lower-alpha', taskChecked: false })
  })

  it('um numeral seguido de [x] mantém o início da contagem e a caixa marcada', () => {
    start()
    type('13. [x] Revisada')
    const list = editor.state.doc.firstChild!
    expect(list.type.name).toBe('orderedList')
    expect(list.attrs.start).toBe(13)
    expect(list.firstChild!.attrs.taskChecked).toBe(true)
    expect(list.textContent).toBe('Revisada')
  })

  it.each([true, false])('o prefixo composto de tarefa preserva a numeração e só altera a caixa atual (bullets %s)', bullets => {
    start()
    flags.bulletList = bullets
    editor.commands.setContent('<ol start="5"><li><p>Antes</p></li><li data-task-checked="true"><p>Alvo</p>' +
      '<ul><li><p>Filha</p></li></ul></li><li><p>Fim</p></li></ol>')
    placeCaret('Alvo')
    type('- [ ] ')
    const list = editor.state.doc.firstChild!
    expect(list.attrs.start).toBe(5)
    expect(list.childCount).toBe(3)
    expect(list.firstChild!.attrs.taskChecked).toBeNull()
    expect(list.child(1).attrs.taskChecked).toBe(false)
    expect(list.child(1).lastChild!.firstChild!.attrs.taskChecked).toBeNull()
    expect(list.lastChild!.attrs.taskChecked).toBeNull()
    expect(editor.state.selection.$from.parent.textContent).toBe('Alvo')
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    type('- [x] ')
    const converted = editor.state.doc
    expect(converted.firstChild!.child(1).attrs.taskChecked).toBe(true)
    expect(converted.firstChild!.lastChild!.attrs.taskChecked).toBeNull()
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(converted))).eq(converted)).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    expect(editor.state.doc.eq(converted)).toBe(true)
  })

  it.each(['bullets', 'none'] as const)('o prefixo composto em bullets respeita o modo de exibição das caixas (%s)', mode => {
    start()
    editor.view.dom.dataset.taskMarkerReplacement = mode
    editor.commands.setContent(parseMarkdown('- Antes\n- Alvo\n- Fim'))
    placeCaret('Alvo')
    type('- [x] ')
    const both = mode === 'none'
    const list = editor.state.selection.$from.node(-2)
    expect(list.type.name).toBe(both ? 'bulletList' : 'taskList')
    expect(editor.state.selection.$from.node(-1).attrs[both ? 'taskChecked' : 'checked']).toBe(true)
    expect(editor.state.doc.firstChild!.firstChild!.attrs.taskChecked).toBeNull()
    expect(editor.state.doc.lastChild!.type.name).toBe('bulletList')
    expect(editor.state.doc.lastChild!.lastChild!.attrs.taskChecked).toBeNull()
  })

  it.each(['- ', '+ ', '* ', '. '])('digitar %j em um item numerado com caixa troca apenas o marcador desse item', prefix => {
    start()
    editor.commands.setContent('<ol start="4"><li><p>Antes</p></li><li data-task-checked="true"><p>Alvo</p></li>' +
      '<li data-task-checked="false"><p>Fim</p></li></ol>')
    placeCaret('Alvo')
    const literal = editor.state.tr.insertText(prefix).doc
    type(prefix)
    expect(labels()).toEqual(['4.', '•', '6.'])
    expect(editor.state.selection.$from.node(-1).attrs.taskChecked).toBeNull()
    expect(editor.state.doc.lastChild!.lastChild!.attrs.taskChecked).toBe(false)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(literal)).toBe(true)
  })

  it('mover o cursor depois do hífen encerra o prefixo composto', () => {
    start()
    editor.commands.setContent(parseMarkdown('3. Antes\n4. Alvo\n5. Fim'))
    placeCaret('Alvo')
    type('- ')
    placeCaret('Fim')
    placeCaret('Alvo')
    type('[x] ')
    const doc = editor.state.doc
    expect(doc.child(0).type.name).toBe('orderedList')
    expect(doc.child(0).childCount).toBe(1)
    expect(doc.child(1).type.name).toBe('taskList')
    expect(doc.child(1).firstChild!.attrs.checked).toBe(true)
    expect(doc.child(2).type.name).toBe('orderedList')
    expect(doc.child(2).attrs.start).toBe(5)
    expect(doc.child(2).firstChild!.attrs.taskChecked).toBeNull()
  })

  it('criar uma caixa em parágrafo entre listas com o prefixo composto altera só a linha', () => {
    start()
    editor.commands.setContent('<ol start="8"><li><p>Antes</p></li></ol><p>Alvo</p><ul><li><p>Fim</p></li></ul>')
    placeCaret('Alvo')
    type('- [x] ')
    const doc = editor.state.doc
    expect(doc.child(0).attrs.start).toBe(8)
    expect(doc.child(0).firstChild!.attrs.taskChecked).toBeNull()
    expect(doc.child(1).type.name).toBe('taskList')
    expect(doc.child(1).childCount).toBe(1)
    expect(doc.child(1).firstChild!.attrs.checked).toBe(true)
    expect(doc.child(2).type.name).toBe('bulletList')
    expect(doc.child(2).firstChild!.attrs.taskChecked).toBeNull()
  })

  it.each(cases)('%s tem uma regra individual e respeita o controle geral', (key, text, selector) => {
    start()
    for (const [enabled, local, converts] of [[true, true, true], [true, false, false], [false, true, false]]) {
      editor.commands.clearContent()
      flags = { ...flags, enabled, [key]: local }
      type(text)
      expect(!!editor.view.dom.querySelector(selector)).toBe(converts)
      if (!converts) expect(editor.getText()).toBe(text)
      const original = editor.getJSON()
      editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.state.doc)))
      expect(editor.getJSON()).toEqual(original)
    }
  })
  it.each([true, false])('links Markdown e mailto independem da detecção de URLs (%s)', enabled => {
    flags = { ...defaultMarkdownTyping, trimSpaces: { ...defaultMarkdownTrimSpaces } }
    editor = new Editor({ extensions: [...editorExtensions(() => flags), ListEditing, PlainWebLinks.configure({ enabled })] })
    const source = '[Pesquisar no Google](https://www.google.com)'
    type('Visite ' + source + ' ou [escreva](mailto:contato@example.org).')
    const links = () => [...editor.view.dom.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')])
    const expected = [['Pesquisar no Google', 'https://www.google.com'], ['escreva', 'mailto:contato@example.org']]
    expect(links()).toEqual(expected)
    expect(editor.getText()).toBe('Visite Pesquisar no Google ou escreva.')
    editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.state.doc)))
    expect(links()).toEqual(expected)
    for (const key of ['link', 'enabled'] as const) {
      flags = { ...flags, link: true, enabled: true, [key]: false }
      editor.commands.clearContent()
      type(source)
      expect(editor.getText()).toBe(source)
      expect(editor.view.dom.querySelector('a:not([data-plain-web-link])')).toBeNull()
    }
  })
  it('reserva __ para negrito e permite desligar e reativar o sublinhado com ++', () => {
    start()
    flags.underline = false
    type('__negrito__ ++literal++')
    expect(editor.getHTML()).toContain('<strong>negrito</strong> ++literal++')
    flags.underline = true
    type(' ++agora++')
    expect(editor.getHTML()).toContain('<u>agora</u>')
    editor.commands.undo()
    expect(editor.getText()).toContain('++agora++')
  })
  it.each([
    ['bold', '**', 'strong'], ['bold', '__', 'strong'],
    ['italic', '*', 'em'], ['italic', '_', 'em'],
    ['underline', '++', 'u'], ['strike', '~~', 's'],
    ['highlight', '==', 'mark'], ['code', '`', 'code'],
  ] as const)('%s com %j preserva texto, preferências e marcas ao reabrir', (key, delimiter, tag) => {
    start()
    for (const trim of [defaultMarkdownTrimSpaces[key], !defaultMarkdownTrimSpaces[key]]) {
      flags = { ...flags, trimSpaces: { ...flags.trimSpaces, [key]: trim } }
      editor.commands.clearContent()
      const body = '  também  aqui  '
      type('Antes ' + delimiter + body + delimiter + ' depois')
      expect(editor.getText()).toBe('Antes ' + body + ' depois')
      expect(editor.view.dom.querySelector(tag)?.textContent).toBe(trim ? body.trim() : body)
      const saved = editor.state.doc
      expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(saved))).eq(saved)).toBe(true)
    }
  })
  it.each(['* texto *', '* texto*', '_texto _'])('aplica %j inclusive no início da linha e recupera os espaços', markup => {
    start()
    type(markup)
    const line = editor.state.doc.firstChild!
    expect(line.type.name).toBe('paragraph')
    expect(line.textContent).toBe(markup.slice(1, -1))
    expect(editor.view.dom.querySelector('em')?.textContent).toBe('texto')
  })
  it('aceita marcas aninhadas e preserva os espaços internos já formatados', () => {
    start()
    type('** antes _ dentro _ depois **')
    expect(editor.view.dom.querySelector('strong')?.textContent).toBe('antes  dentro  depois')
    expect(editor.view.dom.querySelector('strong em, em strong')?.textContent).toBe('dentro')
    expect(editor.getText()).toBe(' antes  dentro  depois ')
  })
  it.each([['**negrito**', 'strong', 'negrito'], ['*ênfase*', 'em', 'ênfase']])(
    'permite escrever %j dentro de um bullet criado com asterisco', (markup, tag, word) => {
      start()
      type('* item com ' + markup)
      const item = editor.view.dom.querySelector('ul > li')
      expect(item?.textContent).toBe('item com ' + word)
      expect(item?.querySelector(tag)?.textContent).toBe(word)
    })
  it('permite continuar escrevendo após um itálico com espaços que abriu a linha', () => {
    start()
    type('* título * segue texto')
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph')
    expect(editor.state.doc.textContent).toBe(' título  segue texto')
    expect(editor.view.dom.querySelector('em')?.textContent).toBe('título')
  })
  it('ignora um asterisco escapado ao procurar as bordas do itálico', () => {
    start()
    type('Ex.: * sinal \\* literal *')
    expect(editor.view.dom.querySelector('em')?.textContent).toBe('sinal \\* literal')
  })
  it('os numerais romanos e decimais têm preferências independentes e preservam seu início', () => {
    start()
    flags.orderedList = false
    type('13. Texto')
    expect(editor.getText()).toBe('13. Texto')
    for (const prefix of ['IX', 'ix']) {
      editor.commands.clearContent()
      type(prefix + '. Nove')
      expect(editor.view.dom.querySelector('li')?.dataset.listMarker).toBe(prefix + '.')
      const markdown = serializeMarkdown(editor.state.doc)
      editor.commands.setContent(parseMarkdown(markdown))
      editor.commands.focus('end')
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      type('Dez')
      const items = [...editor.view.dom.querySelectorAll('li[data-list-marker]')]
      expect(items.map(item => item.getAttribute('data-list-marker'))).toEqual([prefix + '.', prefix === 'ix' ? 'x.' : 'X.'])
      expect(items[1].textContent).toBe('Dez')
    }
    flags.romanOrderedList = false
    flags.orderedList = true
    editor.commands.clearContent()
    type('ix. Texto')
    expect(editor.getText()).toBe('ix. Texto')
    editor.commands.clearContent()
    type('13. Treze')
    expect(serializeMarkdown(editor.state.doc).trim()).toBe('13. Treze')
    editor.commands.clearContent()
    type('0. Zero')
    const source = serializeMarkdown(editor.state.doc)
    expect(source.trim()).toBe('0. Zero')
    editor.commands.setContent(parseMarkdown(source))
    expect(editor.view.dom.querySelector('li')?.dataset.listMarker).toBe('0.')
  })
  it('deixa prefixos fora do intervalo, romanos não canônicos e pontos dentro de frases como texto', () => {
    start()
    for (const literal of ['1000000000. ', 'IIII. ', 'iX. ', 'obs. ', 'Ano IX. ', 'Em 13. ', 'Item b) ']) {
      editor.commands.clearContent()
      type(literal)
      expect(editor.getText()).toBe(literal)
      expect(editor.state.doc.firstChild?.type.name).toBe('paragraph')
    }
    editor.commands.setContent('<pre><code></code></pre>')
    type('IX. ')
    expect(editor.view.dom.querySelector('pre code')?.textContent).toBe('IX. ')
  })
  it('honra o número digitado entre listas e mantém o parágrafo ao desfazer', () => {
    start()
    editor.commands.setContent('<ol start="7"><li><p>Sete</p></li></ol><p data-indent="2">Texto</p>'
      + '<ol start="14"><li><p>Catorze</p></li></ol>')
    const middle = editor.state.doc.child(0).nodeSize + 1
    editor.commands.setTextSelection(middle)
    type('XIII. ')
    expect(editor.state.doc.firstChild!.attrs.start).toBe(7)
    expect(editor.state.doc.child(1).attrs.start).toBe(13)
    expect(editor.state.doc.child(1).childCount).toBe(2)
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    expect(editor.state.selection.$from.parent.attrs.indent).toBe(2)
    const converted = editor.state.doc
    editor.commands.undo()
    expect(editor.state.doc.child(1).textContent).toBe('XIII. Texto')
    expect(editor.state.selection.$from.parentOffset).toBe(6)
    editor.commands.redo()
    expect(editor.state.doc.eq(converted)).toBe(true)
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(converted))).eq(converted)).toBe(true)
  })
  it('o ponto seguido de espaço é opcional e independente dos bullets Markdown', () => {
    start()
    expect(flags.dotBullet).toBe(true)
    flags.dotBullet = false
    type('. ')
    expect(editor.getText()).toBe('. ')
    flags.dotBullet = true
    flags.bulletList = false
    flags.orderedList = false
    flags.alphaOrderedList = false
    for (const literal of ['.. ', '... ', 'A. ', '8. ', 'Antes. ', '1.5 ', '.env ', '- ', '+ ', '* ']) {
      editor.commands.clearContent()
      type(literal)
      expect(editor.getText()).toBe(literal)
    }
    editor.commands.clearContent()
    type('. Item')
    expect(serializeMarkdown(editor.state.doc).trim()).toBe('- Item')
    editor.commands.setContent('<pre><code></code></pre>')
    type('. ')
    expect(editor.view.dom.querySelector('pre code')?.textContent).toBe('. ')
  })
  it('transforma ponto em marcador preservando recuo e recupera o prefixo com Ctrl+Z', () => {
    start()
    editor.commands.setContent('<p data-indent="2" style="text-align:right"></p>')
    type('. ')
    expect(labels()).toEqual(['◦'])
    expect(editor.view.dom.querySelector('ul > li > p')?.getAttribute('data-indent')).toBe('2')
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    const key = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true })
    editor.view.dom.dispatchEvent(key)
    expect(key.defaultPrevented).toBe(true)
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph')
    expect(editor.state.doc.firstChild?.attrs).toMatchObject({ indent: 2, textAlign: 'right' })
    expect(editor.getText()).toBe('. ')
    expect(editor.state.selection.$from.parentOffset).toBe(2)
  })
  it('preserva margem e alinhamento ao transformar o parágrafo em título', () => {
    start()
    editor.commands.setContent('<p data-indent="2" style="text-align:center"></p>')
    type('###### ')
    expect(editor.state.doc.firstChild?.attrs).toMatchObject({ level: 6, indent: 2, textAlign: 'center' })
  })
  it.each([
    ['```', 'Bash'], ['~~~', 'python3'], ['```', 'C++'], ['~~~', 'c#'],
    ['```', 'objective-c'], ['~~~', 'vue.js'], ['```', ''],
  ])('Enter após %s%s preserva a linguagem ao reabrir e o prefixo ao desfazer', (fence, language) => {
    start()
    type(fence + language)
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    const doc = editor.state.doc
    expect(doc.firstChild!.type.name).toBe('codeBlock')
    expect(doc.firstChild!.attrs.language).toBe(language || null)
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
    editor.commands.undo()
    expect(editor.getText()).toBe(fence + language)
    editor.commands.redo()
    expect(editor.state.doc.eq(doc)).toBe(true)
  })
  it('conserva código literal e endereços de imagem incompatíveis', () => {
    start()
    editor.commands.toggleCodeBlock()
    type('**literal**')
    expect(editor.getHTML()).toContain('<code>**literal**</code>')
    editor.commands.clearContent()
    type('![local](file:///home/usuario/nota)')
    expect(editor.view.dom.querySelector('img')).toBeNull()
    expect(editor.getText()).toBe('![local](file:///home/usuario/nota)')
  })
  it('mantém [] literal em parágrafo mesmo depois do espaço e ao reabrir a nota', () => {
    start()
    type('[]')
    expect(editor.getText()).toBe('[]')
    type(' Exemplo')
    const doc = editor.state.doc
    expect(doc.firstChild!.type.name).toBe('paragraph')
    expect(doc.textContent).toBe('[] Exemplo')
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it.each([true, false])('aceita a forma curta - [] com a conversão de bullets em %s', enabled => {
    start()
    flags.bulletList = enabled
    type('- []')
    expect(editor.state.doc.firstChild!.type.name).toBe(enabled ? 'bulletList' : 'paragraph')
    expect(editor.state.doc.textContent).toBe(enabled ? '[]' : '- []')
    type(' Revisar')
    expect(serializeMarkdown(editor.state.doc).trim()).toBe('- [ ] Revisar')
  })

  it.each(['[ ]', '[]', '[x]', '[X]'])('somente o espaço final de %s troca o bullet por uma tarefa e preserva o texto', prefix => {
    start()
    editor.commands.setContent(parseMarkdown('- **Revisar**'))
    placeCaret('Revisar')
    type(prefix)
    const bullet = editor.state.doc.firstChild!
    expect(bullet.type.name).toBe('bulletList')
    expect(bullet.firstChild!.attrs.taskChecked).toBeNull()
    expect(bullet.textContent).toBe(prefix + 'Revisar')
    type(' ')
    const checked = prefix.toLowerCase() === '[x]'
    const task = editor.state.doc.firstChild!
    expect(task.type.name).toBe('taskList')
    expect(task.firstChild!.attrs.checked).toBe(checked)
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    expect(serializeMarkdown(editor.state.doc).trim()).toBe(checked ? '- [x] **Revisar**' : '- [ ] **Revisar**')
  })

  it.each([
    [true, 'bullets', false], [false, 'bullets', false], [true, 'all', false], [true, 'none', true], [false, 'none', false],
  ] as const)('reconhece o prefixo completo GFM com a conversão de bullets em %s e substituição %s', (enabled, mode, combined) => {
    start()
    flags.bulletList = enabled
    editor.view.dom.dataset.taskMarkerReplacement = mode
    type('- [x] Revisar')
    const list = editor.state.doc.firstChild!
    expect(list.type.name).toBe(combined ? 'bulletList' : 'taskList')
    expect(list.firstChild!.attrs[combined ? 'taskChecked' : 'checked']).toBe(true)
    expect(list.firstChild!.textContent).toBe('Revisar')
    expect(serializeMarkdown(editor.state.doc).trim()).toBe(combined ? '- [x] <!--notarium:bullet-->Revisar' : '- [x] Revisar')
  })

  it.each(['[x] ', '[ ] '])('digitar %s em um bullet de célula conserva o glifo e os itens vizinhos', prefix => {
    start()
    editor.view.dom.dataset.taskMarkerReplacement = 'none'
    flags.bulletList = false
    editor.commands.setContent(parseMarkdown('<table><tbody><tr><td><ul><li data-marker-style="square">' +
      '<p><strong>Atual</strong></p></li><li><p>Outra</p></li></ul></td></tr></tbody></table>'))
    editor.commands.setTextSelection(6)
    const before = editor.state.doc.firstChild!.firstChild!.firstChild!.firstChild!
    const literal = editor.state.tr.insertText(prefix).doc
    type(prefix)
    const list = editor.state.doc.firstChild!.firstChild!.firstChild!.firstChild!
    expect(list.type.name).toBe('bulletList')
    expect(list.firstChild!.attrs).toMatchObject({ taskChecked: prefix === '[x] ', markerStyle: 'square' })
    expect(list.firstChild!.content.eq(before.firstChild!.content)).toBe(true)
    expect(list.lastChild!.eq(before.lastChild!)).toBe(true)
    editor.commands.undo()
    expect(editor.state.doc.eq(literal)).toBe(true)
  })

  it('permite digitar caixas literalmente em um bullet quando a regra de tarefas está desligada', () => {
    start()
    flags.taskItem = false
    type('- [ ] Revisar')
    const list = editor.state.doc.firstChild!
    expect(list.type.name).toBe('bulletList')
    expect(list.firstChild!.attrs.taskChecked).toBeNull()
    expect(list.firstChild!.textContent).toBe('[ ] Revisar')
  })

  it.each([
    ['a. ', 1, 'lower-alpha'], ['A. ', 1, 'upper-alpha'],
    ['b) ', 2, 'alpha-paren'], ['i) ', 9, 'alpha-paren'],
  ] as const)('preserva a letra e a pontuação de %j ao reabrir o Markdown', (prefix, index, style) => {
    start()
    type(prefix + 'Texto')
    const list = editor.state.doc.firstChild!
    expect(list.type.name).toBe('orderedList')
    expect(list.attrs.start).toBe(index)
    expect(list.firstChild!.attrs.markerStyle).toBe(style)
    expect(editor.view.dom.querySelector('li')?.dataset.listMarker).toBe(prefix.trim())
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.state.doc))).eq(editor.state.doc)).toBe(true)
  })

  it('reserva romanos com ponto mesmo com conversão romana desligada e permite desativar só as letras', () => {
    start()
    flags.romanOrderedList = false
    for (const prefix of ['i. ', 'X. ', 'IX. ']) {
      editor.commands.clearContent()
      type(prefix)
      expect(editor.state.doc.firstChild!.type.name).toBe('paragraph')
      expect(editor.getText()).toBe(prefix)
    }
    flags.romanOrderedList = true
    flags.alphaOrderedList = false
    for (const prefix of ['A. ', 'b) ', 'i) ']) {
      editor.commands.clearContent()
      type(prefix)
      expect(editor.getText()).toBe(prefix)
    }
    editor.commands.clearContent()
    type('i. ')
    expect(editor.state.doc.firstChild!.firstChild!.attrs.markerStyle).toBe('lower-roman')
  })

  it('interpreta c. após b. na sequência alfabética e preserva o romano fora dela', () => {
    start()
    editor.commands.setContent('<p>Beta</p><p>Gama</p>')
    editor.commands.setTextSelection(1)
    type('b. ')
    editor.commands.setTextSelection(editor.state.doc.firstChild!.nodeSize + 1)
    type('c. ')
    expect([...editor.view.dom.querySelectorAll('li')].map(item => item.dataset.listMarker)).toEqual(['b.', 'c.'])
    expect(editor.view.dom.querySelectorAll('ol')).toHaveLength(1)
    editor.commands.clearContent()
    type('c. ')
    expect(editor.state.doc.firstChild!.attrs.start).toBe(100)
    expect(editor.state.doc.firstChild!.firstChild!.attrs.markerStyle).toBe('lower-roman')
  })

  it.each([
    ['- ', 'bulletList'], ['. ', 'bulletList'], ['13. ', 'orderedList'],
    ['IX. ', 'orderedList'], ['[x] ', 'taskList'],
  ])('digitar %j na primeira linha conserva o recuo, a formatação e as quebras das linhas seguintes', (prefix, list) => {
    start()
    editor.commands.setContent('<p data-indent="2" style="text-align:right">Alvo<br><em>Depois</em><br>Fim</p>')
    editor.commands.setTextSelection(1)
    const paragraph = editor.state.doc.firstChild!
    const untouched = paragraph.copy(paragraph.content.cut('Alvo'.length + 1))
    const literal = editor.state.tr.insertText(prefix).doc
    type(prefix)
    const converted = editor.state.doc
    expect(converted.firstChild!.type.name).toBe(list)
    expect(converted.firstChild!.firstChild!.textContent).toBe('Alvo')
    expect(converted.childCount).toBe(2)
    expect(converted.lastChild!.eq(untouched)).toBe(true)
    expect(editor.state.selection.$from.parent.textContent).toBe('Alvo')
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    if (prefix === 'IX. ') expect(converted.firstChild!.firstChild!.attrs.markerStyle).toBe('upper-roman')
    if (list === 'orderedList') expect(converted.firstChild!.attrs.start).toBe(prefix === 'IX. ' ? 9 : 13)
    if (list === 'taskList') expect(converted.firstChild!.firstChild!.attrs.checked).toBe(true)
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(converted))).eq(converted)).toBe(true)
    editor.commands.undo()
    expect(editor.state.doc.eq(literal)).toBe(true)
    expect(editor.state.selection.$from.parentOffset).toBe(prefix.length)
    editor.commands.redo()
    expect(editor.state.doc.eq(converted)).toBe(true)
  })

  it.each(['\\\n   ', '\n   '])('digitar um bullet numa continuação do item mantém pai, irmãos e quebras vizinhas', separator => {
    start()
    const source = '7. ' + ['Cabeça', 'Contexto', 'Alvo', 'Depois', 'Última'].join(separator) + '\n8. Irmã'
    editor.commands.setContent(parseMarkdown(source))
    const original = editor.state.doc
    const item = original.firstChild!.firstChild!
    const head = item.firstChild!
    const targetOffset = head.textBetween(0, head.content.size, '', '\n').indexOf('Alvo')
    const caret = 3 + targetOffset  // orderedList, listItem, paragraph
    editor.commands.setTextSelection(caret)
    const literal = editor.state.tr.insertText('- ').doc
    type('- ')
    const list = editor.state.doc.firstChild!
    expect(list.attrs.start).toBe(7)
    expect(list.child(1).eq(original.firstChild!.child(1))).toBe(true)
    const parent = list.firstChild!
    expect(parent.childCount).toBe(3)
    expect(parent.firstChild!.eq(head.cut(0, targetOffset - 1))).toBe(true)
    expect(parent.child(1).type.name).toBe('bulletList')
    expect(parent.child(1).textContent).toBe('Alvo')
    expect(parent.lastChild!.eq(head.cut(targetOffset + 'Alvo'.length + 1))).toBe(true)
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(literal)).toBe(true)
    expect(editor.state.selection.head).toBe(caret + 2)
  })

  it('conserva o prefixo literal no meio da linha e com a conversão desligada', () => {
    start()
    for (const [offset, allowed] of [[4, true], [0, false]] as const) {
      flags.bulletList = allowed
      editor.commands.setContent('<p>Antes<br>Alvo aqui<br>Depois</p>')
      editor.commands.setTextSelection(1 + 'Antes'.length + 1 + offset)
      const literal = editor.state.tr.insertText('- ').doc
      type('- ')
      expect(editor.state.doc.eq(literal)).toBe(true)
    }
  })

  it('restaurar um bullet por digitação mantém as colunas dos filhos de um grupo sem gutter', () => {
    start()
    editor.commands.setContent('<div data-notarium="unmarked-item" data-item-indent="1">' +
      '<p>Alvo<br>Continuação</p><p>Detalhe</p><ul><li><p>Filho</p></li></ul></div>')
    const levels = () => {
      const result: [string, number][] = []
      const { doc } = editor.state
      doc.descendants((node, pos) => {
        if (!node.isTextblock) return true
        result.push([node.textContent, lineDepth(doc.resolve(pos), node)])
        return false
      })
      return result
    }
    expect(levels()).toEqual([['AlvoContinuação', 1], ['Detalhe', 1], ['Filho', 2]])
    editor.commands.setTextSelection(2)
    const literal = editor.state.tr.insertText('- ').doc
    type('- ')
    expect(levels()).toEqual([['Alvo', 2], ['Continuação', 1], ['Detalhe', 1], ['Filho', 2]])
    const converted = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(converted))).eq(converted)).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(literal)).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    expect(editor.state.doc.eq(converted)).toBe(true)
  })
})
