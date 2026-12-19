import { webAddress } from './web-links'

export function isTumblrGifv(url: URL) {
  return /(?:^|\.)media\.tumblr\.com$/i.test(url.hostname) && /\.gifv$/i.test(url.pathname)
}

// The suffix and CDN query choose the initial action. Read the format and
// dimensions from the response bytes once the user loads the image.
export function webImageFormatHint(url: URL) {
  if (isTumblrGifv(url)) return 'gif'
  const query = url.searchParams.get('format')?.toLowerCase()
  if (query && /^(?:gif|webp|png|jpe?g)$/.test(query)) return query
  return /\.(gif|webp|png|jpe?g)$/i.exec(url.pathname)?.[1].toLowerCase()
}

export function webImageURL(src: string): URL | undefined {
  const url = webAddress(src)
  if (url && webImageFormatHint(url)) return url
}

export function isStaticImageURL(url: URL) {
  const hint = webImageFormatHint(url)
  return hint === 'png' || hint === 'jpg' || hint === 'jpeg'
}

export function animatedImageURL(src: string): URL | undefined {
  const url = webAddress(src)
  const hint = url && webImageFormatHint(url)
  if (hint === 'gif' || hint === 'webp') return url
}
