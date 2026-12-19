// @vitest-environment node
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PluginStore } from '../electron/plugins'

const manifest = {
  id: 'exemplo', name: 'Exemplo', version: '1.0.0', apiVersion: 1, description: 'Descrição',
  permissions: ['editor.write'], commands: [{ id: 'inserir', name: 'Inserir', template: 'Teste' }],
}
const script = { ...manifest, main: 'main.js', commands: [{ id: 'inserir', name: 'Inserir' }] }
const yes = async () => true
const no = async () => false
let root: string
let store: PluginStore
let json: string
let js: string
let directory: string
let saved: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-plugins-'))
  store = new PluginStore(root)
  json = join(root, 'manifest.json')
  js = join(root, 'main.js')
  directory = join(root, 'plugins')
  saved = join(directory, 'plugin-exemplo.json')
  await writeFile(json, JSON.stringify(manifest))
})

afterEach(async () => { await rm(root, { recursive: true, force: true }) })

it('instala cópias independentes, confirma a troca e a remoção e exige nova ativação mesmo para o mesmo pacote', async () => {
  expect(await store.list()).toEqual({ packages: [], errors: [] })
  expect(await readdir(root)).toEqual(['manifest.json'])
  const confirm = vi.fn(no)
  const first = await store.install(json, confirm)
  expect(first).toMatchObject({ packages: [{ manifest, fingerprint: expect.stringMatching(/^[a-f\d]{64}$/) }], errors: [] })
  expect(confirm).not.toHaveBeenCalled()
  const next = { ...script, version: '2.0.0' }
  const source = 'throw new Error("não executar durante a instalação")'
  await writeFile(json, JSON.stringify(next))
  await writeFile(js, source)
  expect(await store.install(json, confirm)).toBeNull()
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining(manifest), expect.objectContaining(next))
  expect(await new PluginStore(root).list()).toEqual(first)
  const updated = await store.install(json, yes)
  expect(updated).toMatchObject({ packages: [{ manifest: next, source }], errors: [] })
  expect(await store.uninstall(manifest.id, no)).toBeNull()
  expect(await store.list()).toEqual(updated)
  expect(await store.uninstall(manifest.id, yes)).toEqual({ packages: [], errors: [] })
  expect(await readFile(js, 'utf8')).toBe(source)
  const reinstalled = await store.install(json, yes)
  expect(reinstalled!.packages[0].fingerprint).not.toBe(updated!.packages[0].fingerprint)
  await writeFile(js, 'nova versão em desenvolvimento')
  await writeFile(json, '{}')
  expect(await new PluginStore(root).list()).toEqual(reinstalled)
})

it('preserva a cópia anterior se a substituição tiver um manifesto ou script inválido', async () => {
  const first = await store.install(json, yes)
  const confirm = vi.fn(yes)
  await writeFile(json, '{')
  await expect(store.install(json, confirm)).rejects.toThrow('JSON')
  await writeFile(json, Buffer.alloc(65537))
  await expect(store.install(json, confirm)).rejects.toThrow('64 KiB')
  await writeFile(json, JSON.stringify(script))
  await expect(store.install(json, confirm)).rejects.toThrow('main.js')
  await writeFile(js, Buffer.alloc(256 * 1024 + 1))
  await expect(store.install(json, confirm)).rejects.toThrow('256 KiB')
  await writeFile(js, new Uint8Array([0xff]))
  await expect(store.install(json, confirm)).rejects.toThrow('UTF-8')
  await writeFile(js, '  ')
  await expect(store.install(json, confirm)).rejects.toThrow('main.js')
  expect(confirm).not.toHaveBeenCalled()
  expect(await store.list()).toEqual(first)
})

it('isola cópias adulteradas ou renomeadas e preserva os plugins válidos', async () => {
  await store.install(json, yes)
  const correct = await readFile(saved, 'utf8')
  await writeFile(join(directory, 'plugin-renomeado.json'), correct)
  await writeFile(saved, correct.replace('Teste', 'Inesperado'))
  await writeFile(json, JSON.stringify({ ...manifest, id: 'outro' }))
  const result = await store.install(json, yes)
  expect(result!.packages.map(plugin => plugin.manifest.id)).toEqual(['outro'])
  expect(result!.errors).toHaveLength(2)
  expect(result!.errors[0]).toContain('alterado')
  expect(result!.errors[1]).toContain('plugin-renomeado.json')
})

it('revalida a versão após a confirmação nativa antes de substituir ou remover', async () => {
  await store.install(json, yes)
  const previous = await readFile(saved, 'utf8')
  const second = await store.install(json, yes)
  const replaceWhileConfirming = async () => {
    await writeFile(saved, previous)
    return true
  }
  await expect(store.install(json, replaceWhileConfirming)).rejects.toThrow('mudou')
  expect(await readFile(saved, 'utf8')).toBe(previous)
  expect((await store.list()).packages[0].fingerprint).not.toBe(second!.packages[0].fingerprint)
  await store.install(json, yes)
  await expect(store.uninstall(manifest.id, replaceWhileConfirming)).rejects.toThrow('mudou')
  expect(await readFile(saved, 'utf8')).toBe(previous)
})

it('recusa identificadores embutidos, caminhos e valores inválidos do IPC', async () => {
  for (const id of ['arvotsuki-editor', 'notarium-editor', '../externo', 'a/b', null, ['exemplo']]) {
    await writeFile(json, JSON.stringify({ ...manifest, id }))
    await expect(store.install(json, yes)).rejects.toThrow()
    await expect(store.uninstall(id as string, yes)).rejects.toThrow()
  }
  expect(await readdir(root)).toEqual(['manifest.json'])
})

it('permite consultar a lista durante uma confirmação, sem iniciar outra alteração', async () => {
  const first = await store.install(json, yes)
  await store.uninstall(manifest.id, async () => {
    await expect(store.install(json, yes)).rejects.toThrow('Aguarde')
    expect(await store.list()).toEqual(first)
    return true
  })
  expect(await store.list()).toEqual({ packages: [], errors: [] })
})

it('limita a quantidade de pacotes lidos e ignora arquivos avulsos', async () => {
  await mkdir(directory)
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest))
  await Promise.all(Array.from({ length: 65 }, (_, i) => writeFile(join(directory, `plugin-x${i}.json`), '{}')))
  await expect(store.install(json, yes)).rejects.toThrow('64 plugins')
  const { errors } = await store.list()
  expect(errors).toHaveLength(65)
  expect(errors[0]).toContain('64 plugins')
  expect(errors.join('\n')).not.toContain('manifest.json')
})

it.skipIf(process.platform === 'win32')('não segue links simbólicos na origem, no pacote ou na pasta de instalações', async () => {
  await writeFile(json, JSON.stringify(script))
  await symlink(json, js)
  await expect(store.install(json, yes)).rejects.toThrow('simbólico')
  await writeFile(json, JSON.stringify(manifest))
  const outside = join(root, 'fora')
  await mkdir(outside)
  await symlink(outside, directory)
  await expect(store.install(json, yes)).rejects.toThrow('pasta')
  expect(await readdir(outside)).toEqual([])
  await rm(directory)
  await mkdir(directory)
  await symlink(json, saved)
  expect((await store.list()).errors[0]).toContain('simbólico')
  await expect(store.uninstall('exemplo', yes)).rejects.toThrow('simbólico')
  await expect(store.install(json, yes)).rejects.toThrow('simbólico')
  expect(await readFile(json, 'utf8')).toBe(JSON.stringify(manifest))
})
