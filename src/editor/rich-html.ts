import { t } from '../i18n'
import type { JSONContent } from '@tiptap/core'
import { isLibraryId } from '../shared/note-link'
import { escapeHTML } from '../shared/escape-html'
import { avKind, avSource } from '../shared/av-media'
import { readMediaFigure } from './media-file'
import { readDocumentFigure } from './document-file'
import { readWebsiteFigure } from './website-card'
import { webAddress } from '../shared/web-links'
import { documentFormat, documentSource } from '../shared/document-file'
import { projectSource } from '../shared/project-file'
import { isPlaybackMode } from '../shared/playback-mode'
import { attachmentSourceURL } from '../shared/media-source-url'
import { attachmentId } from '../shared/attachment-identity'
import { readDocumentId } from './attachment-node'
import {
  allowedStyle,
  canonicalImage,
  readYoutubeFigureAttrs,
  safeImage,
  safeLink,
  thumbnailURL,
  videoURL,
  youtubeCardAttrs,
} from './schema'
import { decodeListFormat, isBulletStyle, isNumberStyle, markerStyleFromHTML } from '../shared/list-format'
import { isNumberPrefix, numberPrefixFromHTML } from '../shared/number-prefix'
import { figureSizeNames, imageSizeNames, mediaSizeHTML, readMediaSize, type SizeMode } from './media-size-attributes'
import { TABLE_LIMITS, validTableSize } from '../shared/table'
import { normalizeLegacyTableColor, normalizeTableColor } from '../shared/cell-color'
import { cellRotation, hiddenBorderMask, isCellVerticalAlign, isHiddenDividers, isVisualGroup } from '../shared/table-appearance'
import { signedIndentAttribute, validIntegerAttribute } from './integer-attribute'
import { MAX_INDENT_LEVEL } from './list-depth'
import { readFootnoteElement, validFootnoteId } from './footnote-reference'
import { readInlineTagElement } from './inline-tag'
import { mathAttributeNames, readMathElement, validMathOptions, validTex } from '../shared/markdown-math'
import { isInlineTagPath } from '../shared/inline-tag'
import { decodeHeadMarkerSpace, decodeMarkerGutter, parseMarkerWidth, validMarkerWidth } from './marker-gutter'

export type Mark = NonNullable<JSONContent['marks']>[number]
export function unsupported(): never {
  throw new Error(t('Representação fora do subconjunto editável.'))
}
function attrs(el: Element, names: string[]) {
  if (el.getAttributeNames().some((a) => !names.includes(a))) unsupported()
}
function sourceAttribute(src: string, value: unknown) {
  if (value == null) return ''
  const sourceUrl = attachmentSourceURL(src, value)
  if (!sourceUrl) return unsupported()
  return ' data-source-url="' + escapeHTML(sourceUrl) + '"'
}
function documentAttribute(src: string, documentId: string | null | undefined) {
  if (documentId == null) return ''
  const id = attachmentId(src, documentId)
  if (!id) return unsupported()
  return ' data-document-id="' + id + '"'
}
function playbackAttribute(value: unknown) {
  if (value == null) return ''
  if (!isPlaybackMode(value)) return unsupported()
  return ' data-playback-mode="' + value + '"'
}
function sizeAttributes(attrs: Record<string, unknown>, mode: SizeMode) {
  const dimensions = mediaSizeHTML(attrs, mode)
  if (!dimensions) return unsupported()
  return Object.entries(dimensions).map(([key, value]) => ' ' + key + '="' + value + '"').join('')
}
function integerAttribute(el: Element, name: string, fallback = 0): number {
  const value = el.getAttribute(name)
  if (value === null) return fallback
  if (!validIntegerAttribute(value, signedIndentAttribute(el, name))) return unsupported()
  return Number(value)
}
function approvedStyles(el: Element, keys: string[]) {
  const found: Record<string, string> = {}
  const source = el.getAttribute('style') ?? ''
  for (const declaration of source.split(';').filter((d) => d.trim())) {
    const [property, value, ...rest] = declaration.split(':')
    const k = property.trim().toLowerCase()
    const v = allowedStyle(k, value ?? '', el.matches('td,th'))
    if (!keys.includes(k) || !v || rest.length) unsupported()
    found[k] = v
  }
  return found
}
const nativeMarks: Record<string, string> = {
  b: 'bold',
  strong: 'bold',
  i: 'italic',
  em: 'italic',
  u: 'underline',
  del: 'strike',
  s: 'strike',
  code: 'code',
}
export function elementMark(el: Element): Mark {
  const tag = el.tagName.toLowerCase()
  if (nativeMarks[tag]) {
    attrs(el, [])
    return { type: nativeMarks[tag] }
  }
  if (tag === 'a') {
    attrs(el, ['href', 'title'])
    const href = el.getAttribute('href') ?? ''
    if (!safeLink(href)) unsupported()
    return { type: 'link', attrs: { href, title: el.getAttribute('title') } }
  }
  if (tag === 'mark') {
    attrs(el, ['style', 'data-color'])
    const style = approvedStyles(el, ['background-color'])
    const color = el.getAttribute('data-color') ?? style['background-color']
    if (color && !allowedStyle('background-color', color)) unsupported()
    return {
      type: 'highlight',
      attrs: { color: color ? allowedStyle('background-color', color) : null },
    }
  }
  if (tag === 'span') {
    if (el.getAttribute('data-notarium-no-auto-link') === 'true') {
      attrs(el, ['data-notarium-no-auto-link'])
      return { type: 'noAutoLink' }
    }
    attrs(el, ['style'])
    const styles = approvedStyles(el, ['color', 'font-family', 'font-size'])
    const attributes: Record<string, string> = {}
    if (styles.color) attributes.color = styles.color
    if (styles['font-family']) attributes.fontFamily = styles['font-family']
    if (styles['font-size']) attributes.fontSize = styles['font-size']
    return { type: 'textStyle', attrs: attributes }
  }
  return unsupported()
}

