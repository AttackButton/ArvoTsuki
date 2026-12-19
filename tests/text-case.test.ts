import { getSchema } from '@tiptap/core'
import { history, redo, undo } from '@tiptap/pm/history'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { editorExtensions } from '../src/editor/schema'
import { textCaseTransaction } from '../src/editor/text-case'

const schema = getSchema(editorExtensions())
function open(markdown: string) {
  return EditorState.create({ doc: schema.nodeFromJSON(parseMarkdown(markdown)), plugins: [history()] })
}
function select(state: EditorState, anchor: number, head = anchor) {
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, anchor, head)))
}

describe('maiúsculas e minúsculas', () => {
  it.each([
    ['upper', 'AÇÃO E ÁGUA', 'SEGUNDA PALAVRA'],
    ['lower', 'ação e água', 'segunda palavra'],
    ['words', 'Ação E Água', 'Segunda Palavra'],
    ['lines', 'Ação e água', 'Segunda palavra'],
  ] as const)('%s considera palavras divididas entre marcas e preserva o texto de links e seu destino', (mode, first, second) => {
    const state = open('# a**ÇÃ**O E [áGUA](https://exemplo.org/MiSto)\n\n1. sEGUNDA pALAVRA')
    const { doc } = textCaseTransaction(state, mode, 'page')
    expect(doc.child(0).textContent).toBe(first)
    expect(doc.child(1).textContent).toBe(second)
    expect(doc.child(0).child(1).marks[0].type.name).toBe('bold')
    expect(doc.child(0).lastChild!.marks[0].attrs.href).toBe('https://exemplo.org/MiSto')
    expect(doc.child(1).type.name).toBe('orderedList')
    expect(schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it('reconhece quebras de linha explícitas e pontuação antes da primeira letra', () => {
    const state = open('… áGUA E sAL  \n“árVORE” E SOL\n\n```txt\n7. árVORE E sOL\n… oUTRA LINHA\n```')
    const { doc } = textCaseTransaction(state, 'lines', 'page')
    expect(doc.child(0).firstChild!.text).toBe('… Água e sal')
    expect(doc.child(0).lastChild!.text).toBe('“Árvore” e sol')
    expect(doc.child(1).textContent).toBe('7. Árvore e sol\n… Outra linha')
    expect(doc.child(1).attrs.language).toBe('txt')
  })

  it('respeita os limites reais da palavra e os caracteres escolhidos nas extremidades', () => {
    const state = select(open('PREFIXO dIREITO FINAL'), 4, 19)
    const { doc, selection } = textCaseTransaction(state, 'words', 'selection')
    expect(doc.textContent).toBe('PREfixo Direito FiNAL')
    expect([selection.anchor, selection.head]).toEqual([4, 19])
  })

  it('mantém a direção da seleção intercalada, inclusive quando uma letra vira duas', () => {
    let state = open('Straße **meio** ação ı')
    const parts = [{ from: 1, to: 7 }, { from: 13, to: 17 }]
    const selection = DisjointTextSelection.create(state.doc, parts, parts[0].from, false)
    state = state.apply(state.tr.setSelection(selection))
    state = state.apply(textCaseTransaction(state, 'upper', 'selection'))
    expect(state.doc.textContent).toBe('STRASSE meio AÇÃO ı')
    expect((state.selection as DisjointTextSelection).spans).toEqual([{ from: 1, to: 8 }, { from: 14, to: 18 }])
    expect([state.selection.anchor, state.selection.head]).toEqual([8, 1])
    expect(undo(state, tr => { state = state.apply(tr) })).toBe(true)
    expect(state.doc.textContent).toBe('Straße meio ação ı')
    expect(state.selection.eq(selection)).toBe(true)
    expect(redo(state, tr => { state = state.apply(tr) })).toBe(true)
    expect(state.doc.textContent).toBe('STRASSE meio AÇÃO ı')
  })

  it('restaura o cursor relativo ao caractere em uma ação na página toda', () => {
    const state = select(open('İris e ΟΣ 𐐀'), 10)
    const { doc, selection } = textCaseTransaction(state, 'lower', 'page')
    expect(doc.textContent).toBe('i\u0307ris e ος 𐐨')
    expect(selection.anchor).toBe(11)
  })

  it('o alcance das linhas inclui cada linha tocada e mantém as intermediárias intactas', () => {
    let state = open('uma linha  \nOutra linha  \núLTIMA linha')
    state = state.apply(state.tr.setSelection(DisjointTextSelection.create(state.doc, [
      { from: 2, to: 4 }, { from: 26, to: 27 },
    ], 27, true)))
    expect(textCaseTransaction(state, 'upper', 'lines').doc.firstChild!.content.content.map(n => n.text ?? '/'))
      .toEqual(['UMA LINHA', '/', 'Outra linha', '/', 'ÚLTIMA LINHA'])
    expect(textCaseTransaction(select(state, 12), 'upper', 'lines').doc.firstChild!.child(2).text).toBe('OUTRA LINHA')
    expect(textCaseTransaction(select(state, 12), 'upper', 'selection').docChanged).toBe(false)
  })

  it('selecionar só a quebra entre parágrafos inclui a linha onde ela começa', () => {
    const state = select(open('um\n\ndois'), 3, 5)
    expect(textCaseTransaction(state, 'upper', 'lines').doc.content.content.map(node => node.textContent))
      .toEqual(['UM', 'dois'])
    expect(textCaseTransaction(state, 'upper', 'selection').docChanged).toBe(false)
  })

  it('aplica as alterações às linhas escolhidas por clique e só muda texto dos marcadores no alcance das linhas', () => {
    let state = open('um\n\nsem alteração\n\ntrês')
    const positions: number[] = []
    state.doc.forEach((_, pos) => positions.push(pos))
    state = state.apply(setPickedLines(state.tr, [positions[2], positions[0]]))
    const tr = textCaseTransaction(state, 'upper', 'selection')
    expect(tr.doc.content.content.map(n => n.textContent)).toEqual(['UM', 'sem alteração', 'TRÊS'])
    expect(pickedLinePositions(state.apply(tr))).toEqual([positions[2], positions[0]])
    state = state.apply(setPickedLines(state.tr, [positions[0]], true))
    expect(textCaseTransaction(state, 'upper', 'selection').docChanged).toBe(false)
    expect(textCaseTransaction(state, 'upper', 'lines').doc.child(0).textContent).toBe('UM')
  })

  it('preserva vídeos, imagens e os bytes de um bloco Markdown literal', () => {
    const doc = schema.nodeFromJSON({ type: 'doc', content: [
      { type: 'rawMarkdown', attrs: { source: '<Custom>Texto</Custom>\n' } },
      { type: 'youtubeCard', attrs: { videoId: 'dQw4w9WgXcQ', title: 'Aula AbC', width: 520 } },
      { type: 'paragraph', content: [
        { type: 'image', attrs: { src: '../assets/img.png', alt: 'Legenda mista' } },
        { type: 'text', text: ' legenda' },
      ] },
    ] })
    const after = textCaseTransaction(EditorState.create({ doc }), 'upper', 'page').doc
    expect(after.child(0)).toBe(doc.child(0))
    expect(after.child(1)).toBe(doc.child(1))
    expect(after.child(2).firstChild).toBe(doc.child(2).firstChild)
    expect(after.child(2).textContent).toBe(' LEGENDA')
  })
})
