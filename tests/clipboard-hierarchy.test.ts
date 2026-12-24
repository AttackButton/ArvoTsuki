import { Editor } from '@tiptap/core'
import { AllSelection, NodeSelection, TextSelection, type Selection } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { markerLevel, ListEditing } from '../src/editor/lists'
import { lineDepth } from '../src/editor/list-depth'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { contextClipboardContent } from '../src/editor/outline-clipboard'
import { capturePaste, requestPaste } from '../src/editor/paste-request'
import { defaultPasteOptions, type PasteOptions } from '../src/editor/paste-settings'
import { alternateLineIndent } from '../src/editor/clipboard-indent'
import { setPickedLines } from '../src/editor/line-selection'
import { canCutNoteSelection, cutNoteSelection } from '../src/editor/cut-note-selection'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { MarkerTextSelection } from '../src/editor/marker-text-selection'
import { copySelectedImage } from '../src/editor/copy-image'
import { createMediaTransfer } from '../src/editor/media-transfer'
import { headingSectionEnd, readHeadingFolds, restoreHeadingFolds, setHeadingFolds } from '../src/editor/heading-fold'

const editors: Editor[] = []
function open(html: string, listMarkersByLevel?: () => boolean, autoRenumberFollowing?: () => boolean) {
  const editor = new Editor({ extensions: [...editorExtensions(), ListEditing.configure({ listMarkersByLevel, autoRenumberFollowing }), EditorShortcuts], content: html })
  editors.push(editor)
  return editor
}
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

function position(editor: Editor, text: string) {
  let found: number | undefined
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text && found === undefined) found = pos + 1
  })
  if (found === undefined) throw Error('Linha ausente: ' + text)
  return found
}

function labels(editor: Editor) {
  return [...editor.view.dom.querySelectorAll<HTMLElement>('[data-list-marker]')].map(el => el.dataset.listMarker)
}

function textLevel(editor: Editor, text: string) {
  const $line = editor.state.doc.resolve(position(editor, text))
  return lineDepth(editor.state.doc.resolve($line.before()), $line.parent)
}

function clipboard(editor: Editor, type: 'copy' | 'paste' | 'cut', values: Map<string, string>) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: {
    get types() { return [...values.keys()] },
    files: [],
    clearData: () => values.clear(),
    setData: (format: string, data: string) => values.set(format, data),
    getData: (format: string) => values.get(format) ?? '',
  } })
  editor.view.dom.dispatchEvent(event)
}

function copyLines(editor: Editor, first: string, last: string) {
  editor.commands.setTextSelection({ from: position(editor, first), to: position(editor, last) + last.length })
  const data = new Map<string, string>()
  clipboard(editor, 'copy', data)
  return data
}

function pasteWith(editor: Editor, data: Map<string, string>, options: Partial<PasteOptions>) {
  const notify = vi.fn()
  requestPaste(editor.view, { ...defaultPasteOptions, ...options }, async () => clipboard(editor, 'paste', data), notify)
  expect(notify).not.toHaveBeenCalled()
}

function copyContext(source: Editor, selection: Selection) {
  const { html, text } = contextClipboardContent(source.view, selection)
  return new Map([['text/plain', text], ['text/html', html]])
}

function menuCut(editor: Editor) {
  const data = new Map<string, string>()
  const doc = editor.view.dom.ownerDocument
  const original = doc.execCommand
  doc.execCommand = command => {
    expect(command).toBe('cut')
    clipboard(editor, 'cut', data)
    return true
  }
  try { return { ran: cutNoteSelection(editor.view), data } }
  finally { doc.execCommand = original }
}

describe('recortar pelo menu Editar', () => {
  it.each([
    [{ marker: false, task: true }, '[x] ', 'ul li[data-checked="true"]'],
    [{ marker: true, task: false }, '7. ', 'ol[start="7"] li:not([data-task-checked])'],
    [{ marker: true, task: true }, '7. [x] ', 'ol[start="7"] li[data-task-checked="true"]'],
    [{ marker: false, task: false, indent: true }, '    ', 'p[data-indent="2"]'],
  ] as const)('copia e recorta somente o prefixo %j, mesmo sem caracteres selecionados', (parts, text, selector) => {
    const editor = open('<ol start="7"><li data-task-checked="true"><p>Tarefa</p></li></ol>' +
      '<p data-indent="2">Recuado</p>')
    const { doc, tr } = editor.state
    const start = doc.resolve(position(editor, 'indent' in parts ? 'Recuado' : 'Tarefa'))
    const range = new MarkerTextSelection(start, start, undefined, parts)
    editor.view.dispatch(tr.setSelection(range))
    expect(alternateLineIndent(range)).toBeUndefined()
    const data = new Map<string, string>()
    clipboard(editor, 'copy', data)
    expect(data).toEqual(copyContext(editor, range.getBookmark().resolve(doc)))
    expect(data.get('text/plain')).toBe(text)
    const html = new DOMParser().parseFromString(data.get('text/html')!, 'text/html')
    expect(html.querySelector(selector)).not.toBeNull()
    expect(html.body.textContent).toBe('')
    const cut = menuCut(editor)
    expect(cut.ran).toBe(true)
    expect(cut.data).toEqual(data)
    expect(editor.state.doc.textContent).toBe(doc.textContent)
    expect(editor.state.doc.eq(doc)).toBe(false)
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(doc)).toBe(true)
    expect(editor.state.selection.eq(range)).toBe(true)
  })

  it('recorta uma caixa e parte do texto em uma única operação', () => {
    const editor = open('<ol start="7"><li data-task-checked="true"><p>Rever tarefa</p></li></ol>')
    const { doc, tr } = editor.state
    const start = position(editor, 'Rever tarefa')
    editor.view.dispatch(tr.setSelection(new MarkerTextSelection(doc.resolve(start + 6), doc.resolve(start),
      undefined, { marker: false, task: true })))
    expect(menuCut(editor).data.get('text/plain')).toBe('[x] Rever ')
    expect(editor.state.doc.textContent).toBe('tarefa')
    expect(labels(editor)).toEqual(['7.'])
    expect(editor.state.doc.firstChild!.firstChild!.attrs.taskChecked).toBeNull()
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(doc)).toBe(true)
  })

  it.each([
    [{ marker: false, task: false }, 'Tarefa', 'ol li[data-task-checked="true"]'],
    [{ marker: false, task: true }, '[x] Tarefa', 'ol li:not([data-task-checked])'],
    [{ marker: true, task: false }, '7. Tarefa', 'ul li[data-checked="true"]'],
  ] as const)('ao recortar várias linhas, mantém a parte do primeiro marcador que ficou fora de %j', (parts, text, selector) => {
    const editor = open('<ol start="7"><li data-task-checked="true"><p>Tarefa</p></li>' +
      '<li><p>Segunda</p></li></ol><p>Fim</p>')
    const { doc, tr } = editor.state
    const range = new MarkerTextSelection(doc.resolve(position(editor, 'Segunda') + 'Segunda'.length),
      doc.resolve(position(editor, 'Tarefa')), undefined, parts)
    editor.view.dispatch(tr.setSelection(range))
    const cut = menuCut(editor)
    expect(cut.data.get('text/plain')).toBe(text + '\n8. Segunda')
    expect(editor.view.dom.querySelectorAll('li')).toHaveLength(1)
    expect(editor.view.dom.querySelector(selector + ' p')?.textContent).toBe('')
    expect(editor.state.doc.textContent).toBe('Fim')
    expect(labels(editor)).toEqual(parts.marker ? [] : ['7.'])
    expect(editor.state.doc.lastChild!.textContent).toBe('Fim')
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(doc)).toBe(true)
    expect(editor.state.selection.eq(range)).toBe(true)
  })

  it('recorta a hierarquia até a última continuação com texto e preserva as linhas vazias seguintes', () => {
    const editor = open('<ul><li><p>Raiz</p><ul><li><p>Filho</p>' +
      '<div data-notarium="unmarked-item"><p>Detalhe</p><div data-notarium="unmarked-item"><p></p></div></div>' +
      '</li></ul></li></ul><p></p><p></p>')
    const { doc } = editor.state
    const copy = copyLines(editor, 'Raiz', 'Detalhe')
    expect(menuCut(editor).data).toEqual(copy)
    expect(editor.state.doc.textContent).toBe('')
    expect(editor.view.dom.querySelectorAll('li')).toHaveLength(0)
    expect(editor.view.dom.querySelectorAll('p')).toHaveLength(3)
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(doc)).toBe(true)
  })

  it('remove o texto selecionado, e desfazer o recorte mantém a digitação anterior', () => {
    const editor = open('<p>Texto</p>')
    editor.commands.setTextSelection(6)
    editor.commands.insertContent(' novo')
    editor.commands.setTextSelection({ from: 7, to: 11 })
    const cut = menuCut(editor)
    expect(cut.ran).toBe(true)
    expect(cut.data.get('text/plain')).toBe('novo')
    expect(editor.state.doc.textContent).toBe('Texto ')
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.textContent).toBe('Texto novo')
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([7, 11])
  })

  it('recorta apenas os fragmentos descontínuos, mesmo com a imagem como faixa ativa', async () => {
    const src = '../assets/11111111-1111-1111-1111-111111111111.png'
    const editor = open('<p>A<img src="' + src + '" alt="Mapa">B</p><p>Intacta</p><p>Palavra</p>')
    const { doc, tr } = editor.state
    const last = position(editor, 'Palavra')
    const selection = DisjointTextSelection.create(doc, [{ from: 2, to: 3 }, { from: last, to: last + 3 }], 3, true)
    editor.view.dispatch(tr.setSelection(selection))
    await expect(copySelectedImage(editor.view, async () => {}, selection)).rejects.toThrow('Selecione uma imagem')
    const cut = menuCut(editor)
    expect(cut.ran).toBe(true)
    const html = new DOMParser().parseFromString(cut.data.get('text/html')!, 'text/html')
    expect(html.querySelector('img')?.getAttribute('alt')).toBe('Mapa')
    expect(html.body.textContent).toBe('Pal')
    expect(editor.state.doc.textContent).toBe('ABIntactaavra')
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(doc)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
  })

  it('limpa apenas as células selecionadas e preserva a grade e o conteúdo rico no clipboard', () => {
    const editor = open('<table><tr><td>A</td><td>B</td><td>X</td></tr>' +
      '<tr><td>C</td><td><ul><li><p>D</p></li></ul></td><td>Y</td></tr></table>')
    const { doc, tr } = editor.state
    const { map } = TableMap.get(doc.firstChild!)
    editor.view.dispatch(tr.setSelection(CellSelection.create(doc, 1 + map[0], 1 + map[4])))
    const cut = menuCut(editor)
    expect(cut.data.get('text/plain')).toBe('A\tB\nC\tD')
    const html = new DOMParser().parseFromString(cut.data.get('text/html')!, 'text/html')
    expect([...html.querySelectorAll('td')].map(cell => cell.textContent)).toEqual(['A', 'B', 'C', 'D'])
    expect(html.querySelector('td li')?.textContent).toBe('D')
    expect([...editor.view.dom.querySelectorAll('td')].map(cell => cell.textContent)).toEqual(['', '', 'X', '', '', 'Y'])
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(doc)).toBe(true)
  })

  it('desabilita Recortar para um caret, para marcadores selecionados e para notas somente leitura', () => {
    const editor = open('<ul><li><p>Primeira</p></li><li><p>Segunda</p></li></ul>')
    const doc = editor.state.doc
    expect(canCutNoteSelection(editor.view)).toBe(false)
    expect(menuCut(editor).ran).toBe(false)
    editor.view.dispatch(setPickedLines(editor.state.tr, ['Primeira', 'Segunda'].map(text => position(editor, text) - 1), true))
    expect(menuCut(editor).ran).toBe(false)
    editor.commands.selectAll()
    editor.setEditable(false)
    expect(menuCut(editor).ran).toBe(false)
    expect(editor.state.doc.eq(doc)).toBe(true)
  })
})

