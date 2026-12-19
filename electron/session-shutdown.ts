// Both logind's default inhibitor and the Windows session manager give
// applications about five seconds. Leave some of that budget to the OS.
const shutdownLimit = 4_000
const retryDelays = [120, 300, 700]

type ShutdownActions = {
  requestSave(): void
  close(): Promise<void>
  resume(): void
  exit(code: number): void
}

/** One bounded save attempt, even when a signal and a desktop shutdown overlap. */
export class SessionShutdown {
  private deadline?: ReturnType<typeof setTimeout>
  private retry?: ReturnType<typeof setTimeout>
  private failures = 0
  private committed = false
  private draining = false

  constructor(private readonly actions: ShutdownActions) {}

  get active() {
    return this.deadline !== undefined
  }

  start(committed: boolean) {
    this.committed ||= committed
    if (this.active) return
    this.deadline = setTimeout(() => {
      if (this.committed || this.draining) this.exit(1)
      else this.resume()
    }, shutdownLimit)
    this.actions.requestSave()
  }

  saved(success: boolean) {
    if (!this.active || this.draining || this.retry) return
    if (!success) {
      // The renderer may still be applying an edit when the first request arrives.
      const delay = retryDelays[this.failures++]
      if (delay !== undefined) {
        this.retry = setTimeout(() => {
          this.retry = undefined
          this.actions.requestSave()
        }, delay)
        return
      }
      // A signal alone or a cancellable Windows query cannot authorize
      // discarding changes after a write error or a revision conflict.
      if (!this.committed) return this.resume()
    }
    this.draining = true
    void this.actions.close().then(
      () => this.exit(success ? 0 : 1),
      error => {
        console.error('Falha ao encerrar a biblioteca:', error)
        this.exit(1)
      },
    )
  }

  private resume() {
    clearTimeout(this.deadline)
    clearTimeout(this.retry)
    this.retry = undefined
    this.deadline = undefined
    this.failures = 0
    this.actions.resume()
  }

  private exit(code: number) {
    if (!this.active) return
    clearTimeout(this.deadline)
    clearTimeout(this.retry)
    this.deadline = undefined
    this.actions.exit(code)
  }
}
