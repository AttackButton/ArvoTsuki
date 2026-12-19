import type { DatabaseSync } from 'node:sqlite'
import { t } from '../src/i18n'
import { validOcrRegions } from '../src/shared/ocr'
import type { OcrReviewAction, OcrReviewState, OcrRevision } from '../src/shared/ocr-review'
import { validOcrResult } from './image-ocr'

export function openOcrReviews(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ocr_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL, at INTEGER NOT NULL, snapshot TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ocr_reviews_file ON ocr_reviews(hash, id);
    CREATE TABLE IF NOT EXISTS ocr_dictionary (term TEXT PRIMARY KEY, replacement TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ocr_templates (name TEXT PRIMARY KEY, regions TEXT NOT NULL);
  `)
}

function invalid(): never { throw Error(t('Operação inválida.')) }
const term = (v: unknown) => typeof v === 'string' && v.length <= 100 && v.trim() === v && !!v && !/[\r\n\0]/.test(v)
const index = (n: number, limit: number) => Number.isInteger(n) && n >= 0 && n < limit

function validate(v: OcrRevision) {
  if (!v || !validOcrResult(v.source) || !validOcrRegions(v.regions, 'review') ||
    !Array.isArray(v.restored) || v.restored.length > 64 || new Set(v.restored).size !== v.restored.length ||
    !Array.from(v.restored).every(i => index(i, v.source.noise?.length ?? 0)) ||
    (v.preserveLines !== undefined && typeof v.preserveLines !== 'boolean') ||
    (v.columns !== undefined && typeof v.columns !== 'string') ||
    (v.rows !== undefined && typeof v.rows !== 'string') ||
    (v.cells !== undefined && (!Array.isArray(v.cells) || v.cells.length > 1600 ||
      !Array.from(v.cells).every(c => c && index(c.row, 200) && index(c.index, 8) && typeof c.text === 'string' &&
        (c.keepBlank === undefined || typeof c.keepBlank === 'boolean'))))) invalid()
  return v
}

// The caller holds the library transaction. Opening or removing a version
// never rewrites the original recognition data, a note or an attachment.
export function reviewAction(db: DatabaseSync, hash: string, action?: OcrReviewAction): OcrReviewState {
  let selected: number | undefined
  if (action !== undefined) {
    if (!action || action.hash !== hash) throw Error(t('Anexo de imagem inválido.'))
    switch (action.type) {
      case 'save': {
        const raw = JSON.stringify(validate(action.revision))
        if (Buffer.byteLength(raw) > 4 * 1024 * 1024) throw Error(t('A revisão excede o limite de 4 MB.'))
        db.prepare('INSERT INTO ocr_reviews(hash, at, snapshot) VALUES(?, ?, ?)').run(hash, Date.now(), raw)
        db.prepare('DELETE FROM ocr_reviews WHERE id IN (SELECT id FROM ocr_reviews WHERE hash=? ORDER BY id DESC LIMIT -1 OFFSET 5)').run(hash)
        break
      }
      case 'open':
      case 'delete':
        if (!Number.isSafeInteger(action.id)) invalid()
        if (action.type === 'open') selected = action.id
        else if (!db.prepare('DELETE FROM ocr_reviews WHERE hash=? AND id=?').run(hash, action.id).changes) invalid()
        break
      case 'correction':
        if (!term(action.from)) invalid()
        if (action.to === null) db.prepare('DELETE FROM ocr_dictionary WHERE term=?').run(action.from)
        else {
          if (!term(action.to) || action.from === action.to) invalid()
          db.prepare('INSERT OR REPLACE INTO ocr_dictionary VALUES(?, ?)').run(action.from, action.to)
          if (Number(db.prepare('SELECT count(*) AS n FROM ocr_dictionary').get()!.n) > 500) invalid()
        }
        break
      case 'template':
        if (!term(action.name)) invalid()
        if (action.regions === null) db.prepare('DELETE FROM ocr_templates WHERE name=?').run(action.name)
        else {
          if (!validOcrRegions(action.regions, 'template') || !action.regions.length) invalid()
          const raw = JSON.stringify(action.regions)
          if (Buffer.byteLength(raw) > 4096) invalid()
          db.prepare('INSERT OR REPLACE INTO ocr_templates VALUES(?, ?)').run(action.name, raw)
          if (Number(db.prepare('SELECT count(*) AS n FROM ocr_templates').get()!.n) > 50) invalid()
        }
        break
      default: invalid()
    }
  }
  const versions = db.prepare('SELECT id, at FROM ocr_reviews WHERE hash=? ORDER BY id DESC').all(hash)
    .map(v => ({ id: Number(v.id), at: Number(v.at) }))
  const corrections = db.prepare('SELECT term, replacement FROM ocr_dictionary ORDER BY term').all()
    .map(v => ({ from: String(v.term), to: String(v.replacement) }))
  const templates = db.prepare('SELECT name, regions FROM ocr_templates ORDER BY name').all().flatMap(v => {
    const regions = JSON.parse(String(v.regions))
    return validOcrRegions(regions, 'template') ? [{ name: String(v.name), regions }] : []
  })
  const state: OcrReviewState = { hash, versions, corrections, templates }
  if (!action || action.type === 'open') {
    const id = selected ?? versions[0]?.id
    if (id !== undefined) {
      const row = db.prepare('SELECT snapshot FROM ocr_reviews WHERE hash=? AND id=?').get(hash, id)
      if (!row) invalid()
      state.current = validate(JSON.parse(String(row.snapshot)))
    }
  }
  return state
}
