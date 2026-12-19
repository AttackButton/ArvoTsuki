import { expect, it } from 'vitest'
import { DOMParser as ModelParser, DOMSerializer, type Node } from '@tiptap/pm/model'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { sanitizeClipboardHTML } from '../src/editor/schema'
import { structuredTextSlice } from '../src/editor/clipboard-structured-text'
import { convertMarkdown } from '../electron/import-markdown'
import { inlineTagIds } from '../electron/inline-tags'
import { graphComment } from '../src/shared/math-markdown-syntax'

function equations(doc: Node) {
  const tex: string[] = []
  doc.descendants(node => {
    if (node.type.name === 'inlineMath' || node.type.name === 'blockMath') tex.push(node.attrs.tex)
  })
  return tex
}
function stable(source: string, expected: string[]) {
  const doc = parseDocument(source)
  expect(equations(doc)).toEqual(expected)
  const saved = serializeMarkdown(doc)
  const next = parseDocument(saved)
  expect(next.eq(doc)).toBe(true)
  expect(serializeMarkdown(next)).toBe(saved)
  return saved
}

it('mantém TeX em linha e bloco, matrizes, quebras e expressões incompletas', () => {
  const frac = String.raw`\frac{x_1^2}{\alpha + 1}`
  const matrix = String.raw`\begin{pmatrix}
  a & b \\
  c & d
\end{pmatrix}`
  const source = '# Resultado $x^2$\n\nVeja $' + frac + '$ e $x_{k$!\n\n$$\n' + matrix + '\n$$\n'
  expect(stable(source, ['x^2', frac, 'x_{k', matrix])).toBe(source)
  expect(stable('$$y = x$$', ['y = x'])).toBe('$$\ny = x\n$$\n')
  stable('Uma frase\n$$\r\nx+y\r\n$$\nOutra frase', ['x+y'])
})

it('evita preços, cifrões escapados, código, URLs, links e YAML', () => {
  const source = [
    '---', 'title: $x$', '---', '',
    'R$ 20 e R$ 10. US$2 e US$3. $20 e $30. \\$x\\$ e `$x$`.',
    'https://example.org/$x$/ [Endereço](https://example.org/$x$)', '',
    'Exemplo <code>$x$</code>', '',
    '~~~tex', '$x$ e $$y$$', '~~~', '',
    'Não terminou $a + b', '', '$$', 'bloco aberto', '', '# Ainda um título',
  ].join('\n')
  const saved = stable(source, [])
  expect(saved).toContain('# Ainda um título')
  stable('Desconto $\\text{R\\$ 30}$ e $1 + 1 = 2$.', ['\\text{R\\$ 30}', '1 + 1 = 2'])
})

it('mantém fórmulas com marcas, listas, citações e células', () => {
  const source = [
    '- $a$ com **$b + c$**', '- [x] Medir $\\sqrt{x}$', '',
    '> $$', '> f(x) = x_0 - 1', '> $$', '',
    '| T | V |', '| - | - |', '| $x^2$ | $a < b$ |',
  ].join('\n')
  const saved = stable(source, ['a', 'b + c', '\\sqrt{x}', 'f(x) = x_0 - 1', 'x^2', 'a < b'])
  expect(saved).toContain('**$b + c$**')
  expect(saved).toContain('| $x^2$ | $a < b$ |')
})

it('conserva os cifrões em descrições de imagem e notas de rodapé de texto simples', () => {
  const source = '![figura $x$](https://example.org/test.png) Veja[^1].\n\n[^1]: Use $x$ na conta.'
  const doc = parseDocument(source)
  expect(doc.firstChild!.firstChild!.attrs.alt).toBe('figura $x$')
  expect(doc.firstChild!.child(2).attrs.text).toBe('Use $x$ na conta.')
  stable(source, [])
})

it('impede que texto literal vire uma fórmula ao salvar parágrafos independentes', () => {
  const source = '\\$\\$\n\neste é apenas um exemplo de \\$x\\$\n\n\\$\\$\n\n$y$'
  const saved = stable(source, ['y'])
  expect(saved).toContain('\\$$\n\n')
  expect(saved).toContain('\\$x$')
  expect(saved).toContain('\n\n$y$')
})

it('guarda os controles do gráfico num comentário válido e preserva comentários desconhecidos', () => {
  const graph = JSON.stringify({ x: -3, parameter: 't', text: 'linha --> próxima' })
  const source = '$$\ny=x^2\n$$\n' + graphComment(graph)
  expect(parseDocument(source).firstChild!.attrs.graph).toBe(graph)
  expect(stable(source, ['y=x^2'])).toBe(source + '\n')
  expect(stable('- Lista\n  $$\n  x\n  $$\n  ' + graphComment(graph), ['x'])).toContain('notarium:graph=')
  const unknown = '$$\ny=x\n$$\n<!-- notarium:graph=inválido -->'
  const doc = parseDocument(unknown)
  expect(doc.firstChild!.attrs.graph).toBeNull()
  expect(doc.lastChild!.type.name).toBe('rawMarkdown')
  expect(stable(unknown, ['y=x'])).toContain('<!-- notarium:graph=inválido -->')
})

