import { t } from '../src/i18n'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { TreeItem } from '../src/shared/api'
import type { ImportedEntry } from '../src/shared/note-transfer'
import { normalizeName, validateMove } from '../src/shared/tree'
import { isLibraryId } from '../src/shared/note-link'
import { defaultFields } from '../src/shared/header-index'
import { validatedPropertyKey, type HeaderField } from '../src/shared/headers'
import { TAG_COLORS, tagKey, tagParts, tagPath } from '../src/shared/tags'
import { writeLayout } from './header-store'
import { readTags } from './tag-store'

export function importNotebookName(name: string, items: TreeItem[]) {
  const names = new Set(items.filter(i => i.parentId === null).map(i => i.name.normalize().toLowerCase()))
  const base = normalizeName(name)
  let candidate = base
  for (let number = 2; names.has(candidate.normalize().toLowerCase()); number++) {
    const suffix = ' (' + number + ')'
    candidate = base.slice(0, 200 - suffix.length).replace(/[\ud800-\udbff]$/, '').trimEnd() + suffix
  }
  return candidate
}

// Only a completely new, connected subtree can cross the import boundary.
// Children always follow their parent. Derive sibling positions in input order.
export function importHierarchy(entries: ImportedEntry[], items: TreeItem[], name: string) {
  const notebook = entries[0]?.item
  const first = entries.find(entry => entry.item.kind === 'page')
  if (notebook?.kind !== 'notebook' || notebook.parentId !== null || !first)
    throw Error(t('Não há notas para importar.'))
  if (importNotebookName(name, items) !== name) throw Error(t('O destino mudou. Confira a prévia novamente.'))
  const seen = new Set(items.map(i => i.id))
  const counts = new Map<string, number>()
  for (const { item, markdown } of entries) {
    const { id, kind, parentId } = item
    if (!isLibraryId(id) || seen.has(id) || (kind !== 'notebook' && kind !== 'page') ||
      (kind === 'page' && typeof markdown !== 'string')) throw Error(t('Item de importação inválido.'))
    seen.add(id)
    if (item === notebook) {
      item.position = items.filter(i => i.parentId === null).length
      item.name = name
    } else {
      if (parentId === null || !counts.has(parentId)) throw Error(t('Hierarquia inválida na importação.'))
      item.position = counts.get(parentId)!
      counts.set(parentId, item.position + 1)
      item.name = normalizeName(item.name)
    }
    if (kind === 'notebook') counts.set(id, 0)
  }
  const invalid = validateMove(entries.map(e => e.item), notebook.id, null)
  if (invalid) throw Error(invalid)
  return { notebook, firstPageId: first.item.id }
}

// Inside the same transaction as the new notes. Reuse tags by their full
// normalized path; allocating the path index once avoids a query per tag.
export function importMetadata(db: DatabaseSync, entries: ImportedEntry[]) {
  let changedHeaders = false
  for (const { item, properties } of entries) {
    if (!properties || item.kind !== 'page') continue
    const fields: HeaderField[] = [...defaultFields]
    const keys = new Set<string>()
    for (const [name, value] of Object.entries(properties)) {
      if (fields.length >= 64) break
      let key: string
      try { key = validatedPropertyKey(name) } catch { continue }
      if (keys.has(key) || typeof value !== 'string' || value.length > 1000 || /[\x00-\x1f\x7f\u2028\u2029]/.test(value)) continue
      keys.add(key)
      fields.push({ kind: 'text', name, value })
    }
    if (fields.length === defaultFields.length) continue
    writeLayout(db, item.id, { fields })
    changedHeaders = true
  }
  if (changedHeaders) db.prepare('UPDATE header_revision SET revision=revision+1 WHERE id=1').run()
  if (!entries.some(entry => entry.tags?.length)) return false
  const catalog = readTags(db).tags
  const index = new Map(catalog.map(t => [tagKey(tagPath(catalog, t.id)), t.id]))
  const create = db.prepare('INSERT INTO tags(id,name,color,parentId) VALUES(?,?,?,?)')
  const assign = db.prepare('INSERT OR IGNORE INTO page_tags(pageId,tagId) VALUES(?,?)')
  let changed = false
  for (const { item, tags } of entries) {
    if (item.kind !== 'page' || !tags) continue
    for (const path of tags) {
      let parts: string[]
      try { parts = tagParts(path) } catch { continue }
      let parent: string | null = null
      let key = ''
      for (const part of parts) {
        key += (key ? '/' : '') + tagKey(part)
        let id = index.get(key)
        if (!id) {
          id = randomUUID()
          create.run(id, part, TAG_COLORS[index.size % TAG_COLORS.length], parent)
          index.set(key, id)
        }
        parent = id
      }
      if (parent && assign.run(item.id, parent).changes) changed = true
    }
  }
  if (changed) db.prepare('UPDATE tag_revision SET revision=revision+1 WHERE id=1').run()
  return changed
}
