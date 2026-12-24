import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { createDragMovement } from '../src/editor/drag-movement'
import { hiddenHeadingSections, readHeadingFolds, restoreHeadingFolds } from '../src/editor/heading-fold'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

let editor: Editor
afterEach(() => editor.destroy())
function at(label: string) {
  let pos = -1
  editor.state.doc.descendants((node, offset) => {
    if (node.isTextblock && node.textContent === label) pos = offset
  })
  expect(pos, label).toBeGreaterThanOrEqual(0)
  return pos
}
function open(markdown: string, labels: string[]) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    content: parseMarkdown(markdown), editorProps: { handleScrollToSelection: () => true } })
  for (const label of labels) {
    const toggle = [...editor.view.dom.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')]
      .find(button => button.title.endsWith(': ' + label))
    expect(toggle, label).toBeDefined()
    toggle!.click()
  }
}
function select(label: string, to = label) {
  const { doc, tr } = editor.state
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, at(label) + 2, at(to) + 2)))
}
const closed = () => hiddenHeadingSections(editor.state).map(({ node }) => node.textContent)
const hidden = () => [...editor.view.dom.querySelectorAll('.heading-fold-hidden')].map(el => el.textContent).join('')
const rows = () => editor.state.doc.content.content.map(node => node.textContent)

it.each([false, true])('Alt+↓ e ↑ atravessam uma linha visível por vez com ramos aninhados, vizinha fechada %s', folded => {
  open('Antes\n\n## Plano\n\nTexto\n\n### Sub\n\n- #### Raiz\n  - Folha\n\n## Outra\n\nCorpo\n\n## Fim',
    ['Raiz', 'Sub', 'Plano', ...(folded ? ['Outra'] : [])])
  select('Plano')
  const before = editor.state
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  const moved = editor.state
  expect(moved.doc.textContent).toBe(folded ? 'AntesOutraCorpoPlanoTextoSubRaizFolhaFim' :
    'AntesOutraPlanoTextoSubRaizFolhaCorpoFim')
  expect(moved.selection.head).toBe(at('Plano') + 2)
  expect(closed()).toEqual([...(folded ? ['Outra'] : []), 'Plano', 'Sub', 'Raiz'])
  expect(hidden()).toBe((folded ? 'Corpo' : '') + 'TextoSubRaizFolha')
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(before))
  expect(runEditorAction(editor, 'redo')).toBe(true)
  expect(editor.state.selection.eq(moved.selection)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(moved))
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  restoreHeadingFolds(editor.view, readHeadingFolds(editor.state).filter(pos => pos !== at('Plano')))
  expect(hidden()).toBe('RaizFolha' + (folded ? 'Corpo' : ''))
})

it('a seleção manual de uma seção aberta atravessa um título fechado sem separar o corpo', () => {
  open('## A\n\nUm\n\n## B\n\nDois\n\n### Sub\n\nTrês\n\n## C', ['A'])
  select('B', 'Três')
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.textContent).toBe('BDoisSubTrêsAUmC')
  expect(hidden()).toBe('Um')
  expect(editor.state.selection.anchor).toBe(at('B') + 2)
  expect(editor.state.selection.head).toBe(at('Três') + 2)
})

it.each([false, true])('move uma linha vazia por vez sem incorporar texto, vizinha fechada %s', folded => {
  open('## A\n\nUm\n\n<p></p>\n\n<p></p>\n\n## B\n\nDois\n\n### Sub\n\nTrês\n\n<p></p>',
    ['A', ...(folded ? ['B'] : [])])
  select('A')
  const before = editor.state
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(rows()).toEqual(['', 'A', 'Um', '', 'B', 'Dois', 'Sub', 'Três', ''])
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(rows()).toEqual(['', '', 'A', 'Um', 'B', 'Dois', 'Sub', 'Três', ''])
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(rows()).toEqual(folded ? ['', '', 'B', 'Dois', 'Sub', 'Três', 'A', 'Um', ''] :
    ['', '', 'B', 'A', 'Um', 'Dois', 'Sub', 'Três', ''])
  expect(hidden()).toBe((folded ? 'DoisSubTrês' : '') + 'Um')
  expect(editor.state.selection.head).toBe(at('A') + 2)
  for (let i = 0; i < 3; i++) expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(before))
})

