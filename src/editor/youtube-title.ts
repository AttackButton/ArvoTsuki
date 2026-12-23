import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import en from '../i18n/app/en.json' with { type: 'json' }
import es from '../i18n/app/es.json' with { type: 'json' }
import hi from '../i18n/app/hi.json' with { type: 'json' }
import ja from '../i18n/app/ja.json' with { type: 'json' }
import zh from '../i18n/app/zh-Hans.json' with { type: 'json' }

// Cards keep the label used at insertion even after a language change.
// Match only those labels, without case folding or partial matches.
const label = 'Vídeo do YouTube'
const generic = new Set(['', label, ...[en, es, hi, ja, zh].map(messages => messages[label])])

export function isGenericYoutubeTitle(value: unknown): boolean {
  return typeof value === 'string' && generic.has(value.trim())
}

// Only links converted into new cards are eligible. A stored, copied or
// restored card can have exactly the same attributes, but is not a new link.
const fromLink = new WeakSet<PMNode>()
export function youtubeLinkCard(schema: Schema, attrs: { videoId: string; title: string; start: number },
  lookup = isGenericYoutubeTitle(attrs.title)) {
  const node = schema.nodes.youtubeCard.create(attrs)
  if (lookup) fromLink.add(node)
  return node
}

export function takeYoutubeLinks(tr: Transaction) {
  const range = tr.changedRange()
  const cards = new Map<PMNode, number>()
  if (range) tr.doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (node.type.name === 'youtubeCard' && fromLink.delete(node)) cards.set(node, pos)
    return !node.isTextblock
  })
  return cards
}
