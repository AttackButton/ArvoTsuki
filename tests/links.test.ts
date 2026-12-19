// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { externalURL } from '../electron/links'
import { noteIdFromLink, noteLink } from '../src/shared/note-link'

const id = '736e6d0f-bdb3-4178-b1df-2ca6910f6dcc'

describe('destinos de notas da biblioteca', () => {
  it('identifica a nota pelo UUID e reserva o destino para a navegação interna', () => {
    const href = noteLink(id)
    expect(href).toBe('folio-local://note/' + id)
    expect(noteIdFromLink(href.toUpperCase())).toBe(id)
    expect(() => externalURL(href)).toThrow()
  })

  it.each([
    'folio-local://note/', 'folio-local://user@note/' + id, 'folio-local://notebook/' + id,
    noteLink(id) + '/extra', noteLink(id) + '?campo=1', noteLink(id) + '#trecho', noteLink(id) + '\n',
  ])('exige um único UUID no endereço %j', href => {
    expect(noteIdFromLink(href)).toBeNull()
  })
})

describe('destinos de links externos', () => {
  it.each(['https://example.org/path', 'http://example.org/', 'mailto:ana@example.org?subject=Notas'])(
    'abre %s',
    (value) => {
      expect(externalURL(value)).toBe(value)
    },
  )
  it.each([
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:password@example.org',
    'mailto:foo',
    'mailto://example.org',
    'mailto:ana@example.org?redirect=/me',
  ])('rejeita %s', (value) => {
    expect(() => externalURL(value)).toThrow()
  })
})
