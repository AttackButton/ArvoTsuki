import { t } from '../i18n'
// The same contract is checked when importing a project and when reading its
// installed copy. Never treat a manifest as an executable module or a path.
export const pluginPermissions = {
  get 'selection.read'() { return t('Ler o texto selecionado') },
  get 'note.read'() { return t('Ler o título e o texto da nota aberta') },
  get 'editor.write'() { return t('Propor edições com prévia e confirmação') },
} as const

export type PluginPermission = keyof typeof pluginPermissions
export type PluginValues = Record<string, string | number | boolean>
export type PluginSetting = { id: string; label: string } & (
  | { default: boolean | string }
  | { default: number; min: number; max: number }
)
export interface PluginCommand {
  id: string
  name: string
  template?: string
}
export interface PluginManifest {
  id: string
  name: string
  version: string
  description: string
  author?: string
  apiVersion: 1
  permissions: PluginPermission[]
  commands: PluginCommand[]
  settings: PluginSetting[]
  main?: 'main.js'
}
export interface PluginPackage {
  manifest: PluginManifest
  source?: string
  fingerprint: string
}
export interface PluginCatalog {
  packages: PluginPackage[]
  errors: string[]
}
export interface PluginInput {
  command: string
  now: string
  settings: PluginValues
  selection?: string
  text?: string
  title?: string
}
export type PluginResult = { type: 'message' | 'insertText' | 'replaceSelection'; text: string }
export interface PluginConfig {
  fingerprint: string
  enabled: boolean
  values: PluginValues
}
export type PluginPreferences = Record<string, PluginConfig>

export function isPluginId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-z0-9-]{1,63}$/.test(value) && value !== 'constructor'
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function validSetting(value: unknown) {
  return typeof value === 'boolean' || Number.isSafeInteger(value) ||
    (typeof value === 'string' && value.length <= 256 && !/[\x00-\x1f]/.test(value))
}

export function validPluginPreferences(value: unknown): value is PluginPreferences {
  return record(value) && Object.keys(value).length <= 128 && Object.entries(value).every(([id, config]) =>
    isPluginId(id) && record(config) && typeof config.enabled === 'boolean' &&
    typeof config.fingerprint === 'string' && /^(builtin|[a-f0-9]{64})$/.test(config.fingerprint) &&
    record(config.values) && Object.keys(config.values).length <= 16 &&
    Object.entries(config.values).every(([key, v]) => isPluginId(key) && validSetting(v)))
}

function label(value: unknown, field: string, limit = 80) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit ||
      /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value))
    throw Error(t('Campo inválido no plugin: {0}.', field))
  return value.trim()
}

function entries<T>(value: unknown, field: string, parse: (entry: Record<string, unknown>, id: string) => T) {
  if (!Array.isArray(value) || value.length > 16) throw Error(t('Lista inválida no plugin: {0}.', field))
  const ids = new Set<string>()
  return value.map(item => {
    if (!record(item) || !isPluginId(item.id) || ids.has(item.id))
      throw Error(t('Identificador inválido ou repetido em {0}.', field))
    ids.add(item.id)
    return parse(item, item.id)
  })
}

export function parsePluginManifest(value: unknown): PluginManifest {
  if (!record(value) || value.apiVersion !== 1) throw Error(t('O plugin precisa usar a versão 1 da API.'))
  if (!isPluginId(value.id)) throw Error(t('Identificador de plugin inválido.'))
  if (typeof value.version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value.version))
    throw Error(t('Use uma versão de plugin como 1.0.0.'))
  if (value.main !== undefined && value.main !== 'main.js') throw Error(t('O arquivo de entrada deve ser main.js.'))
  if (!Array.isArray(value.permissions) ||
      !value.permissions.every(key => typeof key === 'string' && Object.hasOwn(pluginPermissions, key)))
    throw Error(t('Permissões ausentes ou desconhecidas.'))
  const permissions = [...new Set<PluginPermission>(value.permissions)]
  const settings = entries<PluginSetting>(value.settings === undefined ? [] : value.settings, 'settings', (item, id) => {
    const name = label(item.label, 'label')
    const initial = item.default
    if (validSetting(initial)) {
      if (typeof initial === 'boolean' || typeof initial === 'string') return { id, label: name, default: initial }
      if (typeof initial === 'number' && typeof item.min === 'number' && typeof item.max === 'number' &&
          Number.isSafeInteger(item.min) && Number.isSafeInteger(item.max) && item.min <= initial && initial <= item.max)
        return { id, label: name, default: initial, min: item.min, max: item.max }
    }
    throw Error(t('Valor padrão ou limites inválidos em {0}.', name))
  })
  const commands = entries<PluginCommand>(value.commands, 'commands', (item, id) => {
    const name = label(item.name, 'name')
    if (item.template === undefined) {
      if (!value.main) throw Error(t('O comando precisa de template ou main.js.'))
      return { id, name }
    }
    const template = item.template
    if (typeof template !== 'string' || !template.trim() || template.length > 32768 || !permissions.includes('editor.write'))
      throw Error(t('Modelo inválido ou sem permissão de edição.'))
    for (const [, token] of template.matchAll(/{{([^{}\r\n]*)}}/g)) {
      if (token === 'date' || token === 'time' || token === 'title' && permissions.includes('note.read') ||
          settings.some(setting => token === 'settings.' + setting.id)) continue
      throw Error(t('Campo de modelo desconhecido ou sem permissão: {0}.', token.slice(0, 50)))
    }
    return { id, name, template }
  })
  if (!commands.length) throw Error(t('O plugin precisa de pelo menos um comando.'))
  return {
    id: value.id, name: label(value.name, 'name'), version: value.version,
    description: label(value.description, 'description', 300), apiVersion: 1,
    ...(value.author !== undefined && { author: label(value.author, 'author') }),
    ...(value.main && { main: value.main }), permissions, commands, settings,
  }
}
