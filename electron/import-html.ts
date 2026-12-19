import { t } from '../src/i18n'
import { parse, type DefaultTreeAdapterTypes } from 'parse5'

type Node = DefaultTreeAdapterTypes.Node
type Element = DefaultTreeAdapterTypes.Element
const ignored = new Set(['script', 'style', 'noscript', 'svg', 'math', 'canvas', 'iframe', 'embed',
  'object', 'template', 'button', 'textarea', 'select', 'nav', 'audio', 'video'])
const blocks = new Set(['article', 'section', 'aside', 'div', 'main', 'header', 'footer', 'p', 'figure', 'figcaption', 'address', 'dl', 'dt', 'dd'])

function attr(node: Element, key: string) {
  return node.attrs.find(a => a.name === key)?.value ?? ''
}
function text(node: Node): string {
  if ('value' in node) return node.value
  if ('tagName' in node && ignored.has(node.tagName)) return ''
  return 'childNodes' in node ? node.childNodes.map(text).join('') : ''
}
function literal(value: string) {
  return value.replace(/[\s\xa0]+/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/([\\`*_[\]~|#])/g, '\\$1').replace(/(^| )([-+] |\d+[.)] )/g, (s) => s.replace(/[-+.)]/, '\\$&'))
}
function code(value: string, block: boolean) {
  let width = block ? 3 : 1
  for (const run of value.matchAll(/`+/g)) width = Math.max(width, run[0].length + 1)
  const marker = '`'.repeat(width)
  const space = block ? '\n' : ' '
  return marker + space + value + space + marker
}
function link(node: Element, label: string) {
  const image = node.tagName === 'img'
  const url = attr(node, image ? 'src' : 'href').trim()
  if (!url || /[\x00-\x1f]/.test(url) || /^(?!https?:|mailto:)[a-z][\w+.-]*:/i.test(url))
    return label || (image ? t('[Imagem não incorporada]') : '')
  const target = url.replace(/[\s<>\\]/g, c => c === '\\' ? '/' : encodeURIComponent(c))
  return (image ? '!' : '') + '[' + (label || literal(url)) + '](<' + target + '>)'
}

// Convert a parsed, inert tree. No browser, original attributes, external
// requests, or executable markup enter the note. Unsupported layout is flat.
export function htmlToMarkdown(source: string) {
  const parsed = parse(source)
  const html = parsed.childNodes.find((n): n is Element => 'tagName' in n && n.tagName === 'html')!
  const body = html.childNodes.find((n): n is Element => 'tagName' in n && n.tagName === 'body')
  if (!body) throw Error(t('Não foi possível ler o corpo da página HTML. Exporte uma página por nota.'))
  const head = html.childNodes.find((n): n is Element => 'tagName' in n && n.tagName === 'head')
  const title = head?.childNodes.find(n => 'tagName' in n && n.tagName === 'title')
  const name = title && text(title).replace(/\s+/g, ' ').trim()
  const metadata = name && name.length <= 200 ? '---\ntitle: ' + JSON.stringify(name) + '\n---\n\n' : ''
  function render(node: Node, level = 0): string {
    if (level > 128) throw Error(t('O HTML contém níveis demais de elementos aninhados.'))
    if ('value' in node) return literal(node.value)
    if (!('tagName' in node) || ignored.has(node.tagName) || node.attrs.some(a => a.name === 'hidden')) return ''
    const tag = node.tagName
    if (tag === 'img') return link(node, literal(attr(node, 'alt') || t('Imagem')))
    if (tag === 'pre') return '\n\n' + code(text(node), true) + '\n\n'
    if (tag === 'code') return code(text(node), false)
    if (tag === 'hr') return '\n\n---\n\n'
    if (tag === 'br') return '  \n'
    if (tag === 'input' && attr(node, 'type') === 'checkbox')
      return node.attrs.some(a => a.name === 'checked') ? '[x] ' : '[ ] '
    const child = (n: Node) => render(n, level + 1)
    if (tag === 'ul' || tag === 'ol') {
      let number = Number.parseInt(attr(node, 'start'), 10) || 1
      return '\n\n' + node.childNodes.filter(n => 'tagName' in n && n.tagName === 'li').map(n => {
        const marker = tag === 'ol' ? number++ + '. ' : '- '
        return marker + child(n).trim().replace(/\n{2,}/g, '\n').replace(/\n/g, '\n' + ' '.repeat(marker.length))
      }).join('\n') + '\n\n'
    }
    if (tag === 'table') {
      const rows: string[][] = []
      function collect(n: Element) {
        if (n.tagName === 'tr') {
          rows.push(n.childNodes.filter(c => 'tagName' in c && ['th', 'td'].includes(c.tagName))
            .map(c => child(c).trim().replace(/\s*\n+\s*/g, '<br>')))
        } else for (const c of n.childNodes)
          if ('tagName' in c && ['tr', 'thead', 'tbody', 'tfoot'].includes(c.tagName)) collect(c)
      }
      collect(node)
      const size = rows.reduce((max, row) => Math.max(row.length, max), 0)
      if (!size) return ''
      if (size * rows.length > 100_000) throw Error(t('A tabela HTML é grande demais para a conversão.'))
      const caption = node.childNodes.find(n => 'tagName' in n && n.tagName === 'caption')
      const border = Array.from({ length: size }, () => '---')
      rows.splice(1, 0, border)
      return '\n\n' + (caption ? child(caption).trim() + '\n\n' : '') +
        rows.map(row => '| ' + border.map((_, i) => row[i] ?? '').join(' | ') + ' |').join('\n') + '\n\n'
    }
    const content = node.childNodes.map(child).join('')
    const value = content.trim()
    if (tag === 'a') return link(node, value)
    if (!value) return content ? ' ' : ''
    if (blocks.has(tag)) return '\n\n' + value + '\n\n'
    if (/^h[1-6]$/.test(tag)) return '\n\n' + '#'.repeat(Number(tag[1])) + ' ' + value + '\n\n'
    if (tag === 'blockquote') return '\n\n' + value.replace(/^/gm, '> ') + '\n\n'
    const marker = ['b', 'strong'].includes(tag) ? '**' : ['i', 'em'].includes(tag) ? '*' :
      ['del', 's', 'strike'].includes(tag) ? '~~' : ''
    return marker ? content.replace(value, () => marker + value + marker) : content
  }
  const markdown = render(body).trim().replace(/\n(?:[ \t]*\n){2,}/g, '\n\n')
  return metadata + markdown + '\n'
}
