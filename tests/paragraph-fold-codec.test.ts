import { describe, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { sanitizeClipboardHTML } from '../src/editor/schema'

const id = '0edba6a3-d4bf-499e-8791-000000000009'
const group = 'data-fold-group="' + id + '"'

describe('Trechos recolhíveis em Markdown', () => {
  it('conserva os limites, as marcas e os parágrafos vazios em gravações sucessivas', () => {
    const doc = parseDocument([
      'Antes',
      '<p data-fold-group="' + id.toUpperCase() + '">Tema</p>',
      '<p ' + group + '><strong>Detalhe</strong></p>',
      '<p ' + group + '></p>',
      '<p data-indent="2" style="text-align:center" ' + group + '>Fim</p>',
      'Depois',
    ].join('\n\n'))
    expect(doc.content.content.map(node => node.attrs.foldGroup)).toEqual([null, id, id, id, id, null])
    expect(doc.child(4).attrs).toMatchObject({ indent: 2, textAlign: 'center' })
    const markdown = serializeMarkdown(doc)
    expect(markdown).toContain('Antes\n\n<p ' + group + '>Tema</p>')
    expect(markdown).toContain('<p ' + group + '><strong>Detalhe</strong></p>')
    expect(markdown).toContain('<p ' + group + '></p>')
    expect(markdown).toMatch(/Fim<\/p>\n\nDepois\n$/)
    const reopened = parseDocument(markdown)
    expect(reopened.eq(doc)).toBe(true)
    expect(serializeMarkdown(reopened)).toBe(markdown)
  })

  it('preserva o atributo em células e em itens numerados com caixa de tarefa', () => {
    const table = '<table><tr><th>Nome</th></tr><tr><td><p ' + group + '>Texto</p></td></tr></table>'
    const list = '<ol start="9"><li data-task-checked="true"><p ' + group + '>Revisar</p></li></ol>'
    const doc = parseDocument(table + '\n\n' + list)
    expect(doc.child(0).type.name).toBe('table')
    expect(doc.child(1).type.name).toBe('orderedList')
    const markdown = serializeMarkdown(doc)
    expect(markdown).toContain('<p ' + group + '>Texto</p>')
    expect(markdown).toContain('<ol start="9">')
    expect(markdown).toContain('<p ' + group + '><input type="checkbox" disabled checked>Revisar</p>')
    expect(parseDocument(markdown).eq(doc)).toBe(true)
  })

  it.each([
    '<p data-fold-group="">Texto</p>',
    '<p data-fold-group="inválido">Texto</p>',
    '<h2 ' + group + '>Texto</h2>',
  ])('preserva a fonte incompatível no arquivo e só retira o atributo ao colar %s', source => {
    const doc = parseDocument(source)
    expect(doc.child(0).type.name).toBe('rawMarkdown')
    expect(serializeMarkdown(doc).trimEnd()).toBe(source)
    const html = sanitizeClipboardHTML(source + '<p ' + group + '>Válido</p>')
    const pasted = new DOMParser().parseFromString(html, 'text/html').body
    expect(pasted.firstElementChild!.hasAttribute('data-fold-group')).toBe(false)
    expect(pasted.firstElementChild!.textContent).toBe('Texto')
    expect(pasted.lastElementChild!.getAttribute('data-fold-group')).toBe(id)
  })

  it('interrompe a gravação de um grupo inválido criado no editor', () => {
    expect(() => serializeMarkdown({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { foldGroup: 'inválido' }, content: [{ type: 'text', text: 'Texto' }] }],
    })).toThrow()
  })
})
