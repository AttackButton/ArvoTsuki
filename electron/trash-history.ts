import { createHash, randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import type { DatabaseSync } from 'node:sqlite'
import { t } from '../src/i18n'
import type { TrashBatch, TrashEntry, TrashHistory, TreeItem } from '../src/shared/api'
import { childrenByParent, hasOriginalTrashLocation, validateMoveMany } from '../src/shared/tree'

type ArchivedItem = TreeItem & Pick<TrashEntry, 'deletedAt'>
export type ArchivedGroup = { root: ArchivedItem; rows: ArchivedItem[] }
type Deletion = { batch: TrashBatch; deletedAt: string; signature: string }
export type Restoration = { batch: TrashBatch; stamps: Map<string, string>; signature: string }

// Store identities and a fingerprint, never a second copy of a note. The
// renderer gets only the batch handles and the IDs needed for selection.
function signature(rows: TreeItem[]) {
  const hash = createHash('sha256')
  for (const { id, parentId, kind, name, position } of rows.toSorted((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    hash.update(JSON.stringify([id, parentId, kind, name, position]))
  return hash.digest('hex')
}

export function pageStamps(db: DatabaseSync, path: (id: string) => string) {
  // Headers and manual tags can change without touching the Markdown.
  const header = db.prepare('SELECT layout FROM page_headers WHERE pageId=?')
  const tags = db.prepare('SELECT tagId FROM page_tags WHERE pageId=? ORDER BY tagId')
  return async (id: string) => {
    const file = await lstat(path(id), { bigint: true })
    if (!file.isFile()) return ''
    // Backups temporarily hard-link a file and change its ctime.
    return createHash('sha256')
      .update([file.dev, file.ino, file.size, file.mtimeNs].join(':'))
      .update(JSON.stringify([header.get(id), tags.all(id)]))
      .digest('hex')
  }
}

export class TrashSession {
  private deletions: Deletion[] = []
  private restorations: Restoration[] = []

  history(useTrash: boolean, itemCount: number): TrashHistory {
    return structuredClone({
      itemCount,
      undo: this.deletions.at(-1)?.batch,
      redo: useTrash ? this.restorations.at(-1)?.batch : undefined,
      undoTokens: this.deletions.map(record => record.batch.token),
    })
  }

  deleted(ids: string[], rows: TreeItem[], deletedAt: string, redo: boolean) {
    if (redo) this.restorations.pop()
    else this.clearRedo()
    const pages = rows.filter(row => row.kind === 'page').length
    const batch = { token: randomUUID(), ids, pages, notebooks: rows.length - pages }
    this.deletions.push({ batch, deletedAt, signature: signature(rows) })
    return batch
  }

  clearRedo() { this.restorations = [] }

  // Manual restoration or purging of even one root invalidates its entire
  // notice. A stale Ctrl+Z must never silently restore a different subset.
  forget(id: string) {
    this.deletions = this.deletions.filter(record => !record.batch.ids.includes(id))
  }

  undo(token: string, read: (id: string) => ArchivedGroup) {
    const record = this.deletions.find(item => item.batch.token === token)
    if (record) {
      const entries = record.batch.ids.map(read)
      const rows = entries.flatMap(entry => entry.rows)
      if (rows.every(row => row.deletedAt === record.deletedAt) && signature(rows) === record.signature)
        return { batch: record.batch, entries }
      this.forget(record.batch.ids[0])
    }
    throw Error(t('Esta exclusão já não pode ser desfeita. Confira a Lixeira.'))
  }

  restored(batch: TrashBatch, rows: TreeItem[], stamps: Map<string, string>) {
    this.deletions = this.deletions.filter(record => record.batch !== batch)
    this.restorations.push({ batch, signature: signature(rows), stamps })
  }

  private changed(): never {
    this.clearRedo()
    throw Error(t('Não foi possível refazer a exclusão. Os itens restaurados mudaram.'))
  }

  async redo(token: string, stamp: ReturnType<typeof pageStamps>) {
    const record = this.restorations.at(-1)
    if (!record || record.batch.token !== token)
      throw Error(t('Não foi possível refazer a exclusão. Os itens restaurados mudaram.'))
    for (const [id, expected] of record.stamps)
      if (!expected || await stamp(id).catch(() => '') !== expected) this.changed()
    return record
  }

  // Called inside the same transaction as DELETE. New descendants, moves,
  // renames and reordered items must not hitch a ride on an old confirmation.
  checkRedo(record: Restoration, rows: TreeItem[]) {
    if (record.signature !== signature(rows)) this.changed()
  }
}

// An unspecified destination means undo in the original locations. Explicit
// choices in the Trash dialog are strict and retain their existing errors.
export function planRestore(items: TreeItem[], entries: ArchivedGroup[], destination?: string | null) {
  let recovered: TreeItem | undefined
  let usedRecovery = false
  const notebooks = new Set(items.filter(item => item.kind === 'notebook').map(item => item.id))
  const original = new Set<string>()
  const roots = entries.map(entry => entry.root)
  const groups = new Map<string | null, ArchivedGroup[]>()
  for (const entry of entries) {
    const target = destination === undefined ? entry.root.parentId : destination
    const group = groups.get(target) ?? []
    group.push(entry)
    groups.set(target, group)
  }
  function recoveryFolder() {
    usedRecovery = true
    const found = items.find(item => item.parentId === null && item.kind === 'notebook' && item.name === t('Recuperados'))
    if (found) return found.id
    recovered = {
      id: randomUUID(), parentId: null, kind: 'notebook', name: t('Recuperados'),
      position: items.filter(item => item.parentId === null).length,
    }
    items.push(recovered)
    return recovered.id
  }
  function place(target: string | null, group: ArchivedGroup[]) {
    const rows = group.flatMap(entry => entry.rows)
    const ids = group.map(entry => entry.root.id)
    function validate(parentId: string | null) {
      for (const { root } of group) root.parentId = parentId
      return validateMoveMany([...items, ...rows], ids, parentId)
    }
    const parent = target === 'recovered' ? recoveryFolder() : target
    for (const { root } of group)
      if (parent === root.parentId && hasOriginalTrashLocation(root)) original.add(root.id)
    const missing = parent !== null && target !== 'recovered' && !notebooks.has(parent)
    const invalid = missing ? t('O caderno de destino não existe mais.') : validate(parent)
    if (!invalid) return
    if (destination !== undefined) throw Error(invalid)
    // A parent moved deeper after deletion can still accept a page even if
    // one of the deleted subfolders now exceeds the depth limit.
    if (!missing && group.length > 1) {
      for (const entry of group) place(target, [entry])
      return
    }
    for (const id of ids) original.delete(id)
    const problem = validate(recoveryFolder())
    if (problem) throw Error(problem)
  }
  for (const [target, group] of groups) place(target, group)
  // Positions were recorded before the entire deletion. Reinsert each set of
  // siblings from left to right so a later insertion cannot shift an earlier one.
  const siblings = childrenByParent(items)
  const changed = new Map<string | null, TreeItem[]>()
  for (const [parent, group] of childrenByParent(roots)) {
    const ordered = siblings.get(parent) ?? []
    for (const root of group.filter(item => original.has(item.id)).sort((a, b) => a.position - b.position))
      ordered.splice(root.position, 0, root)
    for (const root of group) if (!original.has(root.id)) ordered.push(root)
    ordered.forEach((item, index) => { item.position = index })
    changed.set(parent, ordered)
  }
  return { recovered, usedRecovery, changed, roots }
}