it('a alça alcança cada linha entre dois títulos e mantém o texto externo visível ao desfazer e refazer', () => {
  open('## A\n\nUm\n\n<p></p>\n\n<p></p>\n\n## B\n\nDois\n\n<p></p>', ['A', 'B'])
  const [a, b] = hiddenHeadingSections(editor.state)
  editor.view.dispatch(editor.state.tr.insertText('Fim', b.end + 1).insertText('Livre', a.end + 1))
  select('B')
  const before = editor.state
  const plan = createDragMovement(editor, before.selection, false)
  expect(plan.plan(-1, 0).transaction.doc.textContent).toBe('AUmLivreBDoisFim')
  expect(plan.plan(-2, 0).transaction.doc.textContent).toBe('AUmBDoisLivreFim')
  const move = plan.plan(-3, 0)
  expect(move.rows).toBe(-4)
  editor.view.dispatch(move.transaction)
  expect(rows()).toEqual(['B', 'Dois', 'A', 'Um', 'Livre', '', 'Fim'])
  expect(hidden()).toBe('DoisUm')
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(hidden()).toBe('UmDois')
  expect(runEditorAction(editor, 'redo')).toBe(true)
  expect(hidden()).toBe('DoisUm')
  for (let i = 0; i < 3; i++) expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(hidden()).toBe('UmDois')
})

it.each([false, true])('leva os espaços selecionados antes e depois do título, seleção invertida %s', reverse => {
  open('<p></p>\n\n## A\n\nUm\n\n<p></p>\n\n<p></p>\n\n## B\n\nDois', ['A', 'B'])
  const end = hiddenHeadingSections(editor.state)[0].end + 1
  const { doc, tr } = editor.state
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, reverse ? end : 1, reverse ? 1 : end)))
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(rows()).toEqual(['', '', 'A', 'Um', '', 'B', 'Dois'])
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(rows()).toEqual(['', 'B', 'Dois', '', 'A', 'Um', ''])
  expect(hidden()).toBe('DoisUm')
  const { selection } = editor.state
  expect(selection.anchor > selection.head).toBe(reverse)
  expect(editor.state.doc.textBetween(selection.from, selection.to, '|')).toBe('|A|Um|')
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it('uma linha vazia selecionada pode ficar imediatamente depois de outro título fechado', () => {
  open('## A\n\nUm\n\n## B\n\nDois\n\n<p></p>\n\n## C\n\nTrês', ['A', 'B', 'C'])
  const { doc, tr } = editor.state
  const blank = hiddenHeadingSections(editor.state)[1].end + 1
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, blank, at('C') + 2)))
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(rows()).toEqual(['A', 'Um', '', 'C', 'Três', 'B', 'Dois'])
  expect(hidden()).toBe('UmTrêsDois')
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it('um subtítulo criado fora da seção não troca de lugar com outro ainda oculto', () => {
  open('# Capítulo\n\n## Interno\n\nDetalhe\n\n<p></p>', ['Capítulo'])
  const pos = hiddenHeadingSections(editor.state)[0].end
  const tr = editor.state.tr.setNodeMarkup(pos, editor.schema.nodes.heading, { level: 2 })
  editor.view.dispatch(tr.insertText('Externo', pos + 1))
  select('Externo')
  const before = editor.state
  expect(hidden()).toBe('InternoDetalhe')
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(rows()).toEqual(['Externo', 'Capítulo', 'Interno', 'Detalhe'])
  expect(hidden()).toBe('InternoDetalhe')
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
})

it('uma seleção iniciada no texto anterior inclui a seção e atravessa uma linha solta', () => {
  open('Antes\n\n## A\n\nUm\n\n<p></p>\n\n## B\n\nDois', ['A', 'B'])
  select('Antes', 'A')
  const before = editor.state
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(rows()).toEqual(['', 'Antes', 'A', 'Um', 'B', 'Dois'])
  expect(hidden()).toBe('UmDois')
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
})

it('troca a seção inteira e pula o corpo quando a seleção invertida vizinha atravessa o título', () => {
  open('Antes\n\n## Tema\n\nUm\n\nDois\n\n## Meio\n\nFim', ['Tema'])
  select('Tema')
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.textContent).toBe('TemaUmDoisAntesMeioFim')
  select('Meio', 'Antes')
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.textContent).toBe('AntesMeioTemaUmDoisFim')
  expect(editor.state.selection.anchor).toBe(at('Meio') + 2)
  expect(editor.state.selection.head).toBe(at('Antes') + 2)
  expect(hidden()).toBe('UmDois')
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(editor.state.doc.textContent).toBe('TemaUmDoisAntesMeioFim')
  expect(hidden()).toBe('UmDois')
})

