import { expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { templateContent } from '../src/editor/template-content'
import { builtinNoteTemplates, defaultNoteTemplate } from '../src/shared/note-templates'

const now = new Date(2026, 0, 3, 7, 8)

it('preenche apenas texto comum e mantém o nome do caderno literal', () => {
  const name = '[A](https://example.org/) <a> **livro** & {{data}}'
  const source = '## {{caderno}}\n\n**{{data}}** · {{hora}} · {{outra}}\n\n`{{data}}`\n\n```\n{{hora}}\n```'
  const { doc, markdown } = templateContent(source, name, now)
  expect(parseMarkdown(markdown)).toEqual(doc)
  expect(doc.content?.[0].content).toEqual([{ type: 'text', text: name }])
  expect(markdown).toContain('03/01/2026')
  expect(markdown).toContain('07:08')
  expect(markdown).toContain('{{outra}}')
  expect(markdown).toContain('`{{data}}`')
  expect(markdown).toContain('{{hora}}')
})

it('todos os modelos incluídos abrem como conteúdo editável e permitem salvar uma cópia', () => {
  for (const template of builtinNoteTemplates) {
    const { doc } = templateContent(template.markdown, 'Direito', now)
    expect(JSON.stringify(doc)).not.toMatch(/rawMarkdown|{{/)
    expect(parseMarkdown(serializeMarkdown(doc))).toEqual(doc)
  }
})

it('um caderno pode herdar, substituir ou recusar o padrão geral', () => {
  const [first, second] = builtinNoteTemplates
  const state = { revision: 0, templates: [], defaults: { '*': first.id, b: second.id, c: '' } }
  expect(defaultNoteTemplate(state, null)).toBe(first)
  expect(defaultNoteTemplate(state, 'a')).toBe(first)
  expect(defaultNoteTemplate(state, 'b')).toBe(second)
  expect(defaultNoteTemplate(state, 'c')).toBeUndefined()
})
