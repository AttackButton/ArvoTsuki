import { t } from '../src/i18n'
import type { DatabaseSync } from 'node:sqlite'
import { applyTagAction, validateTagState, withTagPages, type Tag, type TagAction, type TagState } from '../src/shared/tags'

export function readTags(db: DatabaseSync): TagState {
  const revision = db.prepare('SELECT revision FROM tag_revision WHERE id=1').get()?.revision
  const rows = db.prepare('SELECT id,name,color,parentId FROM tags ORDER BY rowid').all() as unknown as Pick<Tag, 'id' | 'name' | 'color' | 'parentId'>[]
  const tags: Tag[] = rows.map(row => ({ ...row, pageIds: [] }))
  const byId = new Map(tags.map(tag => [tag.id, tag]))
  function requireTag(id: unknown) {
    const tag = byId.get(String(id))
    if (!tag) throw Error(t('Vínculo de tag inválido na biblioteca.'))
    return tag
  }
  // Keep references to pages in the trash. Restoring a notebook restores its
  // tags, and only the permanent purge trigger removes the associations.
  for (const { tagId, pageId } of db.prepare('SELECT tagId,pageId FROM page_tags ORDER BY rowid').iterate())
    requireTag(tagId).pageIds.push(String(pageId))
  for (const { tagId, pageId } of db.prepare('SELECT tagId,pageId FROM inline_page_tags ORDER BY rowid').iterate()) {
    const tag = requireTag(tagId)
    tag.inlinePageIds ??= []
    tag.inlinePageIds.push(String(pageId))
  }
  for (const { tagId, alias } of db.prepare('SELECT tagId,alias FROM tag_aliases ORDER BY rowid').iterate()) {
    const tag = requireTag(tagId)
    tag.aliases ??= []
    tag.aliases.push(String(alias))
  }
  const state = { revision, tags: tags.map(tag => tag.inlinePageIds ? withTagPages(tag, tag.pageIds, tag.inlinePageIds) : tag) }
  validateTagState(state)
  return state
}

/** The caller owns the transaction. Resolve old IDs before comparing sets so
 * rewriting a merged reference with its current ID does not change revision. */
export function indexInlineTags(db: DatabaseSync, pageId: string, ids: ReadonlySet<string>) {
  const previous = new Set(db.prepare('SELECT tagId FROM inline_page_tags WHERE pageId=?').all(pageId)
    .map(row => String(row.tagId)))
  const added = new Set<string>()
  if (ids.size) {
    const resolve = db.prepare('SELECT id FROM tags WHERE id=? UNION ALL SELECT tagId FROM tag_aliases WHERE alias=?')
    for (const id of ids) {
      const current = resolve.get(id, id)?.id
      if (typeof current === 'string') added.add(current)
    }
  }
  for (const id of added) if (previous.delete(id)) added.delete(id)
  if (!previous.size && !added.size) return false
  const remove = db.prepare('DELETE FROM inline_page_tags WHERE pageId=? AND tagId=?')
  const insert = db.prepare('INSERT INTO inline_page_tags(pageId,tagId) VALUES(?,?)')
  for (const id of previous) remove.run(pageId, id)
  for (const id of added) insert.run(pageId, id)
  db.prepare('UPDATE tag_revision SET revision=revision+1 WHERE id=1').run()
  return true
}

// Library holds a write transaction across validation and all changes, including
// moves of child tags and transfers of page references during a merge.
export function updateTags(db: DatabaseSync, revision: number, action: TagAction): TagState {
  const state = readTags(db)
  if (revision !== state.revision) throw Error(t('As tags mudaram. Confira a lista atualizada e tente novamente.'))
  // Only create and assign can introduce a page ID. Look it up by primary key
  // instead of scanning every notebook when updating one tag.
  const pages = new Set<string>()
  if (action?.type === 'create' || action?.type === 'assign') {
    const id = action.pageId
    if (typeof id === 'string' && db.prepare("SELECT id FROM items WHERE id=? AND kind='page'").get(id)) pages.add(id)
  }
  const next = applyTagAction(state, action, pages)
  if (next.revision === state.revision) return state

  const save = db.prepare(`
    INSERT INTO tags(id,name,color,parentId) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, color=excluded.color, parentId=excluded.parentId
  `)
  const assign = db.prepare('INSERT INTO page_tags(pageId,tagId) VALUES(?,?)')
  const unassign = db.prepare('DELETE FROM page_tags WHERE pageId=? AND tagId=?')
  const transfer = db.prepare('INSERT OR IGNORE INTO inline_page_tags(pageId,tagId) VALUES(?,?)')
  const alias = db.prepare('INSERT OR REPLACE INTO tag_aliases(alias,tagId) VALUES(?,?)')
  const remove = db.prepare('DELETE FROM tags WHERE id=?')
  const previous = new Map(state.tags.map(tag => [tag.id, tag]))
  for (const tag of next.tags) {
    const old = previous.get(tag.id)
    previous.delete(tag.id)
    if (!old || old.name !== tag.name || old.color !== tag.color || old.parentId !== tag.parentId)
      save.run(tag.id, tag.name, tag.color, tag.parentId)
    // A merge transfers both kinds of assignment and flattens aliases before
    // the source rows are deleted. Remaining references cascade on deletion.
    if (tag.aliases && old?.aliases !== tag.aliases)
      for (const id of tag.aliases) alias.run(id, tag.id)
    if (tag.inlinePageIds && old?.inlinePageIds !== tag.inlinePageIds)
      for (const id of tag.inlinePageIds) transfer.run(id, tag.id)
    const manual = tag.manualPageIds ?? tag.pageIds
    const before = old?.manualPageIds ?? old?.pageIds
    if (before === manual) continue
    const removed = new Set(before)
    for (const id of manual) {
      if (!removed.delete(id)) assign.run(id, tag.id)
    }
    for (const id of removed) unassign.run(id, tag.id)
  }
  for (const id of previous.keys()) remove.run(id)
  db.prepare('UPDATE tag_revision SET revision=? WHERE id=1').run(next.revision)
  return next
}