export function inlineHTML(el: Node, marks: Mark[] = []): JSONContent[] {
  if (el.nodeType === 3) return el.textContent ? [{ type: 'text', text: el.textContent, marks }] : []
  if (!(el instanceof Element)) return unsupported()
  const tag = el.tagName.toLowerCase()
  if (tag === 'br') {
    attrs(el, [])
    return [{ type: 'hardBreak', marks }]
  }
  if (tag === 'span' && el.hasAttribute('data-notarium-tag')) {
    attrs(el, ['data-notarium-tag'])
    const data = readInlineTagElement(el)
    if (!data) return unsupported()
    return [{ type: 'inlineTag', attrs: { ...data }, marks }]
  }
  if (tag === 'span' && el.hasAttribute('data-notarium-math')) {
    attrs(el, mathAttributeNames)
    const data = readMathElement(el)
    if (!data) return unsupported()
    return [{ type: 'inlineMath', attrs: data, marks }]
  }
  if (tag === 'sup') {
    attrs(el, ['data-footnote-id', 'data-footnote-text'])
    const footnote = readFootnoteElement(el)
    if (!footnote) return unsupported()
    return [{ type: 'footnoteReference', attrs: { ...footnote }, marks }]
  }
  if (tag === 'img') {
    attrs(el, ['src', 'alt', 'title', ...imageSizeNames, 'data-document-id', 'data-source-url', 'data-playback-mode'])
    const src = canonicalImage(el.getAttribute('src') ?? '')
    if (!safeImage(src)) return unsupported()
    const documentId = readDocumentId(el, src)
    if (documentId === undefined) return unsupported()
    const sourceUrl = attachmentSourceURL(src, el.getAttribute('data-source-url'))
    if (el.hasAttribute('data-source-url') && !sourceUrl) return unsupported()
    const size = readMediaSize(el, 'image')
    if (!size) return unsupported()
    const playbackMode = el.getAttribute('data-playback-mode')
    if (playbackMode !== null && !isPlaybackMode(playbackMode)) return unsupported()
    return [
      {
        type: 'image',
        attrs: { src, alt: el.getAttribute('alt'), title: el.getAttribute('title'), ...size, documentId, sourceUrl, playbackMode },
        marks,
      },
    ]
  }
  const mark = elementMark(el)
  if (
    marks.some((m) => m.type === mark.type) ||
    ((mark.type === 'code' || marks.some((m) => m.type === 'code')) && marks.length)
  )
    unsupported()
  return [...el.childNodes].flatMap((child) => inlineHTML(child, [...marks, mark]))
}
function blockChildren(el: Element) {
  return [...el.childNodes]
    .filter((n) => n.nodeType !== 3 || n.textContent?.trim())
    .map((n) => {
      if (!(n instanceof Element)) return unsupported()
      return readBlockElement(n)
    })
}

function tableElements(el: Element, tags: string[]) {
  const elements: Element[] = []
  for (const child of el.childNodes) {
    if (child.nodeType === 3 && !child.textContent?.trim()) continue
    if (!(child instanceof Element) || !tags.includes(child.tagName)) return unsupported()
    elements.push(child)
  }
  return elements
}

function tableInteger(value: string, minimum: number, maximum: number) {
  const number = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < minimum || number > maximum)
    return unsupported()
  return number
}