it.each(['Pai', 'Fim'])('troca título numerado com o irmão sem entrar no ramo recolhido, cursor em %s', label => {
  open('7. ## Pai\n   - ### Filho\n     - Neto\n8. ## Fim', ['Filho', 'Pai'])
  select(label)
  const before = editor.state.doc
  expect(runEditorAction(editor, label === 'Pai' ? 'moveLineDown' : 'moveLineUp')).toBe(true)
  expect(editor.state.doc.textContent).toBe('FimPaiFilhoNeto')
  expect(editor.state.doc.firstChild!.attrs.start).toBe(7)
  expect(closed()).toEqual(['Pai', 'Filho'])
  expect(hidden()).toBe('FilhoNeto')
  expect(editor.state.selection.head).toBe(at(label) + 2)
  expect(parseDocument(serializeMarkdown(editor.state.doc), editor.schema).eq(editor.state.doc)).toBe(true)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(closed()).toEqual(['Pai', 'Filho'])
})

it.each([
  ['7. ## Plano\n   - Filho', 'Livre'],
  ['- ## Plano\n  - Filho', 'Plano'],
  ['<div data-notarium="unmarked-item"><h2>Plano</h2><ul><li><p>Filho</p></li></ul></div>', 'Plano'],
])('troca um título comum com %s levando também os parágrafos externos ao item', (marked, folded) => {
  open('## Livre\n\nCorpo\n\n' + marked + '\n\nDetalhe\n\n### Sub\n\nMais\n\n## Fim', [folded])
  select('Plano', 'Mais')
  const before = editor.state
  if (folded === 'Plano') {
    expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
    expect(editor.state.doc.textContent).toBe('LivrePlanoFilhoDetalheSubMaisCorpoFim')
    expect(hidden()).toBe('FilhoDetalheSubMais')
  }
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.textContent).toBe('PlanoFilhoDetalheSubMaisLivreCorpoFim')
  expect(editor.state.selection.anchor).toBe(at('Plano') + 2)
  expect(editor.state.selection.head).toBe(at('Mais') + 2)
  expect(closed()).toEqual([folded])
  expect(hidden()).toBe(folded === 'Plano' ? 'FilhoDetalheSubMais' : 'Corpo')
  expect(runEditorAction(editor, 'undo')).toBe(true)
  if (folded === 'Plano') expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(before))
  expect(runEditorAction(editor, 'redo')).toBe(true)
  expect(closed()).toEqual([folded])
  select('Plano', 'Mais')
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(closed()).toEqual([folded])
})

