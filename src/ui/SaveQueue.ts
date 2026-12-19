import { t } from '../i18n'
export type SaveState = 'saved' | 'pending' | 'saving' | 'slow' | 'failed'

// A Markdown save validates the complete document and syncs it to disk.
// Coalesce keystrokes without postponing the first dirty change forever.
const idleGap = 1000
const typingPause = 200
const minimumInterval = 400
const maximumWait = 800
const checkpointDelay = 120
const checkpointInterval = 1000
const slowAfter = 5000
type ProtectPage = (revision: string) => Promise<void>

/** A page owns one writer and one revision, even when autosave overlaps Ctrl+S. */
export class SaveQueue {
  private changed = 0
  private written = 0
  private refreshHeader = false
  private timer?: ReturnType<typeof setTimeout>
  private checkpointTimer?: ReturnType<typeof setTimeout>
  private lastCheckpoint = -Infinity
  private checkpointMarkdown?: string
  private typing = false
  private running?: Promise<void>
  private protection?: { save: ProtectPage; first?: { result: Promise<void>; started: number } }
  private slow = false
  private lastEdit = -Infinity
  private lastWrite = -Infinity
  private pendingSince?: number
  private due = Infinity

  constructor(
    private revision: string,
    private snapshot: () => string,
    private write: (markdown: string | null, revision: string, protect?: boolean) => Promise<string>,
    private report: (state: SaveState, error?: unknown) => void,
    private checkpoint?: (markdown: string, revision: string) => Promise<void>,
  ) {}

  get savedRevision(): string | null {
    return this.written === this.changed ? this.revision : null
  }

  get baseRevision(): string { return this.revision }

  markChanged(kind: 'edit' | 'empty' | 'immediate' = 'edit', protect?: ProtectPage) {
    const now = performance.now()
    const rested = now - this.lastEdit >= idleGap
    this.lastEdit = now
    this.pendingSince ??= now
    this.changed++
    this.checkpointMarkdown = undefined
    this.typing = kind === 'edit'
    if (!this.typing) this.cancelCheckpoint()
    if (!this.slow) this.report('pending')
    if (protect) {
      // Send the last non-empty document immediately, even while a previous
      // save is in flight. Main serializes these requests per library.
      const first = protect(this.revision)
      this.protection = { save: protect, first: { result: first, started: now } }
      void first.catch(() => {}) // drain observes this rejection before writing.
    }
    // Don't rush to publish a blank intermediate document during a replace.
    // A paste or a refill should not wait for a typing pause.
    if (kind === 'immediate' || (rested && kind !== 'empty')) this.due = now
    else if (this.due > now || kind === 'empty') {
      const pause = kind === 'empty' ? 500 : typingPause
      this.due = Math.min(this.pendingSince + maximumWait, Math.max(now + pause, this.lastWrite + minimumInterval))
    }
    this.schedule()
  }

  private schedule() {
    if (this.running || this.pendingSince === undefined) return
    clearTimeout(this.timer)
    const version = this.changed
    const save = () => {
      if (this.pendingSince === undefined || this.changed !== version || this.running) return
      void this.start(true).catch(() => {}) // drain reports the error to the UI.
    }
    const now = performance.now()
    const delay = this.due - now
    // Let the editor finish the transaction (including media confirmation)
    // before taking its snapshot. No polling or timers while idle.
    if (delay <= 0) return queueMicrotask(save)
    this.timer = setTimeout(save, delay)
    if (this.checkpoint && this.typing && !this.protection && this.checkpointTimer === undefined) {
      // New keystrokes update the pending content, not the checkpoint deadline.
      const at = Math.max(this.pendingSince + checkpointDelay, this.lastCheckpoint + checkpointInterval)
      if (at < this.due) this.checkpointTimer = setTimeout(() => void this.stage(), Math.max(0, Math.ceil(at - now)))
    }
  }

  private async stage() {
    this.checkpointTimer = undefined
    const now = performance.now()
    if (!this.checkpoint || !this.typing || this.running || this.pendingSince === undefined || now >= this.due) return
    this.lastCheckpoint = now
    const version = this.changed
    try {
      this.checkpointMarkdown = this.snapshot()
      await this.checkpoint(this.checkpointMarkdown, this.revision)
    } catch {
      // The auxiliary file is optional. Try the normal save right away
      // unless it has already started or a new clear superseded this draft.
      if (this.written < version && this.typing && this.pendingSince !== undefined && !this.running) {
        this.due = performance.now()
        this.schedule()
      }
    }
  }

  private cancelCheckpoint() {
    clearTimeout(this.checkpointTimer)
    this.checkpointTimer = undefined
  }

  cancelScheduled() {
    clearTimeout(this.timer)
    this.cancelCheckpoint()
    this.pendingSince = undefined
    this.due = Infinity
  }

  private finished = () => {
    this.running = undefined
    this.schedule()
  }

  save() {
    this.refreshHeader = true
    return this.flush()
  }

  // Batch formatting already has the exact Markdown and the revision it
  // was based on. Publish its editor transaction only after that write wins.
  async writePrepared(markdown: string, expected: string, apply: () => void, protect?: boolean): Promise<string> {
    while (this.running) await this.running
    if (this.savedRevision !== expected)
      throw Error(t('A nota mudou durante a operação. Confira a versão atual antes de repetir.'))
    let revision = expected
    const write = protect ? this.write(markdown, expected, true) : this.write(markdown, expected)
    this.running = write.then(next => {
      this.revision = revision = next
      apply()
    }).finally(this.finished)
    await this.running
    return revision
  }

  flush(): Promise<void> {
    if (this.running) return this.running.then(() => this.flush())
    return this.start(false)
  }

  private start(automatic: boolean): Promise<void> {
    if (this.written === this.changed && !this.refreshHeader) return Promise.resolve()
    this.running = this.drain(automatic).finally(this.finished)
    return this.running
  }

  // Warn once for the operation blocking the queue. A late write can still
  // commit, so never time it out or start a second write against its revision.
  private async watch<T>(operation: Promise<T>, started = performance.now()): Promise<T> {
    const timer = setTimeout(() => {
      this.slow = true
      this.report('slow')
    }, Math.max(0, Math.ceil(started + slowAfter - performance.now())))
    try {
      return await operation
    } finally {
      clearTimeout(timer)
      if (this.slow) {
        this.slow = false
        if (this.pendingSince !== undefined) this.report('pending')
      }
    }
  }

  private async drain(automatic: boolean) {
    try {
      while (this.written < this.changed || this.refreshHeader) {
        this.cancelScheduled()
        const protection = this.protection
        if (protection) {
          // Retry a failed protection on the next save. Take the live snapshot
          // only afterwards, in case the user already pasted the content back.
          const first = protection.first
          protection.first = undefined
          await this.watch(first?.result ?? protection.save(this.revision), first?.started)
          if (this.protection === protection) this.protection = undefined
          continue
        }
        this.lastWrite = performance.now()
        const version = this.changed
        const headerOnly = this.written === version
        this.refreshHeader = false
        this.report('saving')
        const markdown = headerOnly ? null : this.checkpointMarkdown ?? this.snapshot()
        this.checkpointMarkdown = undefined
        this.revision = await this.watch(this.write(markdown, this.revision))
        this.written = version
        // Only explicit flushes must drain all edits before returning. On
        // a slow disk, keep batching edits made during an automatic write.
        if (automatic && this.written < this.changed) return
      }
      this.report('saved')
    } catch (error) {
      this.report('failed', error)
      throw error
    }
  }
}
