import { webcrypto } from 'node:crypto'
import { lstat, mkdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { imageSize } from 'image-size'
import { t } from '../src/i18n'
import { MAX_IMAGE_BYTES } from '../src/shared/api'
import { assetPath, isOCRImage } from '../src/shared/image-asset'
import { defaultOcrLanguages, ocrModelDigest } from '../src/shared/ocr-models'
import { validOcrRegions, type OcrNoise, type OcrRegion, type OcrResult, type OcrTranscript } from '../src/shared/ocr'
import { readNoteImage } from './image-import'
import { type OcrEngine, TesseractEngine } from './ocr-engine'

const maxPixels = 16_000_000
const maxCacheEntries = 2048
const maxCacheBytes = 64 * 1024 * 1024
const maxResultBytes = 2 * 1024 * 1024

export class OCRUnavailableError extends Error {}

function validateImage(bytes: Uint8Array, pngOnly = false) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_IMAGE_BYTES)
    throw Error(t('Escolha uma imagem de até 32 MB.'))
  let dimensions: ReturnType<typeof imageSize>
  try { dimensions = imageSize(bytes) }
  catch { throw Error(t('O arquivo de imagem está incompleto ou em um formato inválido.')) }
  const { width, height, type } = dimensions
  if (type !== 'png' && (pngOnly || type !== 'jpg' && type !== 'webp'))
    throw Error(t('Escolha uma imagem PNG, JPEG ou WebP para reconhecer o texto.'))
  if (!(width > 0 && height > 0 && width * height <= maxPixels))
    throw Error(t('O reconhecimento aceita imagens de até 16 megapixels.'))
}

function validTranscript(value: OcrTranscript) {
  if (typeof value?.text !== 'string' || Buffer.byteLength(value.text) > 64 * 1024 || !Array.isArray(value.words)) return false
  for (const word of value.words) {
    if (!word || !Number.isInteger(word.from) || !Number.isInteger(word.to) || word.from < 0 ||
        word.to <= word.from || word.to > value.text.length ||
        ![word.x, word.y, word.width, word.height, word.confidence].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return false
    const br = word.breakBefore
    if (br !== undefined && br !== '\n' && br !== '-\n' && br !== '\u00ad\n') return false
    const a = word.alternative
    if (a !== undefined && (!a || typeof a.text !== 'string' || !a.text.length || a.text.length > 80 ||
        /[\s\0]/u.test(a.text) || !Number.isFinite(a.confidence) || a.confidence < 0 || a.confidence > 1)) return false
  }
  return true
}

function validOrders(value: OcrTranscript & { byRow?: OcrTranscript }) {
  return validTranscript(value) && (value.byRow === undefined || validTranscript(value.byRow))
}

function validNoise(item: OcrNoise) {
  return typeof item?.text === 'string' && !!item.text.trim() &&
    [item.x, item.y, item.width, item.height, item.confidence].every(n => Number.isFinite(n) && n >= 0 && n <= 1) &&
    item.width > 0 && item.height > 0 && item.x + item.width <= 1 + Number.EPSILON && item.y + item.height <= 1 + Number.EPSILON
}

export function validOcrResult(value: OcrResult): boolean {
  if (!validOrders(value) || (value.cached !== undefined && typeof value.cached !== 'boolean')) return false
  // Never restore a filtered reading without the corresponding original.
  const { noise, unfiltered } = value
  if (noise === undefined && unfiltered === undefined) return true
  return Array.isArray(noise) && noise.length > 0 && noise.length <= 64 && Array.from(noise).every(validNoise) &&
    !!unfiltered && validOrders(unfiltered)
}

function decode(raw: string): OcrResult | undefined {
  try {
    const value: OcrResult = JSON.parse(raw)
    if (validOcrResult(value)) return { ...value, cached: true }
  } catch { return }
}

async function stamp(path: string) {
  const stat = await lstat(path, { bigint: true })
  if (!stat.isFile()) throw Error(t('Escolha um arquivo de imagem desta biblioteca.'))
  if (stat.size > MAX_IMAGE_BYTES) throw Error(t('Escolha uma imagem de até 32 MB.'))
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
}

async function imageSource(root: string, src: string) {
  if (!isOCRImage(src)) throw Error(t('Escolha um anexo local PNG, JPEG ou WebP para reconhecer o texto.'))
  const name = assetPath.exec(src)![1]
  const path = join(root, 'assets', name)
  const before = await stamp(path).catch(error => {
    if (error.code === 'ENOENT') throw Error(t('Anexo de imagem inválido.'))
    throw error
  })
  return { name, path, before }
}

async function imageBytes(root: string, src: string) {
  const { bytes, ext } = await readNoteImage(root, src)
  if (!['png', 'jpg', 'webp'].includes(ext)) throw Error(t('Escolha uma imagem PNG, JPEG ou WebP para reconhecer o texto.'))
  validateImage(bytes)
  return bytes
}

async function digest(bytes: Uint8Array) {
  return Buffer.from(await webcrypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)).toString('hex')
}