it('troca duas seções irmãs aninhadas sem deslocar o pai nem o título externo', () => {
  open('- Pai\n  - ## Plano\n    - Texto\n  - ## Outro\n    - Filho\n\n## Fim', ['Plano'])
  select('Plano')
  const before = editor.state.doc
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(editor.state.doc.firstChild!.firstChild!.textContent).toBe('PaiOutroFilhoPlanoTexto')
  expect(editor.state.doc.lastChild!.textContent).toBe('Fim')
  expect(hidden()).toBe('Texto')
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it.each([
  '- Pai\n  - ## Plano\n    - Texto\n\nFora\n\n## Fim',
  '## Plano\n\nTexto\n\n- Pai\n  - ## Outro\n    - Filho\n\n## Fim',
])('não troca seções quando a troca separaria um subitem do pai em %s', markdown => {
  open(markdown, ['Plano'])
  select('Plano')
  const before = editor.state
  expect(runEditorAction(editor, 'moveLineDown')).toBe(false)
  expect(editor.state.doc).toBe(before.doc)
  expect(closed()).toEqual(['Plano'])
})

it.each(['Pai', 'Irmão'])('move uma linha visível por vez com parágrafos fora dos marcadores e %s fechado', label => {
  open('- ## Pai\n\n<p data-indent="1">Um</p>\n\n- ## Irmão\n\n<p data-indent="1">Dois</p>\n\n## Fim', [label])
  select(label)
  const down = label === 'Pai'
  expect(runEditorAction(editor, down ? 'moveLineDown' : 'moveLineUp')).toBe(true)
  expect(editor.state.doc.textContent).toBe(down ? 'IrmãoPaiUmDoisFim' : 'PaiIrmãoDoisUmFim')
  expect(hidden()).toBe(down ? 'Um' : 'Dois')
  expect(runEditorAction(editor, down ? 'moveLineDown' : 'moveLineUp')).toBe(true)
  expect(editor.state.doc.textContent).toBe('IrmãoDoisPaiUmFim')
  expect(hidden()).toBe(down ? 'Um' : 'Dois')
  for (let i = 0; i < 2; i++) expect(runEditorAction(editor, down ? 'moveLineUp' : 'moveLineDown')).toBe(true)
  expect(editor.state.doc.textContent).toBe('PaiUmIrmãoDoisFim')
  expect(hidden()).toBe(down ? 'Um' : 'Dois')
})

it('não separa um subtítulo do pai e permite mover a seção seguinte quando ambos estão fechados', () => {
  open('- ## Pai\n  - ### Filho\n    - Neto\n- ## Outro\n  - Detalhe', ['Filho', 'Outro'])
  select('Outro')
  const before = editor.state
  expect(runEditorAction(editor, 'moveLineUp')).toBe(false)
  expect(editor.state).toBe(before)
  restoreHeadingFolds(editor.view, [at('Pai'), at('Filho'), at('Outro')])
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(editor.state.doc.textContent).toBe('OutroDetalhePaiFilhoNeto')
  expect(hidden()).toBe('DetalheFilhoNeto')
  expect(closed()).toEqual(['Outro', 'Pai', 'Filho'])
  restoreHeadingFolds(editor.view, [at('Outro'), at('Filho')])
  expect(hidden()).toBe('DetalheNeto')
})

it('Ctrl+T duas vezes não permite ao título fechado capturar texto fora da citação', () => {
  open('> ## Plano\n>\n> Um\n>\n> ## Outro\n>\n> Dois\n\nFora', ['Plano'])
  select('Plano')
  runEditorAction(editor, 'expandSelection')
  runEditorAction(editor, 'expandSelection')
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(editor.state.doc.textContent).toBe('OutroPlanoUmDoisFora')
  expect(hidden()).toBe('Um')
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(editor.state.doc.textContent).toBe('OutroDoisPlanoUmFora')
  expect(runEditorAction(editor, 'moveLineDown')).toBe(false)
  expect(editor.state.doc.lastChild!.textContent).toBe('Fora')
  expect(hidden()).toBe('Um')
})

it('não coloca texto recuado dentro de um título fechado com marcador', () => {
  open('<p data-indent="1">Livre</p>\n\n- ## Pai\n  - Filho', ['Pai'])
  select('Livre')
  const before = editor.state
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(rows()).toEqual(['PaiFilho', 'Livre'])
  expect(hidden()).toBe('Filho')
  expect(editor.state.doc.lastChild!.attrs.indent).toBe(1)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(before))
})

it('mover a linha vizinha não acrescenta texto ao título fechado que ficou parado', () => {
  open('## Plano\n\nTexto\n\n## Fim\n\nLivre', ['Plano'])
  select('Livre')
  expect(runEditorAction(editor, 'moveLineUp')).toBe(true)
  expect(rows()).toEqual(['Plano', 'Texto', 'Livre', 'Fim'])
  expect(hidden()).toBe('Texto')
})

it('o arraste salta uma seção recolhida mesmo nas prévias longas e desfaz em um passo', () => {
  open('Antes\n\n## Tema\n\nUm\n\nDois\n\n## A\n\nB\n\nC\n\nFim', ['Tema'])
  select('Antes')
  const before = editor.state
  const planner = createDragMovement(editor, before.selection, true)
  const near = planner.plan(1, 0)
  expect(near.rows).toBe(3)
  expect(near.transaction.doc.textContent).toBe('TemaUmDoisAntesABCFim')
  const far = planner.plan(6, 0)
  expect(far.rows).toBe(6)
  expect(far.transaction.doc.textContent).toBe('TemaUmDoisABCAntesFim')
  expect(editor.state).toBe(before)
  editor.view.dispatch(far.transaction)
  expect(hidden()).toBe('UmDois')
  expect(editor.state.selection.head).toBe(at('Antes') + 2)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(before))
})

it('o arraste diagonal mantém o vínculo dos recolhimentos que trocaram de ordem', () => {
  open('## A\n\nTexto\n\n### Sub\n\nDetalhe\n\n## B\n\nCorpo\n\n## C', ['Sub', 'A', 'B'])
  select('A')
  const before = editor.state
  const result = createDragMovement(editor, before.selection, false).plan(2, 1)
  expect(result).toMatchObject({ rows: 2, indent: 1 })
  editor.view.dispatch(result.transaction)
  expect(editor.state.doc.textContent).toBe('BCorpoATextoSubDetalheC')
  expect(editor.state.doc.content.content.map(node => node.attrs.indent)).toEqual([0, 0, 1, 1, 1, 1, 0])
  expect(closed()).toEqual(['B', 'A', 'Sub'])
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(before))
  expect(runEditorAction(editor, 'redo')).toBe(true)
  expect(closed()).toEqual(['B', 'A', 'Sub'])
})

