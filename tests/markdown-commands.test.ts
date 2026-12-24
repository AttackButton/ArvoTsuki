import { afterEach, expect, it, vi } from 'vitest'
import { markdownAddressEvent, markdownCommands, type MarkdownAddress } from '../src/editor/markdown-commands'
import { createMarkdownVisual, visualMarkdown } from '../src/editor/markdown-visual'

const preferences = { shortcuts: { bold: 'Ctrl+j' } }
function source(value: string, selection = value) {
  const field = document.body.appendChild(document.createElement('textarea'))
  field.value = value
  const from = value.indexOf(selection)
  field.setSelectionRange(from, from + selection.length)
  return { field, commands: markdownCommands(field, preferences),
    selected: () => field.value.slice(field.selectionStart, field.selectionEnd) }
}
function key(key: string, shiftKey = false) {
  return new KeyboardEvent('keydown', { ctrlKey: true, key, shiftKey, cancelable: true })
}
afterEach(() => { document.body.replaceChildren() })

it('o atalho personalizado formata só o trecho selecionado, mantendo o foco e a seleção do texto', () => {
  const { field, commands, selected } = source('Antes **forte** e leve depois', 'leve')
  const input = vi.fn()
  field.addEventListener('input', input)
  expect(commands.keyDown(key('b'))).toBe(false)
  const shortcut = key('j')
  expect(commands.keyDown(shortcut)).toBe(true)
  expect(shortcut.defaultPrevented).toBe(true)
  expect(field.value).toBe('Antes **forte** e **leve** depois')
  expect(input).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(field)
  expect(selected()).toBe('leve')
  expect(commands.active('bold')).toBe(true)
  expect(commands.active('italic')).toBe(false)
  commands.run('italic')
  expect(field.value).toBe('Antes **forte** e ***leve*** depois')
  commands.run('italic')
  commands.run('bold')
  expect(field.value).toBe('Antes **forte** e leve depois')
  expect(commands.keyDown(key('s'))).toBe(false)
  expect(commands.run('underline')).toBe(false)
})

it('não alcança a linha seguinte da seleção e troca marcadores em vez de empilhá-los', () => {
  const { field, commands } = source('antes\nUm\nDois\ndepois', 'Um\nDois\n')
  commands.run('orderedList')
  expect(field.value).toBe('antes\n1. Um\n2. Dois\ndepois')
  commands.run('bulletList')
  expect(field.value).toBe('antes\n- Um\n- Dois\ndepois')
  commands.run('cycleTaskState')
  expect(field.value).toBe('antes\n- [ ] Um\n- [ ] Dois\ndepois')
  commands.run('cycleTaskState')
  expect(field.value).toBe('antes\n- [x] Um\n- [x] Dois\ndepois')
  commands.run('cycleTaskState')
  commands.run('heading2')
  expect(commands.level()).toBe(2)
  commands.run('heading4')
  expect(field.value).toBe('antes\n#### Um\n#### Dois\ndepois')
  commands.run('paragraph')
  commands.run('blockquote')
  expect(field.value).toBe('antes\n> Um\n> Dois\ndepois')
  commands.run('blockquote')
  expect(field.value).toBe('antes\nUm\nDois\ndepois')
})

it('usa delimitadores seguros para código, marca-texto e endereços editáveis', () => {
  const { field, commands } = source('a`b')
  commands.run('inlineCode')
  expect(field.value).toBe('``a`b``')
  commands.run('inlineCode')
  expect(field.value).toBe('a`b')
  const block = source('antes\n```\ndepois', '```')
  block.commands.run('codeBlock')
  expect(block.field.value).toBe('antes\n````\n```\n````\ndepois')
  block.commands.run('codeBlock')
  expect(block.field.value).toBe('antes\n```\ndepois')
  const mark = source('a grifar b', 'grifar')
  mark.commands.run('highlight')
  expect(mark.field.value).toBe('a <mark>grifar</mark> b')
  mark.commands.run('highlight')
  expect(mark.field.value).toBe('a grifar b')
  for (const action of ['image', 'link'] as const) {
    const ref = source('a [1] b', '[1]')
    ref.commands.run(action)
    expect(ref.field.value).toBe('a ' + (action === 'image' ? '!' : '') + '[\\[1\\]](https://) b')
    expect(ref.selected()).toBe('https://')
  }
})

