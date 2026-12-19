// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { checkResult, executePlugin, pluginRegistry } from '../src/plugins/registry'
import { runPluginScript } from '../src/plugins/runtime'
import { parsePluginManifest, validPluginPreferences, type PluginPreferences } from '../src/shared/plugins'

vi.mock('../src/plugins/runtime', () => ({ runPluginScript: vi.fn() }))
afterEach(() => { vi.resetAllMocks() })

const command = { id: 'count', name: 'Contar' }
const project = {
  id: 'exemplo', name: 'Exemplo', version: '1.0.0', description: 'Plugin de teste',
  apiVersion: 1, main: 'main.js', commands: [command], permissions: [],
}
const settings = [
  { id: 'label', label: 'Rótulo', default: 'Nota' },
  { id: 'show', label: 'Exibir', default: true },
  { id: 'limit', label: 'Limite', default: 5, min: 0, max: 10 },
]
const fingerprint = 'a'.repeat(64)
const config = { enabled: true, fingerprint, values: { label: '', show: false, limit: 0 } }
const signal = new AbortController().signal
const context = { title: 'Título', text: () => 'Nota inteira', selection: 'Nota' }

function local(patch: Record<string, unknown> = {}, prefs: PluginPreferences = { exemplo: config }) {
  const manifest = parsePluginManifest({ ...project, ...patch })
  const pkg = { manifest, fingerprint, source: 'function run() {}' }
  return pluginRegistry({ packages: [pkg], errors: [] }, prefs).find(item => item.manifest.id === manifest.id)!
}

it('normaliza campos do manifesto e só repassa declarações reconhecidas', () => {
  const input = { ...project, name: ' Exemplo ', permissions: ['selection.read', 'selection.read'], source: 'texto' }
  expect(parsePluginManifest(input)).toEqual({ ...project, settings: [], permissions: ['selection.read'] })
})

it.each([
  { apiVersion: 2 }, { id: '../fora' }, { id: 'constructor' }, { version: '1.2' },
  { description: ' ' }, { name: 'abc\u202edef' }, { main: '../main.js' }, { main: undefined },
  { permissions: ['constructor'] }, { permissions: ['files.write'] }, { permissions: null },
  { commands: [] }, { commands: [command, command] }, { commands: [{ ...command, id: '__proto__' }] },
  { settings: [settings[0], settings[0]] }, { settings: [{ ...settings[2], min: 6 }] },
  { settings: [{ ...settings[2], max: 5.5 }] }, { settings: [{ ...settings[0], default: 1 }] },
])('rejeita declarações inválidas em %j', patch => {
  expect(() => parsePluginManifest({ ...project, ...patch })).toThrow()
})

it('rejeita modelos que pedem escrita ou leitura sem permissão e variáveis não declaradas', () => {
  const model = (template: string, permissions: string[]) => local({
    main: undefined, commands: [{ ...command, template }], permissions,
  })
  expect(() => model('Olá', [])).toThrow(/edição/)
  expect(() => model('{{title}}', ['editor.write'])).toThrow(/permissão/)
  expect(() => model('{{settings.missing}}', ['editor.write'])).toThrow(/desconhecido/)
})

it('valida a estrutura das preferências antes de usá-las', () => {
  expect(validPluginPreferences({ exemplo: config })).toBe(true)
  expect(validPluginPreferences({ constructor: config })).toBe(false)
  for (const patch of [{ enabled: 'sim' }, { fingerprint: '123' }, { values: { flag: null } },
    { values: { label: 'x'.repeat(257) } }, { values: { limit: 0.1 } }, { values: [] }])
    expect(validPluginPreferences({ exemplo: { ...config, ...patch } })).toBe(false)
})

it('mantém valores falsos e descarta opções ausentes no manifesto, de outro tipo ou fora dos limites', () => {
  expect(local({ settings }).config.values).toEqual(config.values)
  const values = { label: 'Projeto', show: 1, limit: 11, old: true }
  const plugin = local({ settings }, { exemplo: { ...config, values } })
  expect(plugin.config.values).toEqual({ label: 'Projeto', show: true, limit: 5 })
})

it('não reaproveita ativação ou dados de uma instalação anterior, mesmo com o mesmo identificador', () => {
  const defaults = { enabled: false, fingerprint, values: { label: 'Nota', show: true, limit: 5 } }
  expect(local({ settings }, {}).config).toEqual(defaults)
  const older = { ...config, fingerprint: 'b'.repeat(64) }
  expect(local({ settings }, { exemplo: older }).config).toEqual(defaults)
})

