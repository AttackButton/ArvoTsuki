import { t } from '../src/i18n'
import type { DatabaseSync } from 'node:sqlite'
import { headerGlyphs, isMaterial, validatedPropertyKey, validateHeaderLayout, validateHeaderTemplate,
  type HeaderAction, type HeaderGlyph, type HeaderLayout, type HeaderState, type HeaderTemplate } from '../src/shared/headers'
import { defaultFields, headerKey, materialIdentity } from '../src/shared/header-index'
import { isLibraryId } from '../src/shared/note-link'
import { searchable } from '../src/shared/search-text'

function headerRevision(db: DatabaseSync) {
  const revision = db.prepare('SELECT revision FROM header_revision WHERE id=1').get()?.revision
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
    throw Error(t('Revisão de cabeçalhos inválida.'))
  return revision
}

function validateGlyph(value: unknown): asserts value is HeaderGlyph {
  if (typeof value !== 'string' || !(headerGlyphs as readonly string[]).includes(value))
    throw Error(t('Glifo de propriedade inválido.'))
}

export function readHeaders(db: DatabaseSync): HeaderState {
  const revision = headerRevision(db)
  const pages: HeaderState['pages'] = {}
  const createdAt: HeaderState['createdAt'] = {}
  // Derive the active page set and its dates from the library. A header in
  // the trash remains on disk but is excluded from suggestions and searches.
  for (const row of db.prepare(`
    SELECT id,createdAt,layout FROM items LEFT JOIN page_headers ON pageId=id WHERE kind='page'
  `).iterate()) {
    if (!isLibraryId(row.id)) throw Error(t('Nota com identificador inválido.'))
    if (typeof row.createdAt === 'string') createdAt[row.id] = row.createdAt
    if (row.layout === null) continue
    const layout = JSON.parse(String(row.layout))
    validateHeaderLayout(layout)
    pages[row.id] = layout
  }
  const templates: HeaderTemplate[] = []
  for (const row of db.prepare('SELECT id,name,body,fields FROM header_templates ORDER BY rowid').iterate()) {
    const template = { id: String(row.id), name: String(row.name), body: String(row.body),
      fields: JSON.parse(String(row.fields)) }
    validateHeaderTemplate(template)
    templates.push(template)
  }
  const glyphs: Record<string, HeaderGlyph> = {}
  for (const { propertyKey, glyph } of db.prepare('SELECT propertyKey,glyph FROM header_glyphs').iterate()) {
    if (typeof propertyKey !== 'string' || !propertyKey.startsWith('prop:') || propertyKey === 'prop:')
      throw Error(t('Propriedade de glifo inválida.'))
    validateGlyph(glyph)
    glyphs[propertyKey] = glyph
  }
  return { revision, pages, templates, createdAt, ...(Object.keys(glyphs).length ? { glyphs } : {}) }
}

export function writeLayout(db: DatabaseSync, pageId: string, layout: HeaderLayout) {
  validateHeaderLayout(layout)
  db.prepare(`INSERT INTO page_headers(pageId,layout) VALUES (?,?)
    ON CONFLICT(pageId) DO UPDATE SET layout=excluded.layout`)
    .run(pageId, JSON.stringify({ fields: layout.fields, hidden: layout.hidden }))
}

// Attach the material to the destination without overwriting a namesake or
// making the new field point back to the reference itself.
function linkReference(db: DatabaseSync, { pageId, name, id }: Extract<HeaderAction, { type: 'reference' }>) {
  if (!isLibraryId(pageId) || !isLibraryId(id) || id === pageId) throw Error(t('Escolha outra nota para a referência.'))
  const key = validatedPropertyKey(name)
  const state = readHeaders(db)
  const source = state.pages[pageId]
  const field = source?.fields.find(f => headerKey(f) === key)
  if (!field || !('name' in field) || !field.value || !isMaterial(field.kind) || field.kind === 'note')
    throw Error(t('A propriedade de origem não está disponível.'))
  if (!db.prepare("SELECT id FROM items WHERE id=? AND kind='page'").get(id))
    throw Error(t('A nota de referência não está disponível.'))
  const target = state.pages[id] ?? { fields: defaultFields }
  const identity = materialIdentity(field)
  const same = target.fields.some(f => 'name' in f && !f.referenceId && materialIdentity(f) === identity)
  if (!same) {
    const { referenceId: _, ...copy } = field
    let suffix = 2
    const keys = new Set(target.fields.map(headerKey))
    while (keys.has(headerKey(copy))) copy.name = field.name.slice(0, 74) + ' (' + suffix++ + ')'
    writeLayout(db, id, { ...target, fields: [...target.fields, copy] })
  }
  writeLayout(db, pageId, { ...source, fields: source.fields.map(f => f === field ? { ...field, referenceId: id } : f) })
}

// Library holds a write transaction through validation, write and readback.
export function updateHeaders(db: DatabaseSync, revision: number, action: HeaderAction): HeaderState {
  if (revision !== headerRevision(db)) throw Error(t('Os cabeçalhos ou modelos mudaram. Confira os dados e tente novamente.'))
  if (action?.type === 'page') {
    const { pageId, layout } = action
    if (!isLibraryId(pageId) || !db.prepare("SELECT 1 FROM items WHERE id=? AND kind='page'").get(pageId))
      throw Error(t('A nota não está disponível para editar o cabeçalho.'))
    if (layout === null) {
      db.prepare('DELETE FROM page_headers WHERE pageId=?').run(pageId)
    } else writeLayout(db, pageId, layout)
  } else if (action?.type === 'reference') {
    linkReference(db, action)
  } else if (action?.type === 'glyph') {
    const key = validatedPropertyKey(action.name)
    if (action.glyph !== null) validateGlyph(action.glyph)
    const result = action.glyph === null
      ? db.prepare('DELETE FROM header_glyphs WHERE propertyKey=?').run(key)
      : db.prepare(`INSERT INTO header_glyphs(propertyKey,glyph) VALUES (?,?)
          ON CONFLICT(propertyKey) DO UPDATE SET glyph=excluded.glyph WHERE glyph<>excluded.glyph`)
        .run(key, action.glyph)
    if (!result.changes) return readHeaders(db)
  } else if (action?.type === 'saveTemplate') {
    validateHeaderTemplate(action.template)
    const { id, name, body, fields } = action.template
    const key = searchable(name.trim())
    if (db.prepare('SELECT 1 FROM header_templates WHERE nameKey=? AND id<>?').get(key, id))
      throw Error(t('Já existe um modelo com este nome.'))
    db.prepare(`INSERT INTO header_templates(id,name,nameKey,body,fields) VALUES (?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,nameKey=excluded.nameKey,body=excluded.body,fields=excluded.fields`)
      .run(id, name.trim(), key, body, JSON.stringify(fields))
  } else if (action?.type === 'deleteTemplate') {
    if (!isLibraryId(action.id) || !db.prepare('DELETE FROM header_templates WHERE id=?').run(action.id).changes)
      throw Error(t('O modelo não está disponível.'))
  } else throw Error(t('Ação de cabeçalho inválida.'))
  db.prepare('UPDATE header_revision SET revision=revision+1 WHERE id=1').run()
  return readHeaders(db)
}