it('separa blocos e posiciona o cursor na primeira célula sem substituir texto', () => {
  const { field, commands } = source('AntesDepois', 'Antes')
  commands.run('table')
  expect(field.value).toBe('Antes\n\n|  |  |\n| --- | --- |\n|  |  |\n\nDepois')
  expect(field.selectionStart).toBe('Antes\n\n| '.length)
  const line = source('Antes\n\nDepois', 'Antes')
  line.commands.run('horizontalRule')
  expect(line.field.value).toBe('Antes\n\n---\n\nDepois')
  expect(line.field.selectionStart).toBe('Antes\n\n---\n\n'.length)
})

it('aplica ações no documento visual, respeita o histórico e pede endereço sem lançar a navegação da nota', () => {
  const editor = createMarkdownVisual(document.body.appendChild(document.createElement('div')), 'Trecho')
  try {
    editor.view.setProps({ handleScrollToSelection: () => true })
    const commands = markdownCommands(editor, preferences)
    editor.commands.setTextSelection({ from: 1, to: 7 })
    for (const shortcut of [key('b'), key('u')]) {
      expect(commands.keyDown(shortcut)).toBe(true)
      expect(shortcut.defaultPrevented).toBe(true)
    }
    expect(visualMarkdown(editor)).toBe('Trecho')
    expect(commands.keyDown(key('j'))).toBe(true)
    expect(visualMarkdown(editor)).toBe('**Trecho**')
    expect(commands.keyDown(key('z'))).toBe(true)
    expect(visualMarkdown(editor)).toBe('Trecho')
    expect(commands.keyDown(key('y'))).toBe(true)
    expect(visualMarkdown(editor)).toBe('**Trecho**')
    commands.run('undo')
    editor.commands.setTextSelection({ from: 1, to: 7 })
    commands.element.addEventListener(markdownAddressEvent, e => {
      const request = (e as CustomEvent<MarkdownAddress>).detail
      request.insert(request.image ? 'mapa.png' : 'guia.md')
    })
    commands.keyDown(key('k'))
    expect(visualMarkdown(editor)).toBe('[Trecho](guia.md)')
    editor.commands.setTextSelection(7)
    commands.run('image')
    expect(visualMarkdown(editor)).toBe('[Trecho](guia.md)![](mapa.png)')
    expect(commands.run('underline')).toBe(false)
  } finally { editor.destroy() }
})

it('o editor visual insere uma tabela portátil, com cabeçalho', () => {
  const editor = createMarkdownVisual(document.body.appendChild(document.createElement('div')), '')
  try {
    const commands = markdownCommands(editor, preferences)
    expect(commands.run('table')).toBe(true)
    expect(editor.view.dom.querySelectorAll('th')).toHaveLength(2)
    expect(editor.view.dom.querySelectorAll('td')).toHaveLength(2)
    expect(visualMarkdown(editor)).toContain('|')
    expect(commands.can('table')).toBe(false)
  } finally { editor.destroy() }
})

function altArrow(direction: 'Up' | 'Down' | 'Left' | 'Right', options: KeyboardEventInit = {}) {
  return new KeyboardEvent('keydown', { key: 'Arrow' + direction, altKey: true, cancelable: true, ...options })
}

it('move linhas inteiras na fonte sem incluir a linha onde a seleção termina na coluna zero', () => {
  const { field, commands, selected } = source('um\ndois\ntrês\nquatro', 'dois\n')
  field.setSelectionRange(3, 8, 'backward')
  commands.keyDown(altArrow('Down'))
  expect(field.value).toBe('um\ntrês\ndois\nquatro')
  expect(selected()).toBe('dois\n')
  expect(field.selectionDirection).toBe('backward')
  commands.keyDown(altArrow('Up'))
  expect(field.value).toBe('um\ndois\ntrês\nquatro')
  expect([field.selectionStart, field.selectionEnd]).toEqual([3, 8])
})

it('mantém os atalhos verticais do Markdown mesmo se a nota usar outras teclas', () => {
  const { field } = source('um\n\ntrês', '')
  const commands = markdownCommands(field, { shortcuts: { moveLineUp: 'Ctrl+j', bold: 'Alt+ArrowUp' } })
  field.setSelectionRange(4, 4)
  for (const event of [altArrow('Up', { isComposing: true }), altArrow('Up', { shiftKey: true }),
    altArrow('Left'), altArrow('Right'), key('j')]) commands.keyDown(event)
  expect(field.value).toBe('um\n\ntrês')
  commands.keyDown(altArrow('Up'))
  expect(field.value).toBe('um\ntrês\n')
  expect(field.selectionStart).toBe(3)
  field.readOnly = true
  commands.keyDown(altArrow('Up'))
  expect(field.value).toBe('um\ntrês\n')
})