describe('copiar pelo menu da nota', () => {
  it('com o cursor no cabeçalho mesclado, copia e cola só o conteúdo da célula, inclusive a lista', () => {
    const source = open('<table><tr><th colspan="2"><p>Título</p><ol><li><p><strong>Um</strong></p></li>' +
      '<li><p>Dois</p></li></ol></th></tr><tr><td>Esquerda</td><td>Direita</td></tr></table>')
    source.commands.setTextSelection(position(source, 'Dois') + 2)
    const data = new Map<string, string>()
    clipboard(source, 'copy', data)
    expect(data.get('text/plain')).toBe('Título\n1. Um\n2. Dois')
    expect(data.get('text/html')).not.toMatch(/<table|<th|Esquerda|Direita/)
    const bookmark = source.state.selection.getBookmark()
    source.commands.setTextSelection(position(source, 'Esquerda'))
    expect(copyContext(source, bookmark.resolve(source.state.doc))).toEqual(data)
    const target = open('<table><tr><td><p></p></td><td>Vizinha</td></tr></table>')
    target.commands.setTextSelection(position(target, ''))
    clipboard(target, 'paste', data)
    const cells = target.view.dom.querySelectorAll('td')
    expect(cells).toHaveLength(2)
    expect(cells[0].querySelector('ol strong')?.textContent).toBe('Um')
    expect(cells[0].textContent).toBe('TítuloUmDois')
    expect(cells[1].textContent).toBe('Vizinha')
  })

  it('Colar como copiado compacta marcadores fora de ordem e preserva ordinais, hierarquia e recuos', () => {
    const source = open('<ol start="7"><li><p>Pai</p><ul><li data-item-indent="2"><p>Omitir</p>' +
      '<ol start="4"><li><p><strong>Neta</strong></p></li></ol></li></ul></li>' +
      '<li><p>Outra omitida</p></li><li><p>Final</p></li></ol>')
    const names = ['Pai', 'Neta', 'Final']
    const picks = ['Final', 'Neta', 'Pai'].map(text => position(source, text) - 1)
    source.view.dispatch(setPickedLines(source.state.tr, picks, true))
    const data = copyContext(source, source.state.selection)
    const native = new Map<string, string>()
    clipboard(source, 'copy', native)
    expect(native).toEqual(data)
    const expectedLabels = [labels(source)[0], labels(source)[2], labels(source)[4]]
    expect(data.get('text/plain')?.split('\n')).toEqual(expectedLabels.map((label, i) =>
      '  '.repeat(textLevel(source, names[i]) - 1) + label + ' ' + names[i]))
    const target = open('<p data-indent="2"></p>')
    pasteWith(target, data, {})
    expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent)).toEqual(names)
    expect(labels(target)).toEqual(expectedLabels)
    expect(target.view.dom.querySelector('li li strong')?.textContent).toBe('Neta')
    expect(names.map(n => textLevel(target, n))).toEqual(names.map(n => textLevel(source, n)))
    expect(target.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(target.state.doc))).eq(target.state.doc)).toBe(true)
  })

  it('copia a linha na posição do clique com imagem inline e formatação', () => {
    const src = '../assets/11111111-1111-1111-1111-111111111111.png'
    const source = open('<ul><li><p>Veja <img src="' + src + '" alt="Mapa"> <em>aqui</em></p>' +
      '<p>Continuação</p><ul><li><p>Filha</p></li></ul></li></ul>')
    source.commands.setTextSelection({ from: position(source, 'Continuação'), to: position(source, 'Continuação') + 4 })
    const data = copyContext(source, TextSelection.create(source.state.doc, position(source, 'Veja  aqui') + 1))
    const target = open('<p></p>')
    clipboard(target, 'paste', data)
    expect(data.get('text/plain')).toBe('• Veja Mapa aqui')
    expect(target.view.dom.querySelectorAll('li')).toHaveLength(1)
    expect(target.view.dom.querySelector('li img')?.getAttribute('alt')).toBe('Mapa')
    expect(target.view.dom.querySelector('em')?.textContent).toBe('aqui')
    expect(target.state.doc.textContent).toBe('Veja  aqui')
    expect(source.state.selection.empty).toBe(false)
    source.commands.setTextSelection(position(source, 'Veja  aqui') + 2)
    const native = new Map<string, string>()
    clipboard(source, 'copy', native)
    expect(native).toEqual(data)
  })

  it('mantém o anexo associado à linha numerada e omite suas continuações', () => {
    const src = 'https://exemplo.org/aula.mp4'
    const source = open('<ol start="6"><li><p></p><figure data-notarium="media" data-loop="false">' +
      '<a href="' + src + '">Videoaula</a></figure><p>Depois</p></li></ol>')
    const data = copyContext(source, TextSelection.create(source.state.doc, position(source, '')))
    const target = open('<p></p>')
    clipboard(target, 'paste', data)
    const item = target.state.doc.firstChild!.firstChild!
    expect(item.childCount).toBe(2)
    expect(item.child(1).type.name).toBe('mediaFile')
    expect(item.child(1).attrs).toMatchObject({ src, name: 'Videoaula', loop: false })
    expect(data.get('text/plain')).toBe('6. Videoaula')
  })

  it('copia apenas o trecho selecionado ou a linha lógica de uma quebra com Shift+Enter', () => {
    const source = open('<ol><li><p><b>Primeira</b><br><em>Segunda</em><br>Terceira</p></li></ol>')
    const pos = position(source, 'PrimeiraSegundaTerceira') + 'Primeira'.length + 1
    for (const [selection, expected] of [
      [TextSelection.create(source.state.doc, pos + 2), 'Segunda'],
      [TextSelection.create(source.state.doc, pos + 1, pos + 4), 'egu'],
    ] as const) {
      const data = copyContext(source, selection)
      expect(data.get('text/plain')).toBe(expected)
      const target = open('<p></p>')
      clipboard(target, 'paste', data)
      expect(target.state.doc.textContent).toBe(expected)
      expect(target.view.dom.querySelector('em')?.textContent).toBe(expected)
      expect(labels(target)).toEqual([])
    }
    const selection = TextSelection.create(source.state.doc, pos, pos + 'Segunda'.length)
    const target = open('<p></p>')
    clipboard(target, 'paste', copyContext(source, selection))
    expect(labels(target)).toEqual([])
    expect(textLevel(target, 'Segunda')).toBe(textLevel(source, 'PrimeiraSegundaTerceira'))
  })

  it('copia o retângulo de células que abriu o menu em HTML e TSV', () => {
    const source = open('<table><tr><td>A</td><td>B</td><td>X</td></tr>' +
      '<tr><td>C</td><td>D</td><td>Y</td></tr></table><p>Fora</p>')
    const doc = source.state.doc
    const { map } = TableMap.get(doc.firstChild!)
    const snapshot = CellSelection.create(doc, 1 + map[0], 1 + map[4]).getBookmark()
    source.commands.setTextSelection(position(source, 'Fora'))
    const data = copyContext(source, snapshot.resolve(doc))
    expect(data.get('text/plain')).toBe('A\tB\nC\tD')
    const cells = new DOMParser().parseFromString(data.get('text/html')!, 'text/html').querySelectorAll('td')
    expect([...cells].map(cell => cell.textContent)).toEqual(['A', 'B', 'C', 'D'])
  })
})