it('preserva a contagem existente por padrão e permite desligá-la sem afetar outros comandos', async () => {
  const catalog = { packages: [], errors: [] }
  const reading = pluginRegistry(catalog, {}).find(item => item.manifest.id === 'notarium-reading')!
  expect(reading.config).toMatchObject({ fingerprint: 'builtin', enabled: true, values: { time: false } })
  const result = await executePlugin(reading, reading.manifest.commands[0], context, signal)
  expect(result.text).toContain('1 palavra')
  const next = pluginRegistry(catalog, { 'notarium-reading': { ...reading.config, enabled: false } })
  expect(next.find(item => item.manifest.id === 'notarium-reading')!.config.enabled).toBe(false)
  expect(next.find(item => item.manifest.id === 'notarium-templates')!.config.enabled).toBe(true)
})

it('não executa comandos de outro plugin com o mesmo id de comando, nem os de plugins desativados', async () => {
  const enabled = local()
  const other = local({ id: 'outro' })
  const disabled = local({}, {})
  await expect(executePlugin(enabled, other.manifest.commands[0], context, signal)).rejects.toThrow(/indisponível/)
  await expect(executePlugin(disabled, disabled.manifest.commands[0], context, signal)).rejects.toThrow(/indisponível/)
  expect(runPluginScript).not.toHaveBeenCalled()
})

it.each([
  { permissions: [], extra: {} },
  { permissions: ['editor.write'], extra: {} },
  { permissions: ['selection.read'], extra: { selection: 'Nota' } },
  { permissions: ['note.read'], extra: { title: 'Título', text: 'Nota inteira' } },
])('só fornece ao script os dados solicitados por $permissions', async ({ permissions, extra }) => {
  const plugin = local({ permissions, settings })
  const text = vi.fn(context.text)
  vi.mocked(runPluginScript).mockResolvedValue({ type: 'message', text: 'Ok' })
  await executePlugin(plugin, plugin.manifest.commands[0], { ...context, text }, signal)
  expect(text).toHaveBeenCalledTimes(Object.hasOwn(extra, 'text') ? 1 : 0)
  expect(runPluginScript).toHaveBeenCalledWith(plugin.source, {
    command: 'count', settings: config.values, now: expect.any(String), ...extra,
  }, signal)
})

it('expande modelos sem executar scripts nem reinterpretar chaves presentes nos dados', async () => {
  const plugin = local({ main: undefined, permissions: ['editor.write', 'note.read'], settings,
    commands: [{ ...command, template: '{{title}} · {{settings.show}} · {{settings.limit}}' }] })
  const result = await executePlugin(plugin, plugin.manifest.commands[0], { ...context, title: '{{date}}' }, signal)
  expect(result).toEqual({ type: 'insertText', text: '{{date}} · false · 0' })
  expect(runPluginScript).not.toHaveBeenCalled()
})

it('exige leitura da seleção e escrita para substituir, inclusive na resposta do script', async () => {
  const replacement = { type: 'replaceSelection', text: 'resultado' }
  for (const permissions of [['selection.read'], ['editor.write']]) {
    const plugin = local({ permissions })
    vi.mocked(runPluginScript).mockResolvedValue(replacement)
    await expect(executePlugin(plugin, plugin.manifest.commands[0], context, signal)).rejects.toThrow(/permissão/)
  }
  expect(checkResult(local({ permissions: ['selection.read', 'editor.write'] }).manifest, replacement)).toEqual(replacement)
  expect(() => checkResult(local().manifest, { ...replacement, type: 'insertText' })).toThrow(/permissão/)
})

it('aceita apenas ações conhecidas, texto válido e resultados limitados', () => {
  const { manifest } = local()
  const message = (text: unknown) => checkResult(manifest, { type: 'message', text })
  for (const text of ['', null, {}, 'a\0b', '\ud800', 'x'.repeat(32769), '\n'.repeat(501)])
    expect(() => message(text)).toThrow()
  expect(message('🌻' + '\r\n'.repeat(500)).type).toBe('message')
  expect(message('x'.repeat(32768)).text).toHaveLength(32768)
  expect(() => checkResult(manifest, { type: 'html', text: 'abc' })).toThrow(/desconhecida/)
})
