import { t } from '../i18n'
import type { PluginCatalog, PluginCommand, PluginConfig, PluginInput, PluginManifest, PluginPackage,
  PluginPreferences, PluginResult, PluginValues } from '../shared/plugins'
import { bundledPlugins, type BundledPlugin } from './bundled'
import { runPluginScript } from './runtime'

export interface Plugin {
  manifest: PluginManifest
  bundled?: BundledPlugin
  source?: string
  config: PluginConfig
}

export function pluginRegistry(catalog: PluginCatalog, preferences: PluginPreferences): Plugin[] {
  function resolve(pkg: PluginPackage, bundled?: BundledPlugin): Plugin {
    const { manifest, fingerprint, source } = pkg
    const stored = preferences[manifest.id]
    const current = stored?.fingerprint === fingerprint ? stored : undefined
    const values: PluginValues = {}
    for (const setting of manifest.settings) {
      const value = current?.values[setting.id]
      values[setting.id] = value !== undefined && typeof value === typeof setting.default &&
        (!('min' in setting) || (typeof value === 'number' && value >= setting.min && value <= setting.max)) ? value : setting.default
    }
    const enabled = current?.enabled ?? bundled?.enabledByDefault ?? false
    return { manifest, bundled, source, config: { fingerprint, enabled, values } }
  }
  return [...bundledPlugins.map(pkg => resolve(pkg, pkg)), ...catalog.packages.map(pkg => resolve(pkg))]
}

function renderTemplate(template: string, input: PluginInput) {
  const now = new Date(input.now)
  const fields: Record<string, string> = {
    date: now.toLocaleDateString('pt-BR'),
    time: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    title: input.title ?? '',
  }
  return template.replace(/{{([^{}\r\n]*)}}/g, (_, token: string) =>
    token.startsWith('settings.') ? String(input.settings[token.slice(9)]) : fields[token])
}

export function checkResult(manifest: PluginManifest, result: unknown): PluginResult {
  if (!result || typeof result !== 'object' || !('type' in result) || !('text' in result) ||
      typeof result.text !== 'string' || !result.text || /[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]/u.test(result.text))
    throw Error(t('O plugin precisa devolver um resultado com texto válido.'))
  const { type, text } = result
  if (type !== 'message' && type !== 'insertText' && type !== 'replaceSelection')
    throw Error(t('O plugin solicitou uma ação desconhecida.'))
  if (type !== 'message' && !manifest.permissions.includes('editor.write') ||
      type === 'replaceSelection' && !manifest.permissions.includes('selection.read'))
    throw Error(t('O plugin não tem permissão para essa edição.'))
  if (text.length > 32768 || (text.match(/\r\n?|\n/g)?.length ?? 0) > 500)
    throw Error(t('O resultado ultrapassou 32.768 caracteres ou 500 quebras de linha.'))
  return { type, text }
}

export async function executePlugin(plugin: Plugin, command: PluginCommand, context: {
  title: string; text: () => string; selection?: string
}, signal: AbortSignal): Promise<PluginResult> {
  const { manifest, config } = plugin
  if (!config.enabled || !manifest.commands.includes(command)) throw Error(t('Comando indisponível.'))
  const input: PluginInput = { command: command.id, now: new Date().toISOString(), settings: config.values }
  if (manifest.permissions.includes('note.read')) {
    input.text = context.text()
    input.title = context.title
  }
  if (manifest.permissions.includes('selection.read')) input.selection = context.selection ?? ''
  const result = command.template ? { type: 'insertText', text: renderTemplate(command.template, input) }
    : plugin.bundled ? plugin.bundled.run?.(input)
    : await runPluginScript(plugin.source!, input, signal)
  return checkResult(manifest, result)
}
