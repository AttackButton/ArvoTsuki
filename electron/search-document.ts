import type { Nodes } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'
import { escapeHTML } from '../src/shared/escape-html'
import { assetURL, isOCRImage } from '../src/shared/image-asset'
import { isLocalPdf } from '../src/shared/document-file'
import { frontMatterEnd } from '../src/shared/markdown-frontmatter'
import { markdownSyntax } from '../src/shared/math-markdown-syntax'
import { linkKinds, type SearchEntry } from '../src/shared/search-content'
import { findTextLinks } from '../src/shared/web-links'
import { youtubeId } from '../src/shared/web-media'

const options = markdownSyntax()
type Element = DefaultTreeAdapterTypes.Element
type Child = DefaultTreeAdapterTypes.ChildNode

// Markdown can split an inline HTML link or formula into several nodes.
// Join the two notations in an inert parse5 tree. Only actual HTML nodes
// remain raw: code and escaped Markdown can never turn into searchable tags.
function markup(node: Nodes, definitions: Map<string, string>): string {
  const content = () => 'children' in node ? node.children.map(child => markup(child, definitions)).join('') : ''
  switch (node.type) {
    case 'html': return node.value
    case 'text': return escapeHTML(node.value)
    case 'inlineCode': return '<code>' + escapeHTML(node.value) + '</code>'
    case 'code': return '<pre><code>' + escapeHTML(node.value) + '</code></pre>'
    case 'inlineMath': return '<span data-notarium-math="inline">' + escapeHTML(node.value) + '</span>'
    case 'blockMath': return '<div data-notarium-math="block">' + escapeHTML(node.value) + '</div>'
    case 'break': return '<br>'
    case 'paragraph':
    case 'heading': return '<p>' + content() + '</p>'
    case 'table': return '<table>' + content() + '</table>'
    case 'tableRow': return '<tr>' + content() + '</tr>'
    case 'tableCell': return '<td>' + content() + '</td>'
    case 'link':
    case 'linkReference': {
      const href = node.type === 'link' ? node.url : definitions.get(node.identifier)
      return href ? '<a href="' + escapeHTML(href) + '">' + content() + '</a>' : content()
    }
    case 'image':
    case 'imageReference': {
      const src = node.type === 'image' ? node.url : definitions.get(node.identifier)
      return '<img src="' + escapeHTML(src ?? '') + '" alt="' + escapeHTML(node.alt ?? '') + '">'
    }
    case 'footnoteReference': return ' '
    case 'footnoteDefinition': return '<aside>' + content() + '</aside>'
    default: return content()
  }
}

function attr(node: Element, name: string) {
  return node.attrs.find(attr => attr.name === name)?.value
}

function textOf(node: Child, onImage?: (node: Element) => void): string {
  if ('value' in node) return node.value
  if (!('tagName' in node) || ignored.has(node.tagName)) return ''
  if (node.tagName === 'img') {
    onImage?.(node)
    return attr(node, 'alt') ?? ''
  }
  if (node.tagName === 'br') return '\n'
  return node.childNodes.map(child => textOf(child, onImage)).join('')
}

const ignored = new Set(['script', 'style', 'template', 'head', 'iframe'])
const block = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre'])
const containers = new Set(['div', 'ul', 'ol', 'li', 'blockquote', 'thead', 'tbody', 'tfoot', 'tr'])
const marks = new Set(['b', 'strong', 's', 'del', 'em', 'i', 'mark', 'u', 'span'])