export async function imageReviewKey(root: string, src: string) {
  const { path, before } = await imageSource(root, src)
  const key = await digest(await imageBytes(root, src))
  if (before !== await stamp(path)) throw Error(t('Anexo de imagem inválido.'))
  return key
}

function pageDigest(hash: string) {
  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) throw Error(t('Identificador de página de PDF inválido.'))
  return hash
}

/** One serial queue per library. Recheck the cache inside the queue so
 * independent requests for identical bytes can share a completed result. */
export class ImageOCR {
  private readonly lifetime = new AbortController()
  private queue?: Promise<void>
  private readonly pending = new Set<() => Promise<void>>()
  private db?: DatabaseSync | null
  private readonly memory = new Map<string, string>()
  private readonly known = new Map<string, { stamp: string; key: string }>()
  private readonly background = new Set<string>()
  private readonly modelKey: string
  private readonly directory: string

  constructor(private root: string, private engine: OcrEngine = new TesseractEngine(root),
    private languages = defaultOcrLanguages, cacheRoot = root) {
    this.modelKey = JSON.stringify([engine.version, languages.map(code => [code, ocrModelDigest(code)])])
    this.directory = join(cacheRoot, 'ocr-cache')
  }

  private schedule<T>(signal: AbortSignal | undefined, run: (current: AbortSignal) => Promise<T>) {
    const current = signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal
    return new Promise<T>((resolve, reject) => {
      current.throwIfAborted()
      // Drop a queued page (including its PNG) immediately on cancellation.
      // Once started, only the running task may release the engine.
      const cancel = () => {
        this.pending.delete(execute)
        reject(current.reason)
      }
      const execute = async () => {
        current.removeEventListener('abort', cancel)
        try { resolve(await run(current)) }
        catch (error) { reject(error) }
      }
      current.addEventListener('abort', cancel, { once: true })
      this.pending.add(execute)
      this.queue ??= Promise.resolve().then(async () => {
        for (const next of this.pending) {
          this.pending.delete(next)
          await next()
        }
        this.queue = undefined
      })
    })
  }

  recognize(src: string, signal?: AbortSignal, persist = true): Promise<string> {
    return this.read(src, signal, persist).then(result => result.text)
  }

  read(src: string, signal?: AbortSignal, persist = true, rescan = false, regions?: OcrRegion[]): Promise<OcrResult> {
    if (regions !== undefined && !validOcrRegions(regions)) return Promise.reject(Error(t('Operação inválida.')))
    // A partial transcription must never satisfy or replace a full-image lookup.
    const mask = regions?.length ? regions.map(({ x, y, width, height, kind }) => ({ x, y, width, height, kind })) : undefined
    return this.schedule(signal, current => this.readImage(src, current, persist && !mask, rescan, mask))
  }

  private async readImage(src: string, current: AbortSignal, persist: boolean, rescan: boolean, regions?: OcrRegion[]) {
    const { name, path, before } = await imageSource(this.root, src)
    current.throwIfAborted()
    const known = persist && !rescan && this.known.get(name)
    if (known && known.stamp === before) {
      const cached = this.lookup(known.key)
      if (cached) return cached
    }
    const bytes = await imageBytes(this.root, src)
    current.throwIfAborted()
    const { result, key } = await this.process(bytes, 'image', current, persist, rescan, regions)
    current.throwIfAborted()
    if (before !== await stamp(path)) throw Error(t('Anexo de imagem inválido.'))
    current.throwIfAborted()
    if (persist) {
      // Only replace a previous scan after the file and request are still valid.
      this.store(key, result, rescan)
      this.remember(name, before, key)
    }
    return result
  }

  private remember(name: string, stamp: string, key: string) {
    if (this.known.size >= maxCacheEntries) this.known.delete(this.known.keys().next().value!)
    this.known.set(name, { stamp, key })
  }

