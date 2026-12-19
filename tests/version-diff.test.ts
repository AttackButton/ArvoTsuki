import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { compareVersions } from '../src/editor/version-diff'
import { VersionDiff } from '../src/ui/VersionDiff'

it('conta linhas com exatidão, inclusive nas notas vazias e com quebras diferentes', () => {
  expect(compareVersions('', '')).toMatchObject({ added: 0, removed: 0, sections: [] })
  expect(compareVersions('', '\nA\n')).toMatchObject({ added: 2, removed: 0 })
  expect(compareVersions('A\n\nB\n', '')).toMatchObject({ added: 0, removed: 3 })
  const diff = compareVersions('A\r\nB', 'A\nB\n')!
  expect(diff.sections[0].lines.map(line => line.ending)).toEqual(['CRLF', 'Sem quebra no fim', 'LF', 'LF'])
})

it('distingue palavras, espaços e emoji sem mudar o texto selecionável', () => {
  const a = 'Revisar a  lição 📖 hoje.'
  const b = 'Ler a lição 👩🏽‍🏫 hoje.'
  const [removed, added] = compareVersions(a, b)!.sections[0].lines
  for (const line of [removed, added]) {
    expect(line.parts!.map(part => part.text).join('')).toBe(line.text)
    expect(line.parts!.find(part => part.text.includes('lição'))?.changed).toBe(false)
  }
  expect(removed.parts!.filter(part => part.changed).map(part => part.text)).toEqual(['Revisar', '  ', '📖'])
  expect(added.parts!.filter(part => part.changed).map(part => part.text)).toEqual(['Ler', ' ', '👩🏽‍🏫'])
})

it('mantém a numeração da versão e da nota, unindo apenas trechos próximos', () => {
  const a = Array.from({ length: 36 }, (_, i) => String(i + 1))
  const b = a.filter(line => line !== '7')
  b[8] = 'dez'
  b.splice(26, 0, 'nova')
  const diff = compareVersions(a.join('\n'), b.join('\n'))!
  expect(diff).toMatchObject({ added: 2, removed: 2, trailing: 6 })
  expect(diff.sections).toHaveLength(2)
  const [first, second] = diff.sections
  expect(first.skipped).toBe(3)
  expect(first.lines[0]).toMatchObject({ before: 4, after: 4 })
  expect(first.lines[3]).toMatchObject({ before: 7, after: undefined, kind: 'removed' })
  expect(first.lines.at(-1)).toMatchObject({ before: 13, after: 12 })
  expect(second.skipped).toBe(11)
  expect(second.lines[3]).toMatchObject({ text: 'nova', before: undefined, after: 27 })
  expect(second.lines.at(-1)).toMatchObject({ before: 30, after: 30 })
})

it('encontra uma sequência mínima de edições em notas com linhas vazias ou repetidas', () => {
  function distance(a: string[], b: string[]): number {
    if (!a.length || !b.length) return a.length + b.length
    if (a[0] === b[0]) return distance(a.slice(1), b.slice(1))
    return 1 + Math.min(distance(a.slice(1), b), distance(a, b.slice(1)))
  }
  const samples: string[][] = [[]]
  for (const prefix of samples) {
    if (prefix.length < 3) for (const next of ['', 'A', 'B']) samples.push([...prefix, next])
  }
  const markdown = (lines: string[]) => lines.map(line => line + '\n').join('')
  for (const a of samples) for (const b of samples) {
    const diff = compareVersions(markdown(a), markdown(b))!
    expect(diff.added + diff.removed).toBe(distance(a, b))
    if (!diff.sections.length) continue
    const rows = diff.sections.flatMap(section => section.lines)
    expect(rows.filter(row => row.before).map(row => row.text)).toEqual(a)
    expect(rows.filter(row => row.after).map(row => row.text)).toEqual(b)
  }
})

it('compara alterações distantes e recusa excessos sem truncar os dados', () => {
  const note = 'texto\n'.repeat(10_000)
  expect(compareVersions('A\n' + note + 'B', 'X\n' + note + 'Y')!.sections).toHaveLength(2)
  expect(compareVersions(note, 'outra\n'.repeat(10_000))).toBeNull()
  expect(compareVersions('', 'x'.repeat(20_001))).toBeNull()
  expect(compareVersions('a'.repeat(500_001), '')).toBeNull()
})

it('exibe Markdown inerte, navega por trechos e volta ao início ao mudar a versão', () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const show = (before: string, after: string) => flushSync(() => root.render(createElement(VersionDiff, { before, after })))
  try {
    const middle = '\ntexto'.repeat(12) + '\n'
    show('<img src="arquivo">' + middle + 'A', 'novo' + middle + 'B')
    expect(host.querySelector('img')).toBeNull()
    expect(host.textContent).toContain('<img src="arquivo">')
    const next = host.querySelector<HTMLButtonElement>('[aria-label="Próximo trecho"]')!
    flushSync(() => next.click())
    expect(host.querySelector('[aria-current]')?.textContent).toContain('B')
    expect(next.disabled).toBe(true)
    show('outro' + middle + 'A', 'novo' + middle + 'B')
    expect(host.querySelector('[aria-current]')?.textContent).toContain('outro')
    show('igual', 'igual')
    expect(host.textContent).toContain('mesmo conteúdo')
    show('', 'x'.repeat(20_001))
    expect(host.textContent).toContain('Markdown')
  } finally { root.unmount() }
})
