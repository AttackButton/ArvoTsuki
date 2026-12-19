// Playback is profile state. Advancing a video never dirties the Markdown or its undo history.
export class VideoPositions {
  private dirty = new Map<string, number>()
  private writing?: Promise<void>
  private timer?: ReturnType<typeof setTimeout>
  private lastWrite = 0

  constructor(
    private positions: Record<string, number>,
    private save: (changes: Record<string, number>) => Promise<void>,
    private notify: (error: unknown) => void,
  ) {}

  get(key: string) { return this.positions[key] ?? 0 }

  set(key: string, time: number) {
    const seconds = Math.floor(time)
    if (!Number.isSafeInteger(seconds) || seconds < 0 || this.get(key) === seconds) return
    this.positions[key] = seconds
    this.dirty.set(key, seconds)
    if (!this.timer) {
      const delay = Math.max(0, 5000 - (Date.now() - this.lastWrite))
      this.timer = setTimeout(() => { void this.flush().catch(this.notify) }, delay)
    }
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.writing) {
      await this.writing
      return this.flush()
    }
    if (!this.dirty.size) return
    const batch = this.dirty
    this.dirty = new Map()
    this.lastWrite = Date.now()
    try {
      this.writing = this.save(Object.fromEntries(batch))
      await this.writing
    } catch (error) {
      for (const [key, seconds] of batch) {
        if (!this.dirty.has(key)) this.dirty.set(key, seconds)
      }
      throw error
    } finally {
      this.writing = undefined
    }
  }
}
