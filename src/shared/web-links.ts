import { libraryDestination } from './note-link'
import { linkPrefixPattern } from './link-scheme'

/** An explicit web address that may be handed to the system browser. */
export function webAddress(value: string) {
  if (!/^https?:\/\/[^\s<>\\]+$/i.test(value) || /[\u0000-\u001f\u007f]/.test(value)) return
  try {
    const url = new URL(value)
    if (url.hostname && !url.username && !url.password) return url
  } catch { /* Not an address. */ }
}

export interface TextLink {
  from: number
  to: number
  href: string
}

// A sentence may enclose a URL in parentheses or end it with punctuation.
// Balanced brackets belong to the address (including IPv6 hosts and wiki paths).
function addressEnd(value: string) {
  const closing = new Map([['(', ')'], ['[', ']'], ['{', '}']])
  const balance = new Map<string, number>([[')', 0], [']', 0], ['}', 0]])
  for (const char of value) {
    const end = closing.get(char)
    if (end) balance.set(end, balance.get(end)! + 1)
    else if (balance.has(char)) balance.set(char, balance.get(char)! - 1)
  }
  let end = value.length
  while (end > 0) {
    const char = value[end - 1]
    if ((balance.get(char) ?? 0) < 0) balance.set(char, balance.get(char)! + 1)
    else if (!/[.,!?;:'…]/.test(char)) break
    end--
  }
  return end
}

const addresses = new RegExp(
  /(?<![\p{L}\p{N}_@./\\:-])/u.source + '(?:https?://|' + linkPrefixPattern + '|www\\.)' +
  /[^\s<>"`«»“”‘’\p{Cc}]+/u.source, 'giu',
)

export type TextLinkMode = 'all' | 'protocol' | 'internal'

// Avoid URL parsing in the context menu. This only rules out obvious mistakes.
export function plausibleAddress(href: string, shorthand = false) {
  const host = /^https?:\/\/(\[[a-f\d:.]+\]|[^/?#@:\[\]\\]+)(?::(\d*))?(?:[/?#]|$)/i.exec(href)
  if (!host || href.includes('\\') || Number(host[2]) > 65535 || host[1].startsWith('.') || host[1].includes('..')) return false
  return !shorthand || host[1].replace(/\.$/, '').split('.').length >= 3
}

/** Cheap, lazy candidates for a selection menu. These are not validated destinations. */
export function* textLinkCandidates(text: string, mode: TextLinkMode = 'all'): Iterable<TextLink> {
  for (const match of text.matchAll(addresses)) {
    const shorthand = /^www\./i.test(match[0])
    const web = shorthand || /^https?:\/\//i.test(match[0])
    if ((shorthand && mode !== 'all') || (web && mode === 'internal')) continue
    const length = addressEnd(match[0])
    const label = match[0].slice(0, length)
    const href = shorthand ? 'https://' + label : label
    if (web && !plausibleAddress(href, shorthand)) continue
    yield { from: match.index, to: match.index + length, href }
  }
}

export function findTextLinks(text: string, mode: TextLinkMode = 'all'): TextLink[] {
  const links: TextLink[] = []
  for (const candidate of textLinkCandidates(text, mode)) {
    if (webAddress(candidate.href) || libraryDestination(candidate.href)) links.push(candidate)
  }
  return links
}
