import type { Nodes } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { markdownSyntax } from '../src/shared/math-markdown-syntax'
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'
import { inlineTagPrefixes, readInlineTagLabel, readInlineTagLink } from '../src/shared/inline-tag'
import { frontMatterEnd } from '../src/shared/markdown-frontmatter'

const options = markdownSyntax()
const tagAttribute = 'data-notarium-tag'

// Mirror the editor's serialized forms. parse5 builds an inert tree, without
// loading resources, running scripts or exposing a browser DOM in Main.
function readSpan(node: DefaultTreeAdapterTypes.ChildNode, label?: string) {
  if (!('tagName' in node) || node.tagName !== 'span' ||
      node.attrs.length !== 1 || node.attrs[0].name !== tagAttribute) return
  if (label !== undefined) {
    if (node.childNodes.length) return
  } else {
    const text = node.childNodes[0]
    if (node.childNodes.length !== 1 || !('value' in text)) return
    label = text.value
  }
  return readInlineTagLabel(node.attrs[0].value, label)?.id
}

function richTags(node: DefaultTreeAdapterTypes.ChildNode, ids: Set<string>) {
  if (!('tagName' in node)) return
  if (node.tagName === 'span' && node.attrs.some(attr => attr.name === tagAttribute)) {
    const id = readSpan(node)
    if (id) ids.add(id)
  } else if (/^(p|h[1-6]|ul|ol|li|blockquote|table|thead|tbody|tfoot|tr|td|th|strong|b|em|i|s|del|u|code|a|mark|span)$/.test(node.tagName) ||
      (node.tagName === 'div' && node.attrs.some(attr => attr.name === 'data-notarium' && attr.value === 'unmarked-item'))) {
    for (const child of node.childNodes) richTags(child, ids)
  }
}

function markdownTags(nodes: Nodes[], ids: Set<string>) {
  let literal = ''
  for (const [index, node] of nodes.entries()) {
    if (literal) {
      if (node.type === 'html' && /^<\/(\w+)\s*>$/i.exec(node.value)?.[1]?.toLowerCase() === literal) literal = ''
      continue
    }
    if (node.type === 'link') {
      const tag = readInlineTagLink(node)
      if (tag) ids.add(tag.id)
      else markdownTags(node.children, ids)
    } else if (node.type === 'html') {
      const open = /^<(pre|script|style|template|textarea)\b[^>]*>$/i.exec(node.value)
      if (open) literal = open[1].toLowerCase()
      if (!/data-notarium-tag/i.test(node.value)) continue
      const fragment = parseFragment(node.value.trim())
      if (fragment.childNodes.length !== 1) continue
      const element = fragment.childNodes[0]
      if (/^<span\b/i.test(node.value)) {
        // Markdown splits an inline span into three separate nodes.
        const label = nodes[index + 1], close = nodes[index + 2]
        if (label?.type === 'text' && close?.type === 'html' && /^<\/span\s*>$/i.test(close.value)) {
          const id = readSpan(element, label.value)
          if (id) ids.add(id)
        }
      } else richTags(element, ids)
    } else if (node.type !== 'footnoteDefinition' && 'children' in node) {
      markdownTags(node.children, ids)
    }
  }
}

export function inlineTagIds(markdown: string) {
  const ids = new Set<string>()
  if (inlineTagPrefixes.some(prefix => markdown.includes(prefix)) || /data-notarium-tag/i.test(markdown)) {
    const body = markdown.slice(frontMatterEnd(markdown))
    markdownTags(fromMarkdown(body, options).children, ids)
  }
  return ids
}
