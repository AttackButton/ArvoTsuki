import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { t } from '../src/i18n'
import type { Preferences } from '../src/shared/api'
import { portableSettings, type SettingsImport } from '../src/shared/settings-file'
import { removeLegacyListFoldControl, validatePrefs } from './preferences'

export { settingsFileName } from '../src/shared/settings-file'

const maxBytes = 4 * 1024 * 1024
const format = 'library-preferences'

export function serializeSettings(prefs: Partial<Preferences>): string {
  const settings = portableSettings(prefs)
  validatePrefs(settings)
  const text = JSON.stringify({ format, version: 1, settings }, null, 2) + '\n'
  if (Buffer.byteLength(text) > maxBytes) throw Error(t('Não foi possível gravar o arquivo de configurações.'))
  return text
}

// Read a bounded regular file, even if the selected file grows during the read.
export async function readSettingsFile(path: string) {
  try {
    const before = await lstat(path)
    if (!before.isFile() || before.size > maxBytes) throw Error()
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.size !== before.size || stat.ino !== before.ino || stat.dev !== before.dev) throw Error()
      const buffer = Buffer.alloc(stat.size + 1)
      let offset = 0
      while (offset < buffer.length) {
        const { bytesRead } = await file.read(buffer, offset, buffer.length - offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      if (offset !== stat.size) throw Error()
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset))
    } finally { await file.close() }
  } catch {
    throw Error(t('Não foi possível ler o arquivo de configurações.'))
  }
}

export function parseSettings(text: string, installed: string[]): SettingsImport {
  try {
    const data = JSON.parse(text)
    if (data?.format !== format || data.version !== 1 || Object.keys(data).length !== 3) throw Error()
    const values: Partial<Preferences> = data.settings
    removeLegacyListFoldControl(values)
    validatePrefs(values)
    const settings = portableSettings(values)
    // Reject unexpected state rather than trusting the file's claim to be portable.
    if (!Object.keys(settings).length || Object.keys(settings).length !== Object.keys(values).length ||
        (values.plugins && Object.values(values.plugins).some(p => p.fingerprint !== 'builtin'))) throw Error()
    // A full layout and the plugin payloads must keep the same shape as the
    // editor produces. Reject hidden nested fields in otherwise valid objects.
    if (settings.plugins && Object.values(settings.plugins).some(p => Object.keys(p).length !== 3)) throw Error()
    if (settings.linkColors && [settings.linkColors, settings.linkColors.light, settings.linkColors.dark]
      .some(colors => Object.keys(colors).length !== 2)) throw Error()
    const missingOcrLanguages = !!settings.ocrLanguages?.some(code => !installed.includes(code))
    if (missingOcrLanguages) delete settings.ocrLanguages
    return { settings, missingOcrLanguages }
  } catch {
    throw Error(t('Arquivo de configurações inválido ou incompatível.'))
  }
}

async function optionalStat(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
}

// Never let Save As replace the active preferences, an attachment, or a file in
// an existing snapshot. Resolve directory aliases before checking ancestors.
export async function settingsDestination(path: string) {
  const invalid = () => Error(t('Escolha um arquivo JSON fora das bibliotecas e dos backups existentes.'))
  if (extname(path).toLowerCase() !== '.json') throw invalid()
  const folder = await realpath(dirname(path))
  const target = join(folder, basename(path))
  const previous = await optionalStat(target)
  if (previous && !previous.isFile()) throw invalid()
  for (let current = folder; ; current = dirname(current)) {
    if (await optionalStat(join(current, 'library.sqlite'))) throw invalid()
    if (current === dirname(current)) break
  }
  return target
}
