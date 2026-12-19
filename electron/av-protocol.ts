import { Readable } from 'node:stream'
import { avFormat, avMime, avSource, type AVFormat } from '../src/shared/av-media'
import { webAddress } from '../src/shared/web-links'
import { openMediaAsset } from './av-file'
import { fetchWithMediaRedirects } from './media-fetch'

const rangePattern = /^bytes=(\d*)-(\d*)$/i
function byteRange(header: string, size: number) {
  const match = rangePattern.exec(header)
  if (!match || !(match[1] || match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end && start < size) return { start, end }
}

export async function mediaFileResponse(request: Request, { file, size, format }: Awaited<ReturnType<typeof openMediaAsset>>) {
  const range = request.headers.get('range')
  const bytes = range === null ? { start: 0, end: size - 1 } : byteRange(range, size)
  if (!bytes) {
    await file.close()
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
  }
  const headers = new Headers({
    'Content-Type': avMime[format], 'Accept-Ranges': 'bytes',
    'Content-Length': String(bytes.end - bytes.start + 1), 'X-Content-Type-Options': 'nosniff',
  })
  if (range) headers.set('Content-Range', 'bytes ' + bytes.start + '-' + bytes.end + '/' + size)
  const init = { status: range ? 206 : 200, headers }
  if (request.method === 'HEAD') {
    await file.close()
    return new Response(null, init)
  }
  const stream = file.createReadStream({ ...bytes, signal: request.signal })
  const body = Readable.toWeb(stream, { strategy: { highWaterMark: stream.readableHighWaterMark, size: chunk => chunk.byteLength } })
  return new Response(body as ReadableStream<Uint8Array<ArrayBuffer>>, init)
}

export async function remoteMedia(source: URL, format: AVFormat, request: Request, fetchMedia: typeof fetch) {
  const range = request.headers.get('range')
  if (range && (!rangePattern.test(range) || range === 'bytes=-')) return new Response(null, { status: 416 })
  const headers = new Headers({ Accept: avMime[format] + ', application/octet-stream', 'Accept-Encoding': 'identity' })
  if (range) headers.set('Range', range)
  const controller = new AbortController()
  const signal = AbortSignal.any([request.signal, controller.signal])
  const timeout = () => setTimeout(() => controller.abort(), 30_000)
  const timer = timeout()
  let response: Response
  try {
    response = await fetchWithMediaRedirects(source, { headers, method: request.method, signal }, fetchMedia)
  } finally { clearTimeout(timer) }
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (response.status !== 200 && response.status !== 206 || (type && !/^(?:audio\/|video\/|application\/(?:octet-stream|mp4|x-matroska)$)/.test(type))) {
    await response.body?.cancel()
    return new Response(null, { status: response.ok ? 415 : response.status })
  }
  // Return only media metadata. Redirects, cookies and page headers belong to the upstream site.
  const outgoing = new Headers({ 'Content-Type': avMime[format], 'X-Content-Type-Options': 'nosniff' })
  for (const key of ['accept-ranges', 'content-range', 'content-length']) {
    const value = response.headers.get(key)
    if (value && (key !== 'content-length' || !response.headers.has('content-encoding'))) outgoing.set(key, value)
  }
  const reader = response.body?.getReader()
  const body = reader && new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(stream) {
      const timer = timeout()
      try {
        const { done, value } = await reader.read()
        if (done) stream.close()
        else stream.enqueue(value)
      } finally { clearTimeout(timer) }
    },
    cancel() { controller.abort(); return reader.cancel().catch(() => {}) },
  })
  return new Response(body, { status: response.status, headers: outgoing })
}

export async function mediaResponse(root: string, request: Request, fetchMedia = fetch) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  try {
    const url = new URL(request.url)
    if (url.protocol !== 'folio-media:' || url.username || url.password || url.port) return new Response(null, { status: 404 })
    if (url.hostname === 'local' && !url.search)
      return await mediaFileResponse(request, await openMediaAsset(root, '../assets' + url.pathname))
    const src = url.searchParams.get('src')
    if (url.hostname === 'web' && url.pathname === '/play' && src && avSource(src)) {
      const remote = webAddress(src)
      if (remote) return await remoteMedia(remote, avFormat(src)!, request, fetchMedia)
    }
    return new Response(null, { status: 404 })
  } catch { return new Response(null, { status: 404 }) }
}
