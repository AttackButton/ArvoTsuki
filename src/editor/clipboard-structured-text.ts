import { DOMParser as ModelParser, Fragment, Slice, type ResolvedPos } from '@tiptap/pm/model'
import type { Nodes } from 'mdast'
import { documentFromMarkdownBlocks, markdownBlocks } from './codec'
import { frontMatterEnd } from '../shared/markdown-frontmatter'
import { joplinResourceId } from '../shared/joplin-resource'
import { pastedMediaSlice, type PasteCards } from './pasted-youtube'
import { parseClipboardTableText } from './clipboard-table-text'
import { textTableSlice } from './text-table-slice'
import { safeLink, sanitizeClipboardHTML } from './schema'
import type { TablePasteWidths } from './table-paste-width'

// Confirm candidates with the GFM parser so fenced code and literal pipes stay text.
export function hasTableDelimiter(source: string) {
  return /[|:]/.test(source) && /^[\t >]*\|?[\t ]*:?-+:?[\t ]*(?:\||\r?$)/m.test(source)
}

// Obsidian's source view and other CodeMirror editors can supply highlighted
// lines without a plain-text alternative. Recover the line breaks the editor
// uses, and leave rendered tables and ordinary code samples on their HTML path.
export function markdownTableSource(html: string, plain: string) {
  if (hasTableDelimiter(plain) || !/\b(?:cm-line|CodeMirror-line|CodeMirror-code|language-markdown)\b/i.test(html) ||
      /<table\b|\bdata-pm-slice\s*=/i.test(html)) return plain
  const template = document.createElement('template')
  template.innerHTML = html
  for (const el of template.content.querySelectorAll('style,script')) el.remove()
  for (const br of template.content.querySelectorAll('br')) br.replaceWith('\n')
  const lines = [...template.content.querySelectorAll('.cm-line, .CodeMirror-line')]
  const source = (lines.length ? lines.map(line => line.textContent.replace(/\n$/, '')).join('\n') :
    template.content.querySelector('pre.language-markdown,code.language-markdown,.CodeMirror-code')?.textContent ?? '')
    .replaceAll('\u00a0', ' ')
  const compact = (s: string) => s.replace(/\s/g, '')
  if (!hasTableDelimiter(source) || compact(source) !== compact(template.content.textContent) ||
      plain && compact(plain) !== compact(source)) return plain
  return source
}

export function pastedMarkdownBlocks(source: string, autoLinkWebUrls = true) {
  const blocks = markdownBlocks(source)
  // GFM assigns HTTP to a literal www address. Match plain-text paste while
  // retaining the protocol in explicitly written Markdown destinations.
  function visit(node: Nodes, inCell = false) {
    if (node.type === 'link' && /^http:\/\/www\./i.test(node.url)) {
      const start = node.position?.start.offset
      if (start !== undefined && source.slice(start, start + 4).toLowerCase() === 'www.')
        node.url = 'https:' + node.url.slice(5)
    } else if ('children' in node) {
      for (const [i, child] of node.children.entries()) {
        const cell = inCell || node.type === 'tableCell'
        // GFM detects bare URLs even inside list items and table cells. Keep
        // explicit [label](url) and <url> destinations intact.
        if (!autoLinkWebUrls && child.type === 'link' && child.position &&
            /^(?:https?:\/\/|www\.)/i.test(source.slice(child.position.start.offset, child.position.end.offset))) {
          node.children[i] = { type: 'text', value: source.slice(child.position.start.offset, child.position.end.offset) }
          continue
        }
        // A vault-relative link has no target in this notebook. Keep its
        // Markdown spelling editable inside the cell, including its destination.
        if (cell && child.type === 'link' && child.url && !safeLink(child.url) &&
            !/^(?:[a-z][\w+.-]*:|\/\/)/i.test(child.url) && !joplinResourceId(child.url) &&
            child.children.every(inline => inline.type !== 'image' && inline.type !== 'imageReference')) {
          node.children[i] = { type: 'text', value: source.slice(child.position!.start.offset!, child.position!.end.offset!) }
        } else visit(child, cell)
      }
    }
  }
  if (!autoLinkWebUrls || /www\./i.test(source) || source.includes('](') && hasTableDelimiter(source)) blocks.forEach(block => visit(block))
  return blocks
}