it('arrastar a seção selecionada com Ctrl+T mantém o corpo externo e o marcador da próxima seção', () => {
  open('4. ## A\n\nTexto\n\n## B\n\nCorpo\n\n- ## C\n\nFinal', ['A', 'C'])
  select('A')
  runEditorAction(editor, 'expandSelection')
  runEditorAction(editor, 'expandSelection')
  const before = editor.state
  expect(before.selection.to).toBe(at('Texto') + 6)
  const drag = createDragMovement(editor, before.selection, false)
  expect(drag.plan(1, 0).transaction.doc.textContent).toBe('BATextoCorpoCFinal')
  const result = drag.plan(2, 0)
  expect(result.rows).toBe(2)
  editor.view.dispatch(result.transaction)
  expect(editor.state.doc.textContent).toBe('BCorpoATextoCFinal')
  expect(closed()).toEqual(['A', 'C'])
  expect(hidden()).toBe('TextoFinal')
  expect(editor.view.dom.querySelector('ul > li')?.getAttribute('data-list-marker')).toBe('•')
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(before))
})

it.each([false, true])('a linha vazia logo após a seção é o primeiro destino, seleção invertida %s', reverse => {
  open('# A\n\nUm\n\n<p></p>\n\n# B\n\nDois', ['A', 'B'])
  const { tr, doc } = editor.state
  const blank = hiddenHeadingSections(editor.state)[0].end + 1
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, reverse ? blank : 1, reverse ? 1 : blank)))
  const result = createDragMovement(editor, editor.state.selection, false).plan(1, 0)
  expect(result.rows).toBe(1)
  editor.view.dispatch(result.transaction)
  expect(rows()).toEqual(['', 'A', 'Um', 'B', 'Dois'])
  expect(hidden()).toBe('UmDois')
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(rows()).toEqual(['', 'A', 'Um', 'B', 'Dois'])
})

it('um título recuado atravessa um marcador aberto sem virar filho dele nem travar no próximo passo', () => {
  open('<h2 data-indent="3">A</h2>\n\nUm\n\n## B\n\n- Item\n\nDepois', ['A'])
  select('A')
  for (let i = 0; i < 3; i++) expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  expect(rows()).toEqual(['B', 'Item', 'Depois', 'A', 'Um'])
  expect(closed()).toEqual(['A'])
  expect(hidden()).toBe('Um')
  expect(editor.state.doc.nodeAt(at('A'))!.attrs.indent).toBe(3)
})

it('arrastar dois títulos sobre um terceiro preserva o subtítulo com marcador ao desfazer', () => {
  open('# A\n\na\n\n# B\n\nb\n\n# C\n\n- ## c\n  - cc\n\n# D\n\nd', ['c', 'A', 'B', 'C'])
  const { tr, doc } = editor.state
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, at('A') + 1, at('B') + 2)))
  const before = editor.state
  const result = createDragMovement(editor, before.selection, true).plan(3, 1)
  expect(result).toMatchObject({ rows: 3, indent: 1 })
  editor.view.dispatch(result.transaction)
  expect(rows()).toEqual(['C', 'ccc', 'A', 'a', 'B', 'b', 'D', 'd'])
  expect(readHeadingFolds(editor.state)).toHaveLength(4)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(before))
  expect(runEditorAction(editor, 'redo')).toBe(true)
  expect(readHeadingFolds(editor.state)).toHaveLength(4)
})

for (const method of ['Alt', 'alça']) {
  it.each(['# T', '1. # T'])('%s com título repetido mantém cada corpo fechado pelo movimento com ' + method, title => {
    open([title, 'Um', title, 'Dois', '# Fim'].join('\n\n'), [])
    const titles: number[] = []
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading' && node.textContent === 'T') titles.push(pos)
    })
    restoreHeadingFolds(editor.view, titles)
    editor.commands.setTextSelection({ from: titles[0] + 1, to: titles[0] + 2 })
    const before = editor.state
    if (method === 'Alt') expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
    else editor.view.dispatch(createDragMovement(editor, before.selection, true).plan(2, 0).transaction)
    expect(editor.state.doc.textContent).toBe('TDoisTUmFim')
    expect(hidden()).toBe('DoisUm')
    expect(closed()).toEqual(['T', 'T'])
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(hidden()).toBe('UmDois')
    expect(readHeadingFolds(editor.state)).toEqual(readHeadingFolds(before))
    expect(runEditorAction(editor, 'redo')).toBe(true)
    expect(hidden()).toBe('DoisUm')
  })
}