it.each([
  ['Um\nDois\nTrês', 'Dois', 'Dois\nUm\nTrês'],
  ['Um  \nDois', 'Dois', 'Dois  \nUm'],
  ['Um\n**Dois**\nTrês', 'Dois', '**Dois**\nUm\nTrês'],
  ['~~~js\na()\nb()\n~~~\n', 'b()', '~~~js\nb()\na()\n~~~\n'],
  ['Antes\n\n## Um\n\nDois', 'Dois', 'Antes\n\nDois\n\n## Um'],
  ['1. Um\n2. **Dois**\n3. Três', 'Dois', '1. **Dois**\n2. Um\n3. Três'],
  ['- [ ] Um\n- [x] Dois\n    - filho\n- [ ] Três', 'Dois', '- [x] Dois\n    - filho\n- [ ] Um\n- [ ] Três'],
  ['* Pai\n    * Um\n    * Dois\n* Outro', 'Dois', '* Pai\n    * Dois\n    * Um\n* Outro'],
  ['> Um\n>\n> Dois', 'Dois', '> Dois\n>\n> Um'],
])('Alt+↑ conserva a estrutura de %j no visual e Ctrl+Z restaura a grafia', (input, word, result) => {
  const editor = createMarkdownVisual(document.createElement('div'), input)
  try {
    editor.view.setProps({ handleScrollToSelection: () => true })
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.text?.includes(word)) at = pos + node.text.indexOf(word) + 1
    })
    expect(at).toBeGreaterThan(0)
    editor.commands.setTextSelection(at)
    const commands = markdownCommands(editor, preferences)
    const move = altArrow('Up')
    expect(commands.keyDown(move)).toBe(true)
    expect(move.defaultPrevented).toBe(true)
    expect(visualMarkdown(editor)).toBe(result)
    expect(editor.state.selection.$head.nodeAfter?.text?.startsWith(word.slice(1))).toBe(true)
    commands.keyDown(key('z'))
    expect(visualMarkdown(editor)).toBe(input)
    expect(editor.state.selection.head).toBe(at)
  } finally { editor.destroy() }
})

it('ignora uma seleção total e a borda de uma sublista sem retirar o item de seu nível', () => {
  const input = 'Antes\n\n- Pai\n    - Filho\n- Outro'
  const editor = createMarkdownVisual(document.createElement('div'), input)
  try {
    editor.view.setProps({ handleScrollToSelection: () => true })
    const commands = markdownCommands(editor, preferences)
    editor.commands.selectAll()
    commands.keyDown(altArrow('Down'))
    editor.state.doc.descendants((node, pos) => {
      if (node.text === 'Filho') editor.commands.setTextSelection(pos)
    })
    commands.keyDown(altArrow('Up'))
    commands.keyDown(altArrow('Down'))
    expect(visualMarkdown(editor)).toBe(input)
    expect(commands.can('undo')).toBe(false)
  } finally { editor.destroy() }
})

it('terminar a seleção no começo de outro parágrafo não inclui esse parágrafo no movimento', () => {
  const editor = createMarkdownVisual(document.createElement('div'), 'Um\n\nDois\n\nTrês')
  try {
    editor.view.setProps({ handleScrollToSelection: () => true })
    const commands = markdownCommands(editor, preferences)
    editor.commands.setTextSelection({ from: 1, to: 5 })
    commands.keyDown(altArrow('Down'))
    expect(visualMarkdown(editor)).toBe('Dois\n\nUm\n\nTrês')
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([7, 11])
    commands.keyDown(altArrow('Down'))
    expect(visualMarkdown(editor)).toBe('Dois\n\nTrês\n\nUm')
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([13, 15])
    commands.keyDown(altArrow('Up'))
    expect(visualMarkdown(editor)).toBe('Dois\n\nUm\n\nTrês')
  } finally { editor.destroy() }
})

it('mantém o parágrafo entre duas listas que se uniriam ao reabrir', () => {
  const text = '- Uma\n\nEntre\n\n- Outra'
  const editor = createMarkdownVisual(document.createElement('div'), text)
  try {
    editor.view.setProps({ handleScrollToSelection: () => true })
    editor.commands.setTextSelection(editor.state.doc.firstChild!.nodeSize + 1)
    const commands = markdownCommands(editor, preferences)
    commands.keyDown(altArrow('Up'))
    commands.keyDown(altArrow('Down'))
    expect(visualMarkdown(editor)).toBe(text)
    expect(commands.can('undo')).toBe(false)
  } finally { editor.destroy() }
})
