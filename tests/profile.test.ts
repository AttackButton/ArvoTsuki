// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { profileDirectory, profileEnvironment } from '../electron/profile'

let root: string
let current: string
let previous: string
let legacy: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'folio-profile-'))
  current = join(root, 'folio-local')
  previous = join(root, 'ArvoTsuki')
  legacy = join(root, 'Notarium')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function addLibrary(dir: string) {
  mkdirSync(dir)
  writeFileSync(join(dir, 'library.sqlite'), '')
}

test('uma instalação nova usa a pasta técnica mesmo se o Electron criou diretórios vazios', () => {
  expect(profileDirectory(root, {})).toBe(current)
  mkdirSync(previous)
  mkdirSync(legacy)
  expect(profileDirectory(root, {})).toBe(current)
})

test('pastas vazias não ocultam a biblioteca do Notarium', () => {
  addLibrary(legacy)
  mkdirSync(current)
  mkdirSync(previous)
  expect(profileDirectory(root, {})).toBe(legacy)
})

test.each(['Notarium', 'ArvoTsuki'])('mantém os arquivos de recuperação de %s sem catálogo', name => {
  const dir = join(root, name)
  const recovery = join(dir, 'pages', '.recovery')
  mkdirSync(recovery, { recursive: true })
  writeFileSync(join(recovery, 'nota.pending'), 'Última edição')
  mkdirSync(current)
  expect(profileDirectory(root, {})).toBe(dir)
  expect(readFileSync(join(recovery, 'nota.pending'), 'utf8')).toBe('Última edição')
})

test('um perfil com catálogo tem prioridade sobre pastas sem catálogo', () => {
  mkdirSync(join(current, 'pages'), { recursive: true })
  mkdirSync(join(previous, 'assets'), { recursive: true })
  addLibrary(legacy)
  expect(profileDirectory(root, {})).toBe(legacy)
})

test('mantém a precedência entre os perfis antigos até existir uma biblioteca no perfil técnico', () => {
  addLibrary(legacy)
  addLibrary(previous)
  expect(profileDirectory(root, {})).toBe(previous)
  addLibrary(current)
  expect(profileDirectory(root, {})).toBe(current)
})

test.skipIf(process.platform === 'win32')('propaga erros de acesso em vez de iniciar outra biblioteca', () => {
  symlinkSync(previous, previous)
  expect(() => profileDirectory(root, {})).toThrow(/ELOOP/)
})

test('o perfil explícito prevalece na ordem Folio, ArvoTsuki, Notarium', () => {
  addLibrary(current)
  const env = { ARVOTSUKI_DATA_DIR: 'novo', NOTARIUM_DATA_DIR: 'anterior' }
  expect(profileDirectory(root, { ...env, FOLIO_LOCAL_DATA_DIR: 'teste' })).toBe(resolve('teste'))
  expect(profileDirectory(root, env)).toBe(resolve('novo'))
  expect(profileDirectory(root, { NOTARIUM_DATA_DIR: 'anterior' })).toBe(resolve('anterior'))
})

test('as variáveis de idioma seguem a mesma prioridade, ignorando valores vazios', () => {
  const env = { NOTARIUM_LANGUAGE: 'ja', ARVOTSUKI_LANGUAGE: 'es' }
  expect(profileEnvironment({ ...env, FOLIO_LOCAL_LANGUAGE: 'en' }, 'LANGUAGE')).toBe('en')
  expect(profileEnvironment({ ...env, FOLIO_LOCAL_LANGUAGE: '' }, 'LANGUAGE')).toBe('es')
  expect(profileEnvironment({ NOTARIUM_LANGUAGE: 'ja' }, 'LANGUAGE')).toBe('ja')
  expect(profileEnvironment({}, 'LANGUAGE')).toBeUndefined()
})
