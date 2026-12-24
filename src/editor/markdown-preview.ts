import { t } from '../i18n'
import type { Nodes, RootContent } from 'mdast'
import { frontMatterEnd } from '../shared/markdown-frontmatter'
import { webAddress } from '../shared/web-links'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { markdownSyntax } from '../shared/math-markdown-syntax'
import { followMarkdownAnchor, markdownAnchorMenu, MarkdownSections, markdownReturn } from './markdown-anchors'

// The document card is part of the editor schema. Do not import the note
// codec from here, as that would instantiate the schema before it is ready.
const syntax = markdownSyntax()

// Match the editor's heading text. In particular an image description
// can be visible in the preview without being part of the section name.
function headingText(node: Nodes): string {
  if (node.type === 'text' || node.type === 'inlineCode') return node.value
  return 'children' in node ? node.children.map(headingText).join('') : ''
}

// Never interpret raw HTML. Only the editor's paired highlight delimiters
// become a newly created mark element, without copying any attributes.
export function renderMarkdownPreview(root: HTMLElement, source: string, base: string | undefined, openLink: (url: string) => void,
  parsed?: RootContent[]) {
  const front = frontMatterEnd(source)
  const body = source.slice(front)
  const blocks = parsed ?? fromMarkdown(body, syntax).children
  const definitions = new Map<string, string>()
  function collect(node: Nodes) {
    if (node.type === 'definition') definitions.set(node.identifier, node.url)
    else if ('children' in node) node.children.forEach(collect)
  }
  blocks.forEach(collect)

  const doc = root.ownerDocument
  const sections = new MarkdownSections<HTMLElement>()
  function children(node: Nodes, element: HTMLElement) {
    if (!('children' in node)) return element
    let highlight: HTMLElement | undefined
    for (const child of node.children) {
      if (child.type === 'html' && !highlight && /^<mark(?: style="background-color:#[\da-f]{6}")?>$/i.test(child.value)) {
        highlight = doc.createElement('mark')
      } else if (child.type === 'html' && highlight && /^<\/mark>$/i.test(child.value)) {
        element.append(highlight)
        highlight = undefined
      } else (highlight ?? element).append(render(child))
    }
    if (highlight) element.append('<mark>', ...Array.from(highlight.childNodes))
    return element
  }
  function render(node: Nodes): globalThis.Node {
    switch (node.type) {
      case 'text': case 'html': return doc.createTextNode(node.value)
      case 'paragraph': return children(node, doc.createElement('p'))
      case 'heading': {
        const heading = children(node, doc.createElement('h' + node.depth))
        const name = sections.heading(headingText(node), heading)
        if (name) heading.dataset.markdownSection = name
        return heading
      }
      case 'blockquote': return children(node, doc.createElement('blockquote'))
      case 'strong': return children(node, doc.createElement('strong'))
      case 'emphasis': return children(node, doc.createElement('em'))
      case 'delete': return children(node, doc.createElement('s'))
      case 'break': return doc.createElement('br')
      case 'thematicBreak': return doc.createElement('hr')
      case 'inlineCode': case 'code': {
        const code = doc.createElement('code')
        code.textContent = node.value
        if (node.type === 'inlineCode') return code
        const pre = doc.createElement('pre')
        pre.append(code)
        return pre
      }
      case 'list': {
        const list = node.ordered ? doc.createElement('ol') : doc.createElement('ul')
        if (node.start != null && list instanceof HTMLOListElement) list.start = node.start
        return children(node, list)
      }
      case 'listItem': {
        const item = children(node, doc.createElement('li'))
        if (node.checked != null) (item.firstElementChild?.tagName === 'P' ? item.firstElementChild : item).prepend(node.checked ? '☑ ' : '☐ ')
        return item
      }
      case 'table': {
        const table = doc.createElement('table')
        node.children.forEach((row, index) => {
          const tr = table.insertRow()
          for (const [col, cell] of row.children.entries()) {
            const td = children(cell, doc.createElement(index === 0 ? 'th' : 'td'))
            td.style.textAlign = node.align?.[col] || ''
            tr.append(td)
          }
        })
        return table
      }
      case 'link': case 'linkReference': {
        const href = node.type === 'link' ? node.url : definitions.get(node.identifier)
        if (href?.startsWith('#')) {
          sections.link(href)
          const link = doc.createElement('a')
          link.className = 'markdown-link'
          link.href = link.title = href
          link.onauxclick = event => event.preventDefault()
          return children(node, link)
        }
        let url = href && webAddress(href)
        if (href && !url && base) {
          try { url = webAddress(new URL(href, base).href) } catch { /* Keep the label. */ }
        }
        if (!url) return children(node, doc.createElement('span'))
        const link = doc.createElement('a')
        link.href = url.href
        link.title = url.href
        link.onclick = event => { event.preventDefault(); event.stopPropagation(); openLink(link.href) }
        return children(node, link)
      }
      case 'image': case 'imageReference':
        return doc.createTextNode(node.alt || t('Imagem'))
      case 'definition': return doc.createDocumentFragment()
      default: return doc.createTextNode(body.slice(node.position?.start.offset, node.position?.end.offset))
    }
  }
  const content = doc.createDocumentFragment()
  if (front) content.appendChild(doc.createElement('pre')).textContent = source.slice(0, front)
  for (const block of blocks) content.append(render(block))
  for (const [name, heading] of sections.destinations()) heading.append(markdownReturn(root, name))
  root.onclick = followMarkdownAnchor
  root.oncontextmenu = markdownAnchorMenu
  root.replaceChildren(content)
}