describe('colagem em uma linha com sugestão', () => {
  function suggested(offset = 0) {
    const target = open('<ol start="3"><li data-marker-style="lower-alpha"><p>Antes</p></li></ol>' +
      '<p data-indent="2"><strong>xxxx</strong></p>' +
      '<ol start="4"><li data-marker-style="lower-alpha"><p>Depois</p></li></ol>')
    target.commands.setTextSelection(position(target, 'xxxx'))
    target.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }))
    if (offset) target.commands.setTextSelection(position(target, 'xxxx') + offset)
    expect(target.view.dom.querySelector('[data-pending-marker]')?.getAttribute('data-pending-marker')).toBe('d.')
    return target
  }

  it.each(['texto', 'texto\ncontinuação'])('colar "%s" no meio confirma e renumera em um passo', text => {
    const target = suggested(2)
    const before = target.state.doc
    clipboard(target, 'paste', new Map([['text/plain', text]]))
    expect(labels(target)).toEqual(['c.', 'd.', 'e.'])
    expect(target.view.dom.querySelector('[data-pending-marker]')).toBeNull()
    expect(target.state.doc.textContent).toBe('Antesxx' + text.replace('\n', '') + 'xxDepois')
    expect(runEditorAction(target, 'undo')).toBe(true)
    expect(target.state.doc.eq(before)).toBe(true)
  })

  it('adota o marcador e o texto de um item copiado no início, preservando o texto anterior e o caret', () => {
    const source = open('<ul><li data-marker-style="square"><p><em>Novo</em></p></li></ul>')
    const target = suggested()
    const before = target.state.doc
    clipboard(target, 'paste', copyLines(source, 'Novo', 'Novo'))
    expect(labels(target)).toEqual(['c.', '▪', 'd.'])
    expect(target.view.dom.querySelector('[data-pending-marker]')).toBeNull()
    expect(target.view.dom.querySelector('[data-list-marker="▪"] strong')?.textContent).toBe('xxxx')
    expect(target.view.dom.querySelector('em')?.textContent).toBe('Novo')
    expect(target.state.selection.head).toBe(position(target, 'Novoxxxx') + 4)
    const pasted = target.state.doc
    expect(target.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(pasted))).eq(pasted)).toBe(true)
    expect(runEditorAction(target, 'undo')).toBe(true)
    expect(target.state.doc.eq(before)).toBe(true)
    expect(runEditorAction(target, 'redo')).toBe(true)
    expect(target.state.doc.eq(pasted)).toBe(true)
  })

  it.each([
    ['d. ', 'd.', 'e.', 'xxxx'],
    ['7. novo', '7.', 'd.', 'novoxxxx'],
    ['• ', '•', 'd.', 'xxxx'],
  ])('adota o prefixo "%s" colado na posição do marcador', (text, marker, following, line) => {
    const target = suggested()
    clipboard(target, 'paste', new Map([['text/plain', text]]))
    expect(labels(target)).toEqual(['c.', marker, following])
    expect(target.state.selection.head).toBe(position(target, line) + line.length - 4)
    expect(target.view.dom.querySelector('strong')?.textContent).toBe(line)
  })

  it.each([0, 2])('conserva o prefixo literal com Ctrl+Shift+V ou dentro da palavra (posição %i)', offset => {
    const target = suggested(offset)
    if (!offset) target.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true, bubbles: true }))
    clipboard(target, 'paste', new Map([['text/plain', '7. novo']]))
    expect(labels(target)).toEqual(['c.', 'd.', 'e.'])
    expect(target.state.selection.head).toBe(position(target, offset ? 'xx7. novoxx' : '7. novoxxxx') + offset + 7)
  })

  it.each([['7. ', '7.', 'd.'], ['d. ', 'd.', 'e.']])('adota "%s" na coluna de uma sublista com ajuste negativo',
    (text, marker, following) => {
      const target = open('<ol><li><p>Pai</p><ol start="3"><li><p>Antes</p><ol start="4">' +
        '<li data-line-indent="-1"><p>xxxx</p></li><li data-line-indent="-1"><p>Depois</p></li></ol></li></ol></li></ol>')
      target.commands.setTextSelection(position(target, 'xxxx'))
      for (const [key, shiftKey] of [['Backspace', false], ['Tab', true], ['Tab', false]] as const)
        target.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }))
      expect(target.view.dom.querySelector('[data-pending-marker]')?.getAttribute('data-pending-marker')).toBe('d.')
      clipboard(target, 'paste', new Map([['text/plain', text]]))
      expect(labels(target)).toEqual(['1.', 'c.', marker, following])
      expect(['Antes', 'xxxx', 'Depois'].map(line => textLevel(target, line))).toEqual([2, 2, 2])
      expect(target.state.selection.head).toBe(position(target, 'xxxx'))
    })

  it('adota o marcador de uma lista HTML externa no início', () => {
    const target = suggested()
    clipboard(target, 'paste', new Map([['text/html', '<ol start="7"><li><em>Nova</em></li></ol>']]))
    expect(labels(target)).toEqual(['c.', '7.', 'd.'])
    expect(target.state.selection.head).toBe(position(target, 'Novaxxxx') + 4)
  })

  it('cola uma lista com continuação sem repetir a sugestão no parágrafo original', () => {
    const target = suggested()
    clipboard(target, 'paste', new Map([['text/plain', '7. Um\nDetalhe\n8. Dois']]))
    expect(labels(target)).toEqual(['c.', '7.', '8.', 'd.'])
    expect([...target.view.dom.querySelectorAll('p')].map(node => node.textContent)).toEqual([
      'Antes', 'Um', 'Detalhe', 'Dois', 'xxxx', 'Depois',
    ])
    expect(target.state.selection.head).toBe(position(target, 'Dois') + 4)
    expect(textLevel(target, 'Detalhe')).toBe(textLevel(target, 'Um'))
  })

  it('colar apenas o marcador conserva o título de destino', () => {
    const target = open('<ol><li><p>Antes</p></li></ol><h3 data-indent="2">Título</h3>')
    target.commands.setTextSelection(position(target, 'Título'))
    expect(runEditorAction(target, 'outdent')).toBe(true)
    expect(target.view.dom.querySelector('h3[data-pending-marker]')).not.toBeNull()
    clipboard(target, 'paste', new Map([['text/plain', '• ']]))
    expect(target.view.dom.querySelector('[data-list-marker="•"] > h3')?.textContent).toBe('Título')
  })
})

describe('opções de colagem da nota', () => {
  it('a prévia nunca insere conteúdo, e uma troca da cópia ou da seleção cancela a colagem', () => {
    const target = open('<p>Original</p>')
    target.commands.setTextSelection({ from: 1, to: 9 })
    const data = new Map([['text/plain', 'Primeira cópia']])
    const paste = async () => clipboard(target, 'paste', data)
    const notify = vi.fn()
    let read = ''
    capturePaste(target.view, paste, notify, value => { read = value.getData('text/plain') })
    expect(read).toBe('Primeira cópia')
    expect(notify).not.toHaveBeenCalled()
    expect(target.getText()).toBe('Original')
    data.set('text/plain', 'Nova cópia')
    requestPaste(target.view, defaultPasteOptions, paste, notify, value => value.getData('text/plain') === read)
    expect(String(notify.mock.lastCall?.[0])).toContain('A área de transferência mudou')
    expect(target.getText()).toBe('Original')
    requestPaste(target.view, defaultPasteOptions, async () => {
      target.commands.setTextSelection(1)
      await paste()
    }, notify)
    expect(String(notify.mock.lastCall?.[0])).toContain('O destino da colagem mudou')
    expect(target.getText()).toBe('Original')
    clipboard(target, 'paste', data)
    expect(target.getText()).toBe('Nova cópiaOriginal')
  })

  it('um filtro sem resultados preserva o trecho selecionado e não afeta o próximo Ctrl+V', () => {
    const target = open('<p>Original</p>')
    target.commands.setTextSelection({ from: 1, to: 9 })
    const { selection, doc } = target.state
    const data = new Map([['text/plain', 'Atualizado']])
    const notify = vi.fn()
    requestPaste(target.view, { ...defaultPasteOptions, mediaOnly: true }, async () => clipboard(target, 'paste', data), notify)
    expect(String(notify.mock.lastCall?.[0])).toContain('Não há conteúdo')
    expect(target.state.doc.eq(doc)).toBe(true)
    expect(target.state.selection.eq(selection)).toBe(true)
    clipboard(target, 'paste', data)
    expect(target.getText()).toBe('Atualizado')
  })

  it.each([false, true])('usa HTML ao colar pelo menu aberto por Shift+F10, inclusive ao adaptar (%s)', adapt => {
    const source = open('<ol start="8"><li data-item-indent="1"><p><strong>Item</strong></p></li></ol>')
    const data = copyLines(source, 'Item', 'Item')
    const media = createMediaTransfer({ importImage: vi.fn(), preferences: () => ({ includeImageSourceLink: false }), notify: vi.fn() })
    const target = new Editor({ extensions: [...editorExtensions(), ListEditing, media.extension], content: '<p data-indent="4"></p>' })
    editors.push(target)
    target.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', keyCode: 16, shiftKey: true, bubbles: true }))
    target.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', keyCode: 121, shiftKey: true, bubbles: true }))
    pasteWith(target, data, { adapt })
    expect(labels(target)).toEqual(labels(source))
    expect(textLevel(target, 'Item')).toBe(adapt ? 4 : 2)
    expect(target.view.dom.querySelector('strong')?.textContent).toBe('Item')
  })

  it('o menu preserva espaços repetidos do texto simples', () => {
    const media = createMediaTransfer({ importImage: vi.fn(), preferences: () => ({ includeImageSourceLink: false }), notify: vi.fn() })
    const target = new Editor({ extensions: [...editorExtensions(), ListEditing, media.extension], content: '<p>AB</p>' })
    editors.push(target)
    target.commands.setTextSelection(2)
    pasteWith(target, new Map([['text/plain', '  trecho  ']]), {})
    expect(target.state.doc.textContent.replaceAll('\u00a0', ' ')).toBe('A  trecho  B')
  })

  it('a tabela na margem entre dois parágrafos não adota o recuo da linha vazia', () => {
    const source = open('<p>Antes</p><table><tbody><tr><td><p>A</p></td><td><p>B</p></td></tr></tbody></table><p>Depois</p>')
    const data = copyLines(source, 'Antes', 'Depois')
    const target = open('<p data-indent="4"></p>')
    pasteWith(target, data, {})
    expect(target.state.doc.toJSON()).toEqual(source.state.doc.toJSON())
  })

  it.each([{}, { highlight: false }, { adapt: true }, { bullets: false, numbers: false, indent: false }])(
    'preserva os recuos, dimensões, marcas e listas da tabela nos blocos mistos %j', options => {
      const source = open('<ul><li data-item-indent="1"><p><mark data-color="#ffe082">Cabeça</mark></p></li></ul>' +
        '<table data-table-indent="3"><tbody><tr data-row-height="50"><td data-colwidth="200">' +
        '<ol start="3"><li><p data-indent="3"><mark data-color="#ffe082">Célula</mark></p></li></ol>' +
        '</td></tr></tbody></table><p data-indent="3">Final</p>')
      const table = source.state.doc.child(1)
      const data = copyLines(source, 'Cabeça', 'Final')
      const target = open('<p data-indent="5"></p>')
      const original = target.state.doc
      pasteWith(target, data, options)
      expect(target.state.doc.child(1).toJSON()).toEqual(table.toJSON())
      expect(target.state.doc.child(1).attrs.tableIndent).toBe(3)
      expect(target.state.doc.textContent).toBe('CabeçaCélulaFinal')
      expect(target.view.dom.querySelectorAll('mark')).toHaveLength('highlight' in options ? 1 : 2)
      expect(target.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(target.state.doc))).eq(target.state.doc)).toBe(true)
      expect(target.commands.undo()).toBe(true)
      expect(target.state.doc.eq(original)).toBe(true)
    })

  it('insere subtópicos antes das filhas existentes e preserva os ordinais copiados', () => {
    const source = open('<ol start="8"><li data-item-indent="3"><p>Primeira</p><ul><li><p>Neta</p></li></ul></li>' +
      '<li data-item-indent="3"><p>Segunda</p></li></ol>')
    const target = open('<ol start="3"><li data-item-indent="1"><p>Pai</p><ul><li><p>Filha</p></li></ul></li>' +
      '<li data-item-indent="1"><p>Outra</p></li></ol>')
    target.commands.setTextSelection(position(target, 'Pai') + 1)
    const { doc, selection } = target.state
    const previous = labels(target)
    pasteWith(target, copyLines(source, 'Primeira', 'Segunda'), { subtopic: true })
    const names = ['Pai', 'Primeira', 'Neta', 'Segunda', 'Filha', 'Outra']
    expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent)).toEqual(names)
    expect(names.map(name => textLevel(target, name))).toEqual([2, 3, 4, 3, 3, 2])
    expect(labels(target)).toEqual([previous[0], ...labels(source), ...previous.slice(1)])
    expect(target.state.selection.head).toBe(position(target, 'Segunda') + 7)
    expect(target.commands.undo()).toBe(true)
    expect(target.state.doc.eq(doc)).toBe(true)
    expect(target.state.selection.eq(selection)).toBe(true)
  })
})

