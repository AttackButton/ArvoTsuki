import { checkedDownload } from './media-fetch'

// An explicit lookup can overlap a paste in the editor. Share the in-flight
// request only. Each card keeps its own saved title, including manual edits.
const inFlight = new Map<string, Promise<string | null>>()
export async function fetchYoutubeTitle(videoId: string): Promise<string | null> {
  if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) return null
  const current = inFlight.get(videoId)
  if (current) return current
  const request = requestTitle(videoId)
  inFlight.set(videoId, request)
  try { return await request }
  finally { inFlight.delete(videoId) }
}

// oEmbed also returns player HTML. Only a single line of text should ever
// cross IPC, and the request must not include the original link's parameters.
async function requestTitle(videoId: string): Promise<string | null> {
  const video = 'https://www.youtube.com/watch?v=' + videoId
  const url = 'https://www.youtube.com/oembed?url=' + encodeURIComponent(video) + '&format=json'
  const signal = AbortSignal.timeout(8_000)
  try {
    const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
    if (response.status !== 200 || response.redirected || !response.body ||
        !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
      await response.body?.cancel()
      return null
    }
    const limit = (size: number) => { if (size > 32 * 1024) throw Error() }
    const blocks: Uint8Array[] = []
    for await (const block of checkedDownload(response, signal, () => {}, limit)) blocks.push(block)
    const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(blocks)))?.title
    if (typeof raw !== 'string' || /\p{Cs}/u.test(raw)) return null
    const title = raw.replace(/[\s\p{Cc}]+/gu, ' ').trim()
    return title && title.length <= 512 ? title : null
  } catch {
    return null
  }
}
