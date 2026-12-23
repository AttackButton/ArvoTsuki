import { t } from '../src/i18n'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { RecoveryEntry, TreeItem } from '../src/shared/api'
import { isLibraryId } from '../src/shared/note-link'
import { withoutPageDate } from './page-date-header'

const retention = 7 * 24 * 60 * 60 * 1000
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
export const hash = (content: Buffer | string) => createHash('sha256').update(content).digest('hex')
export const noteBody = (content: string) => withoutPageDate(content).replace(/^\uFEFF/, '')
// Spaces, raw Markdown and empty-looking objects can all be intentional content.
export const emptyBody = (body: string) => /^(?:<p><\/p>)?(?:\r?\n)?$/.test(body)

type Kind = RecoveryEntry['reason'] | 'kept'
type Copy = {
  id: string
  pageId: string
  digest: string
  bodyDigest: string
  kind: Kind
  time: number
  path: string
}

export async function syncDirectory(path: string) {
  if (process.platform === 'win32') return
  const directory = await open(path, 'r')
  try {
    await directory.sync()
  } finally {
    await directory.close()
  }
}

export async function writeExclusive(path: string, content: string | Buffer | AsyncIterable<Uint8Array>) {
  const handle = await open(path, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(content)
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    // A failed attempt (e.g. disk full) must not accumulate partial drafts.
    await unlink(path).catch(() => {})
    throw error
  }
}

// Library serializes every operation here. The staged Markdown is also the
// file renamed into pages/, so a successful save needs only one data write.
// A complete draft is identifiable after a crash even before the rename.
export class PageRecovery {
  private directory: string
  private copies = new Map<string, Copy>()
  private drafts = new Map<string, Copy>()
  private protected = new Map<string, Copy>()
  private awaitingClear = new Set<string>()
  private damaged = new Map<string, string[]>()

  constructor(private pages: string, private reviewingBackup = false) {
    this.directory = join(pages, '.recovery')
  }

  async initialize() {
    if (await mkdir(this.directory, { recursive: true, mode: 0o700 })) await syncDirectory(this.pages)
    if (!(await lstat(this.directory)).isDirectory()) throw Error(t('Pasta de recuperação inválida.'))
    const files = await readdir(this.directory, { withFileTypes: true })
    for (const file of files) {
      const [pageId, id, digest, kind, extra] = file.name.split('.')
      if (!file.isFile() || extra !== undefined || !isLibraryId(pageId) || !isLibraryId(id) ||
          !/^[a-f0-9]{64}$/.test(digest) ||
          (kind !== 'pending' && kind !== 'cleared' && kind !== 'kept' && kind !== 'changed')) continue
      const path = join(this.directory, file.name)
      try {
        const time = (await lstat(path)).mtimeMs
        const copy: Copy = { pageId, id, digest, bodyDigest: digest, kind, time, path }
        // Never offer a torn write. Leave damaged bytes alone for inspection.
        const body = await this.read(copy)
        if (this.expired(copy) || emptyBody(body)) {
          await unlink(path)
          continue
        }
        if (kind === 'pending') copy.bodyDigest = hash(body)
        this.copies.set(id, copy)
      } catch (error) {
        this.damaged.set(pageId, [...(this.damaged.get(pageId) ?? []), path])
        console.warn(t('Não foi possível verificar uma cópia de recuperação.'), error)
      }
    }
  }

  private expired(copy: Copy) {
    return !this.reviewingBackup && copy.kind !== 'pending' && Date.now() - copy.time >= retention
  }

  async read(copy: Copy) {
    if (!(await lstat(copy.path)).isFile()) throw Error(t('Arquivo de recuperação inválido.'))
    const contents = await readFile(copy.path)
    if (hash(contents) !== copy.digest) throw Error(t('A cópia de recuperação está incompleta ou mudou no disco.'))
    return noteBody(utf8.decode(contents))
  }

  private async write(pageId: string, kind: Kind, content: string, digest: string) {
    const id = randomUUID()
    const path = join(this.directory, [pageId, id, digest, kind].join('.'))
    await writeExclusive(path, content)
    await syncDirectory(this.directory)
    const body = noteBody(content)
    const copy = { id, pageId, path, digest, bodyDigest: body === content ? digest : hash(body), kind, time: Date.now() }
    this.copies.set(id, copy)
    return copy
  }

  private forget(copy: Copy) {
    this.copies.delete(copy.id)
    if (this.drafts.get(copy.pageId) === copy) this.drafts.delete(copy.pageId)
    if (this.protected.get(copy.pageId) === copy) {
      this.protected.delete(copy.pageId)
      this.awaitingClear.delete(copy.pageId)
    }
  }

