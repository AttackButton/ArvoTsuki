// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import metadata from '../package.json' with { type: 'json' }

const read = (path: string) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')

it('mantém os créditos e a licença do aplicativo em acordo com o pacote', () => {
  const grant = read('LICENSING.md')
  expect(metadata.license).toBe('AGPL-3.0-or-later')
  expect(JSON.parse(read('package-lock.json')).packages[''].license).toBe(metadata.license)
  expect(grant).toContain(metadata.license)
  expect(grant).toContain(metadata.author)
  expect(grant).toContain('CC BY-SA 4.0')
})

// Keep local notices outside the verbatim upstream texts.
it.each([
  ['LICENSE', '8486a10c4393cee1c25392769ddd3b2d6c242d6ec7928e1414efff7dfb2f07ef'],
  ['LICENSES/CC-BY-SA-4.0.txt', '28a9529c7d0bb4dc51f4bf5c116a3d16ef247a052f7591466768ddf563fd1cf5'],
])('preserva o texto integral de %s', (path, digest) => {
  expect(createHash('sha256').update(read(path)).digest('hex')).toBe(digest)
})
