// @vitest-environment node
import type { Line, Page } from 'tesseract.js'
import { expect, it } from 'vitest'
import { readImageLayout } from '../electron/ocr-recognition'
import { originalLines } from '../src/shared/ocr-line-breaks'

const size = { width: 560, height: 200 }
function line(text: string, y: number, x = 10, width = text.length * 5) {
  const bbox = { x0: x, x1: x + width, y0: y, y1: y + 10 }
  const words = Array.from(text.matchAll(/\S+/g), m => ({
    text: m[0], confidence: 95, bbox: { ...bbox, x0: x + m.index * 5, x1: x + (m.index + m[0].length) * 5 },
  }))
  return { text, bbox, words, confidence: 95 } as Line
}

async function read(...paragraphs: Line[][]) {
  const blocks = paragraphs.map(lines => ({
    paragraphs: [{ lines, confidence: 95, bbox: {
      x0: 10, x1: 500, y0: lines[0].bbox.y0, y1: lines.at(-1)!.bbox.y1,
    } }],
  }))
  const text = paragraphs.flat().map(l => l.text).join('\n')
  const result = await readImageLayout(new Uint8Array(), size, undefined, async () => ({ blocks, text } as Page))
  if (result === 'too-long') throw Error('Unexpected size')
  return result
}

const verses = [
  line('cai a noite', 10, 20), line('na sombra da árvore solitária', 25),
  line('e o mundo', 40), line('se enche de estrelas.', 55),
]

it('conserva o recuo do primeiro verso e une as estrofes de recortes distintos sem perder as caixas', async () => {
  const stanza = [line('e o vento', 85), line('leva a voz da minha terra.', 100)]
  const result = await read(verses, stanza)
  expect(result.text).toBe('  cai a noite\nna sombra da árvore solitária\ne o mundo\nse enche de estrelas.\n\ne o vento\nleva a voz da minha terra.')
  expect(result.words.map(w => result.text.slice(w.from, w.to))).toEqual(
    [...verses, ...stanza].flatMap(l => l.words.map(w => w.text)))
  expect(result.words.some(w => w.breakBefore)).toBe(false)
})

it('conserva sinais sem caixa própria ao recuperar os versos', async () => {
  const rows = structuredClone(verses)
  rows[1].text = '… ' + rows[1].text
  const result = await read(rows)
  expect(result.text).toContain('… na sombra da árvore solitária\ne o mundo')
  expect(result.words.at(-1)!.to).toBe(result.text.length)
})

it('respeita uma passagem em verso no meio de parágrafos corridos', async () => {
  const intro = 'As anotações da primeira página começam com este trecho literário.'
  const prose = 'Em seguida, a autora comenta como as imagens mudam a percepção'
  const result = await read([line(intro, 0), ...verses, line(prose, 70), line('de cada cena.', 85)])
  expect(result.text).toBe(intro + '\n\n  cai a noite\nna sombra da árvore solitária\ne o mundo\nse enche de estrelas.\n\n' +
    prose + ' de cada cena.')
  expect(originalLines(result).text).toContain(prose + '\nde cada cena.')
})

it('reúne a prosa de uma coluna estreita e inicia novo parágrafo após recuo', async () => {
  const rows = ['O grupo passou a', 'estudar os efeitos', 'do calor na água.', 'Uma nova etapa', 'teve início ali.']
  const result = await read(rows.map((s, i) => line(s, i * 15, i === 3 ? 20 : 10)))
  expect(result.text).toBe('O grupo passou a estudar os efeitos do calor na água.\n\nUma nova etapa teve início ali.')
  expect(originalLines(result).text).toBe(rows.slice(0, 3).join('\n') + '\n\n' + rows.slice(3).join('\n'))
})

it.each([
  ['profis-', 'sional.', 'profissional.'],
  ['médi\u00ad', 'cos.', 'médicos.'],
  ['cida-', 'de.', 'cidade.'],
  ['guarda-', 'chuva.', 'guarda-chuva.'],
  ['bem-', 'estar.', 'bem-estar.'],
  ['observa-', '-se.', 'observa-se.'],
  ['micro-', 'ondas.', 'micro-ondas.'],
  ['código ABC-', 'abc.', 'código ABC- abc.'],
  ['modelo 32-', '16.', 'modelo 32- 16.'],
])('mantém a grafia original de %s %s disponível mesmo após a reconstrução', async (a, b, final) => {
  const result = await read([line(a, 10), line(b, 25)])
  expect(result.text).toBe(final)
  const original = originalLines(result)
  expect(original.text).toBe(a + '\n' + b)
  expect(original.text.slice(original.words.at(-1)!.from)).toBe(b)
})

it('preserva o hífen entre parágrafos mesmo que a próxima palavra comece em minúscula', async () => {
  const result = await read([line('leitura-', 10), line('livre', 58)])
  expect(result.text).toBe('leitura-\n\nlivre')
  expect(originalLines(result)).toBe(result)
})
