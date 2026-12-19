import { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { fitIndentedColumns, resizeFittedColumn } from '../src/editor/table-display-widths'

it('adapta larguras na proporção original e redistribui o espaço quando uma coluna atinge o mínimo', () => {
  const source = [100, 300]
  expect(fitIndentedColumns(source, 200)).toEqual([50, 150])
  expect(fitIndentedColumns(source, 100)).toEqual([36, 64])
  expect(fitIndentedColumns([8, 300], 100)).toEqual([8, 92])
  expect(fitIndentedColumns(source, 400)).toBe(source)
  expect(fitIndentedColumns(source, 70)).toBe(source)
})

it('arrastar a divisória usa as coordenadas visíveis e só altera a largura original da coluna escolhida', () => {
  const source = [200, 300, 500]
  const room = 500
  const at = (widths: number[], i: number) => fitIndentedColumns(widths, room).slice(0, i + 1).reduce((a, b) => a + b)
  for (const i of [0, 1]) {
    for (const delta of [26, -26]) {
      const updated = source.with(i, resizeFittedColumn(source, room, i, delta))
      expect(Math.abs(at(updated, i) - at(source, i) - delta)).toBeLessThan(1)
      expect(updated.filter((_, col) => col !== i)).toEqual(source.filter((_, col) => col !== i))
    }
    expect(resizeFittedColumn(source, room, i, 0)).toBe(source[i])
  }
})

it('o recuo visual de uma célula mesclada usa as colunas que ela ocupa e não é salvo no conteúdo', () => {
  const editor = new Editor({
    extensions: [...editorExtensions(), ListEditing],
    content: '<table><tr><td rowspan="2" data-colwidth="250">A</td><td data-colwidth="55">B</td>' +
      '<td data-colwidth="66">C</td></tr><tr><td colspan="2" data-colwidth="55,66">' +
      '<p data-indent="1">D</p><p data-indent="3">E</p></td></tr></table>',
  })
  try {
    const cells = editor.view.dom.querySelectorAll<HTMLElement>('[data-cell-indent]')
    expect(cells).toHaveLength(1)
    const style = cells[0].style
    expect(style.getPropertyValue('--cell-levels')).toBe('3')
    const width = style.getPropertyValue('--cell-width')
    expect(width).not.toContain('--folio-column-0')
    expect(width).toContain('--folio-column-1')
    expect(width).toContain('--folio-column-2')
    expect(editor.getHTML()).not.toMatch(/data-cell-indent|--cell-|--folio-column-/)
    expect(editor.getHTML()).toContain('data-indent="3"')
  } finally {
    editor.destroy()
  }
})
