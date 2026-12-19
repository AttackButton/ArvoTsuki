import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import {
  applyBulletModelToSelection, applyListFormat, applyMarkerStyle, getListFormat, getNumberLevel, ListEditing,
  refreshListFormat, renumberFromItem, selectedMarkerStyle, toggleCurrentList,
} from '../src/editor/lists'
import { editorExtensions, sanitizeClipboardHTML } from '../src/editor/schema'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { numberMarker } from '../src/editor/number-marker'
import { contextClipboardContent } from '../src/editor/outline-clipboard'
import {
  BULLET_STYLES, CHESS_BULLETS, CHESS_2_BULLETS, CHESS_SUIT_BULLETS, decodeListFormat, encodeListFormat, FILLED_CHESS_BULLETS,
  isListFormat, LEGAL_LIST_FORMAT, previewBulletLevels, STANDARD_LIST_FORMAT, type ListFormat, type NumberStyle,
} from '../src/shared/list-format'

const chessVariants = [
  'chess-king-2', 'chess-queen-2', 'chess-pawn-2',
  'hollow-chess-king-2', 'hollow-chess-queen-2', 'hollow-chess-pawn-2',
]

let editor: Editor
function open(markdown: string, defaults = () => STANDARD_LIST_FORMAT, listMarkersByLevel?: () => boolean) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing.configure({ listFormat: defaults, listMarkersByLevel })],
    content: parseMarkdown(markdown),
  })
}
afterEach(() => editor?.destroy())
function labels() {
  return [...editor.view.dom.querySelectorAll<HTMLLIElement>('li[data-list-marker]')]
    .map((li) => li.dataset.listMarker)
}
function caret(text: string) {
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) editor.commands.setTextSelection(pos + 1)
  })
}

