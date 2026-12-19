import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { tableContentClipboard } from '../src/editor/table-content-clipboard'
import { pickAxis, tableArea } from '../src/editor/table-ranges'

const editors: Editor[] = []
function open(content: string) {
  const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content })
  editors.push(editor)
  return editor
}
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

function paste({ html, text }: { html: string; text: string }) {
  const editor = open('<p></p>')
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: {
    files: [], types: ['text/plain', 'text/html'],
    getData: (format: string) => format === 'text/plain' ? text : format === 'text/html' ? html : '',
  } })
  editor.view.dom.dispatchEvent(event)
  const { doc, schema } = editor.state
  doc.check()
  expect(parseDocument(serializeMarkdown(doc), schema).eq(doc)).toBe(true)
  return editor.view.dom
}

it.each([true, false])('copia uma seleção mista na ordem de leitura, sem repetir a célula mesclada (marcadores %s)', markers => {
  const source = open('<p>Antes</p><table>' +
    '<tr><th colspan="2"><ol start="7"><li data-task-checked="true"><p><strong>Pai</strong></p>' +
    '<ul><li data-marker-style="square"><p>Filho</p></li></ul></li></ol></th><th>Fora</th></tr>' +
    '<tr><td></td><td><p data-indent="2"><em>Detalhe</em></p></td><td>Depois</td></tr>' +
    '<tr><td>Fora</td><td><ol start="12"><li>Final</li></ol></td><td>Fora</td></tr></table>')
  const ref = { tablePos: source.state.doc.firstChild!.nodeSize, row: 1, column: 1 }
  pickAxis(source.view, ref, 'row', [1], [1])
  const before = source.state
  const data = tableContentClipboard(source.view, tableArea(before, ref), markers)!
  expect(source.state).toBe(before)
  expect(data.html).not.toMatch(/<table|<th|<td|Fora|Antes/)
  expect(data.text).toBe(markers ? '7. [x] Pai\n  ▪ Filho\n    Detalhe\nDepois\n12. Final' :
    'Pai\n  Filho\n    Detalhe\nDepois\nFinal')
  const target = paste(data)
  expect(target.querySelector('strong')?.textContent).toBe('Pai')
  expect(target.querySelector('p[data-indent="2"] em')?.textContent).toBe('Detalhe')
  expect(target.textContent).toBe('PaiFilhoDetalheDepoisFinal')
  if (markers) {
    expect(target.querySelector('ol li[data-task-checked="true"] ul li')?.textContent).toBe('Filho')
    expect([...target.querySelectorAll('li')].map(li => li.dataset.listMarker)).toEqual(['7.', '▪', '12.'])
  } else {
    expect(target.querySelector('li, ol, ul, input, [data-task-checked]')).toBeNull()
    expect(target.querySelector('p[data-indent="1"]')?.textContent).toBe('Filho')
  }
})

it.each([true, false])('mantém a mídia de uma tarefa e a numeração própria de cada célula (marcadores %s)', markers => {
  const source = open('<table><tr><td><ul data-type="taskList"><li data-type="taskItem" data-checked="true">' +
    '<p></p><figure data-notarium="media" data-loop="false"><a href="https://exemplo.org/aula.mp4">Aula</a></figure>' +
    '</li></ul></td><td><ol start="3"><li>A</li></ol></td><td><ol start="8"><li>B</li></ol></td></tr></table>')
  const ref = { tablePos: 0, row: 0, column: 0 }
  pickAxis(source.view, ref, 'row', [0])
  const data = tableContentClipboard(source.view, tableArea(source.state, ref), markers)!
  expect(data.text).toBe(markers ? '[x] Aula\n3. A\n8. B' : 'Aula\nA\nB')
  const target = paste(data)
  expect(target.querySelectorAll('figure.media-file')).toHaveLength(1)
  expect([...target.querySelectorAll<HTMLElement>('ol li')].map(li => li.dataset.listMarker)).toEqual(markers ? ['3.', '8.'] : [])
  expect(target.querySelectorAll('li[data-checked="true"]')).toHaveLength(Number(markers))
})

it('devolve uma cópia inline para o único parágrafo e ignora uma seleção toda vazia', () => {
  const source = open('<table><tr><td><p></p></td><td><p></p><p></p></td><td><strong>Único</strong></td></tr></table>')
  const ref = { tablePos: 0, row: 0, column: 0 }
  pickAxis(source.view, ref, 'column', [0, 1])
  expect(tableContentClipboard(source.view, tableArea(source.state, ref), true)).toBeUndefined()
  pickAxis(source.view, ref, 'row', [0])
  const data = tableContentClipboard(source.view, tableArea(source.state, ref), true)!
  expect(data.text).toBe('Único')
  expect(data.html).toMatch(/data-pm-slice="1 1 /)
  expect(data.html).toContain('<strong>Único</strong>')
})
