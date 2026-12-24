import { t } from '../src/i18n'
import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { attachmentId } from '../src/shared/attachment-identity'
import { avKind } from '../src/shared/av-media'
import { localBookmarkKind } from '../src/shared/media-bookmarks'
import { documentFormat } from '../src/shared/document-file'
import { isLibraryId } from '../src/shared/note-link'
import type { AttachmentAction, AttachmentReference, AttachmentState, ReadingMark } from '../src/shared/attachment-state'

type Details = Pick<AttachmentState, 'position' | 'marks' | 'confirmDelete'>
type RecordRow = Omit<AttachmentState, 'suggestedName' | 'sourceName' | 'related' | keyof Details> & { src: string; data: string }

const nameKey = (name: string) => name.trim().normalize('NFC').toLocaleLowerCase('pt-BR')
const empty = (): Details => ({ position: 0, marks: [] })

// Originals keep the asset key used by existing bookmarks, even for an explicit original ID.
export function attachmentBookmarkKey(db: DatabaseSync, src: string, documentId: string) {
  const id = attachmentId(src, documentId)
  const kind = localBookmarkKind(src)
  if (!id || !kind) throw Error(t('Referência de anexo inválida.'))
  if (id === attachmentId(src)) return src
  if (!db.prepare('SELECT 1 FROM attachment_documents WHERE id=? AND src=?').get(id, src))
    throw Error(t('Esta referência não corresponde a uma leitura deste arquivo na biblioteca.'))
  return kind + ':' + id
}

function copyBookmarks(db: DatabaseSync, source: string, target: string) {
  const marks = db.prepare('SELECT seconds,title,frame FROM media_bookmarks WHERE source=? ORDER BY seconds,rowid').all(source)
  if (!marks.length) return
  const insert = db.prepare('INSERT INTO media_bookmarks(id,source,seconds,title,frame) VALUES(?,?,?,?,?)')
  for (const mark of marks) insert.run(randomUUID(), target, mark.seconds, mark.title, mark.frame)
}

// Version 0 shared all lists by asset. Version 1 already isolated audio, including
// copies the user deliberately cleared. Snapshot only the still-shared lists.
export function migrateAttachmentBookmarks(db: DatabaseSync) {
  const version = db.prepare('PRAGMA user_version').get()?.user_version
  if (version !== 0 && version !== 1) return
  const copies = db.prepare(`
    SELECT id,src FROM attachment_documents WHERE sourceId IS NOT NULL
      AND EXISTS (SELECT 1 FROM media_bookmarks WHERE source=attachment_documents.src)
  `).all()
  for (const { id, src } of copies) {
    if (typeof src !== 'string') continue
    const kind = localBookmarkKind(src)
    if (!kind || (version === 1 && kind === 'audio')) continue
    copyBookmarks(db, src, kind + ':' + id)
  }
  db.exec('PRAGMA user_version = 2')
}

function suggest(name: string, used: Set<string>) {
  const ext = name.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? ''
  const stem = name.slice(0, name.length - ext.length).replace(/ — (?:cópia|copy|copia|副本|कॉपी)( \d+)?$/i, '').slice(0, 125)
  for (let i = 1; ; i++) {
    const value = t('{0} — cópia{1}{2}', stem, (i === 1 ? '' : ' ' + i), ext)
    if (!used.has(nameKey(value))) return value
  }
}

const coordinate = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1
const validPage = (page: number) => Number.isSafeInteger(page) && page >= 1 && page <= 999999999

function validBoxes(boxes: ReadingMark['boxes']) {
  if (!Array.isArray(boxes) || boxes.length > 5000) return false
  for (const box of boxes) {
    if (!Array.isArray(box) || box.length !== 4) return false
    const [x, y, w, h] = box
    if (![x, y, w, h].every(coordinate) || w <= 0 || h <= 0 || x + w > 1.00001 || y + h > 1.00001) return false
  }
  return true
}