it('guarda escala e alinhamento do bloco sem alterar o TeX ou os controles do gráfico', () => {
  const graph = '{"x":-2}'
  const source = '$$\nx\n$$\n<!-- notarium:math-size=50 -->\n\n$$\ny=x^2\n$$\n' +
    graphComment(graph) + '\n<!-- notarium:math-size=400 -->\n<!-- notarium:math-align=right -->\n' +
    '<!-- notarium:math-background=#ffcc00 -->\n'
  const doc = parseDocument(source)
  expect(doc.firstChild!.attrs).toMatchObject({ tex: 'x', size: 50, graph: null, align: null, background: null })
  expect(doc.lastChild!.attrs).toMatchObject({ tex: 'y=x^2', size: 400, graph, align: 'right', background: '#ffcc00' })
  expect(stable(source, ['x', 'y=x^2'])).toBe(source)
  expect(convertMarkdown(source, () => undefined, () => {}).markdown).toBe(source)
  const reset = doc.toJSON()
  reset.content[1].attrs.size = null
  expect(serializeMarkdown(reset)).toBe(source.replace('<!-- notarium:math-size=400 -->\n', ''))
  reset.content[1].attrs.align = null
  reset.content[1].attrs.background = null
  expect(serializeMarkdown(reset)).toBe(source.split('<!-- notarium:math-size=400 -->')[0])
})

it('preserva a cor de fundo em linha e em bloco e rejeita cores fora do padrão hexadecimal', () => {
  const span = '<span data-notarium-math="inline" data-tex="x" data-math-background="#AaBbCc">x</span>'
  const block = '$$\nx\n$$\n<!-- notarium:math-background=#AaBbCc -->'
  const src = 'Veja ' + span + '.\n\n' + block
  const doc = parseDocument(src)
  expect(doc.firstChild!.child(1).attrs.background).toBe('#AaBbCc')
  expect(doc.lastChild!.attrs.background).toBe('#AaBbCc')
  expect(stable(src, ['x', 'x'])).toBe(src + '\n')
  for (const color of ['#fff', '#12345678', 'red', '123456', '#zzzzzz', 'url(a)']) {
    const invalid = span.replace('#AaBbCc', color)
    expect(parseDocument(invalid).firstChild!.type.name).toBe('rawMarkdown')
    expect(sanitizeClipboardHTML(invalid)).toBe('<span>x</span>')
    expect(parseDocument(block.replace('#AaBbCc', color)).lastChild!.type.name).toBe('rawMarkdown')
  }
})

it.each(['center-left', 'center-right'])('preserva %s no Markdown, na importação e na colagem de HTML', align => {
  const source = '$$\nx^2\n$$\n<!-- notarium:math-align=' + align + ' -->\n'
  const doc = parseDocument(source)
  expect(doc.firstChild!.attrs.align).toBe(align)
  expect(stable(source, ['x^2'])).toBe(source)
  expect(convertMarkdown(source, () => undefined, () => {}).markdown).toBe(source)
  const inline = '<span data-notarium-math="inline" data-tex="x" data-math-align="' + align + '">x</span>'
  const paragraph = 'Veja ' + inline + '.\n'
  expect(stable(paragraph, ['x'])).toBe(paragraph)
  const el = document.createElement('div')
  const schema = doc.type.schema
  el.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content))
  el.innerHTML = sanitizeClipboardHTML(el.innerHTML)
  expect(ModelParser.fromSchema(schema).parse(el).eq(doc)).toBe(true)
})

it('grava o alinhamento mesmo sem escala ou gráfico e preserva valores não reconhecidos', () => {
  const source = '$$\nx\n$$\n<!-- notarium:math-align=left -->\n'
  expect(parseDocument(source).firstChild!.attrs.align).toBe('left')
  expect(stable(source, ['x'])).toBe(source)
  const invalid = source.replace('left', 'justify')
  expect(parseDocument(invalid).lastChild!.type.name).toBe('rawMarkdown')
  expect(stable(invalid, ['x'])).toContain('<!-- notarium:math-align=justify -->')
  const html = '<span data-notarium-math="inline" data-tex="x" data-math-align="justify">x</span>'
  expect(parseDocument(html).firstChild!.type.name).toBe('rawMarkdown')
  expect(sanitizeClipboardHTML(html)).toBe('<span>x</span>')
})

it('preserva como fonte opções inválidas, repetidas ou separadas do bloco', () => {
  for (const option of ['49', '401', '1e2', '50.5', '150px']) {
    const src = '$$\nx\n$$\n<!-- notarium:math-size=' + option + ' -->'
    const doc = parseDocument(src)
    expect(doc.firstChild!.attrs.size).toBeNull()
    expect(doc.lastChild!.type.name).toBe('rawMarkdown')
    expect(stable(src, ['x'])).toContain('math-size=' + option)
    const invalid = '<div data-notarium-math="block" data-tex="x" data-math-size="' + option + '">x</div>'
    expect(parseDocument(invalid).firstChild!.type.name).toBe('rawMarkdown')
    expect(sanitizeClipboardHTML(invalid)).toBe('<div>x</div>')
  }
  const first = '$$\nx\n$$\n<!-- notarium:math-size=150 -->'
  const second = '<!-- notarium:math-size=200 -->'
  expect(stable(first + '\n' + second, ['x'])).toBe(first + '\n\n' + second + '\n')
  expect(parseDocument('$$x$$\n\n' + second).firstChild!.attrs.size).toBeNull()
})

