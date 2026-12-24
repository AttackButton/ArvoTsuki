// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { examples, firstPage } from '../electron/example'
import { profileLayout } from '../electron/profile'
import { languages, setLanguage, t } from '../src/i18n'
import { noteLink } from '../src/shared/note-link'

// Substitute a brand at the configuration boundary, just like a new build.
vi.mock('../config/branding.json', () => ({
  default: { displayName: 'Caderno de Teste', executableName: 'caderno-teste', icon: 'build/icon.png' },
}))

it('mudar o nome só altera a apresentação e os exemplos de uma biblioteca nova', () => {
  try {
    for (const language of Object.keys(languages) as (keyof typeof languages)[]) {
      setLanguage(language)
      expect(t('Continuar no {app}')).toContain('Caderno de Teste')
      const { exampleItems, examplePages } = examples(language)
      expect(exampleItems[0].name).toContain('Caderno de Teste')
      expect(examplePages[firstPage]).toContain('Caderno de Teste')
      expect(examplePages[firstPage]).toContain(noteLink(exampleItems[3].id))
      expect(noteLink(firstPage)).toBe('arvotsuki://note/' + firstPage)
      expect(JSON.stringify({ exampleItems, examplePages })).not.toContain('{app}')
    }
    expect(profileLayout('profiles', 'home', {}, 'linux').userData).toBe(join('home', '.config', 'arvotsuki'))
    expect(profileLayout('profiles', 'home', {}, 'win32').userData).toBe(join('profiles', 'ArvoTsuki'))
  } finally { setLanguage('pt-BR') }
})

it('mantém a identidade do pacote em sincronia com o lockfile e o perfil Linux', () => {
  const metadata = JSON.parse(readFileSync('package.json', 'utf8'))
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
  const identity = JSON.parse(readFileSync('config/identity.json', 'utf8'))
  expect(metadata.name).toBe('arvotsuki')
  expect(lock.name).toBe(metadata.name)
  expect(lock.packages[''].name).toBe(metadata.name)
  expect(identity.profileDirectory).toBe(metadata.name)
})

it('mantém a marca pública fora da implementação e das traduções', () => {
  const files = ['index.html', 'electron-builder.js', 'vite.config.ts']
  for (const folder of ['src', 'electron', 'scripts']) {
    for (const name of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
      if (/\.(?:tsx?|css|json|mjs|py)$/.test(name)) files.push(join(folder, name))
    }
  }
  const { displayName, executableName } = JSON.parse(readFileSync('config/branding.json', 'utf8'))
  const offenders = files.filter(file => {
    const text = readFileSync(file, 'utf8')
    return text.includes(displayName) || text.includes(executableName)
  })
  expect(offenders).toEqual([])
})