  async discard(copy: Copy) {
    try { await unlink(copy.path) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    this.forget(copy)
    await syncDirectory(this.directory)
  }

  // Never turn a successful page commit into a write failure just because
  // an obsolete recovery copy could not be deleted.
  private async cleanup(copy: Copy) {
    try { await this.discard(copy) }
    catch (error) { console.warn('Limpeza de recuperação pendente.', error) }
  }

  async protect(pageId: string, body: string, fromEditor: boolean, reason: 'cleared' | 'changed' = 'cleared') {
    if (emptyBody(body) || (!fromEditor && this.awaitingClear.has(pageId))) return
    const next = await this.write(pageId, reason, body, hash(body))
    this.protected.set(pageId, next)
    this.awaitingClear.add(pageId)
    for (const copy of this.copies.values()) {
      if (copy.pageId === pageId && copy.kind !== 'pending' && copy !== next) await this.cleanup(copy)
    }
    const draft = this.drafts.get(pageId)
    if (draft?.bodyDigest === next.bodyDigest) await this.cleanup(draft)
  }

  async stage(pageId: string, content: string, digest = hash(content)) {
    const previous = this.drafts.get(pageId)
    if (previous?.digest === digest) {
      // The earlier typing checkpoint may have been changed outside the app.
      try {
        await this.read(previous)
        return previous
      } catch {
        // A missing or damaged checkpoint must not poison future retries.
        this.forget(previous)
        const files = this.damaged.get(pageId) ?? []
        this.damaged.set(pageId, [...files, previous.path])
      }
    }
    const next = await this.write(pageId, 'pending', content, digest)
    this.drafts.set(pageId, next)
    if (previous && this.copies.has(previous.id)) await this.cleanup(previous)
    return next
  }

  async commit(copy: Copy, path: string) {
    await rename(copy.path, path)
    this.forget(copy)
    // The rename changes both directories. A crash must not bring back
    // a stale draft after an already acknowledged save.
    await Promise.all([syncDirectory(this.pages), syncDirectory(this.directory)])
  }

  async saved(pageId: string, body: string, digest: string) {
    this.awaitingClear.delete(pageId)
    const draft = this.drafts.get(pageId)
    if (draft) await this.cleanup(draft)
    for (const copy of this.copies.values()) {
      if (copy.pageId !== pageId) continue
      if (this.expired(copy) || copy.bodyDigest === digest) await this.cleanup(copy)
      else if (copy.kind === 'cleared' && !emptyBody(body)) await this.retain(copy)
    }
  }

  private async retain(copy: Copy) {
    try {
      const path = copy.path.replace(/\.cleared$/, '.kept')
      await rename(copy.path, path)
      copy.path = path
      copy.kind = 'kept'
      await syncDirectory(this.directory)
    } catch (error) { console.warn('Cópia de recuperação mantida.', error) }
  }

  async finish() {
    // An ordinary, confirmed user close acknowledges a deliberate clear.
    // Keep the copy in the menu, without interrupting the next startup.
    for (const copy of this.protected.values()) if (copy.kind === 'cleared') await this.retain(copy)
  }

  rendererGone() {
    // Active drafts from a crashed renderer belong to the old session.
    this.drafts.clear()
    this.protected.clear()
    this.awaitingClear.clear()
  }

  async purge(pageId: string) {
    // Also remove torn drafts for notes that were permanently deleted.
    for (const path of this.damaged.get(pageId) ?? []) {
      try { await unlink(path) } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
    if (this.damaged.delete(pageId)) await syncDirectory(this.directory)
    for (const copy of this.copies.values()) if (copy.pageId === pageId) await this.discard(copy)
    this.awaitingClear.delete(pageId)
  }

  get(id: string) {
    const copy = this.copies.get(id)
    if (!copy || this.expired(copy)) throw Error(t('A cópia de recuperação não está mais disponível.'))
    return copy
  }

  async list(tree: TreeItem[]): Promise<RecoveryEntry[]> {
    const items = new Map(tree.map(item => [item.id, item]))
    const entries: RecoveryEntry[] = []
    for (const copy of this.copies.values()) {
      if (this.expired(copy)) { await this.cleanup(copy); continue }
      const item = items.get(copy.pageId)
      if (item?.kind !== 'page') continue // Do not resurrect notes in the trash.
      const current = this.protected.get(item.id) === copy || this.drafts.get(item.id) === copy
      let original: string | undefined
      try { original = noteBody(utf8.decode(await readFile(join(this.pages, item.id + '.md')))) }
      catch { /* A missing or damaged canonical file must not hide its recovery copy. */ }
      if (original !== undefined && !current && copy.bodyDigest === hash(original)) {
        await this.cleanup(copy)
        continue
      }
      const path: string[] = []
      for (let parent = item.parentId; parent; parent = items.get(parent)?.parentId ?? null)
        path.unshift(items.get(parent)!.name)
      entries.push({
        id: copy.id, pageId: item.id, name: item.name, path: path.join(' › '),
        reason: copy.kind === 'kept' ? 'cleared' : copy.kind,
        updatedAt: new Date(copy.time).toISOString(),
        prompt: !current && (copy.kind === 'pending' || copy.kind === 'cleared' || original === undefined),
      })
    }
    return entries.sort((a, b) => Number(b.prompt) - Number(a.prompt) || b.updatedAt.localeCompare(a.updatedAt))
  }
}