  private async imageKey(src: string, current: AbortSignal) {
    const { name, path, before } = await imageSource(this.root, src)
    current.throwIfAborted()
    const known = this.known.get(name)
    if (known?.stamp === before) return known.key
    const bytes = await imageBytes(this.root, src)
    current.throwIfAborted()
    const key = this.key(await digest(bytes), 'image')
    if (before !== await stamp(path)) throw Error(t('Anexo de imagem inválido.'))
    current.throwIfAborted()
    this.remember(name, before, key)
    return key
  }

  inspectImage(src: string, signal?: AbortSignal): Promise<boolean> {
    return this.schedule(signal, async current => {
      const key = await this.imageKey(src, current)
      if (this.db === undefined) await this.openCache(current, false)
      current.throwIfAborted()
      return !!this.lookup(key)
    })
  }

  inspectPages(hashes: string[], signal?: AbortSignal): Promise<boolean[]> {
    return this.schedule(signal, async current => {
      if (this.db === undefined) await this.openCache(current, false)
      current.throwIfAborted()
      // The input can contain 100,000 pages. Scan the bounded cache index
      // once for long lists, then decode only possible hits to validate them.
      const candidates = hashes.length > 64 ? this.pageIndex() : undefined
      const found = new Map<string, boolean>()
      const results: boolean[] = []
      let yieldAt = performance.now() + 8
      for (const hash of hashes) {
        if (performance.now() >= yieldAt) {
          await new Promise<void>(resolve => setImmediate(resolve))
          current.throwIfAborted()
          yieldAt = performance.now() + 8
        }
        pageDigest(hash)
        if (!found.has(hash) && (!candidates || candidates.has(hash)))
          found.set(hash, !!this.lookup(this.key(hash, 'page')))
        results.push(found.get(hash) ?? false)
      }
      return results
    })
  }

  private pageIndex() {
    const suffix = this.key('', 'page')
    const hashes = new Set<string>()
    function collect(key: unknown) {
      if (typeof key === 'string' && key.slice(64) === suffix) hashes.add(key.slice(0, 64))
    }
    for (const key of this.memory.keys()) collect(key)
    try {
      if (this.db) for (const row of this.db.prepare('SELECT key FROM recognition').all()) collect(row.key)
    } catch { this.disableDisk() }
    return hashes
  }

  // Scope is the content and layout, across all language sets and model versions.
  // Validate every input before deleting anything. A PDF page can be identical
  // to an image in the same library while having a different recognition layout.
  clearSources(images: string[], pageHashes: string[], signal?: AbortSignal): Promise<number> {
    return this.schedule(signal, async current => {
      const prefixes = new Set(pageHashes.map(hash => pageDigest(hash) + ':page:'))
      const sources = new Set(images)
      for (const src of sources) {
        const key = await this.imageKey(src, current)
        prefixes.add(key.split(':', 1)[0] + ':image:')
      }
      if (!prefixes.size) return 0
      if (this.db === undefined) await this.openCache(current, false)
      current.throwIfAborted()
      function selected(key: string) {
        const [hash, layout] = key.split(':', 2)
        return prefixes.has(hash + ':' + layout + ':')
      }
      let removed = 0
      const db = this.db
      if (db) {
        try {
          db.exec('BEGIN IMMEDIATE')
          // A notebook can refer to many more files than the bounded cache.
          // Walk its key index once instead of issuing one DELETE per file.
          const keys = db.prepare('SELECT key FROM recognition').all()
          const remove = db.prepare('DELETE FROM recognition WHERE key=?')
          for (const { key } of keys)
            if (typeof key === 'string' && selected(key)) removed += Number(remove.run(key).changes)
          db.exec('COMMIT')
        } catch {
          if (db.isTransaction) db.exec('ROLLBACK')
          throw Error(t('Não foi possível limpar o cache de OCR.'))
        }
      }
      for (const src of sources) this.background.delete(src)
      for (const key of this.memory.keys()) if (selected(key) && this.memory.delete(key)) removed++
      // Always discard fallback results, but never claim that an inaccessible
      // on-disk cache was successfully cleared.
      if (db === null) throw Error(t('Não foi possível limpar o cache de OCR.'))
      return removed
    })
  }

  async recognizePage(bytes: Uint8Array, signal: AbortSignal, rescan = false) {
    validateImage(bytes, true)
    return this.schedule(signal, async current => {
      const { result, key } = await this.process(bytes, 'page', current, true, rescan)
      current.throwIfAborted()
      this.store(key, result, rescan)
      return result
    })
  }

  // Keep at most one background request in the queue ahead of a user action.
  enqueue(sources: string[]) {
    const starting = !this.background.size
    for (const src of sources) this.background.add(src)
    if (starting && this.background.size) void this.drain()
  }