// Keep the editor's document order: each paragraph or table precedes
// its nested objects. A card is one occurrence, including its thumbnail.
export function readSearchDocument(markdown: string) {
  const root = fromMarkdown(markdown.slice(frontMatterEnd(markdown)), options)
  const definitions = new Map<string, string>()
  function collect(node: Nodes) {
    if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url)
    if ('children' in node) node.children.forEach(collect)
  }
  if (markdown.includes(']:')) collect(root)
  const fragment = parseFragment(markup(root, definitions))
  const entries: SearchEntry[] = []
  const images = new Set<string>()
  const pdfs = new Set<string>()
  function image(node: Element) {
    const src = attr(node, 'src')?.replace(assetURL, '../assets/$1')
    if (src && isOCRImage(src)) images.add(src)
    return src
  }
  function link(href: string, text: string, embedded?: 'image' | 'formula', fileSrc?: string) {
    const kinds = linkKinds(href)
    if (embedded && !kinds.includes(embedded)) kinds.push(embedded)
    if (kinds.length) entries.push({ kinds, text, href, ...(fileSrc && { fileSrc }) })
  }

  // Formatting can split a literal address. Flush it before the next
  // object or block to preserve the order of links and embedded media.
  let run = ''
  function flush() {
    if (!run) return
    for (const { from, to, href } of findTextLinks(run, 'protocol')) link(href, run.slice(from, to))
    run = ''
  }
  function read(node: Child, table = false, prose?: SearchEntry): string {
    if ('value' in node) {
      const text = node.value
      if (prose) prose.text += text
      run += text
      return text
    }
    if (!('tagName' in node) || ignored.has(node.tagName)) return ''
    const tag = node.tagName
    if (tag === 'span' && attr(node, 'data-notarium-no-auto-link') === 'true') {
      flush()
      const text = textOf(node)
      if (prose) prose.text += text
      return text
    }
    if (marks.has(tag) && !attr(node, 'data-notarium-math')) {
      return node.childNodes.map(child => read(child, table, prose)).join('')
    }
    flush()
    // Footnote definitions are searchable, but aren't standalone editor paragraphs.
    if (tag === 'aside') return textOf(node, image)
    if (tag === 'sup' && attr(node, 'data-footnote-id')) {
      if (prose) prose.text += ' '
      return attr(node, 'data-footnote-text') ?? ' '
    }
    if (tag === 'br' || tag === 'code' || tag === 'pre') {
      const text = textOf(node)
      if (tag === 'pre' && !table) entries.push({ kinds: ['text'], text })
      if (prose) prose.text += text
      return text
    }
    if (tag === 'img') {
      const href = image(node)
      const text = textOf(node)
      if (href) entries.push({ kinds: ['image', 'file'], text, href })
      if (prose) prose.text += ' '
      return text
    }
    if ((tag === 'span' || tag === 'div') && attr(node, 'data-notarium-math')) {
      const text = textOf(node)
      entries.push({ kinds: ['formula'], text })
      if (prose) prose.text += ' '
      return text
    }
    const href = tag === 'a' && attr(node, 'href')
    if (href) {
      const parent = node.parentNode
      if (isLocalPdf(href) && parent && 'tagName' in parent && parent.tagName === 'figure' &&
        attr(parent, 'data-notarium') === 'document') pdfs.add(href)
      const text = textOf(node, image)
      const child = node.childNodes.length === 1 && node.childNodes[0]
      const item = child && 'tagName' in child ? child : undefined
      const src = item?.tagName === 'img' && attr(item, 'src')
      const id = src && youtubeId(href)
      const poster = id && src === 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'
      const formula = item?.tagName === 'span' && attr(item, 'data-notarium-math')
      if (src && !poster) link(href, text, 'image', src.replace(assetURL, '../assets/$1'))
      else link(href, text, formula ? 'formula' : undefined)
      if (prose) prose.text += src || formula ? ' ' : text
      return text
    }
    if (tag === 'table') {
      const entry: SearchEntry = { kinds: ['table'], text: '' }
      entries.push(entry)
      entry.text = node.childNodes.map(child => read(child, true)).join('\n')
      return entry.text
    }
    if (!table && block.has(tag)) {
      prose = { kinds: ['text'], text: '' }
      entries.push(prose)
    }
    const blocks = containers.has(tag) || ((tag === 'th' || tag === 'td') &&
      node.childNodes.some(child => 'tagName' in child && block.has(child.tagName)))
    const text = node.childNodes.map(child => read(child, table, prose)).join(blocks ? '\n' : '')
    flush()
    return text
  }
  const text = fragment.childNodes.map(child => read(child)).join('\n').trim()
  flush()
  return { text, images: [...images], ...(pdfs.size && { pdfs: [...pdfs] }),
    entries: entries.filter(entry => entry.kinds[0] !== 'text' || entry.text.trim()) }
}