describe('marcadores por nível', () => {
  it.each<[NumberStyle, number, string]>([
    ['decimal', 0, '0.'], ['upper-roman', 14, 'XIV.'], ['lower-roman', 99, 'xcix.'],
    ['upper-alpha', 27, 'AA.'], ['lower-alpha', 52, 'az.'], ['ordinal', 4, '4º'],
    ['cardinal-words', 23, 'Vinte e três.'], ['ordinal-words', 12, 'Décimo segundo.'],
    ['decimal-leading-zero', 3, '03.'], ['roman-dash', 40, 'XL -'], ['alpha-paren', 27, 'aa)'],
    ['upper-roman', 4000, '4000.'],
  ])('%s em %i', (style, n, expected) => {
    expect(numberMarker(style, n)).toBe(expected)
  })

  it('usa preferências locais em Markdown comum e atualiza a exibição sem editar', () => {
    let format = STANDARD_LIST_FORMAT
    open('3. pai\n   1. filho\n      1. neto\n4. fim\n\n- avulso', () => format)
    const original = serializeMarkdown(editor.state.doc)
    expect(labels()).toEqual(['3.', 'a.', 'i.', '4.', '•'])
    format = { ...LEGAL_LIST_FORMAT, bullets: ['square', 'disc', 'circle', 'hollow-square'] }
    refreshListFormat(editor)
    expect(labels()).toEqual(['III -', 'a)', '1.', 'IV -', '▪'])
    expect(serializeMarkdown(editor.state.doc)).toBe(original)
  })

  it('alterna os marcadores herdados entre os níveis do modelo e o primeiro sem reescrever a nota', () => {
    let byLevel = true
    const format = encodeListFormat({ ...LEGAL_LIST_FORMAT, bullets: ['heart', 'club', 'spade', 'diamond'] })
    open('1. Pai\n   1. Filho\n\n<ul data-list-format="' + format + '"><li><p>Raiz</p><ul>' +
      '<li data-item-indent="1"><p>Recuo local</p></li><li data-marker-style="hollow-spade"><p>Fixo</p></li>' +
      '</ul></li></ul>', undefined, () => byLevel)
    const original = editor.state.doc
    const saved = serializeMarkdown(original)
    caret('Recuo local')
    expect(labels()).toEqual(['1.', 'a.', '♥', '♠', '♤'])
    byLevel = false
    refreshListFormat(editor)
    expect(labels()).toEqual(['1.', '1.', '♥', '♥', '♤'])
    expect(selectedMarkerStyle(editor, 'bulletList')).toBe('heart')
    expect(editor.state.doc).toBe(original)
    expect(serializeMarkdown(editor.state.doc)).toBe(saved)
    applyMarkerStyle(editor, 'bulletList', 'hollow-diamond')
    byLevel = true
    refreshListFormat(editor)
    expect(labels()).toEqual(['1.', 'a.', '♥', '♢', '♤'])
    applyMarkerStyle(editor, 'bulletList')
    expect(labels()).toEqual(['1.', 'a.', '♥', '♠', '♤'])
    expect(serializeMarkdown(editor.state.doc)).toBe(saved)
  })

  it.each([true, false])('aplica o ciclo ao recuo local de uma seleção parcial com níveis = %s', byLevel => {
    open('<ul><li data-item-indent="5"><p>Recuo</p></li><li><p>Vizinho</p></li></ul>', undefined, () => byLevel)
    caret('Recuo')
    const from = editor.state.selection.from
    editor.commands.setTextSelection({ from, to: from + 2 })
    expect(applyBulletModelToSelection(editor, ['heart', 'club', 'spade', 'diamond'])).toBe(true)
    expect(labels()).toEqual([byLevel ? '♣' : '♥', '•'])
    expect(applyBulletModelToSelection(editor, STANDARD_LIST_FORMAT.bullets)).toBe(true)
    expect(labels()).toEqual([byLevel ? '♢' : '•', '•'])
    expect(serializeMarkdown(editor.state.doc)).not.toMatch(/data-(marker-style|list-format)/)
  })

  it('o diálogo de contagem compara os formatos visíveis no nível real, inclusive sob modelo local', () => {
    open('<ol data-list-format="' + encodeListFormat(LEGAL_LIST_FORMAT) + '"><li><p>Raiz</p><ol>' +
      '<li><p>Um</p></li><li data-marker-style="roman-dash"><p>Dois</p></li>' +
      '<li data-marker-style="upper-alpha"><p>Três</p></li></ol></li><li><p>Fora</p></li></ol>', undefined, () => false)
    caret('Um')
    expect(selectedMarkerStyle(editor, 'orderedList')).toBe('roman-dash')
    expect(renumberFromItem(editor, 7)).toBe(true)
    expect(labels()).toEqual(['I -', 'VII -', 'VIII -', 'C.', 'II -'])
    expect(renumberFromItem(editor, 3, undefined, true)).toBe(true)
    expect(labels()).toEqual(['I -', 'III -', 'IV -', 'V -', 'II -'])
  })

  it('mostra o traço entre os pares de triângulos e recomeça o ciclo padrão no 12º nível', () => {
    const expected = ['•', '◦', '▪', '▫', '♦', '♢', '▶', '▷', '–', '▲', '△', '•']
    const markdown = expected.map((_, level) => '  '.repeat(level) + '- Nível ' + (level + 1)).join('\n')
    open(markdown)
    expect(labels()).toEqual(expected)
    const saved = serializeMarkdown(editor.state.doc)
    expect(saved).not.toContain('data-list-format')
    editor.commands.setContent(parseMarkdown(saved))
    expect(labels()).toEqual(expected)
  })

  it.each([
    { bullets: FILLED_CHESS_BULLETS, cycle: '♚♛♜♝♞♟' },
    { bullets: CHESS_BULLETS, cycle: '\uE000\uE001♜♝♞\uE002\uE003\uE004♖♗♘\uE005' },
    { bullets: CHESS_2_BULLETS, cycle: '♚♛♜♝♞♟♔♕♖♗♘♙' },
    { bullets: CHESS_SUIT_BULLETS, cycle: '\uE000\uE001♜♝♞\uE002♠♥♣♦' },
    { bullets: [...FILLED_CHESS_BULLETS, 'spade', 'heart', 'club', 'diamond'] as ListFormat['bullets'], cycle: '♚♛♜♝♞♟♠♥♣♦' },
  ])('aplica o ciclo $cycle e retoma o rei após o último nível ao colar e reabrir', ({ bullets, cycle }) => {
    const expected = [...cycle, cycle[0]]
    const format: ListFormat = { ...STANDARD_LIST_FORMAT, bullets }
    expect(previewBulletLevels(format)).toEqual(bullets)
    open(expected.map((_, level) => '  '.repeat(level) + '- Nível ' + (level + 1)).join('\n'))
    expect(applyListFormat(editor, format, 'bulletList')).toBe(true)
    expect(labels()).toEqual(expected)
    const saved = serializeMarkdown(editor.state.doc)
    expect(saved).toContain('data-list-format="' + encodeListFormat(format) + '"')
    editor.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
    expect(labels()).toEqual(expected)
    editor.commands.setContent(parseMarkdown(saved))
    expect(getListFormat(editor)).toEqual(format)
    expect(labels()).toEqual(expected)
  })

  it('mantém a quantidade de níveis na prévia dos modelos personalizados de xadrez', () => {
    const cycles: ListFormat['bullets'][] = [
      ['dash', 'club', 'circle', 'chess-knight', 'diamond', 'heart'],
      ['dash', 'club', 'circle', 'chess-queen-2', 'diamond', 'heart'],
      ['disc', 'circle', 'heart', 'diamond', 'club', 'dash', 'square', 'spade', 'hollow-square', 'hollow-chess-king'],
      ['disc', 'circle', 'heart', 'diamond', 'club', 'dash', 'square', 'spade', 'hollow-square', 'hollow-chess-king-2'],
      ['disc', 'circle', 'heart', 'diamond', 'club', 'dash', 'square', 'spade', 'hollow-square', 'dash', 'disc', 'circle'],
    ]
    for (const bullets of cycles) expect(previewBulletLevels({ ...STANDARD_LIST_FORMAT, bullets })).toEqual(bullets)
  })

  it('copia o estilo Xadrez em HTML e a peça Unicode correspondente em texto simples', () => {
    open('<ul>' + chessVariants.map(style => '<li data-marker-style="' + style + '"><p>' + style + '</p></li>').join('') + '</ul>')
    for (const [i, style] of chessVariants.entries()) {
      caret(style)
      const { html, text } = contextClipboardContent(editor.view)
      expect(html).toContain('data-marker-style="' + style + '"')
      expect(text).toBe('♚♛♟♔♕♙'[i] + ' ' + style)
    }
  })

  it.each([
    ['circle square hollow-square disc', '◦▪▫•◦▪▫•◦▪▫'],
    ['circle square hollow-square disc heart club', '◦▪▫•♥♣◦▪▫•♥'],
    ['circle square hollow-square disc heart club triangle-right hollow-triangle-right triangle-up hollow-triangle-up', '◦▪▫•♥♣▶▷▲△◦'],
  ])('mantém o ciclo antigo "%s" na prévia e ao reabrir', (cycle, glyphs) => {
    const legacy = 'decimal lower-alpha lower-roman ' + cycle + ' left 0.35'
    const items = Array.from(glyphs, (_, level) =>
      '<li data-item-indent="' + level + '"><p>Nível ' + (level + 1) + '</p></li>')
    open('<ul data-list-format="' + legacy + '">' + items.join('') + '</ul>')
    const expected = [...glyphs]
    expect(previewBulletLevels(getListFormat(editor)).map(style => BULLET_STYLES[style])).toEqual(expected)
    expect(labels()).toEqual(expected)
    const saved = serializeMarkdown(editor.state.doc)
    expect(saved).toContain('data-list-format="' + legacy + '"')
    editor.commands.setContent(parseMarkdown(saved))
    expect(labels()).toEqual(expected)
  })

  it('conserva naipes, triângulos, traço e peças de xadrez ao colar HTML e reabrir a nota em Markdown', () => {
    const styles = [
      'spade', 'hollow-spade', 'heart', 'hollow-heart', 'club', 'hollow-club', 'diamond', 'hollow-diamond',
      'triangle-right', 'hollow-triangle-right', 'dash', 'triangle-up', 'hollow-triangle-up', ...CHESS_2_BULLETS,
      ...chessVariants,
    ]
    const expected = [...'♠♤♥♡♣♧♦♢▶▷–▲△♚♛♜♝♞♟♔♕♖♗♘♙\uE000\uE001\uE002\uE003\uE004\uE005']
    const html = '<ul>' + styles.map(style => '<li data-marker-style="' + style + '"><p>Item</p></li>').join('') + '</ul>'
    open('')
    editor.commands.setContent(sanitizeClipboardHTML(html))
    expect(labels()).toEqual(expected)
    const saved = serializeMarkdown(editor.state.doc)
    for (const style of styles) expect(saved).toContain('data-marker-style="' + style + '"')
    editor.commands.setContent(parseMarkdown(saved))
    expect(labels()).toEqual(expected)
  })

  it('aceita o modelo de doze níveis com os identificadores de formato mais longos', () => {
    const longest = 'hollow-triangle-right'
    const format: ListFormat = {
      numbers: ['decimal-leading-zero', 'decimal-leading-zero', 'decimal-leading-zero'],
      bullets: [longest, longest, longest, longest, longest, longest, longest, longest, longest, longest, longest, longest],
      align: 'right', gapCm: 0.95,
    }
    expect(decodeListFormat(encodeListFormat(format))).toEqual(format)
  })

  it('rejeita modelos com quantidades de níveis desconhecidas', () => {
    for (const length of [3, 5, 7, 8, 9, 13]) {
      const bullets = Array(length).fill('disc')
      expect(isListFormat({ ...STANDARD_LIST_FORMAT, bullets })).toBe(false)
      expect(decodeListFormat('decimal lower-alpha lower-roman ' + bullets.join(' ') + ' right 0.2')).toBeNull()
    }
  })

  it.each([true, false])('o botão de bullets herda o glifo na linha vazia conforme a presença de um bullet acima (%s)', above => {
    const lower = '<ul><li data-marker-style="hollow-square"><p>Abaixo</p></li></ul>'
    const upper = '<ul><li data-marker-style="square"><p>Acima</p></li></ul>'
    open((above ? upper + '\n\n' : '') + '<p></p>\n\n' + lower)
    caret('')
    expect(toggleCurrentList(editor, 'bulletList')).toBe(true)
    expect(labels()).toEqual(above ? ['▪', '▪', '▫'] : ['▫', '▫'])
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it('o botão de bullets procura o próximo bullet do mesmo nível ao atravessar texto e numeração', () => {
    open('<p></p>\n\n<p data-indent="1">Observação</p>\n\n' +
      '8. Número\n\n<ul><li data-item-indent="2" data-marker-style="circle"><p>Detalhe</p></li>' +
      '<li data-marker-style="square"><p>Próximo</p></li></ul>')
    caret('')
    expect(toggleCurrentList(editor, 'bulletList')).toBe(true)
    expect(labels()).toEqual(['▪', '8.', '◦', '▪'])
  })

  it('mede a mesma coluna para o bullet e a caixa avulsa ao mudar o alinhamento e o espaçamento da lista', () => {
    let format: ListFormat = { ...STANDARD_LIST_FORMAT, gapCm: 1, align: 'left' }
    open('- Marcador\n\nSeparação\n\n- [ ] Tarefa', () => format)
    const source = serializeMarkdown(editor.state.doc)
    function sameColumn() {
      const [normal, task] = editor.view.dom.querySelectorAll('ul')
      expect(task.dataset.type).toBe('taskList')
      expect(task.dataset.markerAlign).toBe(format.align)
      for (const prop of ['--folio-marker-width', '--folio-marker-gap']) {
        expect(normal.style.getPropertyValue(prop)).not.toBe('')
        expect(task.style.getPropertyValue(prop)).toBe(normal.style.getPropertyValue(prop))
      }
    }
    sameColumn()
    format = { ...format, gapCm: .35, align: 'right' }
    refreshListFormat(editor)
    sameColumn()
    expect(serializeMarkdown(editor.state.doc)).toBe(source)
  })

  it('restaura o modelo na reabertura, no histórico e em sublistas', () => {
    open('8. tema\n   1. ramo\n9. final')
    caret('tema')
    const original = editor.state.doc
    expect(applyListFormat(editor, LEGAL_LIST_FORMAT)).toBe(true)
    expect(labels()).toEqual(['VIII -', 'a)', 'IX -'])
    const encoded = encodeListFormat(LEGAL_LIST_FORMAT)
    const markdown = serializeMarkdown(editor.state.doc)
    expect(markdown).toContain('data-list-format="' + encoded + '"')
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    editor.commands.setContent(parseMarkdown(markdown))
    caret('ramo')
    expect(getListFormat(editor)).toEqual(LEGAL_LIST_FORMAT)
    expect(getNumberLevel(editor)).toBe(1)
    expect(labels()).toEqual(['VIII -', 'a)', 'IX -'])
  })

  it('troca somente o marcador da linha no cursor e preserva o modelo dos filhos e irmãos na reabertura', () => {
    open('7. Antes\n8. Tema\n   1. Filho\n9. Depois')
    caret('Tema')
    applyListFormat(editor, LEGAL_LIST_FORMAT)
    const original = editor.state.doc
    expect(selectedMarkerStyle(editor, 'orderedList')).toBe('roman-dash')
    expect(applyMarkerStyle(editor, 'orderedList', 'upper-alpha')).toBe(true)
    expect(labels()).toEqual(['VII -', 'H.', 'a)', 'IX -'])
    expect(selectedMarkerStyle(editor, 'orderedList')).toBe('upper-alpha')
    const formatted = editor.state.doc
    const source = serializeMarkdown(formatted)
    expect(source.match(/data-marker-style=/g)).toHaveLength(1)
    expect(source).toContain('<li data-marker-style="upper-alpha"><p>Tema</p>')
    editor.commands.undo()
    expect(editor.state.doc.eq(original)).toBe(true)
    editor.commands.redo()
    expect(editor.state.doc.eq(formatted)).toBe(true)
    editor.commands.setContent(parseMarkdown(source))
    expect(editor.state.doc.eq(formatted)).toBe(true)
    caret('Tema')
    expect(applyMarkerStyle(editor, 'orderedList')).toBe(true)
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('mantém o ordinal e o formato dos irmãos ao converter somente o item do cursor', () => {
    open('7. Antes\n8. Tema\n   1. Filho\n9. Depois')
    caret('Depois')
    applyMarkerStyle(editor, 'orderedList', 'upper-alpha')
    caret('Tema')
    applyMarkerStyle(editor, 'bulletList', 'square')
    expect(labels()).toEqual(['7.', '▪', 'a.', 'I.'])
    expect(editor.state.doc.child(2).attrs.start).toBe(9)
    expect(editor.state.selection.$from.parent.textContent).toBe('Tema')
    expect(selectedMarkerStyle(editor, 'bulletList')).toBe('square')
    expect(selectedMarkerStyle(editor, 'orderedList')).toBeNull()
    const formatted = editor.state.doc
    editor.commands.setContent(parseMarkdown(serializeMarkdown(formatted)))
    expect(editor.state.doc.eq(formatted)).toBe(true)
    editor.commands.selectAll()
    expect(selectedMarkerStyle(editor, 'bulletList')).toBeNull()
  })

  it('Enter continua o formato do item anterior e só grava o novo marcador depois da digitação', () => {
    open('7. Tema\n8. Depois')
    caret('Tema')
    applyMarkerStyle(editor, 'orderedList', 'upper-roman')
    editor.commands.setTextSelection(editor.state.selection.$from.end())
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(editor.view.dom.querySelector<HTMLElement>('[data-pending-marker]')?.dataset.pendingMarker).toBe('VIII.')
    expect(serializeMarkdown(editor.state.doc).match(/data-marker-style=/g)).toHaveLength(1)
    editor.commands.insertContent('Novo')
    expect(labels()).toEqual(['VII.', 'VIII.', '8.'])
    const confirmed = editor.state.doc
    editor.commands.setContent(parseMarkdown(serializeMarkdown(confirmed)))
    expect(editor.state.doc.eq(confirmed)).toBe(true)
  })

  it('mostra a sequência mista e aplica a escolha explícita mesmo quando coincide com a preferência', () => {
    let format = STANDARD_LIST_FORMAT
    open('1. Primeiro\n2. Segundo', () => format)
    caret('Primeiro')
    applyMarkerStyle(editor, 'orderedList', 'upper-alpha')
    editor.commands.selectAll()
    expect(selectedMarkerStyle(editor, 'orderedList')).toBeNull()
    applyMarkerStyle(editor, 'orderedList', 'decimal')
    format = LEGAL_LIST_FORMAT
    refreshListFormat(editor)
    expect(labels()).toEqual(['1.', '2.'])
    expect(selectedMarkerStyle(editor, 'orderedList')).toBe('decimal')
    applyMarkerStyle(editor, 'orderedList')
    expect(labels()).toEqual(['I -', 'II -'])
    expect(serializeMarkdown(editor.state.doc)).not.toContain('data-marker-style')
  })

  it('valida a família e o elemento do marcador no Markdown e na colagem', () => {
    for (const html of [
      '<ol><li data-marker-style="square"><p>A</p></li></ol>',
      '<ul><li data-marker-style="upper-alpha"><p>A</p></li></ul>',
      '<ol><li data-marker-style="constructor"><p>A</p></li></ol>',
      '<ul data-type="taskList"><li data-checked="false" data-marker-style="disc"><p>A</p></li></ul>',
      '<p data-marker-style="decimal">A</p>',
    ]) {
      expect(parseMarkdown(html).content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source: html } })
      expect(sanitizeClipboardHTML(html)).not.toContain('data-marker-style')
    }
    const valid = '<ul><li data-marker-style="hollow-square"><p>A</p></li></ul>'
    expect(sanitizeClipboardHTML(valid)).toContain('data-marker-style="hollow-square"')
    const task = sanitizeClipboardHTML(valid.replace('<p>A', '<p><input type="checkbox">A'))
    expect(task).toContain('data-type="taskList"')
    expect(task).not.toContain('data-marker-style')
    open('Antes')
    editor.commands.setContent(sanitizeClipboardHTML(valid))
    expect(labels()).toEqual(['▫'])
    expect(serializeMarkdown(editor.state.doc)).toContain('data-marker-style="hollow-square"')
    expect(applyMarkerStyle(editor, 'bulletList', 'decimal')).toBe(false)
  })

  it('permite aplicar uma sequência ao texto em um único comando', () => {
    open('Um parágrafo')
    const format: ListFormat = { ...STANDARD_LIST_FORMAT, numbers: ['upper-alpha', 'decimal', 'ordinal'] }
    applyListFormat(editor, format)
    expect(labels()).toEqual(['A.'])
    expect(editor.state.selection.$from.parent.textContent).toBe('Um parágrafo')
    editor.commands.undo()
    expect(labels()).toEqual([])
  })

  it('formata linhas avulsas preservando a seleção e o texto que ficou entre elas', () => {
    open('A\n\nB\n\nC')
    editor.view.dispatch(setPickedLines(editor.state.tr, [0, 6]))
    applyListFormat(editor, LEGAL_LIST_FORMAT)
    expect(labels()).toEqual(['I -', 'I -'])
    expect(pickedLinePositions(editor.state).map((pos) => editor.state.doc.nodeAt(pos)?.textContent))
      .toEqual(['A', 'C'])
    expect(editor.state.doc.child(1).textContent).toBe('B')
    expect(editor.state.doc.child(1).type.name).toBe('paragraph')
  })

  it('preserva o glifo e o modelo em conversões e ciclos de gravação', () => {
    open('- início\n- final')
    caret('final')
    const format: ListFormat = { ...LEGAL_LIST_FORMAT, bullets: ['square', 'circle', 'disc', 'hollow-square'] }
    applyListFormat(editor, format, 'bulletList')
    expect(labels()).toEqual(['▪', '▪'])
    editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.state.doc)))
    expect(labels()).toEqual(['▪', '▪'])
    caret('final')
    applyListFormat(editor, format)
    expect(labels()).toEqual(['▪', 'I -'])
  })

  it('recupera a fonte incompatível e aceita apenas atributos validados na colagem', () => {
    const invalid = '<ol data-list-format="incompatível"><li><p>original</p></li></ol>'
    expect(parseMarkdown(invalid).content?.[0].type).toBe('rawMarkdown')
    expect(sanitizeClipboardHTML(invalid)).not.toContain('data-list-format')
    const encoded = encodeListFormat(LEGAL_LIST_FORMAT)
    expect(sanitizeClipboardHTML(invalid.replace('incompatível', encoded))).toContain(encoded)
    expect(decodeListFormat(encoded)).toEqual(LEGAL_LIST_FORMAT)
    for (const patch of [{ numbers: ['constructor', 'decimal', 'decimal'] }, { gapCm: 3 }, { gapCm: 0.03 }, { unknown: true }])
      expect(isListFormat({ ...STANDARD_LIST_FORMAT, ...patch })).toBe(false)
  })
})