  private async drain() {
    for (const src of this.background) {
      try {
        await this.schedule(undefined, async current => {
          // A selective clear may have run while this job was waiting.
          if (this.background.has(src)) await this.readImage(src, current, true, false)
        })
      }
      catch { /* An explicit search or manual extraction can retry the file. */ }
      this.background.delete(src)
    }
  }

  close() {
    this.lifetime.abort()
    this.background.clear()
    this.engine.close()
    this.db?.close()
    this.db = null
    this.memory.clear()
    this.known.clear()
  }

  async clear() {
    this.close()
    await this.queue
    const directory = await lstat(this.directory).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!directory?.isDirectory()) return
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      await unlink(join(this.directory, 'text.sqlite' + suffix)).catch(error => {
        if (error.code !== 'ENOENT') throw error
      })
    }
  }

  private key(hash: string, layout: 'image' | 'page') {
    return hash + (layout === 'image' ? ':image:orders-v5:' : ':page:layout-v3:') + this.modelKey
  }

  private async process(bytes: Uint8Array, layout: 'image' | 'page', signal: AbortSignal, persist: boolean,
    rescan: boolean, regions?: OcrRegion[]) {
    let key = ''
    if (persist) {
      key = this.key(await digest(bytes), layout)
      signal.throwIfAborted()
      if (this.db === undefined) await this.openCache(signal)
      signal.throwIfAborted()
      const cached = !rescan && this.lookup(key)
      if (cached) return { key, result: cached }
    }
    const result = await this.engine.recognize(bytes, this.languages, signal, layout, regions).catch(error => {
      signal.throwIfAborted()
      if (error instanceof Error && error.name === 'OCRUnavailableError') throw new OCRUnavailableError(error.message)
      throw error
    })
    signal.throwIfAborted()
    return { key, result }
  }

  private async openCache(signal: AbortSignal, create = true) {
    try {
      if (create) await mkdir(this.directory, { recursive: true, mode: 0o700 })
      const path = join(this.directory, 'text.sqlite')
      const directory = await lstat(this.directory).catch(error => {
        if (error.code !== 'ENOENT') throw error
      })
      if (!directory && !create) return
      if (!directory?.isDirectory()) return this.disableDisk()
      const file = await lstat(path).catch(error => {
        if (error.code !== 'ENOENT') throw error
      })
      if (!file && !create) return
      if (file && (!file.isFile() || file.nlink !== 1)) return this.disableDisk()
      signal.throwIfAborted()
      this.db = new DatabaseSync(path)
      if (!create) {
        // Merely listing pending files must not migrate a legacy cache.
        if (!this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='recognition'").get()) {
          this.db.close()
          this.db = undefined
        }
        return
      }
      // The legacy asset-name cache contains no model version or geometry.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS recognition (key TEXT PRIMARY KEY, value TEXT NOT NULL, bytes INTEGER NOT NULL);
        DROP TABLE IF EXISTS results;
      `)
    } catch {
      signal.throwIfAborted()
      this.disableDisk()
    }
  }

  private lookup(key: string) {
    try {
      const row = this.db?.prepare('SELECT value FROM recognition WHERE key=? AND bytes<=?').get(key, maxResultBytes)
      if (typeof row?.value === 'string') return decode(row.value)
    } catch { this.disableDisk() }
    const memory = this.memory.get(key)
    if (memory) return decode(memory)
  }

  private disableDisk() {
    this.db?.close()
    this.db = null
  }

  private store(key: string, result: OcrResult, rescan: boolean) {
    if (result.cached || (rescan && !result.text.trim())) return
    const { text, words, byRow, noise, unfiltered } = result
    const raw = JSON.stringify({ text, words, byRow, noise, unfiltered })
    const size = Buffer.byteLength(raw)
    if (size > maxResultBytes) return
    if (this.db) {
      try {
        this.db.prepare('INSERT OR REPLACE INTO recognition (key, value, bytes) VALUES (?, ?, ?)').run(key, raw, size)
        this.db.prepare(`DELETE FROM recognition WHERE rowid IN (
          SELECT rowid FROM (SELECT rowid, row_number() OVER w AS n, sum(bytes) OVER w AS used
            FROM recognition WINDOW w AS (ORDER BY rowid DESC)) WHERE n > ? OR used > ?
        )`).run(maxCacheEntries, maxCacheBytes)
        return
      } catch { this.disableDisk() }
    }
    // Bound the fallback separately for damaged or read-only caches.
    if (this.memory.size >= 16) this.memory.delete(this.memory.keys().next().value!)
    this.memory.set(key, raw)
  }
}