function cellBlocks(el: Element): JSONContent[] {
  const blocks: JSONContent[] = []
  let inline: JSONContent[] = []
  function flushInline() {
    if (inline.length) blocks.push({ type: 'paragraph', content: inline })
    inline = []
  }
  const blockTags = 'p,h1,h2,h3,h4,h5,h6,blockquote,pre,ul,ol,div,hr,figure,table'
  const hasBlocks = [...el.children].some(child => child.matches(blockTags))
  for (const child of el.childNodes) {
    if (child instanceof Element && child.matches(blockTags)) {
      flushInline()
      blocks.push(readBlockElement(child))
    } else if (!(hasBlocks && !inline.length && child.nodeType === 3 && !child.textContent?.trim())) {
      inline.push(...inlineHTML(child))
    }
  }
  flushInline()
  return blocks.length ? blocks : [{ type: 'paragraph' }]
}

function readTable(el: Element): JSONContent {
  attrs(el, ['data-table-width', 'data-table-indent', 'data-table-id', 'data-hidden-dividers'])
  const hiddenDividers = el.getAttribute('data-hidden-dividers')
  if (hiddenDividers !== null && !isHiddenDividers(hiddenDividers)) return unsupported()
  const tableId = el.getAttribute('data-table-id')?.toLowerCase() ?? null
  if (tableId !== null && !isLibraryId(tableId)) return unsupported()
  const width = el.getAttribute('data-table-width')
  const tableWidth = width === null ? null : tableInteger(width, 1, TABLE_LIMITS.maxSize)
  const tableIndent = tableInteger(el.getAttribute('data-table-indent') ?? '0', 0, MAX_INDENT_LEVEL)
  const rows = tableElements(el, ['THEAD', 'TBODY', 'TFOOT', 'TR']).flatMap(section => {
    if (section.tagName === 'TR') return [section]
    attrs(section, [])
    return tableElements(section, ['TR'])
  })
  const occupiedUntil: number[] = []
  let columns = 0
  if (!validTableSize(rows.length, 1)) return unsupported()
  const content = rows.map((row, r) => {
    attrs(row, ['data-row-height'])
    const height = row.getAttribute('data-row-height')
    const rowHeight = height === null ? null : tableInteger(height, 1, TABLE_LIMITS.maxSize)
    let column = 0
    const cells = tableElements(row, ['TH', 'TD']).map(cell => {
      attrs(cell, ['colspan', 'rowspan', 'data-colwidth', 'align', 'style', 'bgcolor', 'valign',
        'data-valign', 'data-cell-rotation', 'data-hidden-borders', 'data-visual-group'])
      const styles = approvedStyles(cell, ['background-color', 'vertical-align'])
      const legacyVertical = cell.getAttribute('valign')?.toLowerCase()
      if (legacyVertical !== undefined && !isCellVerticalAlign(legacyVertical)) return unsupported()
      const vertical = cell.getAttribute('data-valign') ?? styles['vertical-align'] ?? legacyVertical ?? 'top'
      if (!isCellVerticalAlign(vertical)) return unsupported()
      const verticalAlign = vertical === 'top' ? null : vertical
      const rotation = cellRotation(cell.getAttribute('data-cell-rotation'))
      if (cell.hasAttribute('data-cell-rotation') && rotation === null) return unsupported()
      const hiddenBorders = hiddenBorderMask(cell.getAttribute('data-hidden-borders') ?? '0')
      if (hiddenBorders === null) return unsupported()
      const visualGroup = cell.getAttribute('data-visual-group')
      if (visualGroup !== null && !isVisualGroup(visualGroup)) return unsupported()
      const legacy = normalizeLegacyTableColor(cell.getAttribute('bgcolor'))
      if (cell.hasAttribute('bgcolor') && !legacy) return unsupported()
      const backgroundColor = styles['background-color'] ?? legacy
      const colspan = tableInteger(cell.getAttribute('colspan') ?? '1', 1, TABLE_LIMITS.columns)
      const rowspan = tableInteger(cell.getAttribute('rowspan') ?? '1', 1, rows.length - r)
      while (occupiedUntil[column] > r) column++
      if (!validTableSize(rows.length, column + colspan)) return unsupported()
      for (let i = 0; i < colspan; i++, column++) {
        if (occupiedUntil[column] > r) return unsupported()
        occupiedUntil[column] = r + rowspan
      }
      const align = cell.getAttribute('align')
      if (align !== null && !['left', 'center', 'right'].includes(align)) return unsupported()
      const widths = cell.getAttribute('data-colwidth')
      const colwidth = widths === null ? null : widths.split(',').map(v => tableInteger(v, 0, TABLE_LIMITS.maxSize))
      if (colwidth && (colwidth.length !== colspan || !colwidth.some(Boolean))) return unsupported()
      return { type: cell.tagName === 'TH' ? 'tableHeader' : 'tableCell',
        attrs: { colspan, rowspan, colwidth, align, backgroundColor, verticalAlign, rotation, hiddenBorders, visualGroup },
        content: cellBlocks(cell) }
    })
    if (r === 0) columns = occupiedUntil.length
    if (!columns || occupiedUntil.length !== columns || occupiedUntil.some(until => until <= r)) return unsupported()
    return { type: 'tableRow', attrs: { rowHeight }, content: cells }
  })
  return { type: 'table', attrs: { tableWidth, tableIndent, tableId, hiddenDividers }, content }
}

