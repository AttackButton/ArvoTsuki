import { avFormat, avSource } from '../src/shared/av-media'
import { runMkvFFmpeg } from './mkv-compatibility'

export class MkvThumbnails {
  private jobs = new Map<AbortController, Promise<Response>>()
  constructor(private root: string) {}

  async response(request: Request) {
    if (request.method !== 'GET') return new Response(null, { status: 405 })
    const src = new URL(request.url).searchParams.get('src')
    if (!src || !avSource(src) || avFormat(src) !== 'mkv') return new Response(null, { status: 404 })
    const controller = new AbortController()
    const signal = AbortSignal.any([request.signal, controller.signal, AbortSignal.timeout(20_000)])
    const frame = this.readFrame(src, signal)
    this.jobs.set(controller, frame)
    try { return await frame } finally { this.jobs.delete(controller) }
  }

  private async readFrame(src: string, signal: AbortSignal) {
    try {
      const jpeg = await runMkvFFmpeg(this.root, src, [
        '-map', '0:V:0', '-frames:v', '1', '-vf', 'scale=320:240:force_original_aspect_ratio=decrease',
        '-threads', '1', '-q:v', '4', '-c:v', 'mjpeg', '-f', 'image2pipe', 'pipe:1',
      ], signal)
      signal.throwIfAborted()
      return new Response(jpeg, { headers: {
        'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      } })
    } catch { return new Response(null, { status: 422 }) }
  }

  async clear() {
    for (const controller of this.jobs.keys()) controller.abort()
    await Promise.all(this.jobs.values())
  }
}
