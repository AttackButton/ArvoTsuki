import { t } from '../src/i18n'
import type { DatabaseSync } from 'node:sqlite'
import { isLibraryId } from '../src/shared/note-link'
import { builtinNoteTemplates, validateNoteTemplate, type NoteTemplate, type NoteTemplateAction,
  type NoteTemplateState } from '../src/shared/note-templates'
import { searchable } from '../src/shared/search-text'
import { indexInlineTags } from './tag-store'
import { inlineTagIds } from './inline-tags'
import { writeLayout } from './header-store'

function currentRevision(db: DatabaseSync) {
  const revision = db.prepare('SELECT revision FROM note_template_revision WHERE id=1').get()?.revision
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
    throw Error(t('Revisão de templates inválida.'))
  return revision
}

function checkRevision(db: DatabaseSync, revision: number) {
  if (currentRevision(db) !== revision)
    throw Error(t('Os templates mudaram. Abra a lista novamente para conferir as alterações.'))
}

function readTemplate(row: Record<string, unknown>): NoteTemplate {
  const template = {
    id: String(row.id), name: String(row.name), markdown: String(row.markdown),
    tagIds: JSON.parse(String(row.tagIds)),
    ...(row.header !== null ? { header: JSON.parse(String(row.header)) } : {}),
  }
  validateNoteTemplate(template)
  return template
}

function requireNotebook(db: DatabaseSync, id: string) {
  if (!isLibraryId(id) || !db.prepare("SELECT 1 FROM items WHERE kind='notebook' AND id=?").get(id))
    throw Error(t('Escolha um caderno disponível para o template padrão.'))
}

// Built-ins travel with the application. The database only stores their IDs
// as defaults, and keeps user templates independent of the source note.
export function readNoteTemplates(db: DatabaseSync, forNotebook?: string | null): NoteTemplateState {
  const revision = currentRevision(db)
  if (forNotebook !== undefined) {
    // A regular New Note should not read or send the full Markdown catalog.
    if (forNotebook !== null) requireNotebook(db, forNotebook)
    const row = db.prepare(`SELECT d.notebookId,d.templateId,t.* FROM note_template_defaults d
      LEFT JOIN note_templates t ON t.id=d.templateId
      WHERE d.notebookId IN (?, '*') ORDER BY d.notebookId='*' LIMIT 1`).get(forNotebook)
    if (!row) return { revision, templates: [], defaults: {} }
    return {
      revision, templates: row.id === null ? [] : [readTemplate(row)],
      defaults: { [String(row.notebookId)]: String(row.templateId) },
    }
  }
  const templates = db.prepare('SELECT * FROM note_templates ORDER BY rowid').all().map(readTemplate)
  const defaults: NoteTemplateState['defaults'] = {}
  for (const { notebookId, templateId } of db.prepare('SELECT * FROM note_template_defaults').iterate()) {
    if ((notebookId !== '*' && !isLibraryId(notebookId)) || typeof templateId !== 'string')
      throw Error(t('Padrão de template inválido.'))
    defaults[notebookId] = templateId
  }
  return { revision, templates, defaults }
}

export function templateForUse(db: DatabaseSync, id: string, revision: number): NoteTemplate {
  checkRevision(db, revision)
  const builtin = builtinNoteTemplates.find(template => template.id === id)
  if (builtin) return builtin
  const row = isLibraryId(id) && db.prepare('SELECT * FROM note_templates WHERE id=?').get(id)
  if (!row) throw Error(t('O template não está disponível.'))
  return readTemplate(row)
}

function advanceRevision(db: DatabaseSync) {
  db.prepare('UPDATE note_template_revision SET revision=revision+1 WHERE id=1').run()
}

function setDefault(db: DatabaseSync, scope: string, id: string | null) {
  if (id === null || (scope === '*' && id === '')) {
    db.prepare('DELETE FROM note_template_defaults WHERE notebookId=?').run(scope)
    return
  }
  // An empty value in a notebook means to start blank even with a global default.
  if (id !== '' && !builtinNoteTemplates.some(template => template.id === id) &&
      !(isLibraryId(id) && db.prepare('SELECT 1 FROM note_templates WHERE id=?').get(id)))
    throw Error(t('O template não está disponível.'))
  db.prepare('INSERT OR REPLACE INTO note_template_defaults(notebookId,templateId) VALUES(?,?)').run(scope, id)
}

// Keep defaults for the entire subtree while it can still be restored.
export function pruneTemplateDefaults(db: DatabaseSync) {
  const { changes } = db.prepare(`DELETE FROM note_template_defaults WHERE notebookId<>'*'
    AND NOT EXISTS (SELECT 1 FROM items WHERE id=notebookId)
    AND NOT EXISTS (SELECT 1 FROM trash_items WHERE id=notebookId)`).run()
  if (changes) advanceRevision(db)
}

// Library owns the transaction, including the revision check and readback.
export function updateNoteTemplates(db: DatabaseSync, revision: number, action: NoteTemplateAction) {
  checkRevision(db, revision)
  if (action?.type === 'save') {
    validateNoteTemplate(action.template)
    const { id, name, markdown, header, tagIds } = action.template
    const key = searchable(name).replace(/\s+/g, ' ')
    if (db.prepare('SELECT 1 FROM note_templates WHERE nameKey=? AND id<>?').get(key, id))
      throw Error(t('Já existe um template com este nome.'))
    db.prepare(`INSERT INTO note_templates(id,name,nameKey,markdown,header,tagIds) VALUES(?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,nameKey=excluded.nameKey,markdown=excluded.markdown,
        header=excluded.header,tagIds=excluded.tagIds`)
      .run(id, name, key, markdown, header ? JSON.stringify(header) : null, JSON.stringify(tagIds))
  } else if (action?.type === 'delete') {
    if (!isLibraryId(action.id) || !db.prepare('DELETE FROM note_templates WHERE id=?').run(action.id).changes)
      throw Error(t('O template não está disponível para exclusão.'))
    db.prepare('DELETE FROM note_template_defaults WHERE templateId=?').run(action.id)
  } else if (action?.type === 'defaults') {
    const { notebookId, globalId, localId } = action
    setDefault(db, '*', globalId)
    if (notebookId === null) {
      if (localId !== null) throw Error(t('Escolha um caderno para o padrão local.'))
    } else {
      requireNotebook(db, notebookId)
      setDefault(db, notebookId, localId)
    }
  } else throw Error(t('Ação de template inválida.'))
  advanceRevision(db)
  return readNoteTemplates(db)
}

// Install the metadata alongside the new page, before committing its tree
// position and any pending link reservation. Never revive deleted tags.
export function applyTemplateMetadata(db: DatabaseSync, pageId: string, template: NoteTemplate, markdown: string) {
  if (template.header) {
    writeLayout(db, pageId, template.header)
    db.prepare('UPDATE header_revision SET revision=revision+1 WHERE id=1').run()
  }
  const inline = indexInlineTags(db, pageId, inlineTagIds(markdown))
  let assigned = false
  if (template.tagIds.length) {
    const assign = db.prepare(`INSERT OR IGNORE INTO page_tags(pageId,tagId)
      SELECT ?,id FROM tags WHERE id=? UNION ALL SELECT ?,tagId FROM tag_aliases WHERE alias=?`)
    for (const id of template.tagIds) {
      if (assign.run(pageId, id, pageId, id).changes) assigned = true
    }
  }
  if (assigned && !inline) db.prepare('UPDATE tag_revision SET revision=revision+1 WHERE id=1').run()
  return assigned || inline
}