function validGeometry({ page, boxes, point, kind, more }: ReadingMark) {
  if (!validPage(page) || !validBoxes(boxes)) return false
  if (point !== undefined && (boxes.length || !Array.isArray(point) || point.length !== 2 ||
    !coordinate(point[0]) || !coordinate(point[1]))) return false
  // A quote can retain a removed bookmark or balloon, even without text boxes.
  if ((kind === 'highlight' && !boxes.length) || (kind === 'crop' && boxes.length !== 1) ||
      ((kind === 'comment' || kind === 'bookmark') && boxes.length)) return false
  if (more === undefined) return true
  if (!Array.isArray(more) || more.length > 500 || (more.length && (!boxes.length || kind === 'crop'))) return false
  for (const part of more) {
    if (!part || !validPage(part.page) || part.page <= page || !validBoxes(part.boxes) || !part.boxes.length) return false
    page = part.page
  }
  return true
}

function checkedMark(mark: ReadingMark): ReadingMark {
  if (!mark || !validGeometry(mark)) throw Error(t('Marcação de PDF inválida.'))
  const { id, page, label, boxes, point, kind, color, more, comment } = mark
  if (!isLibraryId(id) || typeof label !== 'string' || !label.trim() || label.length > 250000 ||
      (comment !== undefined && (typeof comment !== 'string' || comment.length > 10000)) ||
      (kind !== undefined && !['highlight', 'bookmark', 'comment', 'crop', 'quote'].includes(kind)) ||
      (color !== undefined && (typeof color !== 'string' || !/^#[a-f\d]{6}$/i.test(color))))
    throw Error(t('Marcação de PDF inválida.'))
  return { id: id.toLowerCase(), page, label: label.trim(), boxes,
    ...(point && { point }), ...(kind && { kind }), ...(color && { color }),
    ...(more && { more: more.map(part => ({ page: part.page, boxes: part.boxes })) }),
    ...(comment !== undefined && { comment }) }
}

// Compare just the affected records. Concurrent changes to another mark or
// to the reading position must survive both this edit and a later undo.
function editMarks(marks: ReadingMark[], { before, after }: Extract<AttachmentAction, { type: 'editMarks' }>) {
  if (!Array.isArray(before) || !Array.isArray(after)) throw Error(t('Marcação de PDF inválida.'))
  const previous = new Map(marks.map(m => [m.id, m]))
  const originals = Array.from(before, checkedMark)
  const removed = new Set(originals.map(m => m.id))
  const replacements = Array.from(after, checkedMark)
  if (removed.size !== before.length || new Set(replacements.map(m => m.id)).size !== after.length ||
    originals.some(m => !previous.has(m.id) || JSON.stringify(m) !== JSON.stringify(checkedMark(previous.get(m.id)!))) ||
    replacements.some(m => previous.has(m.id) && !removed.has(m.id)))
    throw Error(t('A marcação mudou em outra aba. Confira a versão atual.'))
  return [...marks.filter(m => !removed.has(m.id)), ...replacements]
}

// Called on Library's serial queue. Each edit is a delta on the latest saved
// state, so a page turn cannot overwrite a highlight made in another tab.
export async function updateAttachment(db: DatabaseSync, root: string, ref: AttachmentReference,
  action?: AttachmentAction): Promise<AttachmentState> {
  const id = ref && attachmentId(ref.src, ref.documentId)
  if (!id || typeof ref.name !== 'string') throw Error(t('Referência de anexo inválida.'))
  const { src } = ref
  const original = attachmentId(src)
  const file = await lstat(join(root, 'assets', basename(src))).catch(() => null)
  if (!file?.isFile()) throw Error(t('O arquivo deste anexo não está disponível na biblioteca.'))
  const get = (key: string) => db.prepare('SELECT * FROM attachment_documents WHERE id=?').get(key) as RecordRow | undefined
  const stored = get(id)
  if (stored ? stored.src !== src : id !== original)
    throw Error(t('Esta referência não corresponde a uma leitura deste arquivo na biblioteca.'))
  const created = new Date(file.birthtimeMs > 0 ? file.birthtimeMs : file.mtimeMs).toISOString()
  let row: RecordRow = stored ?? {
    id, name: ref.name.trim().slice(0, 255) || basename(src), src,
    createdAt: created, updatedAt: created, sourceId: null, data: JSON.stringify(empty()),
  }
  const documents = db.prepare('SELECT id,name FROM attachment_documents WHERE src=? ORDER BY createdAt,id').all(src)
    .map(r => ({ id: String(r.id), name: String(r.name) }))
  const names = new Set(documents.map(r => nameKey(r.name)))
  names.add(nameKey(row.name))
  names.add(nameKey(ref.name))
  let data: Details = JSON.parse(row.data)
  const insert = (r: RecordRow) => db.prepare(
    'INSERT INTO attachment_documents(id,src,name,createdAt,updatedAt,sourceId,data) VALUES(?,?,?,?,?,?,?)'
  ).run(r.id, r.src, r.name, r.createdAt, r.updatedAt, r.sourceId, r.data)

  if (action !== undefined) {
    const now = new Date().toISOString()
    if (action.type === 'copy') {
      const name = typeof action.name === 'string' && action.name.trim().normalize('NFC')
      if (!name || name.length > 160 || /[\u0000-\u001f\u007f]/.test(name) || typeof action.clean !== 'boolean')
        throw Error(t('Informe um nome válido de até 160 caracteres.'))
      if (names.has(nameKey(name))) throw Error(t('Escolha outro nome para distinguir esta cópia das demais.'))
      data = action.clean ? empty() : { position: data.position, marks: data.marks.map(mark => ({ ...mark, id: randomUUID() })) }
      const copy = { id: randomUUID(), src, name, createdAt: now, updatedAt: now, sourceId: id, data: JSON.stringify(data) }
      db.exec('BEGIN IMMEDIATE')
      try {
        if (!stored) insert(row)
        insert(copy)
        const kind = localBookmarkKind(src)
        if (!action.clean && kind)
          copyBookmarks(db, id === original ? src : kind + ':' + id, kind + ':' + copy.id)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      row = copy
      names.add(nameKey(name))
    } else {
      const pdf = documentFormat(src) === 'pdf'
      if (action.type === 'position') {
        const value = action.position
        if (!Number.isFinite(value) || value < 0 || (pdf ? !Number.isSafeInteger(value) || !value : !avKind(src)))
          throw Error(t('Posição inválida para este anexo.'))
        data.position = value
      } else if (pdf && action.type === 'mark') {
        data.marks.push(checkedMark({ id: randomUUID(), page: action.page, boxes: action.boxes, label: action.label }))
      } else if (pdf && action.type === 'editMarks') {
        data.marks = editMarks(data.marks, action)
      } else if (pdf && action.type === 'confirmDelete' && (typeof action.value === 'boolean' || action.value === null)) {
        data.confirmDelete = action.value ?? undefined
      } else if (pdf && (action.type === 'comment' || action.type === 'removeMark')) {
        const mark = data.marks.find(m => m.id === action.id)
        if (!mark || (mark.comment ?? '') !== action.expectedComment)
          throw Error(t('A marcação mudou em outra aba. Confira a versão atual.'))
        if (action.type === 'removeMark') data.marks = data.marks.filter(m => m.id !== action.id)
        else {
          if (typeof action.comment !== 'string' || action.comment.length > 10000)
            throw Error(t('Não foi possível salvar o comentário.'))
          mark.comment = action.comment.trim()
        }
      } else throw Error(t('Não foi possível atualizar esta marcação.'))
      const json = JSON.stringify(data)
      if (json !== row.data) {
        // Reading by itself never changes the document's modification date.
        if (action.type !== 'position') row.updatedAt = now
        row.data = json
        if (stored) db.prepare('UPDATE attachment_documents SET updatedAt=?, data=? WHERE id=?').run(row.updatedAt, json, id)
        else insert(row)
      }
    }
  }
  return {
    id: row.id, name: row.name, createdAt: row.createdAt, updatedAt: row.updatedAt,
    sourceId: row.sourceId, sourceName: row.sourceId ? get(row.sourceId)?.name : undefined,
    ...(!action && { related: documents.filter(doc => doc.id !== id) }),
    suggestedName: suggest(row.name, names), ...data,
  }
}