function readBlockElement(el: Element): JSONContent {
  const tag = el.tagName.toLowerCase()
  if (tag === 'div' && el.hasAttribute('data-notarium-math')) {
    attrs(el, mathAttributeNames)
    const data = readMathElement(el)
    if (!data) return unsupported()
    return { type: 'blockMath', attrs: data }
  }
  if (tag === 'table') return readTable(el)
  if (/^(p|h[1-6])$/.test(tag)) {
    attrs(el, ['data-indent', 'style', tag === 'p' ? 'data-fold-group' : 'data-heading-id'])
    const headingId = el.getAttribute('data-heading-id')
    if (headingId !== null && !isLibraryId(headingId)) return unsupported()
    const foldGroup = el.getAttribute('data-fold-group')
    if (foldGroup !== null && !isLibraryId(foldGroup)) return unsupported()
    const style = approvedStyles(el, ['text-align'])
    return {
      type: tag === 'p' ? 'paragraph' : 'heading',
      attrs: {
        indent: integerAttribute(el, 'data-indent'),
        textAlign: style['text-align'] ?? null,
        ...(tag === 'p' ? { foldGroup: foldGroup?.toLowerCase() ?? null }
          : { level: +tag[1], headingId: headingId?.toLowerCase() ?? null }),
      },
      content: [...el.childNodes].flatMap((n) => inlineHTML(n)),
    }
  }
  if (tag === 'figure' && el.getAttribute('data-notarium') === 'website') {
    const site = readWebsiteFigure(el)
    if (!site) return unsupported()
    attrs(el, ['data-notarium', 'data-half-size', ...figureSizeNames])
    attrs(el.firstElementChild!, ['href'])
    return { type: 'websiteCard', attrs: site }
  }
  if (tag === 'figure' && el.getAttribute('data-notarium') === 'document') {
    const file = readDocumentFigure(el)
    if (!file) return unsupported()
    attrs(el, ['data-notarium', 'data-document-id', 'data-source-url', 'data-half-size', ...figureSizeNames])
    attrs(el.firstElementChild!, ['href'])
    return { type: 'documentFile', attrs: file }
  }
  if (tag === 'figure' && el.getAttribute('data-notarium') === 'media') {
    const media = readMediaFigure(el)
    if (!media) return unsupported()
    attrs(el, ['data-notarium', 'data-document-id', 'data-source-url', 'data-loop', 'data-playback-mode', ...figureSizeNames])
    attrs(el.firstElementChild!, ['href'])
    return { type: 'mediaFile', attrs: { ...media } }
  }
  if (tag === 'figure' && el.hasAttribute('data-video-id')) {
    attrs(el, ['data-video-id', 'data-resume'])
    const figure = readYoutubeFigureAttrs(el)
    if (!figure) return unsupported()
    const { videoId: id, resume } = figure
    const link = el.firstElementChild
    const img = link?.firstElementChild
    if (
      el.childNodes.length !== 1 ||
      link?.tagName !== 'A' ||
      link.childNodes.length !== 1 ||
      img?.tagName !== 'IMG'
    )
      return unsupported()
    attrs(link, ['href'])
    attrs(img, ['src', 'alt', ...imageSizeNames])
    const size = readMediaSize(img, 'image')
    if (!size) return unsupported()
    const href = link.getAttribute('href') ?? ''
    const card = youtubeCardAttrs(id, href, img.getAttribute('alt') ?? 'Vídeo do YouTube')
    if (href !== videoURL(id, card.start) || img.getAttribute('src') !== thumbnailURL(id))
      return unsupported()
    return {
      type: 'youtubeCard',
      attrs: { ...card, resume, ...size },
    }
  }
  if (tag === 'div' && el.getAttribute('data-notarium') === 'unmarked-item') {
    attrs(el, ['data-notarium', 'data-item-indent', 'data-line-indent', 'data-marker-gutter', 'data-head-marker-space'])
    const markerGutter = el.getAttribute('data-marker-gutter')
    if (markerGutter !== null && !decodeMarkerGutter(markerGutter)) return unsupported()
    const headMarkerSpace = el.getAttribute('data-head-marker-space')
    if (headMarkerSpace !== null && !decodeHeadMarkerSpace(headMarkerSpace)) return unsupported()
    const children = blockChildren(el)
    if (children[0]?.type !== 'paragraph' && children[0]?.type !== 'heading') return unsupported()
    return {
      type: 'unmarkedItem',
      attrs: {
        itemIndent: integerAttribute(el, 'data-item-indent'),
        lineIndent: integerAttribute(el, 'data-line-indent'),
        markerGutter,
        ...(headMarkerSpace && { headMarkerSpace }),
      },
      content: children,
    }
  }
  if (tag === 'hr') {
    attrs(el, [])
    return { type: 'horizontalRule' }
  }
  if (tag === 'blockquote') {
    attrs(el, [])
    return { type: 'blockquote', content: blockChildren(el) }
  }
  if (tag === 'pre') {
    attrs(el, ['data-type'])
    if (el.childNodes.length !== 1 || el.firstElementChild?.tagName !== 'CODE') return unsupported()
    const code = el.firstElementChild
    attrs(code, ['data-language'])
    if (code.children.length) return unsupported()
    if (el.hasAttribute('data-type')) {
      if (el.getAttribute('data-type') !== 'raw-markdown' || code.hasAttributes()) return unsupported()
      return { type: 'rawMarkdown', attrs: { source: code.textContent ?? '' } }
    }
    return {
      type: 'codeBlock',
      attrs: { language: code.getAttribute('data-language') },
      content: code.textContent ? [{ type: 'text', text: code.textContent }] : [],
    }
  }
  if (tag === 'ul' || tag === 'ol') {
    attrs(el, [tag === 'ul' ? 'data-type' : 'start', 'data-list-format', 'data-marker-width'])
    const format = el.getAttribute('data-list-format')
    if (format !== null && (el.hasAttribute('data-type') || !decodeListFormat(format))) unsupported()
    const type = el.getAttribute('data-type')
    if (type && type !== 'taskList') unsupported()
    const markerWidth = parseMarkerWidth(el.getAttribute('data-marker-width'))
    if (el.hasAttribute('data-marker-width') && (markerWidth === null || type !== null)) unsupported()
    const nodes = blockChildren(el)
    if (!nodes.length || nodes.some((n) => n.type !== (type === 'taskList' ? 'taskItem' : 'listItem')))
      unsupported()
    return {
      type: tag === 'ol' ? 'orderedList' : (type ?? 'bulletList'),
      attrs: {
        ...(tag === 'ol' && { start: integerAttribute(el, 'start', 1) }),
        ...(format && { listFormat: format }), ...(markerWidth !== null && { markerWidth }),
      },
      content: nodes,
    }
  }
  if (tag === 'li') {
    attrs(el, ['data-checked', 'data-task-checked', 'data-item-indent', 'data-line-indent', 'data-marker-style', 'data-number-prefix'])
    const markerStyle = markerStyleFromHTML(el)
    if (el.hasAttribute('data-marker-style') && !markerStyle) unsupported()
    const numberPrefix = numberPrefixFromHTML(el)
    if (el.hasAttribute('data-number-prefix') && !numberPrefix) unsupported()
    const checked = el.getAttribute('data-checked')
    if (checked !== null && !['true', 'false'].includes(checked)) unsupported()
    const taskChecked = el.getAttribute('data-task-checked')
    if (taskChecked !== null && (checked !== null || !['true', 'false'].includes(taskChecked))) unsupported()
    const input = el.firstElementChild?.firstChild
    if (input instanceof Element && input.tagName === 'INPUT') {
      const state = checked ?? taskChecked
      attrs(input, ['type', 'disabled', 'checked'])
      if (state === null || input.getAttribute('type') !== 'checkbox' || !input.hasAttribute('disabled') ||
          input.hasAttribute('checked') !== (state === 'true')) unsupported()
      input.remove()
    }
    const children = blockChildren(el)
    if (children[0]?.type !== 'paragraph' && children[0]?.type !== 'heading') unsupported()
    return {
      type: checked === null ? 'listItem' : 'taskItem',
      attrs: {
        itemIndent: integerAttribute(el, 'data-item-indent'),
        lineIndent: integerAttribute(el, 'data-line-indent'),
        ...(checked !== null && { checked: checked === 'true' }),
        ...(taskChecked !== null && { taskChecked: taskChecked === 'true' }),
        ...(markerStyle && { markerStyle }),
        ...(numberPrefix && { numberPrefix }),
      },
      content: children,
    }
  }
  return unsupported()
}
export function parseRichBlock(source: string) {
  const template = document.createElement('template')
  template.innerHTML = source.trim()
  if (template.content.childNodes.length !== 1 || !template.content.firstElementChild)
    return unsupported()
  const el = template.content.firstElementChild
  if (el.tagName === 'IMG') return { type: 'paragraph', content: inlineHTML(el) }
  return readBlockElement(el)
}

