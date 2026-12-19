import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import { findTextLinks, webAddress } from '../shared/web-links'
import { attachmentNodeType } from './attachment-node'
import { isImageAddress } from './pasted-image-source'
import { youtubeId } from './schema'

// Only a freshly pasted link can open automatically. No such permission is
// carried by a saved figure or a card copied from another note.
export const pastedWebsites = new WeakSet<PMNode>()

export function websiteAddress(label: string, href?: string) {
  if (!href) {
    const [address] = findTextLinks(label)
    if (!address || address.from !== 0 || address.to !== label.length) return
    href = address.href
  }
  const url = webAddress(href)
  if (!url || attachmentNodeType(href) || isImageAddress(url) || youtubeId(href)) return
  return href
}

export function pastedWebsite(schema: Schema, label: string, href: string) {
  const card = schema.nodes.websiteCard.create({ src: href, name: label || href })
  pastedWebsites.add(card)
  return card
}
