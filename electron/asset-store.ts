import { t } from '../src/i18n'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomUUID } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { type FileHandle, lstat, open, readdir, rename, unlink } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { avAssetPath } from '../src/shared/av-media'
import { documentAssetPath } from '../src/shared/document-file'
import { assetPath } from '../src/shared/image-asset'
import { syncDirectory, writeExclusive } from './recovery'

type Entry = {
  path: string
  revision?: string
  digest?: string
  pending?: number
}
type OpenedAsset = { file: FileHandle; size: number; mtimeMs: number }
type Input = Buffer | OpenedAsset | AsyncIterable<Uint8Array>

// One Main owns the library. Serialize only the lookup and publication, not
// downloads or staging. Two simultaneous imports can then safely share a file.
let pending = Promise.resolve()
function publish<T>(job: () => Promise<T>) {
  const next = pending.then(job)
  pending = next.then(() => {}, () => {})
  return next
}

function revision(stat: BigIntStats) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
}

async function regularFile(path: string) {
  try {
    const stat = await lstat(path, { bigint: true })
    if (stat.isFile()) return stat
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

// A batch can span a native picker, clipboard callbacks or the round trip to
// the editor after a download. A committed reference always wins over a cancel.
const batchScope = new AsyncLocalStorage<Set<Entry>>()
export class AssetBatch {
  private entries = new Set<Entry>()

  run<T>(work: () => Promise<T>) { return batchScope.run(this.entries, work) }

  finish() {
    for (const entry of this.entries) entry.pending = undefined
    this.entries.clear()
  }

  async cancel() {
    await publish(async () => {
      for (const entry of this.entries) {
        if (entry.pending === undefined || --entry.pending > 0) continue
        const current = await regularFile(entry.path)
        if (current && revision(current) === entry.revision) await unlink(entry.path)
      }
      this.entries.clear()
    })
  }
}

export async function importBatch<T>(work: () => Promise<T>) {
  const batch = new AssetBatch()
  try {
    const result = await batch.run(work)
    batch.finish()
    return result
  } catch (error) {
    await batch.cancel()
    throw error
  }
}

function claim(entry: Entry) {
  const batch = batchScope.getStore()
  if (!batch) entry.pending = undefined
  else if (entry.pending !== undefined && !batch.has(entry)) {
    entry.pending++
    batch.add(entry)
  }
  return '../assets/' + basename(entry.path)
}

// Keep only a disposable index. Rebuild it from the assets themselves on
// first import, including older profiles and restored backups. Only hash
// existing candidates of the same size and format, lazily on first use.
const indexes = new Map<string, Map<string, Entry[]>>()
function group(ext: string, size: number) {
  // .txt and .md can have identical bytes but require different readers.
  return (ext === 'markdown' ? 'md' : ext) + ':' + size
}
async function indexFor(directory: string) {
  const index = indexes.get(directory)
  if (index) return index
  const result = new Map<string, Entry[]>()
  const names = (await readdir(directory)).filter(name => {
    const src = '../assets/' + name
    return assetPath.test(src) || documentAssetPath.test(src) || avAssetPath.test(src)
  }).sort()
  for (let start = 0; start < names.length; start += 64) {
    const paths = names.slice(start, start + 64).map(name => join(directory, name))
    const stats = await Promise.all(paths.map(regularFile))
    stats.forEach((stat, i) => {
      if (!stat) return
      const path = paths[i]
      const key = group(extname(path).slice(1), Number(stat.size))
      const entries = result.get(key) ?? []
      entries.push({ path })
      result.set(key, entries)
    })
  }
  indexes.set(directory, result)
  return result
}

function chunksOf(file: FileHandle, size: number) {
  return file.createReadStream({ start: 0, end: Math.max(0, size - 1), autoClose: false })
}

async function digestOf(file: FileHandle, size: number) {
  const hash = createHash('sha256')
  for await (const chunk of chunksOf(file, size)) hash.update(chunk)
  return hash.digest('hex')
}

async function match(entries: Entry[], size: number, digest: string) {
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    const current = await regularFile(entry.path)
    if (!current) {
      entries.splice(i--, 1)
      continue
    }
    if (current.size !== BigInt(size)) continue
    const stamp = revision(current)
    if (entry.revision !== stamp) {
      // A replacement outside the application is never ours to roll back.
      entry.pending = undefined
      const file = await open(entry.path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
      try {
        if (revision(await file.stat({ bigint: true })) !== stamp) continue
        const hash = await digestOf(file, size)
        const after = await regularFile(entry.path)
        if (!after || revision(after) !== stamp) continue
        entry.revision = stamp
        entry.digest = hash
      } finally { await file.close() }
    }
    if (entry.digest === digest) return entry
  }
}

async function verifySource({ file, size, mtimeMs }: OpenedAsset) {
  const stat = await file.stat()
  if (stat.size !== size || stat.mtimeMs !== mtimeMs) throw Error(t('A origem mudou durante a cópia. Insira o arquivo novamente.'))
}

/** Takes ownership of an opened source. The result is always a relative UUID
 * reference. Per-occurrence properties (name, size, caption) stay in the note. */
export async function storeAsset(root: string, ext: string, input: Input, reuse = true) {
  const directory = resolve(root, 'assets')
  const temporary = join(directory, '.' + randomUUID() + '.tmp')
  const source = 'file' in input ? input : undefined
  let staged = false
  try {
    // Editable projects must never share their bytes with another import.
    const index = reuse ? await publish(() => indexFor(directory)) : new Map<string, Entry[]>()
    // A duplicate large local video should not need its size in free space.
    if (source && index.has(group(ext, source.size))) {
      const digest = await digestOf(source.file, source.size)
      const reused = await publish(async () => {
        const entry = await match(index.get(group(ext, source.size))!, source.size, digest)
        await verifySource(source)
        if (entry) return claim(entry)
      })
      if (reused) return reused
    }
    const hash = createHash('sha256')
    let size = 0
    async function* measure(chunks: AsyncIterable<Uint8Array>) {
      for await (const chunk of chunks) {
        size += chunk.length
        hash.update(chunk)
        yield chunk
      }
    }
    if (Buffer.isBuffer(input)) {
      size = input.length
      hash.update(input)
    } else {
      const chunks = 'file' in input ? chunksOf(input.file, input.size) : input
      await writeExclusive(temporary, measure(chunks))
      staged = true
      if (source) await verifySource(source)
    }
    const digest = hash.digest('hex')
    return await publish(async () => {
      const key = group(ext, size)
      const entries = index.get(key) ?? []
      const existing = await match(entries, size, digest)
      if (existing) return claim(existing)
      if (Buffer.isBuffer(input)) {
        await writeExclusive(temporary, input)
        staged = true
      }
      const path = join(directory, randomUUID() + '.' + ext)
      await rename(temporary, path)
      staged = false
      await syncDirectory(directory)
      const entry = { path, digest, revision: revision(await lstat(path, { bigint: true })), pending: 0 }
      entries.push(entry)
      index.set(key, entries)
      return claim(entry)
    })
  } finally {
    try { if (staged) await unlink(temporary) }
    finally { if (source) await source.file.close() }
  }
}
