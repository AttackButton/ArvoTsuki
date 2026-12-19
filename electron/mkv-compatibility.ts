import { t } from '../src/i18n'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import { pipeline } from 'node:stream/promises'
import { avFormat, avSource } from '../src/shared/av-media'
import { isLibraryId } from '../src/shared/note-link'
import { webAddress } from '../src/shared/web-links'
import { openMedia, openMediaAsset } from './av-file'
import { mediaFileResponse, remoteMedia } from './av-protocol'
import { mediaBodySize } from './media-fetch'

class AudioOnlyMkv extends Error {}

async function mkvInput(root: string, src: string, signal: AbortSignal) {
  if (!avSource(src) || avFormat(src) !== 'mkv') throw Error(t('Escolha um vídeo MKV válido.'))
  const web = webAddress(src)
  if (!web) {
    const { file, size } = await openMediaAsset(root, src)
    return file.createReadStream({ start: 0, end: size - 1, signal })
  }
  const response = await remoteMedia(web, 'mkv', new Request(web, { signal }), fetch)
  try {
    if (!response.ok || !response.body) throw Error(t('O site não entregou o vídeo para a reprodução compatível.'))
    mediaBodySize(response)
    return Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>, { signal })
  } catch (error) {
    await response.body?.cancel()
    throw error
  }
}

// Only the Main supplies output arguments and paths. FFmpeg reads a Matroska
// stream through stdin. File access and web redirects stay in the app.
export async function runMkvFFmpeg(root: string, src: string, outputArgs: string[], signal: AbortSignal) {
  signal.throwIfAborted()
  const input = await mkvInput(root, src, signal)
  const child = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'pipe',
    '-f', 'matroska', '-threads', '2', '-i', 'pipe:0', '-filter_threads', '1', ...outputArgs,
  ], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, signal, killSignal: 'SIGKILL' })
  let launchError: NodeJS.ErrnoException | undefined
  let readError: Error | undefined
  let outputError: Error | undefined
  let outputBytes = 0
  const chunks: Buffer[] = []
  // Only the single thumbnail frame goes through stdout. Full video output
  // goes directly to the conversion's private file.
  child.stdout.on('data', (chunk: Buffer) => {
    outputBytes += chunk.length
    if (outputBytes <= 1024 * 1024) chunks.push(chunk)
    else if (!outputError) {
      outputError = Error(t('A miniatura de vídeo ultrapassou o tamanho permitido.'))
      child.kill('SIGKILL')
    }
  })
  let diagnostic = ''
  child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk.toString()).slice(-4096) })
  child.once('error', error => { launchError = error })
  const exit = new Promise<number | null>(resolve => child.once('close', resolve))
  const feed = pipeline(input, child.stdin).catch((error: NodeJS.ErrnoException) => {
    // Reading just the first frame legitimately closes FFmpeg's stdin early.
    if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_PREMATURE_CLOSE' && error.code !== 'ERR_STREAM_DESTROYED') {
      readError = error
      child.kill('SIGKILL')
    }
  })
  const code = await exit
  input.destroy()
  await feed
  signal.throwIfAborted()
  if (launchError?.code === 'ENOENT') throw Error(t('Instale o FFmpeg e reabra o {app} para reproduzir a faixa de vídeo deste MKV.'))
  if (readError) throw Error(t('A leitura do MKV foi interrompida. Tente novamente.'))
  if (outputError) throw outputError
  if (code === 0) return Buffer.concat(chunks)
  if (/matches no streams/i.test(diagnostic)) throw new AudioOnlyMkv()
  throw Error(t('O FFmpeg não conseguiu converter a faixa de vídeo deste MKV.'))
}

interface Conversion {
  controller: AbortController
  result: Promise<string | null>
  directory?: string
  file?: string
}

export class CompatibleVideos {
  private conversions = new Map<string, Conversion>()
  constructor(private root: string) {}

  async prepare(src: string, id: string): Promise<string | null> {
    if (!isLibraryId(id) || this.conversions.has(id) || !avSource(src) || avFormat(src) !== 'mkv')
      throw Error(t('Pedido de reprodução compatível inválido.'))
    const controller = new AbortController()
    const job: Conversion = { controller, result: Promise.resolve().then(() => this.convert(src, id, job)) }
    this.conversions.set(id, job)
    try { return await job.result }
    finally { if (!job.file && this.conversions.get(id) === job) this.conversions.delete(id) }
  }

  private async convert(src: string, id: string, job: Conversion) {
    const { signal } = job.controller
    signal.throwIfAborted()
    const directory = await mkdtemp(join(tmpdir(), 'folio-mkv-'))
    try {
      signal.throwIfAborted()
      job.directory = directory
      const file = join(directory, 'playback.mp4')
      await runMkvFFmpeg(this.root, src, [
        '-map', '0:V:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1',
        '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2', '-pix_fmt', 'yuv420p',
        '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:a', 'aac', '-ac', '2', '-b:a', '160k',
        '-movflags', '+faststart', '-f', 'mp4', file,
      ], signal)
      signal.throwIfAborted()
      job.file = file
      return 'folio-media://compatible/' + id + '.mp4'
    } catch (error) {
      await rm(directory, { recursive: true, force: true, maxRetries: 3 })
      if (error instanceof AudioOnlyMkv) return null
      throw error
    }
  }

  openFile(src: string) {
    const id = src.slice('folio-media://compatible/'.length, -4)
    const file = this.conversions.get(id)?.file
    if (isLibraryId(id) && src === 'folio-media://compatible/' + id + '.mp4' && file)
      return openMedia(file, 'mp4', true)
  }

  async response(request: Request) {
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
    try {
      const file = await this.openFile(request.url)
      if (file) return await mediaFileResponse(request, file)
    } catch { /* The player may already have released its temporary copy. */ }
    return new Response(null, { status: 404 })
  }

  async release(id: string) {
    const job = this.conversions.get(id)
    if (!job) return
    this.conversions.delete(id)
    job.controller.abort()
    await job.result.catch(() => {})
    if (job.file && job.directory) await rm(job.directory, { recursive: true, force: true, maxRetries: 3 })
  }

  async clear() { await Promise.all([...this.conversions.keys()].map(id => this.release(id))) }
}