it('guarda os ajustes de bloco na fórmula em linha e grava as demais com cifrões', () => {
  const src = 'Veja $a$ e **<span data-notarium-math="inline" data-tex="x^2" data-graph="{}" data-math-size="150" data-math-align="left">x^2</span>**.'
  const formula = parseDocument(src).firstChild!.child(3)
  expect(formula.attrs).toMatchObject({ tex: 'x^2', graph: '{}', size: 150, align: 'left' })
  expect(formula.marks[0].type.name).toBe('bold')
  expect(stable(src, ['a', 'x^2'])).toBe(src + '\n')
  const alignOnly = src.replace(' data-graph="{}" data-math-size="150"', '')
  expect(stable(alignOnly, ['a', 'x^2'])).toBe(alignOnly + '\n')
})

it('mantém o TeX em HTML controlado, inclusive nos casos ambíguos para Markdown', () => {
  const doc = parseDocument('No texto $x$ e $y$.\n\n$$x+y$$')
  const json = doc.toJSON()
  json.content[0].attrs.indent = 1
  json.content[0].content[1].attrs.tex = '<b> & "Código"'
  json.content[0].content[3].attrs.tex = ' x $ y '
  json.content[1].attrs.tex = 'x\n$$\ny'
  json.content[1].attrs.graph = '{"x":-1}'
  json.content[1].attrs.size = 125
  json.content[1].attrs.align = 'right'
  json.content[1].attrs.background = '#225588'
  const original = doc.type.schema.nodeFromJSON(json)
  const saved = serializeMarkdown(original)
  expect(saved).toContain('data-notarium-math="inline"')
  expect(saved).toContain('data-notarium-math="block"')
  expect(saved).toContain('data-math-size="125"')
  expect(saved).toContain('data-math-align="right"')
  expect(saved).toContain('data-math-background="#225588"')
  expect(saved).not.toContain('<b>')
  expect(parseDocument(saved).eq(original)).toBe(true)
})

it('a área de transferência reabre TeX puro e HTML do editor sem perder o gráfico', () => {
  const doc = parseDocument('Veja $a_1 < b$ e $x:y$.\n\n$$\ny=x\n$$\n' +
    graphComment('{"x":1}') + '\n<!-- notarium:math-size=125 -->\n<!-- notarium:math-align=left -->\n' +
    '<!-- notarium:math-background=#aec0de -->\n\n' +
    '<span data-notarium-math="inline" data-tex="x" data-graph="{}" data-math-size="75" ' +
    'data-math-align="right" data-math-background="#5799aa">x</span>')
  const schema = doc.type.schema
  const el = document.createElement('div')
  el.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content))
  el.innerHTML = sanitizeClipboardHTML(el.innerHTML)
  expect(el.querySelector('div[data-math-size="125"][data-math-align="left"]')).toBeTruthy()
  expect(el.querySelector('span[data-math-size="75"][data-math-align="right"]')).toBeTruthy()
  expect(el.querySelectorAll('[data-math-background]')).toHaveLength(2)
  expect(ModelParser.fromSchema(schema).parse(el).eq(doc)).toBe(true)
  const clipboard = (text: string) => ({ getData: (format: string) => format === 'text/plain' ? text : '' }) as DataTransfer
  const pasted = (text: string) => structuredTextSlice(clipboard(text), doc.resolve(1), null)?.content.firstChild
  expect(pasted('$x$')?.firstChild?.attrs.tex).toBe('x')
  expect(pasted('$$\nx + 1\n$$')?.attrs.tex).toBe('x + 1')
  expect(pasted('R$ 2 e R$ 3')).toBeUndefined()
  const invalid = '<span data-notarium-math="inline" data-tex="outra">texto</span>'
  expect(sanitizeClipboardHTML(invalid)).toBe('<span>texto</span>')
  expect(parseDocument('<p>' + invalid + '</p>').firstChild!.type.name).toBe('rawMarkdown')
})

it('o importador e o índice de tags não reescrevem supostos destinos dentro do TeX', () => {
  const tagged = '[#Alvo](folio-local://tag/ad3a4462-6791-4c6d-a484-f5271cf4ce1e)'
  const source = '$\\text{[[Nota]] ' + tagged + '}$\n\n$$\n![foto](a.png)\n$$\n\n' +
    'Veja <span data-notarium-math="inline" data-tex="[[Nota]]" data-math-size="120">[[Nota]]</span>.'
  const converted = convertMarkdown(source, () => { throw Error('destino inesperado') }, () => {})
  expect(converted.markdown).toBe(source)
  expect(converted.links).toBe(0)
  expect(inlineTagIds(source).size).toBe(0)
})
