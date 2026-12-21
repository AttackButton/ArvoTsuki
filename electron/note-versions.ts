import { t } from '../src/i18n'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { deflateRaw, inflateRaw } from 'node:zlib'
import type { PageVersion, Preferences } from '../src/shared/api'
import { isLibraryId } from '../src/shared/note-link'
import { emptyBody, hash } from './recovery'

const compress = promisify(deflateRaw)
const decompress = promisify(inflateRaw)
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const columns = 'id,pageId,createdAt,label,bytes,digest'
const missing = () => t('Versão inexistente para esta nota.')
const full = () => t('O histórico está sem espaço para esta versão. Aumente o limite ou exclua versões salvas manualmente.')
const cutoff = (prefs: Preferences) => new Date(Date.now() - prefs.versionRetentionDays * 86_400_000).toISOString()

// Keep compressed data off the pages read for listing, retention and backup
// fingerprints. Notes can move through the trash without losing their history.
export const versionSchema = `
  CREATE TABLE IF NOT EXISTS page_versions (
    seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, pageId TEXT NOT NULL,
    createdAt TEXT NOT NULL, label TEXT, bytes INTEGER NOT NULL,
    digest TEXT NOT NULL, stored INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS versions_by_page ON page_versions(pageId,seq DESC);
  CREATE INDEX IF NOT EXISTS versions_by_age ON page_versions(createdAt,seq) WHERE label IS NULL;
  CREATE TABLE IF NOT EXISTS page_version_bodies (
    seq INTEGER PRIMARY KEY REFERENCES page_versions(seq) ON DELETE CASCADE, data BLOB NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS purge_page_versions AFTER INSERT ON pending_purge BEGIN
    DELETE FROM page_versions WHERE pageId=NEW.id;
  END;
`
export const versionMetadata = `SELECT ${columns} FROM page_versions ORDER BY seq`

export class PageVersions {
  constructor(private db: DatabaseSync, private transaction: <T>(work: () => T) => T, private reviewingBackup = false) {}

  private expire(prefs: Preferences) {
    // On first opening an older snapshot, give the user a chance to recover
    // historical text before applying today's age cutoff. Keep the size cap.
    if (this.reviewingBackup) return
    this.db.prepare('DELETE FROM page_versions WHERE label IS NULL AND createdAt<=?').run(cutoff(prefs))
  }

  // Check protected data before evicting anything. Evictions and the new
  // snapshot share a transaction so a failed write never loses history.
  private reserve(prefs: Preferences, incoming = 0) {
    this.expire(prefs)
    const used = this.db.prepare(`
      SELECT sum(stored) AS total, sum(stored) FILTER (WHERE label IS NOT NULL) AS named FROM page_versions
    `).get()!
    const limit = prefs.versionStorageMB * 1024 * 1024
    if (incoming && Number(used.named) + incoming > limit) throw Error(full())
    let excess = Number(used.total) + incoming - limit
    if (excess <= 0) return
    const oldest = this.db.prepare('SELECT seq,stored FROM page_versions WHERE label IS NULL ORDER BY createdAt,seq LIMIT 1')
    const discard = this.db.prepare('DELETE FROM page_versions WHERE seq=?')
    while (excess > 0) {
      const row = oldest.get()
      if (!row) break // A smaller limit never removes named versions.
      discard.run(row.seq)
      excess -= Number(row.stored)
    }
  }

  prune(prefs: Preferences) {
    this.transaction(() => this.reserve(prefs))
  }

  list(pageId: string, prefs: Preferences) {
    this.expire(prefs)
    return this.db.prepare(`SELECT ${columns} FROM page_versions WHERE pageId=? ORDER BY seq DESC`)
      .all(pageId) as unknown as PageVersion[]
  }

  private latest(pageId: string) {
    return this.db.prepare(`SELECT ${columns} FROM page_versions WHERE pageId=? ORDER BY seq DESC LIMIT 1`)
      .get(pageId) as unknown as PageVersion | undefined
  }

  async automatic(pageId: string, previous: string, current: string, prefs: Preferences) {
    if (previous === current || emptyBody(previous)) return
    const latest = this.latest(pageId)
    if (latest) {
      const lastAuto = latest.label === null ? latest : this.db.prepare(
        'SELECT createdAt FROM page_versions WHERE pageId=? AND label IS NULL ORDER BY seq DESC LIMIT 1'
      ).get(pageId)
      if (lastAuto && Date.now() - Date.parse(String(lastAuto.createdAt)) < prefs.versionIntervalMinutes * 60_000) return
    }
    const digest = hash(previous)
    if (latest?.digest === digest && (latest.label !== null || latest.createdAt > cutoff(prefs))) return
    await this.insert(pageId, previous, digest, null, prefs)
  }

  async manual(pageId: string, body: string, label: string, prefs: Preferences) {
    if (typeof label !== 'string' || !label.trim() || label.trim().length > 80 || /[\x00-\x1f]/.test(label))
      throw Error(t('Escolha um nome de 1 a 80 caracteres para a versão.'))
    if (emptyBody(body)) throw Error(t('A nota está vazia.'))
    const latest = this.latest(pageId)
    const digest = hash(body)
    if (latest?.digest === digest) {
      if (latest.label !== null) throw Error(t('A última versão nomeada já contém este texto.'))
      // Protect an existing automatic snapshot without keeping a duplicate.
      await this.read(pageId, latest.id)
      const version = { ...latest, label: label.trim(), createdAt: new Date().toISOString() }
      this.db.prepare('UPDATE page_versions SET label=?,createdAt=? WHERE id=?').run(version.label, version.createdAt, version.id)
      return version
    }
    return this.insert(pageId, body, digest, label.trim(), prefs)
  }

  private async insert(pageId: string, body: string, digest: string, label: string | null, prefs: Preferences) {
    const data = await compress(body)
    const version: PageVersion = {
      id: randomUUID(), pageId, createdAt: new Date().toISOString(), label, bytes: Buffer.byteLength(body), digest,
    }
    this.transaction(() => {
      this.reserve(prefs, data.length)
      const row = this.db.prepare(`INSERT INTO page_versions(${columns},stored) VALUES(?,?,?,?,?,?,?)`)
        .run(version.id, pageId, version.createdAt, label, version.bytes, version.digest, data.length)
      this.db.prepare('INSERT INTO page_version_bodies(seq,data) VALUES(?,?)').run(row.lastInsertRowid, data)
    })
    return version
  }

  async read(pageId: string, id: string) {
    if (!isLibraryId(id)) throw Error(missing())
    const row = this.db.prepare(`
      SELECT bytes,digest,data,label,createdAt FROM page_versions LEFT JOIN page_version_bodies USING(seq)
      WHERE pageId=? AND id=?
    `).get(pageId, id)
    if (!row) throw Error(missing())
    try {
      if (!(row.data instanceof Uint8Array)) throw Error()
      const bytes = await decompress(row.data, { maxOutputLength: Number(row.bytes) })
      if (bytes.length !== row.bytes || hash(bytes) !== row.digest) throw Error()
      return { markdown: utf8.decode(bytes), label: row.label, createdAt: String(row.createdAt) }
    } catch {
      throw Error(t('A versão está incompleta ou danificada. A nota atual foi preservada.'))
    }
  }

  delete(pageId: string, id: string) {
    if (!isLibraryId(id) || !this.db.prepare('DELETE FROM page_versions WHERE pageId=? AND id=?').run(pageId, id).changes)
      throw Error(missing())
  }
}