const taskPrefix = /^[\t >]*(?:[-+*]|\d+[.)])[\t ]+\[[ xX]\](?:\s|$)/m
const taskHTML = /<[\w-]+\b[^>]*(?:\b(?:type|role)\s*=\s*["']?checkbox\b|\bjoplin-checklist\b|\bdata-task-checked\s*=|\bdata-type\s*=\s*["']?taskList\b)/i
const tableHTML = /<(?:table|tr)\b/i
const richBlock = /^\s*<(?:div|ul|ol|table|thead|tbody|tfoot|tr)\b/i

function containsStructure(node: Nodes): boolean {
  return node.type === 'table' || node.type === 'inlineMath' || node.type === 'blockMath' ||
    node.type === 'listItem' && node.checked != null ||
    node.type === 'html' && richBlock.test(node.value) && (tableHTML.test(node.value) || taskHTML.test(node.value)) ||
    ('children' in node && node.children.some(containsStructure))
}

function tabSeparatedTable(source: string, context: ResolvedPos, autoLinkWebUrls: boolean) {
  const rows = parseClipboardTableText(source)
  if (rows) return textTableSlice(rows, context.doc.type.schema, autoLinkWebUrls)
}

export function structuredTextSlice(data: DataTransfer, context: ResolvedPos, cards: PasteCards | null,
  tableWidths?: () => TablePasteWidths, autoLinkWebUrls = cards?.autoLinkWebUrls !== false) {
  const explicitMarkdown = data.getData('text/markdown') || data.getData('text/x-markdown')
  const plain = data.getData('text/plain')
  const html = data.getData('text/html')
  const source = explicitMarkdown || markdownTableSource(html, plain)
  if (!source) return
  const onlyMarkdown = !!explicitMarkdown && !plain && !html
  const math = (!html || !!explicitMarkdown) && source.indexOf('$') !== source.lastIndexOf('$')
  const markdown = math || onlyMarkdown || hasTableDelimiter(source) || taskPrefix.test(source) || taskHTML.test(source) || tableHTML.test(source)
  if (!markdown && !source.includes('\t')) return
  if (/<table\b|\bdata-pm-slice\s*=/i.test(html) || taskHTML.test(html)) return
  if (!explicitMarkdown && /<pre\b/i.test(html) && !/language-markdown|CodeMirror-(?:code|line)|cm-line/i.test(html)) return
  if (markdown) {
    const metadataEnd = frontMatterEnd(source)
    const body = source.slice(metadataEnd)
    const blocks = pastedMarkdownBlocks(body, autoLinkWebUrls)
    if (onlyMarkdown || blocks.some(containsStructure)) {
      const { schema } = context.doc.type
      const content = metadataEnd ? [schema.node('rawMarkdown', { source: source.slice(0, metadataEnd) })] : []
      const measured = tableHTML.test(body) ? tableWidths?.() : undefined
      const widths = blocks.length === 1 && !metadataEnd ? measured : { block: measured?.block }
      let firstMarkdown = 0
      function appendMarkdown(end: number) {
        if (end > firstMarkdown) content.push(...documentFromMarkdownBlocks(body, blocks.slice(firstMarkdown, end), schema).content.content)
      }
      for (const [i, block] of blocks.entries()) {
        if (block.type !== 'html' || !richBlock.test(block.value) || /<(?:img|iframe|video|audio|object)\b/i.test(block.value)) continue
        const table = tableHTML.test(block.value)
        if (!table && !taskHTML.test(block.value)) continue
        const raw = /^\s*<(?:thead|tbody|tfoot|tr)\b/i.test(block.value) ? '<table>' + block.value + '</table>' : block.value
        const template = document.createElement('template')
        template.innerHTML = sanitizeClipboardHTML(raw, widths)
        if (!template.content.querySelector('table,ul[data-type="taskList"],li[data-task-checked]')) continue
        appendMarkdown(i)
        content.push(...ModelParser.fromSchema(schema).parse(template.content).content.content)
        firstMarkdown = i + 1
      }
      appendMarkdown(blocks.length)
      // Explicit table-to-text conversion needs the actual labels and URLs
      // before a standalone link is promoted to a media card.
      const fragment = Fragment.fromArray(content)
      return cards === null ? new Slice(fragment, 0, 0) : pastedMediaSlice(fragment, schema, cards)
    }
  }
  if (!html) return tabSeparatedTable(source, context, autoLinkWebUrls)
}