describe('colagem de hierarquias', () => {
  it.each([-4, -5])('alinha o recorte de listas ao cursor num item com ajuste de linha %i', offset => {
    const source = open('<ol><li data-item-indent="4" data-line-indent="-4"><p>Raiz</p>' +
      '<ol start="6"><li data-line-indent="-3" data-marker-style="lower-roman"><p>Romano</p></li></ol>' +
      '<ol><li data-item-indent="2" data-line-indent="-4" data-marker-style="decimal"><p>Decimal</p>' +
      '<ul><li data-line-indent="-7" data-marker-style="circle"><p>Bullet</p></li></ul></li></ol>' +
      '<ol><li data-line-indent="-2" data-marker-style="lower-alpha"><p data-indent="1">Letra</p></li></ol></li></ol>')
    const names = ['Romano', 'Decimal', 'Bullet', 'Letra']
    expect(names.map(text => textLevel(source, text))).toEqual([3, 4, 2, 4])
    const target = open('<ol><li data-item-indent="4"><p>Destino</p>' +
      '<ol><li data-line-indent="' + offset + '"><p>AntesDepois</p></li></ol></li></ol>')
    target.commands.setTextSelection(position(target, 'AntesDepois') + 'Antes'.length)
    expect(textLevel(target, 'AntesDepois')).toBe(6 + offset)
    const original = target.state.doc
    pasteWith(target, copyLines(source, 'Romano', 'Letra'), { adapt: true })
    expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent))
      .toEqual(['Destino', 'Antes', ...names, 'Depois'])
    // At level one the intervening bullet already touches the marker margin.
    expect(names.map(text => textLevel(target, text))).toEqual([2, 3, 1, 3])
    expect(labels(target).slice(2, 6)).toEqual(['vi.', '1.', '◦', 'a.'])
    expect(target.state.selection.head).toBe(position(target, 'Letra') + 'Letra'.length)
    const pasted = target.state.doc
    expect(runEditorAction(target, 'undo')).toBe(true)
    expect(target.state.doc.eq(original)).toBe(true)
    expect(target.state.selection.head).toBe(position(target, 'AntesDepois') + 'Antes'.length)
    expect(runEditorAction(target, 'redo')).toBe(true)
    expect(target.state.selection.head).toBe(position(target, 'Letra') + 'Letra'.length)
    target.commands.setContent(parseMarkdown(serializeMarkdown(target.state.doc)))
    expect(target.state.doc.eq(pasted)).toBe(true)
  })

  it('move juntos os descendentes cujo ajuste negativo já parava na margem antes de copiar', () => {
    const source = open('<ol><li><p>Pai</p><ul><li data-line-indent="-7"><p>Filho</p></li></ul>' +
      '<div data-notarium="unmarked-item" data-item-indent="-10"><p>Sem marcador</p></div></li></ol>')
    const names = ['Pai', 'Filho', 'Sem marcador']
    expect(names.map(text => textLevel(source, text))).toEqual([1, 1, 0])
    const target = open('<p data-indent="4"></p>')
    pasteWith(target, copyLines(source, 'Pai', 'Sem marcador'), { adapt: true })
    expect(names.map(text => textLevel(target, text))).toEqual([4, 4, 3])
    expect(labels(target)).toEqual(labels(source))
  })

  it('permite que parágrafos colados com recuos diferentes fiquem à esquerda do pai no destino', () => {
    const source = open('<p data-indent="2">Cabeça</p><p>Continuação</p>')
    const target = open('<ol><li data-item-indent="4"><p>Pai</p>' +
      '<ol><li data-line-indent="-3"><p></p></li></ol></li></ol>')
    target.commands.setTextSelection(position(target, ''))
    expect(textLevel(target, '')).toBe(3)
    pasteWith(target, copyLines(source, 'Cabeça', 'Continuação'), { adapt: true })
    expect(['Cabeça', 'Continuação'].map(text => textLevel(target, text))).toEqual([3, 1])
    expect(labels(target)).toHaveLength(1)
  })

  it('mantém o recuo de três linhas de prosa coladas dentro de um item à esquerda do pai', () => {
    const source = open('<p>Alpha</p><p>Beta</p><p>Gamma</p>')
    const target = open('<ol><li data-item-indent="4"><p>Pai</p>' +
      '<ol start="8"><li data-line-indent="-4" data-marker-style="decimal"><p>AB</p></li></ol></li></ol>')
    target.commands.setTextSelection(position(target, 'AB') + 1)
    const original = labels(target)
    clipboard(target, 'paste', copyLines(source, 'Alpha', 'Gamma'))
    const names = ['AAlpha', 'Beta', 'GammaB']
    expect(names.map(text => textLevel(target, text))).toEqual([2, 2, 2])
    expect(labels(target)).toEqual(original)
    expect(target.state.selection.head).toBe(position(target, 'GammaB') + 'Gamma'.length)
    const pasted = target.state.doc
    target.commands.setContent(parseMarkdown(serializeMarkdown(pasted)))
    expect(target.state.doc.eq(pasted)).toBe(true)
  })

  it.each(['', 'Pai'])('cola antes da sublista que vem após o cursor no fim de "%s"', title => {
    const source = open('<ol start="7"><li data-item-indent="1"><p>Começo</p></li>' +
      '<li data-item-indent="3"><p>Final</p></li></ol>')
    const target = open('<ol start="4"><li data-item-indent="2"><p>' + title + '</p>' +
      '<ul><li><p>Filha existente</p></li></ul></li><li><p>Irmão</p></li></ol>')
    target.commands.setTextSelection(position(target, title) + title.length)
    const originalColumn = textLevel(target, 'Filha existente')
    const originalLabels = labels(target)
    clipboard(target, 'paste', copyLines(source, 'Começo', 'Final'))
    expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent))
      .toEqual([...(title ? [title] : []), 'Começo', 'Final', 'Filha existente', 'Irmão'])
    expect(textLevel(target, 'Filha existente')).toBe(originalColumn)
    expect(labels(target).slice(-2)).toEqual(originalLabels.slice(-2))
    expect(target.state.selection.head).toBe(position(target, 'Final') + 'Final'.length)
  })

  it('soma o recuo da linha vazia a todos os parágrafos selecionados com Ctrl+A', () => {
    const source = open('<p>Primeira</p><p>Segunda</p>')
    source.view.dispatch(source.state.tr.setSelection(new AllSelection(source.state.doc)))
    const data = new Map<string, string>()
    clipboard(source, 'copy', data)
    const target = open('<p data-indent="3"></p>')
    clipboard(target, 'paste', data)
    expect(['Primeira', 'Segunda'].map(text => textLevel(target, text))).toEqual([3, 3])
    expect(target.state.selection.head).toBe(position(target, 'Segunda') + 'Segunda'.length)
  })

  it('cola texto simples com quebras da área de transferência no recuo do cursor', () => {
    const target = open('<p data-indent="3">AB</p>')
    target.commands.setTextSelection(position(target, 'AB') + 1)
    clipboard(target, 'paste', new Map([['text/plain', 'Alpha\nBeta']]))
    expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent)).toEqual(['AAlpha', 'BetaB'])
    expect(['AAlpha', 'BetaB'].map(text => textLevel(target, text))).toEqual([3, 3])
    expect(target.state.selection.head).toBe(position(target, 'BetaB') + 'Beta'.length)
  })

  it.each(['', 'AB'])('adapta várias linhas de prosa comum ao recuo do parágrafo "%s"', destination => {
    const source = open('<p>Primeira</p><p>Segunda</p><p>Terceira</p>')
    source.commands.setTextSelection({ from: position(source, 'Primeira') + 1, to: position(source, 'Terceira') + 3 })
    const data = new Map<string, string>()
    clipboard(source, 'copy', data)
    const target = open('<p data-indent="3">' + destination + '</p>')
    target.commands.setTextSelection(position(target, destination) + (destination ? 1 : 0))
    pasteWith(target, data, { adapt: true })
    const names = [destination.slice(0, 1) + 'rimeira', 'Segunda', 'Ter' + destination.slice(1)]
    expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent)).toEqual(names)
    expect(names.map(text => textLevel(target, text))).toEqual([3, 3, 3])
    expect(target.state.selection.head).toBe(position(target, names[2]) + 3)
  })

  it.each([
    [4, '♦', '♢'], [6, '▶', '▷'], [8, '–', '▲'], [9, '▲', '△'],
  ])('mantém os glifos e o recuo %i de um ramo ao colar na margem', (indent, parent, child) => {
    const origin = open('<ul><li data-item-indent="' + indent + '"><p>Pai</p><ul><li><p>Filho</p></li></ul></li></ul>')
    expect(labels(origin)).toEqual([parent, child])
    const target = open('<p></p>')
    const copied = copyLines(origin, 'Pai', 'Filho')
    expect(copied.get('text/plain')).toContain(parent + ' Pai')
    expect(copied.get('text/plain')).toContain(child + ' Filho')
    clipboard(target, 'paste', copied)
    expect(labels(target)).toEqual([parent, child])
    expect(markerLevel(target.state.doc.resolve(position(target, 'Pai')))).toBe(indent)
    expect(markerLevel(target.state.doc.resolve(position(target, 'Filho')))).toBe(indent + 1)
  })

  it('aproxima o ramo inteiro da margem quando o último descendente ultrapassaria o teto', () => {
    const origin = open('<ol start="7"><li><p>Ramo</p><ul><li><p>Filho</p>' +
      '<ul><li><p>Folha</p></li></ul></li></ul></li></ol>')
    const target = open('<p data-indent="16"></p>')
    pasteWith(target, copyLines(origin, 'Ramo', 'Folha'), { adapt: true })
    expect(labels(target)).toEqual(labels(origin))
    const levels = ['Ramo', 'Filho', 'Folha'].map(line =>
      1 + markerLevel(target.state.doc.resolve(position(target, line))))
    expect(levels).toEqual([14, 15, 16])
    expect(target.state.doc.textContent).toBe('RamoFilhoFolha')
  })

  it.each([true, false])('distingue os símbolos fixos dos automáticos entre modos diferentes (por nível na origem: %s)', byLevel => {
    const origin = open('<ol><li><p>Pai</p><ol start="7"><li><p>Ramo</p><ul>' +
      '<li><p>Filho</p></li><li data-marker-style="hollow-spade"><p>Folha</p></li></ul></li></ol></li></ol>',
      () => byLevel)
    const target = open('<p></p>', () => !byLevel)
    const visible = byLevel ? ['g.', '▪', '♤'] : ['7.', '•', '♤']
    expect(labels(origin).slice(1)).toEqual(visible)
    const data = copyLines(origin, 'Ramo', 'Folha')
    // Native drag and templates consume the slice directly, before HTML paste.
    const { slice } = origin.view.serializeForClipboard(origin.state.selection.content())
    expect(slice.content.firstChild!.firstChild!.attrs.markerStyle).toBe(byLevel ? 'lower-alpha' : 'decimal')
    clipboard(target, 'paste', data)
    expect(labels(target)).toEqual(byLevel ? ['7.', '•', '♤'] : ['g.', '▪', '♤'])
    const exact = open('<p></p>', () => !byLevel)
    pasteWith(exact, data, {})
    expect(labels(exact)).toEqual(visible)
  })

  it('distingue escolhas manuais idênticas ao padrão e conserva tarefas após reabrir', () => {
    const source = open('<ul><li><p>Auto</p></li><li data-marker-style="disc"><p>Fixo</p></li></ul>' +
      '<ol><li data-task-checked="true"><p>Feita</p></li><li data-marker-style="decimal"><p>Manual</p></li></ol>')
    const target = open('<p data-indent="1"></p>')
    expect(labels(source)).toEqual(['•', '•', '1.', '2.'])
    clipboard(target, 'paste', copyLines(source, 'Auto', 'Manual'))
    const pasted = target.state.doc
    expect(labels(target)).toEqual(['◦', '•', 'a.', '2.'])
    expect(target.state.doc.resolve(position(target, 'Feita')).node(-1).attrs.taskChecked).toBe(true)
    const markdown = serializeMarkdown(pasted)
    expect(markdown).not.toContain('data-outline-markers')
    expect(target.schema.nodeFromJSON(parseMarkdown(markdown)).eq(pasted)).toBe(true)
  })

  it('continua a numeração no destino sem confundir o meio de uma lista com um reinício manual', () => {
    const source = open('<ol start="8"><li><p>Omitido</p></li><li><p>Ramo</p><ol start="7"><li><p>Filho</p></li>' +
      '<li><p>Irmão</p></li></ol></li><li><p>Final</p></li></ol>')
    const data = copyLines(source, 'Ramo', 'Final')
    const target = open('<ol start="3"><li data-item-indent="1"><p>Anterior</p></li></ol><p data-indent="1"></p>')
    target.commands.setTextSelection(position(target, ''))
    const before = target.state.doc
    clipboard(target, 'paste', data)
    expect(labels(target)).toEqual(['c.', 'd.', 'vii.', 'viii.', 'e.'])
    expect(runEditorAction(target, 'undo')).toBe(true)
    expect(target.state.doc.eq(before)).toBe(true)
    pasteWith(target, data, {})
    expect(labels(target)).toEqual(['c.', '9.', 'g.', 'h.', '10.'])
  })

  it('distingue uma continuação entre listas separadas de um reinício manual', () => {
    const source = open('<ol><li><p>A</p></li></ol><p data-indent="2">Detalhe</p>' +
      '<ol start="2"><li><p>B</p></li></ol><ol start="8"><li><p>Reinício</p></li></ol>')
    const target = open('<ol start="5"><li><p>Antes</p></li></ol><p></p>')
    target.commands.setTextSelection(position(target, ''))
    clipboard(target, 'paste', copyLines(source, 'A', 'Reinício'))
    expect(labels(target)).toEqual(['5.', '6.', '7.', '8.'])
  })

  it('limita a soma pelo descendente mais fundo sem comprimir o ramo', () => {
    const source = open('<p data-indent="2">Raiz</p><p data-indent="14">Filho</p>')
    const target = open('<p data-indent="4"></p>')
    clipboard(target, 'paste', copyLines(source, 'Raiz', 'Filho'))
    expect(['Raiz', 'Filho'].map(text => textLevel(target, text))).toEqual([4, 16])
  })

  it.each(['', 'mm', 'a.a'])('preserva marcadores de cópias antigas ou com indicação incompatível "%s"', flags => {
    const source = open('<ul><li><p>Fonte</p></li></ul>')
    const data = copyLines(source, 'Fonte', 'Fonte')
    const html = data.get('text/html')!
    data.set('text/html', html.replace('data-outline-markers="a"', flags ? 'data-outline-markers="' + flags + '"' : ''))
    const target = open('<p data-indent="2"></p>')
    clipboard(target, 'paste', data)
    expect(textLevel(target, 'Fonte')).toBe(3)
    expect(labels(target)).toEqual(['•'])
  })

  it('conserva todos os níveis de uma hierarquia copiada que já excede o teto', () => {
    const origin = open('<p>Raiz</p><p data-indent="20">Fundo</p>')
    const target = open('<p data-indent="16"></p>')
    clipboard(target, 'paste', copyLines(origin, 'Raiz', 'Fundo'))
    expect(target.state.doc.firstChild!.attrs.indent).toBe(0)
    expect(target.state.doc.lastChild!.attrs.indent).toBe(20)
  })

  it('conserva o desnível da seleção quando a linha menos recuada vem no final', () => {
    const origin = open('<p data-indent="16">Início</p><p data-indent="20">Fundo</p><p>Fim</p>')
    const target = open('<p data-indent="16"></p>')
    clipboard(target, 'paste', copyLines(origin, 'Início', 'Fim'))
    expect(target.state.doc.content.content.map(node => node.attrs.indent)).toEqual([16, 20, 0])
  })

  it('usa a primeira linha após o separador como referência e conserva todos os blocos', () => {
    const origin = open('<hr><ol start="4"><li><p>Texto</p></li></ol>')
    origin.view.dispatch(origin.state.tr.setSelection(new AllSelection(origin.state.doc)))
    const data = new Map<string, string>()
    clipboard(origin, 'copy', data)
    const target = open('<p data-indent="4"></p>')
    pasteWith(target, data, { adapt: true })
    expect(target.state.doc.firstChild?.type.name).toBe('horizontalRule')
    expect(labels(target)).toEqual(['4.'])
    expect(markerLevel(target.state.doc.resolve(position(target, 'Texto')))).toBe(3)
  })

  it('serializa o nó arrastado mesmo que a seleção atual esteja sobre uma lista diferente', () => {
    const origin = open('<hr><ul><li><p>Item marcado</p></li></ul>')
    origin.commands.setTextSelection({ from: position(origin, 'Item marcado'),
      to: position(origin, 'Item marcado') + 'Item marcado'.length })
    const dragged = NodeSelection.create(origin.state.doc, 0).content()
    const { dom } = origin.view.serializeForClipboard(dragged)
    expect(dom.querySelector('hr')).toBeTruthy()
    expect(dom.querySelector('ul')).toBeNull()
  })

  it('copia um ramo do meio de uma sequência e substitui um item vazio de outro tipo', () => {
    const origin = open('<ol><li><p>Origem</p><ol start="8"><li><p>Anterior</p></li>' +
      '<li><p><strong>Ramo</strong></p><ul><li><p>Folha</p></li></ul></li>' +
      '<li><p>Posterior</p></li></ol></li></ol>')
    const data = copyLines(origin, 'Ramo', 'Folha')
    const target = open('<ul><li><p>Destino</p><ul><li><p></p></li></ul></li><li><p>Fim</p></li></ul>')
    target.commands.setTextSelection(position(target, ''))
    const start = markerLevel(target.state.selection.$from)
    clipboard(target, 'paste', data)
    expect(labels(target)).toEqual(['•', 'i.', '▫', '•'])
    expect(target.view.dom.querySelector('strong')?.textContent).toBe('Ramo')
    for (const [text, level] of [['Ramo', start + 1], ['Folha', start + 2]] as const) {
      expect(markerLevel(target.state.doc.resolve(position(target, text)))).toBe(level)
    }
    expect(target.state.doc.textContent).toBe('DestinoRamoFolhaFim')
  })

  it('soma o recuo aos parágrafos e preserva o nível do título', () => {
    const origin = open('<h2 data-indent="3">Tema</h2><p data-indent="5">Detalhe</p>')
    const target = open('<p data-indent="1"></p>')
    clipboard(target, 'paste', copyLines(origin, 'Tema', 'Detalhe'))
    const first = target.state.doc.resolve(position(target, 'Tema')).parent
    const second = target.state.doc.resolve(position(target, 'Detalhe')).parent
    expect([first.type.name, first.attrs.level, first.attrs.indent, second.attrs.indent])
      .toEqual(['heading', 2, 4, 6])
  })

  it.each([false, true])('cola o título fechado com seu marcador mesmo selecionando só o texto visível, inversa %s', reverse => {
    const origin = open('<ol><li data-item-indent="1"><h1>Tema</h1></li></ol><p data-indent="3">Corpo</p>')
    setHeadingFolds(origin.view, 'all', true)
    const { doc, tr } = origin.state
    const start = position(origin, 'Tema')
    const a = doc.resolve(start), b = doc.resolve(start + 4)
    const text = { marker: false, task: false, indent: false }
    origin.view.dispatch(tr.setSelection(reverse
      ? new MarkerTextSelection(b, a, undefined, text)
      : new MarkerTextSelection(a, b, text)))
    const data = new Map<string, string>()
    clipboard(origin, 'copy', data)
    const target = open('<p data-indent="4"></p>')
    clipboard(target, 'paste', data)
    expect(target.view.dom.querySelector('ol li h1')?.textContent).toBe('Tema')
    expect(readHeadingFolds(target.state)).toEqual([position(target, 'Tema') - 1])
    expect(textLevel(target, 'Tema')).toBe(6)
    expect(textLevel(target, 'Corpo')).toBe(7)
  })

  it.each([false, true])('soma as mesmas colunas aos títulos com texto entre eles e linhas extras, inversa %s', reverse => {
    const origin = open('<p>Antes</p><h1 data-indent="2">Tema</h1><p data-indent="2">Texto</p>' +
      '<h2 data-indent="3">Parte</h2><p data-indent="4">Detalhe</p><p></p><p></p><h1>Fim</h1>')
    setHeadingFolds(origin.view, 'all', true)
    const { doc, tr } = origin.state
    const from = position(origin, 'Antes'), to = position(origin, '') + 2
    origin.view.dispatch(tr.setSelection(TextSelection.create(doc, reverse ? to : from, reverse ? from : to)))
    const data = new Map<string, string>()
    clipboard(origin, 'copy', data)
    const target = open('<p data-indent="4"></p>')
    clipboard(target, 'paste', data)
    expect(target.state.doc.content.content.map(n => [n.type.name, n.attrs.indent, n.textContent])).toEqual([
      ['paragraph', 4, 'Antes'], ['heading', 6, 'Tema'], ['paragraph', 6, 'Texto'],
      ['heading', 7, 'Parte'], ['paragraph', 8, 'Detalhe'], ['paragraph', 4, ''],
    ])
    expect(readHeadingFolds(target.state)).toEqual([position(target, 'Tema') - 1, position(target, 'Parte') - 1])
  })

  it.each([
    '<hr>',
    '<blockquote><p>Trecho</p></blockquote>',
    '<table><tr><td>Um</td><td>Dois</td></tr></table>',
    '<ul><li><p>Folha</p></li></ul>',
  ])('colar a seção terminada em %s mantém o parágrafo seguinte fora dela', tail => {
    const origin = open('<h1>Plano</h1><p>Corpo</p>' + tail + '<h1>Fim</h1>')
    setHeadingFolds(origin.view, 'all', true)
    const data = copyLines(origin, 'Plano', 'Plano')
    const target = open('<p data-indent="2"></p><p>Vizinho</p>')
    clipboard(target, 'paste', data)
    expect(target.state.doc.textContent).toBe(origin.state.doc.textContent.replace('Fim', 'Vizinho'))
    expect(target.view.dom.querySelector(tail.slice(1, tail.indexOf('>')))).not.toBeNull()
    expect(readHeadingFolds(target.state)).toEqual([0])
    expect(headingSectionEnd(target.state, 0)).toBe(position(target, 'Vizinho') - 1)
    expect(target.state.selection.head).toBe(position(target, 'Plano') + 5)
    expect(serializeMarkdown(target.state.doc)).not.toContain('data-outline-folds')
  })

  it.each(['<hr>', '<h2></h2>', '<table><tr><td>A</td><td></td></tr></table>'])(
    'recortar um título numerado até %s adapta o número e mantém o objeto na seção', tail => {
      const source = open('<ol><li><h1>Plano</h1></li></ol><p>Texto</p>' + tail + '<h1>Final</h1>')
      setHeadingFolds(source.view, 1, true)
      source.commands.setTextSelection({ from: position(source, 'Plano'), to: position(source, 'Plano') + 5 })
      const { data } = menuCut(source)
      expect(source.state.doc.textContent).toBe('Final')
      expect(data.get('text/plain')).toMatch(/^1\. Plano/)
      const target = open('<p data-indent="1"></p><p>Vizinho</p>')
      clipboard(target, 'paste', data)
      expect(labels(target)).toEqual(['a.'])
      expect(target.view.dom.querySelector(tail.slice(1, tail.indexOf('>')))).not.toBeNull()
      const header = position(target, 'Plano') - 1
      expect(readHeadingFolds(target.state)).toEqual([header])
      expect(headingSectionEnd(target.state, header)).toBe(position(target, 'Vizinho') - 1)
    })

  it.each([
    ['<blockquote>', '</blockquote>'],
    ['<table><tr><td>', '</td></tr></table>'],
    ['<ul><li>', '</li></ul>'],
  ])('preserva os dois níveis ao copiar o título dentro de %s', (start, end) => {
    const source = open(start + '<h2>Plano</h2><h3>Parte</h3><p>Texto</p>' + end)
    setHeadingFolds(source.view, 'all', true)
    const target = open('<p></p><p>Vizinho</p>')
    clipboard(target, 'paste', copyLines(source, 'Plano', 'Plano'))
    expect(readHeadingFolds(target.state)).toEqual([position(target, 'Plano') - 1, position(target, 'Parte') - 1])
    expect(target.view.dom.querySelector('.heading-fold-hidden')?.textContent).toBe('Parte')
    expect(target.view.dom.lastElementChild?.classList.contains('heading-fold-hidden')).toBe(false)
  })

  it('recortar a última seção deixa o cursor no título visível anterior e preserva os dois estados ao desfazer', () => {
    const source = open('<h2>Antes</h2><p>Um</p><h2>Última</h2><p>Dois</p>')
    setHeadingFolds(source.view, 'all', true)
    const previous = readHeadingFolds(source.state)
    source.commands.setTextSelection({ from: position(source, 'Última'), to: position(source, 'Última') + 6 })
    const { data } = menuCut(source)
    expect(source.state.doc.textContent).toBe('AntesUm')
    expect(readHeadingFolds(source.state)).toEqual([0])
    expect(source.state.selection.head).toBe(position(source, 'Antes') + 5)
    expect(source.commands.undo()).toBe(true)
    expect(readHeadingFolds(source.state)).toEqual(previous)
    const target = open('<p data-indent="4"></p><p>Vizinho</p>')
    pasteWith(target, data, {})
    expect(readHeadingFolds(target.state)).toEqual([0])
    expect(textLevel(target, 'Última')).toBe(0)
    expect(headingSectionEnd(target.state, 0)).toBe(position(target, 'Vizinho') - 1)
  })

  it('ao colar uma seção antiga, somente o título controla a visibilidade dos parágrafos', () => {
    const id = 'b9eae600-8fa9-4666-a3f1-ce878bb942fe'
    const source = open('<h1>Plano</h1><p data-fold-group="' + id + '">Parte</p><p data-fold-group="' + id + '">Texto</p>')
    restoreHeadingFolds(source.view, [0, position(source, 'Parte') - 1])
    const data = copyLines(source, 'Plano', 'Plano')
    expect(data.get('text/plain')!.split(/\n+/)).toEqual(['Plano', 'Parte', 'Texto'])
    const target = open('<p></p><p>Vizinho</p>')
    clipboard(target, 'paste', data)
    expect(readHeadingFolds(target.state)).toEqual([0])
    expect(target.state.doc.child(1).attrs.foldGroup).not.toBe(id)
    restoreHeadingFolds(target.view, [position(target, 'Parte') - 1])
    expect(readHeadingFolds(target.state)).toEqual([])
    expect(target.view.dom.querySelector('.heading-fold-hidden')).toBeNull()
  })

  it('ignora os limites de recolhimento incompatíveis com a seleção colada', () => {
    const source = open('<h1>Plano</h1><p>Texto</p>')
    setHeadingFolds(source.view, 'all', true)
    const data = copyLines(source, 'Plano', 'Plano')
    expect(data.get('text/html')).toContain('data-outline-folds')
    for (const value of ['2.h0-4', '2.l0-2', '2.h0-1', '2.h0-2.xxx', '1.h0-2']) {
      const target = open('<p></p><p>Vizinho</p>')
      const html = data.get('text/html')!.replace(/data-outline-folds="[^"]+"/, 'data-outline-folds="' + value + '"')
      clipboard(target, 'paste', new Map([...data, ['text/html', html]]))
      expect(readHeadingFolds(target.state)).toEqual([])
      expect(target.state.doc.textContent).toBe('PlanoTextoVizinho')
    }
  })

  it('usa o nível indicado pelo marcador de continuação após Enter e Tab', () => {
    const origin = open('<ol start="8"><li data-marker-style="upper-roman"><p>Ramo</p>' +
      '<ul><li data-marker-style="square"><p>Folha</p></li></ul></li></ol>')
    const data = copyLines(origin, 'Ramo', 'Folha')
    const target = open('<ul><li><p>Texto</p></li></ul>')
    target.commands.setTextSelection(position(target, 'Texto') + 'Texto'.length)
    for (const key of ['Enter', 'Tab', 'Tab']) {
      target.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    }
    expect(target.view.dom.querySelector('[data-pending-marker]')).toBeTruthy()
    pasteWith(target, data, { adapt: true })
    expect(labels(target)).toEqual(['•', 'VIII.', '▪'])
    expect(markerLevel(target.state.doc.resolve(position(target, 'Ramo')))).toBe(2)
    expect(markerLevel(target.state.doc.resolve(position(target, 'Folha')))).toBe(3)
    expect(target.view.dom.querySelector('[data-pending-marker]')).toBeNull()
  })

  it('colar uma hierarquia com bullets no lugar da sugestão conserva o número da próxima linha', () => {
    const origin = open('<ul><li><p>Ramo</p><ul><li><p>Filho</p></li></ul></li></ul>')
    const target = open('<ol start="7"><li><p>Antes</p></li><li><p>Depois</p></li></ol>')
    target.commands.setTextSelection(position(target, 'Antes') + 'Antes'.length)
    target.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(target.view.dom.querySelector('[data-pending-marker]')?.getAttribute('data-pending-marker')).toBe('8.')
    clipboard(target, 'paste', copyLines(origin, 'Ramo', 'Filho'))
    expect(labels(target)).toEqual(['7.', '•', '◦', '8.'])
  })

  it.each([true, false])('continua a sequência de Enter com filhos e respeita renumeração posterior %s', following => {
    const origin = open('<ol><li><p>Ramo</p><ol><li><p>Filho</p></li></ol></li><li><p>Fim</p></li></ol>')
    const target = open('<ol start="7"><li><p>Antes</p></li><li><p>Depois</p></li></ol>' +
      '<ol start="20"><li><p>Reinício</p></li></ol>', undefined, () => following)
    target.commands.setTextSelection(position(target, 'Antes') + 'Antes'.length)
    target.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    clipboard(target, 'paste', copyLines(origin, 'Ramo', 'Fim'))
    expect(labels(target)).toEqual(['7.', '8.', 'a.', '9.', following ? '10.' : '8.', '20.'])
  })

  it.each([true, false])('desconta o número já ocupado pela linha vazia ao renumerar os irmãos %s', following => {
    const source = open('<ol><li><p>X</p></li><li><p>Y</p></li></ol>')
    const target = open('<ol><li><p>A</p></li><li><p></p></li><li><p>C</p></li><li><p>D</p></li></ol>' +
      '<ol start="10"><li><p>Independente</p></li></ol>', undefined, () => following)
    target.commands.setTextSelection(position(target, ''))
    const before = target.state.doc
    clipboard(target, 'paste', copyLines(source, 'X', 'Y'))
    expect(labels(target)).toEqual(['1.', '2.', '3.', following ? '4.' : '3.', following ? '5.' : '4.', '10.'])
    expect(target.state.selection.head).toBe(position(target, 'Y') + 1)
    expect(runEditorAction(target, 'undo')).toBe(true)
    expect(target.state.doc.eq(before)).toBe(true)
  })

  it('cola apenas os caracteres de uma seleção parcial de texto numerado', () => {
    const origin = open('<ol start="7"><li><p>Palavra</p></li></ol>')
    const start = position(origin, 'Palavra')
    origin.commands.setTextSelection({ from: start + 1, to: start + 4 })
    const data = new Map<string, string>()
    clipboard(origin, 'copy', data)
    const target = open('<p>AB</p>')
    target.commands.setTextSelection(position(target, 'AB') + 1)
    clipboard(target, 'paste', data)
    expect(target.state.doc.firstChild?.textContent).toBe('AalaB')
    expect(labels(target)).toEqual([])
  })

  it.each([false, true])('copia os extremos parciais sem recuo e os itens inteiros entre eles (reversa: %s)', reverse => {
    const origin = open('<ol start="5"><li><p>Antes do ramo</p></li><li><p><strong>Começo</strong></p>' +
      '<ul><li><p>Interna</p></li><li><p><em>Final</em></p></li></ul></li></ol>')
    const from = position(origin, 'Começo') + 2, to = position(origin, 'Final') + 3
    origin.view.dispatch(origin.state.tr.setSelection(TextSelection.create(origin.state.doc, reverse ? to : from, reverse ? from : to)))
    const data = new Map<string, string>()
    clipboard(origin, 'copy', data)
    expect(copyContext(origin, origin.state.selection)).toEqual(data)
    expect(data.get('text/plain')).toBe('meço\n  ◦ Interna\nFin')
    const target = open('<p data-indent="4"></p>')
    clipboard(target, 'paste', data)
    expect([...target.view.dom.querySelectorAll('p')].map(node => node.textContent))
      .toEqual(['meço', 'Interna', 'Fin'])
    expect(target.view.dom.querySelector('strong')?.textContent).toBe('meço')
    expect(target.view.dom.querySelector('em')?.textContent).toBe('Fin')
    expect(labels(target)).toEqual(['♢'])
    expect(['meço', 'Interna', 'Fin'].map(text => textLevel(target, text))).toEqual([4, 6, 4])
  })

  it('copia o recuo de uma linha inteira de prosa e exclui o recuo de um trecho dela', () => {
    const source = open('<p data-indent="3"><em>ABC DEF</em></p>')
    const pos = position(source, 'ABC DEF')
    for (const [offset, text, indent] of [[0, 'ABC DEF', '3'], [4, 'DEF', null]] as const) {
      source.commands.setTextSelection({ from: pos + offset, to: pos + 7 })
      const native = new Map<string, string>()
      clipboard(source, 'copy', native)
      const menu = copyContext(source, source.state.selection)
      expect(menu).toEqual(native)
      const html = new DOMParser().parseFromString(menu.get('text/html')!, 'text/html')
      expect(html.querySelector('p')?.getAttribute('data-indent')).toBe(indent)
      expect(html.querySelector('em')?.textContent).toBe(text)
      expect(menu.get('text/plain')).toBe((indent ? '      ' : '') + text)
    }
  })

  it('ao alcançar a linha anterior mantém o recuo selecionado, mesmo sem letras na última linha', () => {
    const editor = open('<p>Antes</p><p data-indent="2">Depois</p>')
    const { doc } = editor.state
    const start = position(editor, 'Depois')
    const head = doc.resolve(position(editor, 'Antes') + 4)
    for (const end of [start, start + 2]) {
      const parts = { marker: false, task: false, indent: true }
      const selection = new MarkerTextSelection(doc.resolve(end), head, parts)
      editor.view.dispatch(editor.state.tr.setSelection(selection))
      expect(editor.view.dom.querySelector('.text-indent-selected')?.textContent).toBe('Depois')
      const data = new Map<string, string>()
      clipboard(editor, 'copy', data)
      expect(data).toEqual(copyContext(editor, selection.getBookmark().resolve(doc)))
      expect(data.get('text/plain')).toBe('s\n    ' + doc.textBetween(start, end))
      const html = new DOMParser().parseFromString(data.get('text/html')!, 'text/html')
      expect(html.querySelector('p[data-indent="2"]')?.textContent).toBe(doc.textBetween(start, end))
    }
  })

  it.each([
    [false, false, 'Tarefa', null, null],
    [true, false, '7. Tarefa', 'ol', null],
    [false, true, '[x] Tarefa', 'ul', 'true'],
    [true, true, '7. [x] Tarefa', 'ol', 'true'],
  ] as const)('copia as partes do marcador alcançadas pelo mouse (número: %s, caixa: %s)', (marker, task, expected, list, checked) => {
    const source = open('<ol start="7"><li data-task-checked="true"><p>Tarefa</p></li></ol>' +
      '<p data-indent="3">Recuado</p>')
    const doc = source.state.doc
    const start = position(source, 'Tarefa'), end = position(source, 'Recuado') + 'Recuado'.length
    source.view.dispatch(source.state.tr.setSelection(new MarkerTextSelection(doc.resolve(end), doc.resolve(start), undefined, { marker, task })))
    const data = new Map<string, string>()
    clipboard(source, 'copy', data)
    expect(copyContext(source, source.state.selection.getBookmark().resolve(doc))).toEqual(data)
    expect(data.get('text/plain')).toBe(expected + '\n      Recuado')
    const html = new DOMParser().parseFromString(data.get('text/html')!, 'text/html')
    const first = html.body.firstElementChild!
    expect(first.localName).toBe(list ?? 'p')
    const li = first.querySelector('li')
    expect(li?.getAttribute('data-task-checked') ?? li?.getAttribute('data-checked') ?? null).toBe(checked)
    expect(html.body.lastElementChild?.getAttribute('data-indent')).toBe('3')
  })

  it('só conserva o recuo da linha numerada aninhada quando o grupo visível inteiro foi copiado', () => {
    const source = open('<ol><li data-item-indent="2"><p>Pai</p><ol start="7">' +
      '<li data-item-indent="3" data-line-indent="1" data-marker-style="decimal" data-task-checked="true">' +
      '<p data-indent="2">Tarefa longa</p></li></ol></li></ol>')
    const { doc } = source.state
    const start = position(source, 'Tarefa longa')
    const sourceLevel = textLevel(source, 'Tarefa longa')
    expect(sourceLevel).toBeGreaterThan(4)
    for (const [marker, task, prefix] of [[true, true, '7. [x]'], [true, false, '7.'], [false, true, '[x]']] as const) {
      const selection = new MarkerTextSelection(doc.resolve(start), doc.resolve(start + 6), { marker, task })
      const data = copyContext(source, selection)
      const keep = marker && task
      expect(data.get('text/plain')).toBe('  '.repeat(keep ? sourceLevel - 1 : 0) + prefix + ' Tarefa')
      for (const level of [0, 2]) {
        const target = open('<p data-indent="' + level + '"></p>')
        clipboard(target, 'paste', data)
        expect(textLevel(target, 'Tarefa')).toBe(level + (keep ? sourceLevel : 1))
      }
    }
    // A hidden numeric marker does not need to be included to copy the indent.
    source.view.dom.dataset.taskMarkerReplacement = 'all'
    const visible = new MarkerTextSelection(doc.resolve(start), doc.resolve(start + 6), { marker: false, task: true })
    const target = open('<p></p>')
    clipboard(target, 'paste', copyContext(source, visible))
    expect(textLevel(target, 'Tarefa')).toBe(sourceLevel)
    expect(target.state.doc.resolve(position(target, 'Tarefa')).node(-1).type.name).toBe('taskItem')
  })

  it('a área de recuo da linha simples e o comando do menu escolhem entre colagem recuada e em fluxo', () => {
    const source = open('<p data-indent="3"><em>Palavra</em></p>')
    const { doc } = source.state
    const start = position(source, 'Palavra')
    for (const end of [start + 3, start + 7]) {
      const text = doc.textBetween(start, end)
      for (const include of [false, true]) {
        const flags = { marker: false, task: false, indent: include }
        const range = new MarkerTextSelection(doc.resolve(end), doc.resolve(start), undefined, flags)
        source.view.dispatch(source.state.tr.setSelection(range))
        const native = new Map<string, string>()
        clipboard(source, 'copy', native)
        const menu = contextClipboardContent(source.view, TextSelection.create(doc, start, end), { linePos: start - 1, include })
        expect(native.get('text/html')).toBe(menu.html)
        expect(native.get('text/plain')).toBe((include ? '      ' : '') + text)
        const target = open('<p>AB</p>')
        target.commands.setTextSelection(2)
        clipboard(target, 'paste', native)
        expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent)).toEqual(include ? ['A', text, 'B'] : ['A' + text + 'B'])
        expect(target.view.dom.querySelector('em')?.textContent).toBe(text)
        if (include) expect(textLevel(target, text)).toBe(3)
      }
    }
    const plain = open('<p>Sem recuo</p>'), target = open('<p>AB</p>')
    target.commands.setTextSelection(2)
    clipboard(target, 'paste', copyContext(plain, plain.state.selection))
    expect(target.state.doc.firstChild?.textContent).toBe('ASem recuoB')
  })

  it('reúne palavras na mesma linha e cola as linhas escolhidas em ordem, sem marcadores nem recuo', () => {
    const source = open('<ol start="7"><li data-task-checked="true"><p><strong>Um</strong> ou <em>dois</em><br>Três</p></li></ol>' +
      '<p>Omitida</p><p data-indent="3">Última linha</p>')
    const { doc, tr } = source.state
    const first = position(source, 'Um ou doisTrês'), last = position(source, 'Última linha')
    const fromParts = { marker: false, task: false, indent: false }
    const selection = DisjointTextSelection.create(doc, [
      { from: last, to: last + 'Última linha'.length, fromParts },
      { from: first + 6, to: first + 10 },
      { from: first + 11, to: first + 15, fromParts },
      { from: first, to: first + 2, fromParts },
    ], first, false)
    source.view.dispatch(tr.setSelection(selection))
    const data = new Map<string, string>()
    clipboard(source, 'copy', data)
    expect(copyContext(source, selection.getBookmark().resolve(doc))).toEqual(data)
    expect(data.get('text/plain')).toBe('Um dois\nTrês\nÚltima linha')
    const target = open('<p></p>')
    clipboard(target, 'paste', data)
    expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent)).toEqual(['Um dois', 'Três', 'Última linha'])
    expect(target.view.dom.querySelector('strong')?.textContent).toBe('Um')
    expect(target.view.dom.querySelector('em')?.textContent).toBe('dois')
    expect(target.view.dom.querySelector('li, [data-indent]')).toBeNull()
  })

  it('preserva o prefixo escolhido por arraste e evita duplicar o espaço selecionado', () => {
    const source = open('<ol start="7"><li data-task-checked="true"><p>Um ou dois</p></li></ol>')
    const start = position(source, 'Um ou dois')
    const selection = DisjointTextSelection.create(source.state.doc, [
      { from: start, to: start + 3, fromParts: { marker: true, task: false } },
      { from: start + 6, to: start + 10 },
    ], start, false)
    const data = copyContext(source, selection)
    expect(data.get('text/plain')).toBe('7. Um dois')
    const html = new DOMParser().parseFromString(data.get('text/html')!, 'text/html')
    expect(html.querySelector('ol[start="7"] li:not([data-task-checked]) p')?.textContent).toBe('Um dois')
  })

  it('recorta trechos em linhas separadas por quebras literais sem remover o intervalo entre eles', () => {
    const source = open('<p></p>')
    source.view.dispatch(source.state.tr.insertText('A ou B\r\nC ou D'))
    const { doc, tr } = source.state
    const spans = [1, 6, 9, 14].map(from => ({ from, to: from + 1 }))
    source.view.dispatch(tr.setSelection(DisjointTextSelection.create(doc, spans, 7, true)))
    const { data } = menuCut(source)
    expect(data.get('text/plain')).toBe('A B\nC D')
    expect(source.state.doc.textContent).toBe(' ou \r\n ou ')
    expect(runEditorAction(source, 'undo')).toBe(true)
    expect(source.state.doc.eq(doc)).toBe(true)
  })

  it('copia cada faixa de Ctrl com seus próprios extremos e partes de marcador', () => {
    const source = open('<ol start="7"><li data-task-checked="true"><p>Tarefa</p></li><li><p>Omitida</p></li>' +
      '<li><p>Começo</p></li></ol><p data-indent="3">Recuado</p><p>Intervalo</p><p data-indent="4">Final</p>')
    const { doc } = source.state
    const first = position(source, 'Tarefa'), middle = position(source, 'Começo'), last = position(source, 'Final')
    const selection = DisjointTextSelection.create(doc, [
      { from: last + 1, to: last + 3 },
      { from: middle + 2, to: position(source, 'Recuado') + 7 },
      { from: first, to: first + 3, fromParts: { marker: false, task: true } },
    ], first, false)
    source.view.dispatch(source.state.tr.setSelection(selection))
    const data = new Map<string, string>()
    clipboard(source, 'copy', data)
    expect(copyContext(source, selection.getBookmark().resolve(doc))).toEqual(data)
    expect(data.get('text/plain')).toBe('[x] Tar\nmeço\n      Recuado\nin')
    const target = open('<p></p>')
    clipboard(target, 'paste', data)
    expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent)).toEqual(['Tar', 'meço', 'Recuado', 'in'])
    const task = target.state.doc.resolve(position(target, 'Tar')).node(-1)
    expect(task.type.name).toBe('taskItem')
    expect(task.attrs.checked).toBe(true)
    expect(labels(target)).toEqual([])
    expect(textLevel(target, 'Recuado') - textLevel(target, 'meço')).toBe(3)
  })

  it('mantém a colagem comum de prosa selecionada entre dois parágrafos', () => {
    const origin = open('<p>Início</p><p>Última</p>')
    origin.commands.setTextSelection({ from: position(origin, 'Início') + 2, to: position(origin, 'Última') + 3 })
    const data = new Map<string, string>()
    clipboard(origin, 'copy', data)
    const target = open('<p>AB</p>')
    target.commands.setTextSelection(position(target, 'AB') + 1)
    clipboard(target, 'paste', data)
    expect([...target.view.dom.querySelectorAll('p')].map(node => node.textContent))
      .toEqual(['Aício', 'ÚltB'])
  })

  it('preserva o texto ao redor do cursor e o estado das tarefas copiadas', () => {
    const origin = open('<ul data-type="taskList"><li data-type="taskItem" data-checked="true">' +
      '<p>Revisada</p></li><li data-type="taskItem" data-checked="false"><p>Pendente</p></li></ul>')
    const target = open('<p data-indent="3">AntesDepois</p>')
    target.commands.setTextSelection(position(target, 'AntesDepois') + 'Antes'.length)
    clipboard(target, 'paste', copyLines(origin, 'Revisada', 'Pendente'))
    expect([...target.view.dom.querySelectorAll('p')].map(p => p.textContent))
      .toEqual(['Antes', 'Revisada', 'Pendente', 'Depois'])
    for (const [line, checked] of [['Revisada', true], ['Pendente', false]] as const) {
      const pos = target.state.doc.resolve(position(target, line))
      expect(pos.node(-1).type.name).toBe('taskItem')
      expect(pos.node(-1).attrs.checked).toBe(checked)
      expect(markerLevel(pos)).toBe(0)
    }
  })
})
