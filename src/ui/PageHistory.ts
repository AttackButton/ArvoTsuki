// Open tabs are persisted by page ID. A temporary identity lets a visit follow
// the same tab through replacements and reordering, even across other visits.
type Visit = { id: string; tab: symbol; lastAccess: number }
export type HistoryCommand = 'navigateBack' | 'navigateForward' | 'toggleRecentTab'

export class PageHistory {
  private visits: Visit[] = []
  private index = 0
  private accessCount = 0
  private tabs = new Map<string, symbol>()
  private restoredPrevious?: string

  // Restore only the toggle. Back and Forward start in the new session.
  restorePair(active: string | null, previous: string | null) {
    if (!active || !previous || active === previous || this.visits[this.index]?.id !== active ||
      !this.tabs.has(previous) || this.visits.length !== 1) return
    this.restoredPrevious = previous
  }

  snapshot() {
    const entries = this.visits.map(visit => visit.id)
    const index = this.index
    // Keep the exact destinations of the arrows, even when a page occurs
    // several times. The other rows jump to the most recently used visit.
    const others = new Map<string, number>()
    this.visits.forEach(({ id, lastAccess }, position) => {
      if (id === entries[index] || id === entries[index - 1]) return
      const previous = others.get(id)
      if (previous === undefined || lastAccess > this.visits[previous].lastAccess) others.set(id, position)
    })
    const pinned = [index, index - 1].filter(position => entries[position] !== undefined)
    const sorted = [...others.values()].sort((a, b) => this.visits[b].lastAccess - this.visits[a].lastAccess)
    return { entries, index, recent: pinned.concat(sorted), previousAccessId: this.destination('toggleRecentTab')?.id }
  }

  private previousAccess() {
    const current = this.visits[this.index]
    if (!current) return -1
    // The menu pins Back above newer visits. After going back, the last
    // note used may be ahead of the cursor, or several positions away.
    let recent = -1
    this.visits.forEach(({ id, lastAccess }, index) => {
      if (id !== current.id && (recent === -1 || lastAccess > this.visits[recent].lastAccess)) recent = index
    })
    return recent
  }

  destination(request: number | HistoryCommand) {
    if (request === 'toggleRecentTab' && this.restoredPrevious)
      return { id: this.restoredPrevious, index: undefined, occupant: this.restoredPrevious }
    const index = typeof request === 'number' ? request : request === 'toggleRecentTab' ? this.previousAccess()
      : this.index + (request === 'navigateBack' ? -1 : 1)
    const visit = this.visits[index]
    if (!visit || index === this.index) return
    const occupant = [...this.tabs].find(([, tab]) => tab === visit.tab)?.[0]
    return { id: visit.id, index, occupant }
  }

  // Commit only after the editor has successfully changed. Background opens
  // never call this, so they neither add a visit nor discard forward history.
  visit(id: string | null, replaced?: string, index?: number) {
    if (id !== this.visits[this.index]?.id) this.restoredPrevious = undefined
    if (id === null) {
      this.visits.length = Math.min(this.index + 1, this.visits.length)
      this.index = this.visits.length
      return
    }
    const target = index === undefined ? undefined : this.visits[index]
    const tab = this.tabs.get(id) ?? (replaced ? this.tabs.get(replaced) : undefined) ?? target?.tab ?? Symbol()
    if (replaced) this.tabs.delete(replaced)
    this.tabs.set(id, tab)
    if (index !== undefined && target?.id === id) {
      this.index = index
      target.tab = tab
      target.lastAccess = ++this.accessCount
      return
    }
    if (this.visits[this.index]?.id === id) return
    this.visits.splice(this.index + 1)
    if (this.visits.at(-1)?.id === id) this.visits.pop()
    this.visits.push({ id, tab, lastAccess: ++this.accessCount })
    this.index = this.visits.length - 1
  }

  syncTabs(open: Set<string>) {
    for (const id of this.tabs.keys()) if (!open.has(id)) this.tabs.delete(id)
    // A page opened in the background has its own tab, even if an older
    // visit to that page refers to a tab that now holds another note.
    for (const id of open) if (!this.tabs.has(id)) this.tabs.set(id, Symbol())
    if (this.restoredPrevious && !open.has(this.restoredPrevious)) {
      this.restoredPrevious = undefined
      return true
    }
    return false
  }

  removeMissing(pages: Set<string>) {
    const lostPair = !!this.restoredPrevious && !pages.has(this.restoredPrevious)
    if (lostPair) this.restoredPrevious = undefined
    if (this.visits.every(visit => pages.has(visit.id))) return lostPair
    this.restoredPrevious = undefined
    const kept: Visit[] = []
    let index: number | undefined
    for (const [i, visit] of this.visits.entries()) {
      if (!pages.has(visit.id)) continue
      const last = kept.at(-1)
      if (last?.id !== visit.id) kept.push(visit)
      else last.lastAccess = Math.max(last.lastAccess, visit.lastAccess)
      if (i === this.index) {
        index = kept.length - 1
        kept[index] = visit
      }
    }
    this.visits = kept
    this.index = index ?? kept.length
    return true
  }
}
