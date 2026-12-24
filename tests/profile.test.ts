// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { profileEnvironment, profileLayout } from '../electron/profile'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'profile-')) })
afterEach(() => rmSync(root, { recursive: true, force: true }))

test('o perfil Linux ignora bases XDG relativas ou vazias', () => {
  const env = { XDG_DATA_HOME: '..', XDG_CACHE_HOME: '', XDG_STATE_HOME: 'estado', XDG_CONFIG_HOME: 'config' }
  expect(profileLayout('config', root, env, 'linux')).toEqual({
    userData: join(root, '.config', 'arvotsuki'),
    data: join(root, '.local', 'share', 'arvotsuki'),
    xdg: { state: join(root, '.local', 'state', 'arvotsuki'), cache: join(root, '.cache', 'arvotsuki') },
  })
})

test('as quatro bases XDG absolutas são independentes e a escolha não escreve arquivos', () => {
  const env = {
    XDG_CONFIG_HOME: root, XDG_DATA_HOME: join(root, 'dados'),
    XDG_STATE_HOME: join(root, 'estado'), XDG_CACHE_HOME: join(root, 'temporários'),
  }
  expect(profileLayout(root, root, env, 'linux')).toEqual({
    userData: join(root, 'arvotsuki'), data: join(env.XDG_DATA_HOME, 'arvotsuki'),
    xdg: { state: join(env.XDG_STATE_HOME, 'arvotsuki'), cache: join(env.XDG_CACHE_HOME, 'arvotsuki') },
  })
  expect(readdirSync(root)).toEqual([])
})

test.each(['linux', 'win32', 'darwin'] as const)('o perfil explícito é autocontido em %s', platform => {
  const env = { ARVOTSUKI_DATA_DIR: 'perfil de teste', XDG_DATA_HOME: root }
  const directory = resolve(env.ARVOTSUKI_DATA_DIR)
  expect(profileLayout(root, root, env, platform)).toEqual({ userData: directory, data: directory })
})

test('o idioma e o diretório usam somente o prefixo atual e ignoram valores vazios', () => {
  const env = { ARVOTSUKI_LANGUAGE: 'pt-BR', ARVOTSUKI_DATA_DIR: root }
  expect(profileEnvironment(env, 'LANGUAGE')).toBe('pt-BR')
  expect(profileEnvironment(env, 'DATA_DIR')).toBe(root)
  expect(profileEnvironment({ ARVOTSUKI_LANGUAGE: '', OTHER_LANGUAGE: 'en' }, 'LANGUAGE')).toBeUndefined()
  expect(profileEnvironment({ ARVOTSUKI_DATA_DIR: '', OTHER_DATA_DIR: root }, 'DATA_DIR')).toBeUndefined()
})

test('o banco de outra edição permanece intacto e não redireciona o perfil', () => {
  const other = join(root, 'outra-edicao')
  mkdirSync(other)
  writeFileSync(join(other, 'library.sqlite'), 'outro banco')
  const env = { XDG_CONFIG_HOME: root, XDG_DATA_HOME: root, OTHER_DATA_DIR: other }
  expect(profileLayout(root, root, env, 'linux').data).toBe(join(root, 'arvotsuki'))
  expect(profileLayout(root, root, env, 'win32').data).toBe(join(root, 'ArvoTsuki'))
  expect(profileLayout(root, root, env, 'darwin').data).toBe(join(root, 'arvotsuki'))
  expect(readFileSync(join(other, 'library.sqlite'), 'utf8')).toBe('outro banco')
})
