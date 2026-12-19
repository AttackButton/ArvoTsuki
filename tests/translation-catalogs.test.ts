// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { expect, test } from 'vitest'
import { baseLanguage, languages } from '../src/i18n/languages'

const root = 'src/i18n'
const targets = Object.keys(languages).filter(code => code !== baseLanguage)
const parts = readdirSync(root, { withFileTypes: true })
  .filter(item => item.isDirectory() && item.name !== 'examples')
  .map(item => item.name)
const read = (part: string, code: string): Record<string, string> =>
  JSON.parse(readFileSync(join(root, part, code + '.json'), 'utf8'))
// A sample custom property such as {{Autor}} uses its localized field name.
// Built-in template variables and numeric arguments have stable identifiers.
const placeholders = (value: string) => (value.match(/\{(?:\d+|app|listLink)\}|\{\{[^{}]+\}\}/gu) ?? [])
  .map(token => token.startsWith('{{') && !/^\{\{(?:@\w+|caderno|data|hora|nome)\}\}$/.test(token) ? '{{field}}' : token)
  .sort()

test('cada idioma inclui os exemplos e os mesmos textos, sem chaves em conflito ou variáveis perdidas', () => {
  const issues: string[] = []
  const shared = new Set<string>()
  for (const part of [...parts, 'examples']) {
    const examples = part === 'examples'
    const codes = examples ? Object.keys(languages) : targets
    expect(readdirSync(join(root, part)).sort()).toEqual(codes.map(code => code + '.json').sort())
    const base = read(part, codes[0])
    for (const key of Object.keys(base)) {
      if (shared.has(key)) issues.push('Duplicada em ' + part + ' — ' + key)
      shared.add(key)
    }
    for (const code of codes) {
      const messages = read(part, code)
      expect(Object.keys(messages).sort()).toEqual(Object.keys(base).sort())
      for (const [key, value] of Object.entries(messages)) {
        const original = examples ? base[key] : key
        if (typeof value !== 'string' || !value.trim() || value.includes('\uFFFD') ||
          String(placeholders(value)) !== String(placeholders(original))) issues.push(part + '/' + code + ' — ' + key)
      }
    }
  }
  expect(issues).toEqual([])
})

test('as mensagens literais do aplicativo têm tradução, inclusive plurais e rótulos acessíveis', () => {
  const catalog = new Set(parts.flatMap(part => Object.keys(read(part, targets[0]))))
  const missing: string[] = []
  for (const dir of ['src', 'electron']) {
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    for (const file of files.filter(file => /\.tsx?$/.test(file))) {
      const path = join(dir, file)
      const source = readFileSync(path, 'utf8')
      if (!source.includes('i18n')) continue
      const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest)
      function visit(node: ts.Node) {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
          const fn = node.expression.text
          const keys = fn === 't' ? node.arguments.slice(0, 1) : fn === 'plural' ? node.arguments.slice(1, 3) : []
          for (const key of keys) if (ts.isStringLiteralLike(key) && !catalog.has(key.text))
            missing.push(path + ' — ' + key.text)
        }
        ts.forEachChild(node, visit)
      }
      visit(ast)
    }
  }
  expect(missing).toEqual([])
}, 15_000)