export function wrapMark(value: string, mark: Mark) {
  const a = mark.attrs ?? {}
  const simple: Record<string, string> = {
    bold: 'strong',
    italic: 'em',
    strike: 's',
    underline: 'u',
    code: 'code',
  }
  if (simple[mark.type]) return '<' + simple[mark.type] + '>' + value + '</' + simple[mark.type] + '>'
  if (mark.type === 'noAutoLink') return '<span data-notarium-no-auto-link="true">' + value + '</span>'
  if (mark.type === 'link' && safeLink(a.href))
    return (
      '<a href="' +
      escapeHTML(a.href) +
      '"' +
      (a.title != null ? ' title="' + escapeHTML(a.title) + '"' : '') +
      '>' +
      value +
      '</a>'
    )
  if (mark.type === 'highlight') {
    if (a.color && !allowedStyle('background-color', a.color)) unsupported()
    return (
      '<mark' +
      (a.color ? ' style="background-color:' + allowedStyle('background-color', a.color) + '"' : '') +
      '>' +
      value +
      '</mark>'
    )
  }
  if (mark.type === 'textStyle') {
    const styles = [
      ['color', a.color],
      ['font-family', a.fontFamily],
      ['font-size', a.fontSize],
    ].filter(([, v]) => v)
    const style = styles
      .map(([k, v]) => {
        const approved = allowedStyle(k, v)
        if (!approved) return unsupported()
        return k + ':' + approved
      })
      .join(';')
    return '<span style="' + style + '">' + value + '</span>'
  }
  return unsupported()
}
function itemIndentAttributes({
  itemIndent = 0,
  lineIndent = 0,
}: NonNullable<JSONContent['attrs']>, unmarked = false): string {
  if (!Number.isSafeInteger(itemIndent) || (!unmarked && itemIndent < 0) || !Number.isSafeInteger(lineIndent))
    return unsupported()
  return (
    (itemIndent ? ' data-item-indent="' + itemIndent + '"' : '') +
    (lineIndent ? ' data-line-indent="' + lineIndent + '"' : '')
  )
}
function listAttributes({ listFormat, markerWidth }: NonNullable<JSONContent['attrs']>) {
  if (listFormat != null && !decodeListFormat(listFormat)) return unsupported()
  if (markerWidth != null && !validMarkerWidth(markerWidth)) return unsupported()
  return (listFormat != null ? ' data-list-format="' + listFormat + '"' : '') +
    (markerWidth != null ? ' data-marker-width="' + markerWidth + '"' : '')
}
export function writeRich(node: JSONContent, leadingCheck?: boolean): string {
  const a = node.attrs ?? {}
  const checked = node.type === 'taskItem' ? !!a.checked : node.type === 'listItem' ? a.taskChecked : null
  const content = (node.content ?? []).map((child, i) => writeRich(child, i === 0 ? checked : undefined)).join('')
  let html: string
  switch (node.type) {
    case 'inlineMath':
    case 'blockMath': {
      const block = node.type === 'blockMath'
      if (!validTex(a.tex, block) || !validMathOptions(a)) return unsupported()
      const tag = block ? 'div' : 'span'
      const graph = a.graph == null ? '' : ' data-graph="' + escapeHTML(a.graph) + '"'
      const size = a.size == null ? '' : ' data-math-size="' + a.size + '"'
      const align = a.align == null ? '' : ' data-math-align="' + a.align + '"'
      const background = a.background == null ? '' : ' data-math-background="' + a.background + '"'
      const tex = escapeHTML(a.tex)
      html = '<' + tag + ' data-notarium-math="' + (block ? 'block' : 'inline') + '" data-tex="' + tex + '"' +
        graph + size + align + background + '>' + tex + '</' + tag + '>'
      break
    }
    case 'table': {
      const width = a.tableWidth
      const indent = a.tableIndent ?? 0
      if (a.tableId != null && !isLibraryId(a.tableId)) return unsupported()
      if (a.hiddenDividers != null && !isHiddenDividers(a.hiddenDividers)) return unsupported()
      if (!Number.isInteger(indent) || indent < 0 || indent > MAX_INDENT_LEVEL) return unsupported()
      if (width != null && (!Number.isInteger(width) || width < 1 || width > TABLE_LIMITS.maxSize))
        return unsupported()
      html = '<table' + (a.tableId ? ' data-table-id="' + a.tableId + '"' : '') +
        (a.hiddenDividers ? ' data-hidden-dividers="' + a.hiddenDividers + '"' : '') +
        (width != null ? ' data-table-width="' + width + '"' : '') +
        (indent ? ' data-table-indent="' + indent + '"' : '') + '><tbody>' + content + '</tbody></table>'
      break
    }
    case 'tableRow': {
      const height = a.rowHeight
      if (height != null && (!Number.isInteger(height) || height < 1 || height > TABLE_LIMITS.maxSize))
        return unsupported()
      html = '<tr' + (height != null ? ' data-row-height="' + height + '"' : '') + '>' + content + '</tr>'
      break
    }
    case 'tableCell':
    case 'tableHeader': {
      const tag = node.type === 'tableHeader' ? 'th' : 'td'
      if (!Number.isInteger(a.colspan) || a.colspan < 1 || a.colspan > TABLE_LIMITS.columns ||
          !Number.isInteger(a.rowspan) || a.rowspan < 1 || a.rowspan > TABLE_LIMITS.rows) return unsupported()
      if (a.colwidth != null && (!Array.isArray(a.colwidth) || a.colwidth.length !== a.colspan ||
          !a.colwidth.some(Boolean) || a.colwidth.some(v => !Number.isInteger(v) || v < 0 || v > TABLE_LIMITS.maxSize)))
        return unsupported()
      if (a.align != null && !['left', 'center', 'right'].includes(a.align)) return unsupported()
      if (a.backgroundColor != null && normalizeTableColor(a.backgroundColor) !== a.backgroundColor) return unsupported()
      if (a.verticalAlign != null && a.verticalAlign !== 'middle' && a.verticalAlign !== 'bottom') return unsupported()
      if (a.rotation != null && a.rotation !== 90 && a.rotation !== 270) return unsupported()
      if (a.hiddenBorders != null && (!Number.isInteger(a.hiddenBorders) || a.hiddenBorders < 0 || a.hiddenBorders > 15)) return unsupported()
      if (a.visualGroup != null && !isVisualGroup(a.visualGroup)) return unsupported()
      const style = [a.backgroundColor && 'background-color:' + a.backgroundColor,
        a.verticalAlign && 'vertical-align:' + a.verticalAlign].filter(Boolean).join(';')
      html = '<' + tag + (a.colspan > 1 ? ' colspan="' + a.colspan + '"' : '') +
        (a.rowspan > 1 ? ' rowspan="' + a.rowspan + '"' : '') +
        (a.colwidth ? ' data-colwidth="' + a.colwidth.join(',') + '"' : '') +
        (a.align ? ' align="' + a.align + '"' : '') +
        (a.verticalAlign ? ' data-valign="' + a.verticalAlign + '"' : '') +
        (a.rotation ? ' data-cell-rotation="' + a.rotation + '"' : '') +
        (a.hiddenBorders ? ' data-hidden-borders="' + a.hiddenBorders + '"' : '') +
        (a.visualGroup ? ' data-visual-group="' + a.visualGroup + '"' : '') +
        (style ? ' style="' + style + '"' : '') + '>' + content + '</' + tag + '>'
      break
    }
    case 'paragraph':
    case 'heading': {
      const tag = node.type === 'heading' ? 'h' + a.level : 'p'
      if (!/^(p|h[1-6])$/.test(tag)) unsupported()
      const indent = a.indent ? ' data-indent="' + escapeHTML(String(a.indent)) + '"' : ''
      const align = a.textAlign
        ? ' style="text-align:' + allowedStyle('text-align', a.textAlign) + '"'
        : ''
      const input = leadingCheck == null ? '' : '<input type="checkbox" disabled' + (leadingCheck ? ' checked' : '') + '>'
      if (a.headingId && (node.type !== 'heading' || !isLibraryId(a.headingId))) unsupported()
      if (a.foldGroup != null && (node.type !== 'paragraph' || !isLibraryId(a.foldGroup))) unsupported()
      const anchor = a.headingId ? ' data-heading-id="' + a.headingId + '"' : ''
      const group = a.foldGroup ? ' data-fold-group="' + a.foldGroup + '"' : ''
      html = '<' + tag + indent + align + anchor + group + '>' + input + content + '</' + tag + '>'
      break
    }
    case 'text':
      html = escapeHTML(node.text ?? '')
      break
    case 'hardBreak':
      html = '<br>'
      break
    case 'inlineTag':
      if (!isLibraryId(a.id) || !isInlineTagPath(a.path)) return unsupported()
      html = '<span data-notarium-tag="' + a.id + '">#' + escapeHTML(a.path) + '</span>'
      break
    case 'footnoteReference':
      if (!validFootnoteId(a.id) || typeof a.text !== 'string') return unsupported()
      html = '<sup data-footnote-id="' + a.id + '" data-footnote-text="' + escapeHTML(a.text) + '"></sup>'
      break
    case 'image':
      if (!safeImage(a.src)) return unsupported()
      html =
        '<img src="' +
        escapeHTML(a.src) +
        '"' +
        (a.alt != null ? ' alt="' + escapeHTML(a.alt) + '"' : '') +
        (a.title != null ? ' title="' + escapeHTML(a.title) + '"' : '') +
        sizeAttributes(a, 'image') +
        documentAttribute(a.src, a.documentId) +
        sourceAttribute(a.src, a.sourceUrl) + playbackAttribute(a.playbackMode) +
        '>'
      break
    case 'rawMarkdown':
      html = '<pre data-type="raw-markdown"><code>' + escapeHTML(a.source) + '</code></pre>'
      break
    case 'codeBlock':
      html =
        '<pre><code' +
        (a.language ? ' data-language="' + escapeHTML(a.language) + '"' : '') +
        '>' +
        content +
        '</code></pre>'
      break
    case 'horizontalRule':
      html = '<hr>'
      break
    case 'listItem': {
      const style = a.markerStyle
      if (style != null && !isNumberStyle(style) && !isBulletStyle(style)) return unsupported()
      const attr = style ? ' data-marker-style="' + style + '"' : ''
      if (a.numberPrefix != null && (!isNumberPrefix(a.numberPrefix) || style != null && style !== 'decimal'))
        return unsupported()
      const prefix = a.numberPrefix ? ' data-number-prefix="' + a.numberPrefix + '"' : ''
      if (a.taskChecked != null && typeof a.taskChecked !== 'boolean') return unsupported()
      const check = a.taskChecked == null ? '' : ' data-task-checked="' + a.taskChecked + '"'
      html = '<li' + itemIndentAttributes(a) + attr + prefix + check + '>' + content + '</li>'
      break
    }
    case 'taskItem':
      html =
        '<li data-checked="' +
        Boolean(a.checked) +
        '"' +
        itemIndentAttributes(a) +
        '>' +
        content +
        '</li>'
      break
    case 'taskList':
      html = '<ul data-type="taskList">' + content + '</ul>'
      break
    case 'bulletList':
      html = '<ul' + listAttributes(a) + '>' + content + '</ul>'
      break
    case 'orderedList':
      html = '<ol start="' + (a.start ?? 1) + '"' + listAttributes(a) + '>' + content + '</ol>'
      break
    case 'websiteCard':
    case 'documentFile': {
      const website = node.type === 'websiteCard'
      if (typeof a.src !== 'string' || typeof a.name !== 'string' || !a.name.trim()) return unsupported()
      if (website ? !webAddress(a.src) : !documentSource(a.src) && !projectSource(a.src)) return unsupported()
      if (a.halfSize !== undefined && typeof a.halfSize !== 'boolean') return unsupported()
      const viewport = website || documentFormat(a.src) === 'pdf'
      if (a.halfSize && !viewport) return unsupported()
      html = '<figure data-notarium="' + (website ? 'website' : 'document') + '"' +
        (website ? '' : documentAttribute(a.src, a.documentId) + sourceAttribute(a.src, a.sourceUrl)) +
        (a.halfSize ? ' data-half-size="true"' : '') +
        sizeAttributes(a, viewport && !a.halfSize ? 'viewport' : 'none') +
        '><a href="' + escapeHTML(a.src) + '">' + escapeHTML(a.name) + '</a></figure>'
      break
    }
    case 'mediaFile':
      if (!avSource(a.src) || typeof a.name !== 'string' || !a.name.trim()) return unsupported()
      if (a.loop !== undefined && typeof a.loop !== 'boolean') return unsupported()
      html = '<figure data-notarium="media"' + documentAttribute(a.src, a.documentId) + sourceAttribute(a.src, a.sourceUrl) +
        (a.loop === false ? ' data-loop="false"' : '') +
        playbackAttribute(a.playbackMode) + sizeAttributes(a, avKind(a.src) === 'video' ? 'video' : 'none') +
        '><a href="' + escapeHTML(a.src) + '">' + escapeHTML(a.name) + '</a></figure>'
      break
    case 'youtubeCard': {
      const id = String(a.videoId)
      if (!/^[\w-]{11}$/.test(id)) return unsupported()
      if (a.resume !== undefined && typeof a.resume !== 'boolean') return unsupported()
      html =
        '<figure data-video-id="' + id + '"' +
        (a.resume === false ? ' data-resume="false"' : '') +
        '><a href="' +
        escapeHTML(videoURL(id, a.start)) +
        '"><img src="' +
        thumbnailURL(id) +
        '" alt="' +
        escapeHTML(a.title) + '"' +
        sizeAttributes(a, 'image') +
        '></a></figure>'
      break
    }
    case 'unmarkedItem':
      if (a.markerGutter != null && !decodeMarkerGutter(a.markerGutter)) return unsupported()
      if (a.headMarkerSpace != null && !decodeHeadMarkerSpace(a.headMarkerSpace)) return unsupported()
      html =
        '<div data-notarium="unmarked-item"' +
        itemIndentAttributes(a, true) +
        (a.markerGutter != null ? ' data-marker-gutter="' + a.markerGutter + '"' : '') +
        (a.headMarkerSpace != null ? ' data-head-marker-space="' + a.headMarkerSpace + '"' : '') +
        '>' +
        content +
        '</div>'
      break
    case 'blockquote':
      html = '<blockquote>' + content + '</blockquote>'
      break
    default:
      return unsupported()
  }
  return (node.marks ?? []).reduce(wrapMark, html)
}
