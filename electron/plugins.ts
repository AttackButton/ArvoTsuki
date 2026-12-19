import { t } from '../src/i18n'
import compatibility from '../config/compatibility.json' with { type: 'json' }
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  isPluginId, parsePluginManifest, type PluginCatalog, type PluginManifest, type PluginPackage,
} from '../src/shared/plugins'
import { hash, syncDirectory } from './recovery'
import { atomicWrite } from './storage'

const maximumPlugins = 64
const manifestLimit = 64 * 1024
const scriptLimit = 256 * 1024
const packageLimit = 768 * 1024 // JSON escaping can increase the size of main.js.
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'

function filename(id: string) {
  if (!isPluginId(id) || compatibility.protocols.some(prefix => id.startsWith(prefix + '-'))) throw Error(t('Identificador de plugin inválido ou reservado.'))
  // A prefix also keeps valid IDs like "con" clear of Windows device names.
  return 'plugin-' + id + '.json'
}

async function readText(path: string, limit: number) {
  const entry = await lstat(path)
  if (!entry.isFile()) throw Error(t('Escolha um arquivo regular, sem link simbólico.'))
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    const info = await file.stat()
    if (!info.isFile() || info.dev !== entry.dev || info.ino !== entry.ino)
      throw Error(t('O arquivo do plugin mudou durante a leitura.'))
    if (info.size > limit) throw Error(t('O arquivo {0} ultrapassa o limite de {1} KiB.', basename(path), limit / 1024))
    const bytes = Buffer.alloc(info.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw Error(t('O arquivo do plugin mudou durante a leitura.'))
      offset += bytesRead
    }
    const after = await file.stat()
    if (info.size !== after.size || info.mtimeMs !== after.mtimeMs)
      throw Error(t('O arquivo do plugin mudou durante a leitura.'))
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { throw Error(t('O arquivo {0} precisa usar UTF-8.', basename(path))) }
  } finally { await file.close() }
}

function parseJSON(text: string): unknown {
  try { return JSON.parse(text) }
  catch { throw Error(t('O JSON do plugin é inválido.')) }
}

// Each installation requires fresh consent, even when reinstalling identical files.
function pack(token: string, manifest: PluginManifest, source?: string): PluginPackage {
  if (manifest.main ? typeof source !== 'string' || !source.trim() || source.includes('\0') ||
    Buffer.byteLength(source) > scriptLimit : source !== undefined)
    throw Error(t('O arquivo main.js é inválido ou incompatível com o manifesto.'))
  return { manifest, source, fingerprint: hash(JSON.stringify([token, manifest, source])) }
}

async function installed(path: string) {
  const stored = parseJSON(await readText(path, packageLimit))
  if (!stored || typeof stored !== 'object' || !('manifest' in stored) || !('fingerprint' in stored) ||
      !('token' in stored) || typeof stored.token !== 'string' || stored.token.length !== 36)
    throw Error(t('O pacote do plugin é inválido.'))
  const manifest = parsePluginManifest(stored.manifest)
  if (filename(manifest.id) !== basename(path))
    throw Error(t('A identificação do pacote não corresponde ao plugin.'))
  const source = 'source' in stored ? stored.source : undefined
  if (source !== undefined && typeof source !== 'string') throw Error(t('O arquivo main.js é inválido.'))
  const plugin = pack(stored.token, manifest, source)
  if (stored.fingerprint !== plugin.fingerprint) throw Error(t('O pacote foi alterado fora do {app}.'))
  return plugin
}

export class PluginStore {
  private directory: string
  private busy = false

  constructor(root: string) {
    this.directory = join(root, 'plugins')
  }

  private async entries() {
    if (!(await lstat(this.directory)).isDirectory()) throw Error(t('A pasta de plugins é inválida.'))
    return (await readdir(this.directory)).filter(name => name.startsWith('plugin-') && name.endsWith('.json')).sort()
  }

  async list(): Promise<PluginCatalog> {
    const catalog: PluginCatalog = { packages: [], errors: [] }
    try {
      const entries = await this.entries()
      if (entries.length > maximumPlugins)
        catalog.errors.push(t('Apenas os primeiros {0} plugins locais serão carregados.', maximumPlugins))
      for (const name of entries.slice(0, maximumPlugins)) {
        try { catalog.packages.push(await installed(join(this.directory, name))) }
        catch (error) { catalog.errors.push(`${name} — ${(error as Error).message}`) }
      }
    } catch (error) {
      if (!missing(error)) catalog.errors.push(t('Não foi possível ler a pasta de plugins. {0}', (error as Error).message))
    }
    return catalog
  }

  private async change(operation: () => Promise<boolean>) {
    if (this.busy) throw Error(t('Aguarde a alteração de plugins em andamento.'))
    this.busy = true
    try { return await operation() ? await this.list() : null }
    finally { this.busy = false }
  }

  private async checkCurrent(path: string, expected?: PluginPackage) {
    if (!(await lstat(this.directory)).isDirectory()) throw Error(t('A pasta de plugins é inválida.'))
    const current = await installed(path).catch(error => {
      if (!missing(error)) throw error
    })
    if (current?.fingerprint !== expected?.fingerprint)
      throw Error(t('O plugin instalado mudou durante a operação. Atualize a lista de plugins.'))
  }

  install(path: string, confirm: (previous: PluginManifest, next: PluginManifest) => Promise<boolean>) {
    return this.change(async () => {
      const manifest = parsePluginManifest(parseJSON(await readText(path, manifestLimit)))
      const name = filename(manifest.id)
      const target = join(this.directory, name)
      let source: string | undefined
      if (manifest.main) {
        try { source = await readText(join(dirname(path), 'main.js'), scriptLimit) }
        catch (error) {
          if (missing(error)) throw Error(t('O arquivo main.js precisa estar junto do manifesto.'))
          throw error
        }
      }
      const token = randomUUID()
      const content = JSON.stringify({ token, ...pack(token, manifest, source) })
      if (Buffer.byteLength(content) > packageLimit) throw Error(t('O pacote do plugin é grande demais.'))
      await mkdir(this.directory, { mode: 0o700, recursive: true })
      const entries = await this.entries()
      const previous = entries.includes(name) ? await installed(target) : undefined
      if (previous && !await confirm(previous.manifest, manifest)) return false
      if (!previous && entries.length >= maximumPlugins) throw Error(t('O limite é de {0} plugins locais.', maximumPlugins))
      await atomicWrite(target, content, () => this.checkCurrent(target, previous))
      return true
    })
  }

  uninstall(id: string, confirm: (manifest: PluginManifest) => Promise<boolean>) {
    return this.change(async () => {
      const name = filename(id)
      if (!(await this.entries()).includes(name)) throw Error(t('O plugin já foi removido.'))
      const path = join(this.directory, name)
      const previous = await installed(path)
      if (!await confirm(previous.manifest)) return false
      await this.checkCurrent(path, previous)
      await unlink(path)
      await syncDirectory(this.directory)
      return true
    })
  }
}
