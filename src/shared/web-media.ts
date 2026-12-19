import { webAddress } from './web-links'

export function formatMediaTime(seconds: number, padMinutes = false) {
  const parts = [Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600))
  return parts.map((value, i) => i || (padMinutes && parts.length === 2) ? String(value).padStart(2, '0') : value).join(':')
}

export function parseMediaTime(raw: string, allowSeconds = false) {
  const text = raw.trim()
  if (!/^\d+:(?:[0-5]\d:)?[0-5]\d$/.test(text) && !(allowSeconds && /^\d+$/.test(text))) return
  const value = text.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  if (Number.isSafeInteger(value)) return value
}

export function formatBookmarkTime(seconds: number) {
  const ms = Math.round(seconds * 1000)
  return formatMediaTime(Math.floor(ms / 1000)) + (ms % 1000 ? '.' + String(ms % 1000).padStart(3, '0') : '')
}

export function parseBookmarkTime(raw: string, precise: boolean) {
  const parts = precise ? /^(\d[\d:]*?)[.,](\d{1,3})$/.exec(raw.trim()) : undefined
  if (!parts) return parseMediaTime(raw, true)
  const seconds = parseMediaTime(parts[1], true)
  if (seconds === undefined) return
  const ms = seconds * 1000 + Number(parts[2].padEnd(3, '0'))
  if (Number.isSafeInteger(ms)) return ms / 1000
}

/** Time supplied by the link, independent of the viewer's progress. */
export function mediaStartTime(source: URL | string): number {
  const url = typeof source === 'string' ? webAddress(source) : source
  if (!url) return 0
  const value = url.searchParams.get('t') ?? url.searchParams.get('start') ?? new URLSearchParams(url.hash.slice(1)).get('t')
  if (!value) return 0
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i.exec(value)
  if (!parts) return 0
  const seconds = Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0)
  return Number.isSafeInteger(seconds) ? seconds : 0
}

// Preserve existing keys for videos without a start time.
export function youtubeSegment(id: string, start: number) {
  return start ? id + '@' + start : id
}

export function isYoutubeCardKey(key: unknown): key is string {
  if (typeof key !== 'string') return false
  const match = /^[\w-]{11}(?:@([1-9]\d{0,15}))?:(?:0|[1-9]\d{0,9})$/.exec(key)
  return !!match && (!match[1] || Number.isSafeInteger(Number(match[1])))
}

export function youtubeId(input: string): string | null {
  try {
    const url = new URL(input)
    if (!['https:', 'http:'].includes(url.protocol)) return null
    let id = ''
    if (url.hostname === 'youtu.be') id = url.pathname.slice(1)
    if (/^(?:(?:www|m)\.)?youtube\.com$/.test(url.hostname)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v') ?? ''
      else id = /^(?:\/shorts\/|\/embed\/|\/live\/)([^/]+)\/?$/.exec(url.pathname)?.[1] ?? ''
    }
    if (/^(?:www\.)?youtube-nocookie\.com$/.test(url.hostname))
      id = /^\/embed\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? ''
    return /^[\w-]{11}$/.test(id) ? id : null
  } catch {
    return null
  }
}

export interface WebMedia { kind: 'youtube' | 'spotify'; id: string }

/** Only recognized videos and podcast episodes support a time mark. */
export function webMedia(input: string): WebMedia | undefined {
  const url = webAddress(input)
  if (!url || url.port) return
  if (url.hostname === 'open.spotify.com') {
    const id = /^\/(?:intl-[a-z]{2}\/)?(?:embed\/)?episode\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname)?.[1]
    if (id) return { kind: 'spotify', id }
    return
  }
  const id = youtubeId(input)
  if (id) return { kind: 'youtube', id }
}
