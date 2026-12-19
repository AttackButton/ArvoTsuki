import { spawn } from 'node:child_process'
import { avAssetPath, avKind } from '../src/shared/av-media'
import { openMediaAsset } from './av-file'
import type { CompatibleVideos } from './mkv-compatibility'

const local = 'folio-media://local/'
const windowSeconds = 8
const maxFrames = 4096
const maxOutput = 256 * 1024

// Packets are in decoding order. Use their presentation timestamps rather
// than assuming a fixed rate. Discard samples used only to prime a decoder.
function presentationTimes(output: string, start: number) {
  const times = new Set<number>()
  for (const line of output.split(/\r?\n/)) {
    const [pts, flags] = line.split('|')
    if (!pts || !flags || flags.includes('D')) continue
    const time = Number(pts)
    if (time >= start && time < start + 3 * windowSeconds) times.add(time)
    if (times.size > maxFrames) return []
  }
  return [...times].sort((a, b) => a - b)
}

// FFprobe inherits just the validated, seekable file as descriptor zero.
// No web protocol, arbitrary path or shell argument is accepted from IPC.
function probe(fd: number, mp4: boolean, start: number, signal: AbortSignal): Promise<number[]> {
  return new Promise(resolve => {
    const child = spawn('ffprobe', [
      '-v', 'error', '-max_alloc', '134217728', '-protocol_whitelist', 'fd',
      '-probesize', '8388608', '-analyzeduration', '3000000', '-threads', '1',
      '-f', mp4 ? 'mov' : 'matroska', '-select_streams', 'V:0',
      '-read_intervals', start + '%' + (start + 3 * windowSeconds),
      '-show_entries', 'packet=pts_time,flags:packet_side_data=', '-of', 'compact=p=0:nk=1', '-i', 'fd:',
    ], { stdio: [fd, 'pipe', 'ignore'], windowsHide: true, timeout: 3500, signal, killSignal: 'SIGKILL' })
    let output = ''
    let failed = false
    child.stdout!.on('data', (chunk: Buffer) => {
      if (failed) return
      if (output.length + chunk.length > maxOutput) {
        failed = true
        child.kill('SIGKILL')
      } else output += chunk.toString('ascii')
    })
    child.once('error', () => { failed = true })
    child.once('close', code => resolve(failed || code !== 0 || signal.aborted ? [] : presentationTimes(output, start)))
  })
}

export class VideoFrameTimes {
  private cache = new Map<string, number[]>()
  private pending = new Map<string, { controller: AbortController; result: Promise<number[]> }>()

  constructor(private root: string, private compatible: CompatibleVideos) {}

  async read(src: string, around: number): Promise<number[]> {
    if (typeof src !== 'string' || src.length > 100 || !Number.isFinite(around) || around < 0 ||
        !Number.isSafeInteger(Math.ceil((around + 24) * 1e6))) return []
    if (src.startsWith(local)) src = '../assets/' + src.slice(local.length)
    const compatible = src.startsWith('folio-media://compatible/')
    if (!compatible && (!avAssetPath.test(src) || avKind(src) !== 'video')) return []
    // Read the previous, current and next bucket. Repeated arrow presses
    // within one bucket share both an in-flight probe and its cached result.
    const start = Math.max(0, Math.floor(around / windowSeconds) - 1) * windowSeconds
    const key = src + ':' + start
    const running = this.pending.get(key)
    if (running) return running.result
    if (this.pending.size >= 2) return []
    const controller = new AbortController()
    const result = this.load(src, compatible, start, key, controller.signal)
      .catch(() => []).finally(() => this.pending.delete(key))
    this.pending.set(key, { controller, result })
    return result
  }

  private async load(src: string, compatible: boolean, start: number, key: string, signal: AbortSignal) {
    const input = await (compatible ? this.compatible.openFile(src) : openMediaAsset(this.root, src))
    if (!input) return []
    try {
      signal.throwIfAborted()
      const version = key + ':' + input.size + ':' + input.mtimeMs
      const cached = this.cache.get(version)
      if (cached) return cached
      const times = await probe(input.file.fd, input.format === 'mp4', start, signal)
      signal.throwIfAborted()
      if (this.cache.size >= 12) this.cache.delete(this.cache.keys().next().value!)
      this.cache.set(version, times)
      return times
    } finally { await input.file.close() }
  }

  async clear() {
    this.cache.clear()
    await Promise.all([...this.pending.values()].map(job => {
      job.controller.abort()
      return job.result
    }))
  }
}
