import type { Node as PMNode } from '@tiptap/pm/model'
import { webAddress } from '../shared/web-links'

/** A pasted address, including the www. shorthand, follows changes to the URL. */
export function websiteAlias({ attrs: { name, src } }: PMNode): string {
  if (name === src) return ''
  const label = webAddress(/^www\./i.test(name) ? 'https://' + name : name)
  return label && label.href === webAddress(src)?.href ? '' : name
}

// ProseMirror restores the previous leaf on undo. Only versions of this
// confirmed edit may share the live browser, even if another card has the same URL.
const versions = new WeakMap<PMNode, symbol>()

export function rememberWebsiteUpdate(before: PMNode, after: PMNode) {
  const id = versions.get(before) ?? Symbol()
  versions.set(before, id)
  versions.set(after, id)
}

export function sameWebsiteSession(before: PMNode, after: PMNode) {
  return versions.has(before) && versions.get(before) === versions.get(after)
}
