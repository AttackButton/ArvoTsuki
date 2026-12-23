import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import {
  applyListFormat, applyMarkerStyle, groupNumbering, ListEditing,
  markerOrdinal, removeLineMarkers, renumberFromItem, renumberMarkerGroup, replaceTypedMarker,
} from '../src/editor/lists'
import { markerPeers } from '../src/editor/list-depth'
import { hasPickedMarkers, pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'
import { LEGAL_LIST_FORMAT } from '../src/shared/list-format'

let editor: Editor
function open(source: string, autoRenumberFollowing?: () => boolean) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing.configure({ autoRenumberFollowing }), EditorShortcuts],
    content: parseMarkdown(source) })
}
afterEach(() => editor?.destroy())
function caret(text: string, offset = 0) {
  let line: number | undefined
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) line = pos
  })
  if (line === undefined) throw Error('Linha ausente ' + text)
  editor.commands.setTextSelection(line + 1 + offset)
  return line
}
function pick(text: string) {
  const line = caret(text, 1)
  editor.view.dispatch(setPickedLines(editor.state.tr, markerPeers(editor.state.doc, line), true))
}
function markers() {
  return [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')].map(li => li.dataset.listMarker)
}
function checkRoundTrip() {
  const { doc } = editor.state
  const source = serializeMarkdown(doc)
  expect(editor.schema.nodeFromJSON(parseMarkdown(source)).eq(doc)).toBe(true)
  return source
}

function typeMarker(text: string, marker: Parameters<typeof replaceTypedMarker>[1]) {
  caret(text)
  const { tr } = editor.state
  expect(replaceTypedMarker(tr, marker)).toBe(true)
  editor.view.dispatch(tr)
  expect(editor.state.selection.$from.parent.textContent).toBe(text)
  expect(editor.state.selection.$from.parentOffset).toBe(0)
}

describe('troca de marcador por digitação', () => {
  it.each([[1, 'a)', 'b)'], [2, 'b)', 'c)'], [6, 'f)', 'g)']] as const)('ao atribuir o ordinal %i atualiza os sucessores compatíveis', (start, label, next) => {
    open('<ol>' + ['Um', 'Dois', 'Três', 'Quatro'].map(text =>
      '<li data-marker-style="alpha-paren"><p>' + text + '</p></li>').join('') + '</ol>')
    const original = editor.state.doc
    typeMarker('Três', { kind: 'orderedList', start, style: 'alpha-paren' })
    expect(markers()).toEqual(['a)', 'b)', label, next])
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it.each([
    '<p data-indent="4">  </p>',
    '<p data-indent="1">Menor</p>',
  ])('preserva a filha e os outros marcadores do mesmo recuo inclusive com %s', separator => {
    open('<ul><li data-item-indent="1"><p>Primeiro</p><ul><li><p>Filha</p></li></ul></li></ul>\n\n' +
      '<p data-indent="2">Texto intercalado</p>\n\n' +
      '<ul data-type="taskList"><li data-item-indent="1" data-checked="true"><p>Segunda</p></li></ul>\n\n' +
      separator + '\n\n<ul><li data-item-indent="1"><p>Depois</p></li></ul>')
    const original = editor.state.doc
    typeMarker('Primeiro', { kind: 'orderedList', start: 2, style: 'decimal' })
    expect(markers()).toEqual(['2.', '▪', '◦'])
    expect(editor.state.doc.child(1).type.name).toBe('paragraph')
    expect(editor.state.doc.content.cut(editor.state.doc.firstChild!.nodeSize)
      .eq(original.content.cut(original.firstChild!.nodeSize))).toBe(true)
    checkRoundTrip()
  })

  it('o hífen simples substitui o número e a caixa apenas na linha do cursor', () => {
    open('6. [x] Antes\n7. [ ] Alvo\n   1. [x] Filha\n8. [x] Seguinte')
    const before = editor.state.doc
    typeMarker('Alvo', { kind: 'bulletList' })
    expect(markers()).toEqual(['6.', '•', 'a.', '8.'])
    const current = editor.state.selection.$from.node(-1)
    expect(current.attrs.taskChecked).toBeNull()
    expect(current.child(1).eq(before.firstChild!.child(1).child(1))).toBe(true)
    expect(editor.state.doc.lastChild!.lastChild!.eq(before.firstChild!.lastChild!)).toBe(true)
    expect(editor.state.doc.firstChild!.firstChild!.eq(before.firstChild!.firstChild!)).toBe(true)
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(before)).toBe(true)
  })

  it.each([true, false])('formata a caixa do item atual com a preferência de substituir o bullet em %s', replaceBullets => {
    open('7. [x] Antes\n8. Alvo\n   1. Filha\n9. [x] Seguinte\n\n- Com bullet\n\n- [x] Avulsa')
    const original = editor.state.doc
    const before = original.firstChild!
    typeMarker('Alvo', { kind: 'taskList', checked: false, replaceBullets })
    const numbered = editor.state.doc.firstChild!
    expect(numbered.attrs.start).toBe(7)
    expect(numbered.firstChild!.eq(before.firstChild!)).toBe(true)
    expect(numbered.child(1).child(1).eq(before.child(1).child(1))).toBe(true)
    expect(numbered.child(1).attrs.taskChecked).toBe(false)
    expect(numbered.child(2).eq(before.child(2))).toBe(true)
    expect(editor.state.doc.child(1).eq(original.child(1))).toBe(true)
    expect(editor.state.doc.lastChild!.eq(original.lastChild!)).toBe(true)
    typeMarker('Com bullet', { kind: 'taskList', checked: false, replaceBullets })
    expect(editor.state.selection.$from.node(-2).type.name).toBe(replaceBullets ? 'taskList' : 'bulletList')
    expect(editor.state.selection.$from.node(-1).attrs[replaceBullets ? 'checked' : 'taskChecked']).toBe(false)
    expect(editor.state.doc.lastChild!.lastChild!.eq(original.lastChild!.lastChild!)).toBe(true)
    checkRoundTrip()
  })
})

describe('recuo e remoção de números', () => {
  it('atualiza os números de itens vazios ao retirar e recolocar f.', () => {
    open('<ol><li><p>Grupo</p><ol>' + '<li><p></p></li>'.repeat(8) + '</ol></li></ol>')
    const line = editor.view.dom.querySelectorAll('ol ol > li > p')[5]
    editor.commands.setTextSelection(editor.view.posAtDOM(line, 0))
    const original = markers()
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['1.', 'a.', 'b.', 'c.', 'd.', 'e.', 'f.', 'g.'])
    checkRoundTrip()
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(original)
    checkRoundTrip()
  })

  it('promover um item do meio atualiza o nível de destino e reinicia a sublista sob o novo pai', () => {
    open('1. Grupo\n   1. A\n   2. B\n   3. C\n   4. D\n2. Fim')
    caret('B')
    runEditorAction(editor, 'outdent')
    expect(markers()).toEqual(['1.', 'a.', '2.', 'a.', 'b.', '3.'])
    checkRoundTrip()
  })

  it.each([true, false])('Tab e Shift+Tab em f. atualizam só o nível de origem e o de destino (automática %s)', auto => {
    open('1. Grupo\n   1. A\n   2. B\n   3. C\n   4. D\n   5. E\n   6. F\n   7. G\n   8. H\n2. Fim', () => auto)
    caret('F', 1)
    const original = markers()
    expect(runEditorAction(editor, 'indent')).toBe(true)
    expect(markers()).toEqual(['1.', 'a.', 'b.', 'c.', 'd.', 'e.', 'i.', auto ? 'f.' : 'g.', auto ? 'g.' : 'h.', '2.'])
    checkRoundTrip()
    expect(runEditorAction(editor, 'outdent')).toBe(true)
    expect(markers()).toEqual(original)
    expect(editor.state.selection.$from.parentOffset).toBe(1)
    checkRoundTrip()
  })

  it('um recuo local continua os filhos anteriores e fecha o salto mesmo em blocos separados', () => {
    open('1. Pai\n   1. Alfa\n      1. Detalhe\n   2. Beta\n      - Filho\n   3. Gama\n2. Outro')
    caret('Beta', 2)
    const original = editor.state.doc
    const solo = { includeListDescendants: () => false }
    runEditorAction(editor, 'indent', solo)
    expect(markers()).toEqual(['1.', 'a.', 'i.', 'ii.', '▪', 'b.', '2.'])
    checkRoundTrip()
    runEditorAction(editor, 'outdent', solo)
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('recuar marcadores separados preserva a seleção, os reinícios e os itens sem texto', () => {
    open('<ol><li><p>A</p></li><li><p>B</p></li><li><p></p></li><li><p>D</p></li><li><p>E</p></li></ol>' +
      '\n\n<ol start="10"><li><p>Reinício</p></li></ol>')
    const picks = [caret('B'), caret('D')]
    editor.view.dispatch(setPickedLines(editor.state.tr, picks, true))
    const original = editor.state.doc
    runEditorAction(editor, 'indent')
    expect(markers()).toEqual(['1.', 'a.', '2.', 'a.', '3.', '10.'])
    expect(pickedLinePositions(editor.state).map(pos => editor.state.doc.nodeAt(pos)?.textContent)).toEqual(['B', 'D'])
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
    runEditorAction(editor, 'redo')
    runEditorAction(editor, 'outdent')
    expect(markers()).toEqual(['1.', '2.', '3.', '4.', '5.', '10.'])
    checkRoundTrip()
  })

  it.each([true, false])('remover vários números respeita filhos, troca de formato e preferência (%s)', auto => {
    open('<ol start="4"><li><p>A</p></li><li><p>B</p><ol><li><p>Filha</p></li></ol></li>' +
      '<li><p>C</p></li><li><p>D</p></li><li><p>E</p></li><li data-marker-style="upper-roman"><p>Fim</p></li></ol>', () => auto)
    const picks = [caret('B'), caret('D')]
    editor.view.dispatch(setPickedLines(editor.state.tr, picks, true))
    expect(removeLineMarkers(editor)).toBe(true)
    expect(markers()).toEqual(['4.', 'a.', auto ? '5.' : '6.', auto ? '6.' : '8.', 'IX.'])
    expect(pickedLinePositions(editor.state).map(pos => editor.state.doc.nodeAt(pos)?.textContent)).toEqual(['B', 'D'])
    checkRoundTrip()
  })
})

describe('ordinal inicial e renumeração do ramo', () => {
  it.each([true, false])('inserir numeração numa linha vazia respeita a preferência (%s) e a primeira mudança de estilo', enabled => {
    open('<p></p>\n\n<ol start="7"><li><p>Primeiro</p><ul><li><p>Filho</p></li></ul></li>' +
      '<li><p>Segundo</p></li><li data-marker-style="upper-roman"><p>Romano</p></li><li><p>Fora</p></li></ol>',
      () => enabled)
    const original = editor.state.doc
    caret('')
    expect(runEditorAction(editor, 'orderedList')).toBe(true)
    expect(markers()).toEqual(['7.', enabled ? '8.' : '7.', '◦', enabled ? '9.' : '8.', 'IX.', '10.'])
    expect(editor.state.selection.$from.parentOffset).toBe(0)
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it.each([true, false])('Ctrl+; em linha vazia continua os romanos de cima e só atualiza sucessores compatíveis (%s)', enabled => {
    open('<ol start="4"><li data-marker-style="upper-roman"><p>Acima</p></li></ol>\n\n<p></p>\n\n' +
      '<ol start="8"><li data-marker-style="upper-roman"><p>Abaixo</p></li>' +
      '<li data-marker-style="upper-alpha"><p>Fora</p></li></ol>', () => enabled)
    caret('')
    expect(runEditorAction(editor, 'orderedList')).toBe(true)
    expect(markers()).toEqual(['IV.', 'V.', enabled ? 'VI.' : 'VIII.', 'I.'])
    checkRoundTrip()
  })

  it('um número de outro nível acima deixa a referência para a linha seguinte no mesmo recuo', () => {
    open('<ol start="8"><li><p>Acima</p></li></ol>\n\n<p data-indent="2"></p>\n\n' +
      '<ol start="7"><li data-item-indent="1" data-marker-style="decimal"><p>Segue</p></li></ol>')
    caret('')
    expect(runEditorAction(editor, 'orderedList')).toBe(true)
    expect(markers()).toEqual(['8.', '7.', '8.'])
    checkRoundTrip()
  })

  it('a escolha explícita no menu usa a contagem de referência e o estilo escolhido', () => {
    open('<p></p>\n\n<ol start="7"><li data-marker-style="upper-roman"><p>Romano</p></li></ol>')
    caret('')
    expect(applyMarkerStyle(editor, 'orderedList', 'lower-alpha')).toBe(true)
    expect(markers()).toEqual(['g.', 'VII.'])
    checkRoundTrip()
  })

  it('remover e recolocar o marcador inicial de um item vazio conserva a contagem após reabrir', () => {
    open('<ol start="7"><li><p></p></li><li><p>Seguinte</p></li></ol>')
    caret('')
    runEditorAction(editor, 'orderedList')
    const saved = checkRoundTrip()
    editor.commands.setContent(parseMarkdown(saved))
    caret('')
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['7.', '8.'])
    checkRoundTrip()
  })

  it('alterar contagem preserva os estilos herdados e explícitos e consulta a preferência a cada edição', () => {
    let enabled = false
    open('<ol><li><p>Alvo</p></li><li data-marker-style="upper-roman"><p>Compatível</p></li>' +
      '<li><p>Decimal</p></li><li data-marker-style="upper-roman"><p>Fora</p></li></ol>', () => enabled)
    caret('Alvo', 2)
    renumberFromItem(editor, 8, 'upper-roman')
    expect(markers()).toEqual(['VIII.', 'II.', '3.', 'IV.'])
    enabled = true
    renumberFromItem(editor, 10)
    expect(markers()).toEqual(['X.', 'XI.', '3.', 'IV.'])
    expect(editor.state.selection.$from.parentOffset).toBe(2)
    checkRoundTrip()
  })

  it('a numeração por grupos respeita as quebras e mantém a seleção depois de dividir listas', () => {
    open('- Primeiro\n\n7. Um\n8. Dois\n\nSeparador\n\n- Segundo\n\n9. Três\n10. Quatro')
    const original = editor.state.doc
    const picks = ['Primeiro', 'Segundo'].map(name => caret(name))
    editor.view.dispatch(setPickedLines(editor.state.tr, picks, true))
    expect(applyMarkerStyle(editor, 'orderedList', 'decimal')).toBe(true)
    expect(markers()).toEqual(['1.', '2.', '3.', '1.', '2.', '3.'])
    expect(pickedLinePositions(editor.state).map(line => editor.state.doc.nodeAt(line)?.textContent))
      .toEqual(['Primeiro', 'Segundo'])
    expect(hasPickedMarkers(editor.state)).toBe(true)
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('um marcador intercalado já renumerado fornece a contagem para a segunda inserção selecionada', () => {
    open('- Novo\n\n7. Existente\n\n- Outro novo\n\n9. Seguinte')
    const picks = ['Novo', 'Outro novo'].map(name => caret(name))
    editor.view.dispatch(setPickedLines(editor.state.tr, picks, true))
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['1.', '2.', '3.', '4.'])
    expect(pickedLinePositions(editor.state).map(pos => editor.state.doc.nodeAt(pos)?.textContent))
      .toEqual(['Novo', 'Outro novo'])
    checkRoundTrip()
  })

  it('um vídeo ocupa uma única linha numerada entre o início da contagem e o próximo texto', () => {
    open('1. Texto\n2. Lugar do vídeo\n3. Seguinte')
    const line = caret('Lugar do vídeo')
    const { doc, schema, tr } = editor.state
    const card = schema.nodes.youtubeCard.create({ videoId: 'abcdefghijk', title: 'Aula' })
    editor.view.dispatch(tr.replaceWith(line, line + doc.nodeAt(line)!.nodeSize, [schema.nodes.paragraph.create(), card]))
    caret('Texto')
    renumberFromItem(editor, 6)
    expect(markers()).toEqual(['6.', '7.', '8.'])
    checkRoundTrip()
  })
  it.each([
    ['um parágrafo vazio recuado', '<p data-indent="4"></p>'],
    ['um parágrafo recuado com espaços', '<p data-indent="4">   </p>'],
    ['uma linha preenchida de recuo menor', '<p data-indent="1">Intervalo</p>'],
  ])('%s separa os grupos de marcadores e reinicia a contagem na seleção intercalada', (_name, separator) => {
    const item = (text: string) => '<li data-item-indent="1"><p>' + text + '</p></li>'
    open('<ul>' + item('Alfa') + item('Beta') + '</ul>\n\n' + separator +
      '\n\n<ul>' + item('Gama') + item('Delta') + '</ul>')
    const { doc } = editor.state
    const positions = ['Alfa', 'Beta', 'Gama', 'Delta'].map(label => caret(label))
    expect(markerPeers(doc, positions[1])).toEqual(positions.slice(0, 2))
    expect(markerPeers(doc, positions[2])).toEqual(positions.slice(2))
    editor.view.dispatch(setPickedLines(editor.state.tr, positions))
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['a.', 'b.', 'a.', 'b.'])
    checkRoundTrip()
  })

  it('ao numerar um intervalo, calcula uma sequência por recuo mesmo em uma lista plana', () => {
    open('<ul><li><p>Alfa</p></li><li data-item-indent="1"><p>Filha A</p></li>' +
      '<li data-line-indent="1"><p>Filha B</p></li><li><p>Beta</p></li></ul>')
    const first = caret('Alfa')
    caret('Beta', 2)
    editor.commands.setTextSelection({ from: first + 1, to: editor.state.selection.head })
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['1.', 'a.', 'b.', '2.'])
    checkRoundTrip()
  })

  it('Ctrl+; recupera a sequência de uma nota com três listas iniciadas em 1 e descendentes entre elas', () => {
    open('1. Alfa\n\n<p data-indent="2">Detalhe A</p>\n\n1. Beta\n\n' +
      '<p data-indent="3">Detalhe B</p>\n\n1. Gama')
    expect(markers()).toEqual(['1.', '1.', '1.'])
    pick('Beta')
    const original = editor.state.doc
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['1.', '2.', '3.'])
    expect(groupNumbering(editor)).toEqual({ start: 1, count: 3, discontinuous: false })
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('incluir um irmão desloca a continuação salva em listas separadas e conserva o reinício explícito', () => {
    open(['1. Alfa', '- Nova', '2. Beta', '3. Gama', '8. Reinício'].join('\n\n<p data-indent="2">Detalhe</p>\n\n'))
    expect(markers()).toEqual(['1.', '•', '2.', '3.', '8.'])
    pick('Nova')
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['1.', '2.', '3.', '4.', '8.'])
    checkRoundTrip()
  })

  it('parte do cursor e preserva prefixos, descendentes e o próximo ramo de nível menor', () => {
    open('1. Antes\n2. Tema\n   1. Alfa\n      1. Neto\n   2. Beta\n   3. Gama\n3. Outro\n   1. Filho')
    caret('Beta', 2)
    expect(markerOrdinal(editor)).toBe(2)
    const before = editor.state.doc
    expect(renumberFromItem(editor, 4, 'upper-roman')).toBe(true)
    expect(markers()).toEqual(['1.', '2.', 'a.', 'i.', 'IV.', 'c.', '3.', 'a.'])
    expect(markerOrdinal(editor)).toBe(4)
    expect(editor.state.selection.$from.parentOffset).toBe(2)
    const changed = editor.state.doc
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(before)).toBe(true)
    runEditorAction(editor, 'redo')
    expect(editor.state.doc.eq(changed)).toBe(true)
    expect(editor.state.selection.$from.parent.textContent).toBe('Beta')
  })

  it('corrige reinícios entre segmentos do ramo e os reúne quando têm o mesmo modelo', () => {
    open('3. Antes\n4. Segundo\n\n<!-- notarium:list-boundary -->\n\n9. Avulso\n10. Final')
    caret('Segundo')
    renumberFromItem(editor, 20)
    expect(markers()).toEqual(['3.', '20.', '21.', '22.'])
    const { doc } = editor.state
    expect(doc.childCount).toBe(2)
    expect(doc.child(1).attrs.start).toBe(20)
    expect(doc.child(1).childCount).toBe(3)
    checkRoundTrip()
  })

  it.each([true, false])('aplica explicitamente o formato aos próximos números com atualização automática %s', auto => {
    open('<ol><li><p>Antes</p></li><li><p>Alvo</p><ol><li><p>Filho</p></li></ol></li></ol>\n\n' +
      '- Bullet\n\n- [x] Caixa isolada\n\n' +
      '<ol start="9"><li data-marker-style="upper-alpha" data-task-checked="true"><p>Numerada com caixa</p></li>' +
      '<li><p>Último</p></li></ol>\n\n<p data-indent="2"></p>\n\n20. Outro bloco', () => auto)
    caret('Alvo', 2)
    const original = editor.state.doc
    expect(renumberFromItem(editor, 7, 'lower-roman', true)).toBe(true)
    expect(markers()).toEqual(['1.', 'vii.', 'a.', '•', 'viii.', 'ix.', '20.'])
    expect(editor.view.dom.querySelector('li[data-checked="true"] p')?.textContent).toBe('Caixa isolada')
    expect(editor.view.dom.querySelector('li[data-task-checked="true"] > p')?.textContent).toBe('Numerada com caixa')
    expect(editor.state.selection.$from.parentOffset).toBe(2)
    const changed = editor.state.doc
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
    runEditorAction(editor, 'redo')
    expect(editor.state.doc.eq(changed)).toBe(true)
  })

  it('um valor sem formato no diálogo propaga o estilo efetivo do nível e termina no próximo pai', () => {
    open('1. Pai\n   1. Alvo\n   2. Irmão\n2. Próximo pai\n   1. Outro filho')
    caret('Irmão')
    applyMarkerStyle(editor, 'orderedList', 'upper-roman')
    caret('Alvo')
    expect(renumberFromItem(editor, 4, undefined, true)).toBe(true)
    expect(markers()).toEqual(['1.', 'd.', 'e.', '2.', 'a.'])
    checkRoundTrip()
  })

  it('com atualização desligada, a troca de família preserva os ordinais vizinhos e um reinício explícito', () => {
    open('7. Alfa\n8. Beta\n9. Gama\n10. Delta', () => false)
    caret('Delta')
    renumberFromItem(editor, 31)
    const original = editor.state.doc
    caret('Beta', 2)
    runEditorAction(editor, 'bulletList')
    expect(markers()).toEqual(['7.', '•', '9.', '31.'])
    runEditorAction(editor, 'orderedList')
    expect(editor.state.doc.eq(original)).toBe(true)
    caret('Gama', 2)
    runEditorAction(editor, 'bulletList')
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['7.', '8.', '9.', '31.'])
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.state.selection.$from.parentOffset).toBe(2)
    checkRoundTrip()
  })

  it.each([true, false])('recoloca o primeiro marcador de uma sequência que começava acima de um (automática %s)', auto => {
    open('7. Alfa\n8. Beta', () => auto)
    caret('Alfa', 2)
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual([auto ? '7.' : '8.'])
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['7.', '8.'])
    expect(editor.state.doc.childCount).toBe(1)
    checkRoundTrip()
  })

  it.each([true, false])('recolocar o número antes de um item de outro nível recupera o ordinal original (automática %s)', auto => {
    open('<ol start="7"><li data-item-indent="1"><p>Alfa</p><ul><li><p>Filha</p></li></ul></li>' +
      '<li><p>Beta</p></li></ol>', () => auto)
    const original = markers()
    caret('Alfa', 2)
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(original.slice(1))
    editor.commands.setContent(parseMarkdown(checkRoundTrip()))
    caret('Alfa', 2)
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(original)
    checkRoundTrip()
  })

  it('cada item mantém seu ordinal quando o recuo visual o exclui da seleção', () => {
    open('<ol start="3"><li><p>Alfa</p></li><li data-item-indent="1"><p>Filho</p></li><li><p>Beta</p></li></ol>')
    caret('Alfa')
    renumberFromItem(editor, 9)
    expect(markers()).toEqual(['9.', 'd.', '10.'])
    caret('Filho')
    expect(markerOrdinal(editor)).toBe(4)
    checkRoundTrip()
  })

  it('mantém os modelos independentes quando o ordinal na segunda lista precisa mudar', () => {
    open('3. Primeiro\n\n<!-- notarium:list-boundary -->\n\n1. Reinício\n2. Último')
    caret('Reinício')
    applyListFormat(editor, LEGAL_LIST_FORMAT)
    pick('Último')
    expect(groupNumbering(editor)).toEqual({ start: 3, count: 3, discontinuous: true })
    renumberMarkerGroup(editor)
    expect(markers()).toEqual(['3.', 'IV -', 'V -'])
    expect(editor.state.doc.childCount).toBe(2)
    checkRoundTrip()
  })

  it('renumera apenas os marcadores numerados escolhidos, preservando os estilos e o grupo no histórico', () => {
    open('1. Tema\n\n   5. Alfa\n   6. Beta\n      1. Neto\n   - Meio\n\n   2. Gama\n   3. Delta\n2. Outro\n\n   11. Filho')
    caret('Gama')
    applyMarkerStyle(editor, 'orderedList', 'upper-roman')
    pick('Meio')
    const before = editor.state.doc
    expect(markerOrdinal(editor)).toBeNull()
    expect(groupNumbering(editor)).toEqual({ start: 5, count: 4, discontinuous: true })
    expect(renumberMarkerGroup(editor)).toBe(true)
    expect(markers()).toEqual(['1.', 'e.', 'f.', 'i.', '◦', 'VII.', 'h.', '2.', 'k.'])
    const changed = editor.state.doc
    expect(hasPickedMarkers(editor.state)).toBe(true)
    expect(pickedLinePositions(editor.state).map(pos => changed.nodeAt(pos)?.textContent))
      .toEqual(['Alfa', 'Beta', 'Meio', 'Gama', 'Delta'])
    expect(editor.state.selection.$from.parent.textContent).toBe('Meio')
    expect(groupNumbering(editor)).toEqual({ start: 5, count: 4, discontinuous: false })
    expect(renumberMarkerGroup(editor)).toBe(true)
    expect(editor.state.doc).toBe(changed)
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(before)).toBe(true)
    runEditorAction(editor, 'redo')
    expect(editor.state.doc.eq(changed)).toBe(true)
    expect(hasPickedMarkers(editor.state)).toBe(true)
  })

  it('aceita nove dígitos e preserva na reabertura a continuação que passa a ter dez', () => {
    open('1. Primeiro\n2. Segundo')
    const before = editor.state.doc
    caret('Primeiro')
    for (const value of [0, -1, 1.5, NaN, Infinity, 1_000_000_000]) expect(renumberFromItem(editor, value)).toBe(false)
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(renumberFromItem(editor, 999_999_999)).toBe(true)
    expect(markers()).toEqual(['999999999.', '1000000000.'])
    const source = checkRoundTrip()
    editor.commands.setContent(parseMarkdown(source))
    caret('Segundo')
    expect(markerOrdinal(editor)).toBe(1_000_000_000)
    expect(renumberFromItem(editor, 1)).toBe(true)
    expect(markers()).toEqual(['999999999.', '1.'])
    checkRoundTrip()
  })

  it('exige um cursor em item numerado para definir o início ou um grupo numerado para corrigir', () => {
    open('Avulso\n\n- Marcado\n\n1. Fim')
    caret('Avulso')
    expect(markerOrdinal(editor)).toBeNull()
    expect(renumberFromItem(editor, 7)).toBe(false)
    caret('Marcado')
    expect(renumberFromItem(editor, 7)).toBe(false)
    expect(renumberMarkerGroup(editor)).toBe(false)
    expect(groupNumbering(editor)).toBeNull()
    editor.commands.selectAll()
    expect(markerOrdinal(editor)).toBeNull()
  })
})
