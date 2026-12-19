import { getLanguage, t } from '../src/i18n'
import { escapeHTML } from '../src/shared/escape-html'

// The wrapper has its own web origin. Only it may load the YouTube SDK.
export const playerOrigin = 'folio-player://youtube'
const embedOrigin = 'https://www.youtube-nocookie.com'

function parseURL(value: string) {
  try { return new URL(value) } catch { return null }
}

export function youtubeEmbed(value: string) {
  const url = parseURL(value)
  return !!url && url.origin === embedOrigin && !url.username && !url.password &&
    /^\/embed\/[\w-]{11}$/.test(url.pathname)
}

export function youtubeExternalLink(value: string, referrer: string) {
  const from = parseURL(referrer)
  const url = parseURL(value)
  if (from?.origin !== embedOrigin || !url || url.username || url.password ||
      !['https://www.youtube.com', 'https://youtube.com', 'https://youtu.be'].includes(url.origin)) return
  return url.href
}

const policy = [
  "default-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors file:",
  "script-src 'self' https://www.youtube.com/iframe_api https://www.youtube.com/s/player/ https://s.ytimg.com/yts/jsbin/",
  "style-src 'unsafe-inline'", 'frame-src ' + embedOrigin + '/embed/',
].join('; ')

export function youtubePlayerResponse(request: Request, bridge: () => Promise<Response>) {
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.protocol !== 'folio-player:' || url.host !== 'youtube' ||
      url.username || url.password) return new Response(null, { status: 404 })
  if (url.pathname === '/bridge.js') return bridge()
  const video = url.searchParams.get('video') ?? ''
  if (url.pathname !== '/player.html' || !/^[\w-]{11}$/.test(video)) return new Response(null, { status: 404 })
  const start = Number(url.searchParams.get('start'))
  const params = new URLSearchParams({
    enablejsapi: '1', playsinline: '1', autoplay: url.searchParams.get('autoplay') === '0' ? '0' : '1', origin: playerOrigin,
    start: String(Number.isSafeInteger(start) && start > 0 ? start : 0),
  })
  const src = embedOrigin + '/embed/' + video + '?' + params.toString().replaceAll('&', '&amp;')
  return new Response(`<!doctype html><html lang="${getLanguage()}"><head><meta charset="utf-8"><title>YouTube</title>
    <style>html, body, iframe { box-sizing: border-box; width: 100%; height: 100%; margin: 0; border: 0; display: block; background: #000 }</style>
    </head><body><iframe id="player" title="${escapeHTML(t('Reprodutor do YouTube'))}" src="${src}"
    allow="autoplay; encrypted-media; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
    <script src="bridge.js"></script><script src="https://www.youtube.com/iframe_api"></script></body></html>`, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy,
      'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Content-Type-Options': 'nosniff',
    },
  })
}
