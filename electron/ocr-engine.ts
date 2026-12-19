import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isMarkedAsUntransferable, Worker } from 'node:worker_threads'
import { t } from '../src/i18n'
import type { OcrRegion, OcrResult } from '../src/shared/ocr'
import { defaultOcrLanguages, isOcrLanguageList, ocrModelDigest } from '../src/shared/ocr-models'
import { readOcrModel } from './ocr-models'
import { hash } from './recovery'

export interface OcrEngine {
  readonly version: string
  recognize(bytes: Uint8Array, languages: string[], signal: AbortSignal, layout: 'image' | 'page', regions?: OcrRegion[]): Promise<OcrResult>
  close(): void
}

type Session = { worker: Worker; languages: string; stopped: AbortSignal }
const recognitionError = () => Error(t('O Tesseract não conseguiu reconhecer a imagem. Verifique os dados de idioma instalados.'))

// The library queue gives the engine one job at a time. Keep its WASM heap
// between pages, but release it after a period of inactivity.
export class TesseractEngine implements OcrEngine {
  readonly version = 'tesseract.js-7.0.0-lstm-v2'
  private readonly lifetime = new AbortController()
  private session?: Session
  private terminating?: Promise<number>
  private idle?: NodeJS.Timeout

  constructor(private root: string, private resources = join(__dirname, 'ocr')) {}

  private release() {
    clearTimeout(this.idle)
    const current = this.session
    this.session = undefined
    if (current) this.terminating = current.worker.terminate()
  }

  close() {
    this.lifetime.abort()
    this.release()
  }

  private async model(code: string, signal: AbortSignal) {
    if (!defaultOcrLanguages.includes(code)) return readOcrModel(this.root, code)
    const bytes = await readFile(join(this.resources, code + '.traineddata.gz'), { signal }).catch(() => undefined)
    signal.throwIfAborted()
    if (!bytes || hash(bytes) !== ocrModelDigest(code)) throw recognitionError()
    return bytes
  }

  private async start(languages: string[], signal: AbortSignal) {
    if (!isOcrLanguageList(languages)) throw recognitionError()
    const key = languages.join('+')
    if (this.session?.languages === key) return this.session
    this.release()
    // Cancel immediately for the caller, but avoid two WASM heaps overlapping
    // when a new scan follows cancellation or a language change.
    if (this.terminating) await this.terminating
    signal.throwIfAborted()
    const models = await Promise.all(languages.map(async code => ({ code, data: await this.model(code, signal) })))
    signal.throwIfAborted()
    // readFile normally owns each buffer. Leave pooled or shared views alone.
    const transferList = models.flatMap(({ data }) => data.byteLength === data.buffer.byteLength &&
      data.buffer instanceof ArrayBuffer && !isMarkedAsUntransferable(data.buffer) ? [data.buffer] : [])
    const worker = new Worker(join(this.resources, 'worker.cjs'), {
      workerData: models, transferList, resourceLimits: { maxOldGenerationSizeMb: 512 },
    })
    const stopped = new AbortController()
    const stop = () => {
      if (this.session?.worker === worker) this.release()
      stopped.abort()
    }
    // Handle failures even during startup, idle time and cancellation.
    worker.on('error', stop)
    worker.on('exit', stop)
    this.session = { worker, stopped: stopped.signal, languages: key }
    return this.session
  }

  async recognize(bytes: Uint8Array, languages: string[], signal: AbortSignal, layout: 'image' | 'page', regions?: OcrRegion[]) {
    const active = AbortSignal.any([this.lifetime.signal, signal])
    active.throwIfAborted()
    clearTimeout(this.idle)
    const timeout = AbortSignal.timeout(30_000)
    const { worker, stopped } = await this.start(languages, active).catch(error => {
      active.throwIfAborted()
      throw Object.assign(error, { name: 'OCRUnavailableError' })
    })
    try {
      const running = AbortSignal.any([active, stopped, timeout])
      running.throwIfAborted()
      // A Buffer may be a view into a shared pool containing unrelated bytes.
      const image = Uint8Array.from(bytes)
      worker.postMessage({ image, layout, regions }, [image.buffer])
      const [answer] = await once(worker, 'message', { signal: running })
      this.idle = setTimeout(() => this.release(), 60_000)
      if (answer === 'too-long') throw Error(t('O texto reconhecido excedeu o limite de 64 KiB por imagem.'))
      if (answer === 'failed') throw recognitionError()
      return answer as OcrResult
    } catch (error) {
      this.release()
      active.throwIfAborted()
      if (timeout.aborted) throw Error(t('A imagem excedeu o tempo de reconhecimento.'))
      if (stopped.aborted) throw recognitionError()
      throw error
    }
  }
}
