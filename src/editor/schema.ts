import { pdfDestination } from '../shared/pdf-link'
import { t } from '../i18n'
import { RetainedViews } from './retained-views'
import { ConfirmRemoval } from './confirm-removal'
import { Extension, InputRule, Mark, Node, mergeAttributes, type Attributes, type ExtensionConfig, type MarkConfig, type NodeConfig } from '@tiptap/core'
import { codeBlockView } from './code-block'
import { codeHighlighting } from './code-highlighting'
import { withTypingRules, type TypingPreferences } from './markdown-typing'
import { TypedTaskPrefix } from './typed-task-prefix'
import { TypedStarBullet } from './inline-markdown'
import { decodeListFormat, markerStyleFromHTML } from '../shared/list-format'
import { normalizeTableColor } from '../shared/cell-color'
import { cellRotation, hiddenBorderMask, isCellVerticalAlign, isHiddenDividers, isVisualGroup } from '../shared/table-appearance'
import { figureSizeAttributes, figureSizeNames, imageSizeNames, mediaSizeHTML, readMediaSize } from './media-size-attributes'
import { assetPath, assetURL } from '../shared/image-asset'
import { webImageURL } from '../shared/animated-image'
import { mediaStartTime, youtubeId, youtubeSegment } from '../shared/web-media'
import { attachmentSourceURL } from '../shared/media-source-url'
import { documentIdHTML, readDocumentId } from './attachment-node'
import { signedIndentAttribute, validIntegerAttribute } from './integer-attribute'
import { MAX_INDENT_LEVEL } from './list-depth'
import { decodeHeadMarkerSpace, decodeMarkerGutter, parseMarkerWidth } from './marker-gutter'
import { Plugin } from '@tiptap/pm/state'
import { DOMSerializer, type DOMOutputSpec, type Node as PMNode } from '@tiptap/pm/model'
import './media.css'
import { HeadingAnchors } from './heading-anchors'
import { HeadingLines } from './headings'
import { HeadingPrefix } from './heading-prefix'
import { HeadingFolding } from './heading-fold'
import { FoldProtection } from './fold-protection'
import { ParagraphFolding } from './paragraph-fold'
import { FootnoteReference, readFootnoteElement } from './footnote-reference'
import { InlineTag, readInlineTagElement } from './inline-tag'
import { InlineMath, BlockMath } from './math-node'
import { mathAttributeNames, readMathElement } from '../shared/markdown-math'
import { tableExtensions } from './tables'
import { pageImageView, type AnimationOptions } from './animated-image-view'
import { ImageProperties } from './image-properties'
import { MediaFile, readMediaFigure } from './media-file'
import { DocumentFile, readDocumentFigure, type DocumentViewOptions } from './document-file'
import { WebsiteCard, readWebsiteFigure, type WebsiteViewOptions } from './website-card'
import { isPlaybackMode } from '../shared/playback-mode'
import type { MediaPlaybackOptions } from './media-file-view'
import type { YoutubePlayback } from './youtube-playback'
import { youtubeResize } from './youtube-resize'
import { LineSelection } from './line-selection'
import { finishHighlight } from './highlight-selection'
import { withSelectionHistory } from './selection-history'
import { ClipboardIndentHighlight } from './clipboard-indent'
import StarterKit from '@tiptap/starter-kit'
import { ListItem, TaskItem, TaskList } from '@tiptap/extension-list'
import { listTaskAttribute } from './list-task-checkbox'
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import Image, { type ImageOptions } from '@tiptap/extension-image'
import DOMPurify from 'dompurify'
import { normalizeClipboardTables } from './clipboard-table-html'
import { inlineClipboardTableRules } from './clipboard-table-styles'
import { indentPastedTables, measureTablePaste, widthForClipboardTables, type TablePasteWidths } from './table-paste-width'
import { linkPastedWebAddresses, linkSelectedLabel } from './pasted-web-links'
import { webAutoLinkEnabled } from './plain-web-links'
import { HIGHLIGHTS, OCR_HIGHLIGHTS, preferredHighlight } from '../shared/highlights'
import { isLibraryId, libraryDestination } from '../shared/note-link'
export { HIGHLIGHTS, preferredHighlight } from '../shared/highlights'

export const FONT_FAMILIES = ['Inter', 'Arial', 'Georgia', 'Verdana', 'Times New Roman', 'Courier New']
export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72]

export function canonicalImage(src: string) {
  const match = assetURL.exec(src)
  return match ? '../assets/' + match[1] : src
}
export function safeImage(src: string) {
  return assetPath.test(canonicalImage(src)) || /^https?:\/\/[^\s<>]+$/i.test(src)
}
export function displayImage(src: string) {
  return safeImage(src) ? canonicalImage(src).replace(assetPath, 'folio-asset://local/$1') : ''
}
export function safeLink(href: string) {
  return /^(?:https?:\/\/|mailto:)[^\s<>]+$/i.test(href) || !!libraryDestination(href) || !!pdfDestination(href)
}
export { youtubeId }
export function videoURL(id: string, start = 0) {
  return 'https://www.youtube.com/watch?v=' + id + (Number.isSafeInteger(start) && start > 0 ? '&t=' + start + 's' : '')
}
export function youtubeCardAttrs(videoId: string, href: string, title: string) {
  return { videoId, start: mediaStartTime(href), title }
}
export function readYoutubeFigureAttrs(figure: Element) {
  const videoId = figure.getAttribute('data-video-id') ?? ''
  const resume = figure.getAttribute('data-resume')
  if (figure.tagName !== 'FIGURE' || !/^[\w-]{11}$/.test(videoId) || (resume !== null && resume !== 'false')) return
  return { videoId, resume: resume === null }
}
export function thumbnailURL(id: string) {
  return 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'
}

export function youtubeThumbnailId(source: string) {
  try {
    const url = new URL(source)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
        !['i.ytimg.com', 'img.youtube.com'].includes(url.hostname)) return
    return /^\/vi(?:_webp)?\/([\w-]{11})\/[\w-]+\.(?:jpe?g|webp)$/i.exec(url.pathname)?.[1]
  } catch { return }
}

export const DEFAULT_TEXT_COLOR = '#708af4'

export function hexColor(value: string) {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(value))
    return (
      '#' +
      [...value.slice(1)]
        .map((c) => c + c)
        .join('')
        .toLowerCase()
    )
  const rgb = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(value)
  if (rgb && rgb.slice(1).every((n) => Number(n) <= 255)) {
    return (
      '#' +
      rgb
        .slice(1)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')
    )
  }
  return ''
}
export function allowedStyle(property: string, value: string, tableCell = false): string {
  const trimmed = value.trim().replace(/^['"]|['"]$/g, '')
  switch (property) {
    case 'color':
      return hexColor(trimmed)
    case 'background-color': {
      if (tableCell) return normalizeTableColor(value) ?? ''
      const hex = hexColor(trimmed)
      return HIGHLIGHTS.some(h => h.color === hex) || OCR_HIGHLIGHTS.includes(hex) ? hex : ''
    }
    case 'font-family':
      return FONT_FAMILIES.includes(trimmed) ? trimmed : ''
    case 'font-size':
      return FONT_SIZES.some((size) => trimmed === size + 'pt') ? trimmed : ''
    case 'text-align':
      return ['left', 'center', 'right', 'justify'].includes(trimmed) ? trimmed : ''
    case 'vertical-align':
      return tableCell && isCellVerticalAlign(trimmed.toLowerCase()) ? trimmed.toLowerCase() : ''
    default:
      return ''
  }
}
// Some rich-text sources encode these same marks exclusively in CSS.
function clipboardMarks(element: HTMLElement) {
  if (!element.matches('span, p, h1, h2, h3, h4, h5, h6')) return
  const wrap = (tag: string, color?: string) => {
    const mark = element.ownerDocument.createElement(tag)
    if (color) mark.dataset.color = color
    mark.append(...element.childNodes)
    element.append(mark)
  }
  const css = element.style
  if (/^(?:bold|bolder|[6-9]00)$/.test(css.fontWeight)) wrap('strong')
  if (css.fontStyle === 'italic' || css.fontStyle === 'oblique') wrap('em')
  const decoration = (css.textDecorationLine || css.textDecoration).split(/\s+/)
  if (decoration.includes('underline')) wrap('u')
  if (decoration.includes('line-through')) wrap('s')
  const background = allowedStyle('background-color', css.backgroundColor)
  if (background) {
    wrap('mark', background)
    css.removeProperty('background-color')
  }
}

const clipboardCheckbox = 'input[type="checkbox"], [role="checkbox"]:is([aria-checked="true"], [aria-checked="false"])'

function leadingCheckbox(line: ParentNode) {
  let child = line.firstChild
  while (child) {
    if (child instanceof Element) {
      if (child.matches(clipboardCheckbox)) return child
      if (!child.matches('p,label,div,span')) return null
      child = child.firstChild
    } else if (child.textContent?.trim()) return null
    else child = child.nextSibling
  }
  return null
}

function clipboardTaskState(item: Element, list: Element): boolean | null {
  const control = item.matches(clipboardCheckbox) ? item : leadingCheckbox(item)
  if (control?.matches('input[type="checkbox"]')) {
    const checked = (control as HTMLInputElement).checked
    control.remove()
    return checked
  }
  const aria = control?.getAttribute('aria-checked')
  if (aria === 'true' || aria === 'false') return aria === 'true'
  return list.classList.contains('joplin-checklist') ? item.classList.contains('checked') : null
}

function standaloneClipboardTasks(fragment: DocumentFragment) {
  for (const control of fragment.querySelectorAll(clipboardCheckbox)) {
    if (control.closest('li, form, pre, code')) continue
    const line = control.closest('p, td, th') ?? fragment
    if (line !== control && leadingCheckbox(line) !== control) continue
    const paragraph = line instanceof Element && line.tagName === 'P'
    if (!paragraph && (line === control || line.firstElementChild?.tagName === 'DIV')) continue
    const list = fragment.ownerDocument.createElement('ul')
    const item = list.appendChild(fragment.ownerDocument.createElement('li'))
    if (paragraph) {
      line.replaceWith(list)
      item.append(line)
    } else {
      // A bare cell or partial selection may start with a checkbox followed by
      // inline text. Its subsequent paragraphs and nested tables stay separate.
      const first = line.firstChild!
      line.insertBefore(list, first)
      while (list.nextSibling) {
        const node = list.nextSibling
        if (node instanceof Element && node.matches('p,div,ul,ol,table,h1,h2,h3,h4,h5,h6,blockquote,pre,hr,br')) break
        item.append(node)
      }
    }
  }
}

// Split heterogeneous lists into adjacent semantic runs to retain checked states.
function clipboardTasks(fragment: DocumentFragment) {
  for (const list of [...fragment.querySelectorAll('ol, ul')].reverse()) {
    const items = [...list.children]
    if (items.some((item) => item.tagName !== 'LI')) continue
    // Canonical HTML omits the editing label and content wrapper used by Tiptap.
    if (list.matches('ul[data-type="taskList"]')) {
      for (const item of items) {
        if (item.hasAttribute('data-type') || !item.hasAttribute('data-checked')) continue
        item.setAttribute('data-type', 'taskItem')
        const body = list.ownerDocument.createElement('div')
        body.append(...item.childNodes)
        item.append(body)
      }
      continue
    }
    const checks = items.map(item => clipboardTaskState(item, list))
    for (const [index, checked] of checks.entries()) {
      if (checked === null) continue
      const item = items[index]
      if (list.tagName === 'OL' || item.hasAttribute('data-task-checked')) {
        item.setAttribute('data-task-checked', String(checked))
        item.removeAttribute('data-type')
        item.removeAttribute('data-checked')
        checks[index] = null
      }
    }
    if (checks.every(checked => checked === null)) continue
    const runs = list.ownerDocument.createDocumentFragment()
    let run: HTMLUListElement | null = null
    for (const [index, item] of items.entries()) {
      const checked = checks[index]
      if (!run || (checked !== null) !== (checks[index - 1] !== null)) {
        run = checked !== null ? list.ownerDocument.createElement('ul') : list.cloneNode(false) as HTMLUListElement
        if (checked !== null) run.dataset.type = 'taskList'
        runs.append(run)
      }
      if (checked !== null) {
        item.setAttribute('data-type', 'taskItem')
        item.setAttribute('data-checked', String(checked))
        item.removeAttribute('data-marker-style')
        const content = list.ownerDocument.createElement('div')
        content.append(...item.childNodes)
        item.append(content)
      }
      run.append(item)
    }
    list.replaceWith(runs)
  }
}

export function sanitizeClipboardHTML(html: string, widths?: TablePasteWidths): string {
  const fragment = DOMPurify.sanitize(inlineClipboardTableRules(html), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      'p',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'ul',
      'ol',
      'li',
      'strong',
      'b',
      'i',
      'em',
      'u',
      's',
      'del',
      'strike',
      'br',
      'a',
      'code',
      'pre',
      'blockquote',
      'hr',
      'img',
      'mark',
      'span',
      'sup',
      'div',
      'form',
      'label',
      'input',
      'figure',
      'figcaption',
      'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    ],
    ALLOWED_ATTR: [
      'style',
      'data-color',
      'data-indent',
      'data-fold-group',
      'data-list-format',
      'data-marker-style',
      'data-marker-gutter',
      'data-head-marker-space',
      'data-marker-width',
      'data-item-indent',
      'data-line-indent',
      'data-pm-slice',
      'data-notarium',
      'class',
      'role',
      'data-type',
      'data-footnote-id',
      'data-footnote-text',
      'data-notarium-tag',
      'data-notarium-no-auto-link',
      ...mathAttributeNames,
      'data-heading-id',
      'data-checked',
      'data-task-checked',
      'href',
      'src',
      'alt',
      'title',
      ...imageSizeNames,
      'data-width',
      'data-height',
      'start',
      'type',
      'checked',
      'data-video-id',
      'data-resume',
      'data-document-id',
      'data-source-url',
      'data-half-size',
      'data-loop',
      'data-playback-mode',
      'data-title',
      'align', 'bgcolor', 'colspan', 'rowspan', 'span', 'data-colwidth', 'data-row-height', 'data-table-width', 'data-table-indent',
      'valign', 'data-valign', 'data-cell-rotation', 'data-hidden-borders', 'data-hidden-dividers', 'data-visual-group', 'data-table-id',
    ],
    ALLOW_DATA_ATTR: false,
    // Validate sources and destinations below, including local schemes.
    // TeX such as x:y is inert text and can look like a URL scheme.
    ADD_URI_SAFE_ATTR: ['src', 'href', 'data-tex'],
  })
  normalizeClipboardTables(fragment, widthForClipboardTables(fragment, widths))
  standaloneClipboardTasks(fragment)
  clipboardTasks(fragment)
  for (const el of fragment.querySelectorAll<HTMLElement>('*')) {
    if (el.tagName === 'FORM') {
      el.replaceWith(...el.childNodes)
      continue
    }
    el.removeAttribute('role')
    if (el.hasAttribute('data-notarium-no-auto-link') && !el.matches('span[data-notarium-no-auto-link="true"]'))
      el.removeAttribute('data-notarium-no-auto-link')
    if (el.hasAttribute('data-notarium-tag')) {
      if (!readInlineTagElement(el)) el.removeAttribute('data-notarium-tag')
      else el.removeAttribute('style')
    }
    if (mathAttributeNames.some(name => el.hasAttribute(name))) {
      if (!readMathElement(el)) {
        for (const name of mathAttributeNames) el.removeAttribute(name)
      } else el.removeAttribute('style')
    }
    if (el.hasAttribute('data-heading-id') && (!el.matches('h1,h2,h3,h4,h5,h6') || !isLibraryId(el.dataset.headingId))) el.removeAttribute('data-heading-id')
    if (el.hasAttribute('data-fold-group') && (el.tagName !== 'P' || !isLibraryId(el.dataset.foldGroup)))
      el.removeAttribute('data-fold-group')
    if ((el.hasAttribute('data-footnote-id') || el.hasAttribute('data-footnote-text')) && !readFootnoteElement(el)) {
      el.removeAttribute('data-footnote-id')
      el.removeAttribute('data-footnote-text')
    }
    el.removeAttribute('bgcolor')
    el.removeAttribute('valign')
    if (!el.matches('td,th')) {
      el.removeAttribute('align')
      el.removeAttribute('colspan')
      el.removeAttribute('rowspan')
      el.removeAttribute('data-colwidth')
      el.removeAttribute('data-valign')
      el.removeAttribute('data-cell-rotation')
      el.removeAttribute('data-hidden-borders')
      el.removeAttribute('data-visual-group')
    } else {
      if (!isCellVerticalAlign(el.dataset.valign)) el.removeAttribute('data-valign')
      if (cellRotation(el.getAttribute('data-cell-rotation')) === null) el.removeAttribute('data-cell-rotation')
      if (hiddenBorderMask(el.getAttribute('data-hidden-borders')) === null) el.removeAttribute('data-hidden-borders')
      if (!isVisualGroup(el.dataset.visualGroup)) el.removeAttribute('data-visual-group')
    }
    if (el.tagName !== 'TR') el.removeAttribute('data-row-height')
    if (el.tagName !== 'TABLE') el.removeAttribute('data-table-width')
    if (el.hasAttribute('data-hidden-dividers') && (el.tagName !== 'TABLE' || !isHiddenDividers(el.dataset.hiddenDividers)))
      el.removeAttribute('data-hidden-dividers')
    if (el.hasAttribute('data-table-id') && (el.tagName !== 'TABLE' || !isLibraryId(el.dataset.tableId)))
      el.removeAttribute('data-table-id')
    const tableIndent = el.getAttribute('data-table-indent')
    if (tableIndent !== null && (el.tagName !== 'TABLE' || !validIntegerAttribute(tableIndent) || Number(tableIndent) > MAX_INDENT_LEVEL))
      el.removeAttribute('data-table-indent')
    el.removeAttribute('span')
    // Preserve whitespace for complete blocks and copied text within a line.
    // Only fixed signals with an empty schema context may reach ProseMirror.
    const slice = el.getAttribute('data-pm-slice')
    if (slice !== '0 0 []' && !(slice === '1 1 []' && el.matches('p,h1,h2,h3,h4,h5,h6')))
      el.removeAttribute('data-pm-slice')
    if (el.hasAttribute('class')) {
      const language =
        el.tagName === 'CODE' && [...el.classList].find((name) => /^language-[\w+#.-]+$/.test(name))
      if (language) el.className = language
      else el.removeAttribute('class')
    }
    if (el.hasAttribute('data-source-url') || el.hasAttribute('data-document-id')) {
      const src = el.tagName === 'IMG' ? el.getAttribute('src') :
        el.matches('figure[data-notarium="media"],figure[data-notarium="document"]') ? el.firstElementChild?.getAttribute('href') : null
      if (!attachmentSourceURL(src, el.getAttribute('data-source-url'))) el.removeAttribute('data-source-url')
      if (!readDocumentId(el, canonicalImage(src ?? ''))) el.removeAttribute('data-document-id')
    }
    if (!el.matches('figure[data-notarium="media"]')) el.removeAttribute('data-loop')
    if (el.hasAttribute('data-resume') && !readYoutubeFigureAttrs(el)) el.removeAttribute('data-resume')
    if (!el.matches('img,figure[data-notarium="media"]') || !isPlaybackMode(el.getAttribute('data-playback-mode')))
      el.removeAttribute('data-playback-mode')
    if (el.tagName === 'IMG') {
      el.removeAttribute('data-width')
      el.removeAttribute('data-height')
      el.removeAttribute('data-half-size')
    } else if (el.hasAttribute('data-half-size') || figureSizeNames.some(name => el.hasAttribute(name))) {
      if (!readDocumentFigure(el) && !readWebsiteFigure(el) &&
          (el.hasAttribute('data-half-size') || !readMediaFigure(el))) {
        el.removeAttribute('data-half-size')
        for (const name of figureSizeNames) el.removeAttribute(name)
      }
    }
    if (!(el.tagName === 'DIV' && el.dataset.notarium === 'unmarked-item') &&
        !readMediaFigure(el) && !readDocumentFigure(el) && !readWebsiteFigure(el))
      el.removeAttribute('data-notarium')
    const gutter = el.getAttribute('data-marker-gutter')
    if (gutter !== null && (el.dataset.notarium !== 'unmarked-item' || !decodeMarkerGutter(gutter)))
      el.removeAttribute('data-marker-gutter')
    const headSpace = el.getAttribute('data-head-marker-space')
    if (headSpace !== null && (el.dataset.notarium !== 'unmarked-item' || !decodeHeadMarkerSpace(headSpace)))
      el.removeAttribute('data-head-marker-space')
    if (el.hasAttribute('style')) {
      clipboardMarks(el)
      const style = el.getAttribute('style')!
      const styles: string[] = []
      for (const declaration of style.split(';')) {
        const [prop, val] = declaration.split(':')
        if (prop && val) {
          const approved = allowedStyle(prop.trim(), val, el.matches('td,th'))
          if (approved) styles.push(prop.trim() + ':' + approved)
        }
      }
      if (styles.length) el.setAttribute('style', styles.join(';'))
      else el.removeAttribute('style')
    }
    if (el.hasAttribute('src')) {
      const src = el.getAttribute('src')!
      if (el.tagName === 'IMG' && safeImage(src)) el.setAttribute('src', displayImage(src))
      else el.removeAttribute('src')
    }
    if (el.tagName !== 'IMG') {
      el.removeAttribute('width')
      el.removeAttribute('height')
    } else if (imageSizeNames.some(name => el.hasAttribute(name))) {
      const src = el.getAttribute('src') ?? ''
      const videoId = el.closest('figure[data-video-id]')?.getAttribute('data-video-id')
      const poster = videoId && /^[\w-]{11}$/.test(videoId) && src === thumbnailURL(videoId)
      if (!(assetURL.test(src) || poster || webImageURL(src)) || !readMediaSize(el, 'image'))
        for (const name of imageSizeNames) el.removeAttribute(name)
    }
    if (el.hasAttribute('href') && (el.tagName !== 'A' || !safeLink(el.getAttribute('href')!) &&
        !(el.parentElement && (readMediaFigure(el.parentElement) || readDocumentFigure(el.parentElement))))) el.removeAttribute('href')
    if (
      el.hasAttribute('data-color') &&
      !allowedStyle('background-color', el.getAttribute('data-color')!)
    )
      el.removeAttribute('data-color')
    const format = el.getAttribute('data-list-format')
    if (format !== null && (!el.matches('ol, ul:not([data-type])') || !decodeListFormat(format)))
      el.removeAttribute('data-list-format')
    const markerWidth = el.getAttribute('data-marker-width')
    if (markerWidth !== null && (!el.matches('ol, ul:not([data-type])') || parseMarkerWidth(markerWidth) === null))
      el.removeAttribute('data-marker-width')
    if (el.hasAttribute('data-marker-style') && !markerStyleFromHTML(el))
      el.removeAttribute('data-marker-style')
    if (el.hasAttribute('data-task-checked') && (!el.matches('ol > li, ul:not([data-type]) > li') ||
      !['true', 'false'].includes(el.getAttribute('data-task-checked')!)))
      el.removeAttribute('data-task-checked')
    if (el.tagName !== 'INPUT') el.removeAttribute('type')
    const start = el.getAttribute('start')
    if (start !== null && (!/^\d+$/.test(start) || !Number.isSafeInteger(Number(start))))
      el.removeAttribute('start')
    if (!/^\d{1,8}$/.test(el.getAttribute('data-indent') ?? '')) el.removeAttribute('data-indent')
    for (const name of ['data-item-indent', 'data-line-indent']) {
      const value = el.getAttribute(name)
      if (
        value !== null &&
        ((el.tagName !== 'LI' && el.dataset.notarium !== 'unmarked-item') ||
          !validIntegerAttribute(value, signedIndentAttribute(el, name)))
      )
        el.removeAttribute(name)
    }
    if (el.tagName === 'INPUT' && el.getAttribute('type') !== 'checkbox') el.remove()
  }
  const holder = document.createElement('template')
  holder.content.append(fragment)
  return holder.innerHTML
}

function imageSizeAttribute(axis: 'width' | 'height' | 'widthPercent') {
  const name = axis === 'widthPercent' ? 'data-width-percent' : axis
  return {
    default: null,
    parseHTML: (el: HTMLElement) => readMediaSize(el, 'image')?.[axis] ?? null,
    renderHTML: (attrs: Record<string, unknown>) => {
      const value = mediaSizeHTML(attrs, 'image')?.[name]
      return value != null ? { [name]: value } : {}
    },
  }
}

const LocalImage = Image.extend<ImageOptions & { animation?: AnimationOptions }>({
  // Tiptap constructs its first view before it installs plugins. EditorContent
  // later clears direct NodeViews when it detaches a tab. Cover both stages
  // so a remote animation never briefly becomes a raw <img>.
  addNodeView() { return ({ node, getPos, view }) => pageImageView(node, this.options.animation, getPos, view) },
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), new Plugin({ props: {
      nodeViews: { image: (node, view, getPos) => pageImageView(node, this.options.animation, getPos, view) },
    } })]
  },
  addInputRules() {
    return (this.parent?.() ?? []).map((rule) => new InputRule({
      find: rule.find,
      handler: (props) => safeImage(props.match[3] ?? '') ? rule.handler(props) : null,
    }))
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      width: imageSizeAttribute('width'),
      height: imageSizeAttribute('height'),
      widthPercent: imageSizeAttribute('widthPercent'),
      documentId: {
        default: null,
        parseHTML: (el: HTMLElement) => readDocumentId(el, canonicalImage(el.getAttribute('src') ?? '')) ?? null,
        renderHTML: documentIdHTML,
      },
      playbackMode: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const mode = el.getAttribute('data-playback-mode')
          return isPlaybackMode(mode) ? mode : null
        },
        renderHTML: ({ playbackMode }) => isPlaybackMode(playbackMode) ? { 'data-playback-mode': playbackMode } : {},
      },
      sourceUrl: {
        default: null,
        parseHTML: (el: HTMLElement) => attachmentSourceURL(el.getAttribute('src'), el.getAttribute('data-source-url')),
        renderHTML: (attrs: Record<string, unknown>) => {
          const sourceUrl = attachmentSourceURL(attrs.src, attrs.sourceUrl)
          return sourceUrl ? { 'data-source-url': sourceUrl } : {}
        },
      },
      src: {
        default: null,
        parseHTML: (el: HTMLElement) => canonicalImage(el.getAttribute('src') ?? ''),
        renderHTML: (attrs: Record<string, string>) => ({ src: displayImage(attrs.src) }),
      },
    }
  },
}).configure({ inline: true, allowBase64: false })

function videoMarkup(node: PMNode): DOMOutputSpec {
  const id = String(node.attrs.videoId)
  const title = String(node.attrs.title)
  const url = videoURL(id, node.attrs.start)
  return [
    'figure',
    { class: 'youtube-card', 'data-video-id': id, 'data-title': title,
      ...(node.attrs.resume === false && { 'data-resume': 'false' }) },
    [
      'div',
      { class: 'youtube-poster', 'aria-hidden': 'true' },
      ['img', { src: thumbnailURL(id), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', ...mediaSizeHTML(node.attrs, 'image') }],
    ],
    ['figcaption', {}, ['strong', {}, title], ['a', { href: url, rel: 'noreferrer' }, url]],
  ]
}

const YoutubeCard = Node.create<{ playback?: YoutubePlayback }>({
  name: 'youtubeCard',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({
    videoId: { default: '' }, title: { default: 'Vídeo do YouTube' },
    start: { default: 0, rendered: false, parseHTML: () => null },
    resume: { default: true, rendered: false, parseHTML: () => null },
    ...figureSizeAttributes,
  }),
  parseHTML: () => [
    {
      tag: 'figure[data-video-id]',
      getAttrs: (el: HTMLElement) => {
        const figure = readYoutubeFigureAttrs(el)
        if (!figure) return false
        const { videoId, resume } = figure
        const poster = el.querySelector('img')
        const href = el.querySelector('a[href]')?.getAttribute('href')
        return {
          videoId, resume,
          start: href && youtubeId(href) === videoId ? mediaStartTime(href) : 0,
          title: el.dataset.title ?? poster?.getAttribute('alt') ?? 'Vídeo do YouTube',
          ...(poster?.getAttribute('src') === thumbnailURL(videoId) && readMediaSize(poster, 'image')),
        }
      },
    },
  ],
  renderHTML: ({ node }) => videoMarkup(node),
  onUpdate({ transaction, appendedTransactions }) {
    this.options.playback?.updateCards([transaction, ...appendedTransactions])
  },
  dispatchTransaction({ transaction, next }) {
    const restore = this.options.playback?.beforeEdit(transaction)
    try { next(transaction) } finally { restore?.() }
  },
  addNodeView() {
    let indexed: PMNode | undefined
    const keys = new Map<number, string>()
    return ({ node, editor, getPos }) => {
      const { dom } = DOMSerializer.renderSpec(document, videoMarkup(node))
      const figure = dom as HTMLElement
      const image = figure.querySelector('img')!
      const key = () => {
        const pos = getPos()
        if (pos === undefined || editor.isDestroyed) return
        const doc = editor.state.doc
        if (doc !== indexed) {
          indexed = doc
          keys.clear()
          const counts = new Map<string, number>()
          doc.descendants((child, offset) => {
            if (child.type !== node.type) return
            const id = youtubeSegment(child.attrs.videoId, child.attrs.start)
            const ordinal = counts.get(id) ?? 0
            keys.set(offset, id + ':' + ordinal)
            counts.set(id, ordinal + 1)
          })
        }
        return keys.get(pos)
      }
      const playback = this.options.playback
      const source = figure.querySelector('figcaption a')!
      const detach = playback?.attach(figure, key, () => node, getPos)
      const sizing = youtubeResize(editor, figure, getPos, node, playback)
      const update = () => image.classList.toggle('loaded', image.complete && image.naturalWidth > 0)
      image.addEventListener('load', update)
      image.addEventListener('error', update)
      update()
      return {
        dom: figure,
        update(next) {
          if (next.type !== node.type || next.attrs.videoId !== node.attrs.videoId) return false
          const renamed = next.attrs.title !== node.attrs.title
          const changed = next.attrs.start !== node.attrs.start || next.attrs.resume !== node.attrs.resume
          sizing.update(next)
          if (next.attrs.width !== node.attrs.width) {
            if (next.attrs.width) image.setAttribute('width', String(next.attrs.width))
            else image.removeAttribute('width')
          }
          node = next
          if (renamed) {
            figure.dataset.title = node.attrs.title
            if (!playback) figure.querySelector('figcaption strong')!.textContent = node.attrs.title
          }
          if (changed) {
            const url = videoURL(node.attrs.videoId, node.attrs.start)
            source.setAttribute('href', url)
            source.textContent = url
            figure.querySelector('.youtube-title')?.setAttribute('href', url)
            if (node.attrs.resume === false) figure.dataset.resume = 'false'
            else delete figure.dataset.resume
          }
          if (changed || renamed) playback?.cardUpdated(figure)
          return true
        },
        stopEvent: event => event.target instanceof Element && !!event.target.closest('button, a, iframe') &&
          !(event instanceof MouseEvent && event.shiftKey && event.target.closest('.youtube-play')),
        destroy() {
          sizing.destroy()
          detach?.()
          image.removeEventListener('load', update)
          image.removeEventListener('error', update)
        },
      }
    }
  },
})

const RawMarkdown = Node.create({
  name: 'rawMarkdown',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({ source: { default: '' } }),
  parseHTML: () => [
    {
      tag: 'pre[data-type="raw-markdown"]',
      getAttrs: (el: HTMLElement) => ({ source: el.textContent ?? '' }),
    },
  ],
  renderHTML({ node }) {
    return [
      'pre',
      mergeAttributes({
        'data-type': 'raw-markdown',
        title: t('Trecho Markdown preservado'),
        class: 'raw-markdown',
      }),
      ['code', {}, String(node.attrs.source)],
    ]
  },
})

// A removed URL must stay plain after reloading or pasting the rich text.
// Keep this mark local to the chosen text, never to the next word typed.
const NoAutoLink = Mark.create({
  name: 'noAutoLink',
  inclusive: false,
  parseHTML: () => [{ tag: 'span[data-notarium-no-auto-link="true"]' }],
  renderHTML: () => ['span', { 'data-notarium-no-auto-link': 'true' }, 0],
})

const CleanPaste = Extension.create({
  name: 'cleanPaste',
  addProseMirrorPlugins() {
    let source: 'internal' | 'html' | 'text' = 'text'
    let literal = false
    return [new Plugin({ props: {
      transformPastedHTML(html, view) {
        source = /\bdata-pm-slice\s*=/i.test(html) ? 'internal' : 'html'
        return sanitizeClipboardHTML(html, /<table\b/i.test(html) ? measureTablePaste(view) : undefined)
      },
      transformPastedText(text) { source = 'text'; return text },
      transformPasted(slice, view, plain) {
        literal = plain || source === 'internal' || !!view.dragging || !!view.state.selection.$from.parent.type.spec.code ||
          !!(view.state.storedMarks ?? view.state.selection.$from.marks()).some(mark => mark.type.spec.code)
        const link = view.state.schema.marks.link
        const fitted = !plain && !view.dragging ? indentPastedTables(slice, view.state.selection.$from) : slice
        return literal ? fitted : linkPastedWebAddresses(fitted, link,
          source === 'text' && !!link.isInSet(view.state.selection.$from.marks()), webAutoLinkEnabled(view.state))
      },
      handlePaste: (view, _event, slice) => view.editable && !literal && linkSelectedLabel(view, slice),
    } })]
  },
})
// The stock HTML importer uses empty strings for absent CSS properties.
// Normalize these at the DOM boundary so imports and Markdown use the same defaults.
function typography(extension: typeof Color, attr: string, property: string) {
  return extension.extend({
    addGlobalAttributes() {
      return (this.parent?.() ?? []).map((group) => ({
        ...group,
        attributes: {
          ...group.attributes,
          [attr]: {
            ...group.attributes[attr],
            parseHTML: (el: HTMLElement) =>
              allowedStyle(property, el.style.getPropertyValue(property)) || null,
          },
        },
      }))
    },
  })
}

export function editorExtensions(typingPreferences?: TypingPreferences, playback?: YoutubePlayback, notify?: (message: string) => void,
  animation?: AnimationOptions, mediaPlayback?: MediaPlaybackOptions, documents?: DocumentViewOptions,
  getHighlightColor?: () => string | undefined, websites?: WebsiteViewOptions) {
  const itemContent = '(paragraph | heading) block*'
  return [
    ConfirmRemoval,
    RetainedViews,
    StarterKit.extend({
      addExtensions() {
        return (this.parent?.() ?? []).map(extension => {
          if (extension.name === 'undoRedo') return withSelectionHistory(extension)
          if (extension.name === 'codeBlock') {
            extension = extension.extend<unknown, unknown, NodeConfig>({
              addNodeView: () => codeBlockView,
            })
          }
          if (extension.name === 'link')
            extension = extension.extend<unknown, unknown, MarkConfig>({
              excludes: 'link noAutoLink',
              renderHTML({ mark, HTMLAttributes }) {
                const href = HTMLAttributes.href
                const kind = libraryDestination(href)?.kind ?? (pdfDestination(href) && 'pdf')
                if (kind) HTMLAttributes = { ...HTMLAttributes, 'data-library-link': kind }
                return this.parent!({ mark, HTMLAttributes })
              },
            })
          // ProseMirror retries shifted letters as uppercase keys without Shift.
          // Only the shortcut map should decide what Ctrl+Shift+I/U/B does.
          if (['bold', 'italic', 'underline'].includes(extension.name))
            extension = extension.extend<unknown, unknown, ExtensionConfig>({
              addKeyboardShortcuts() {
                return Object.fromEntries(Object.entries(this.parent?.() ?? {}).filter(([key]) => !/^Mod-[A-Z]$/.test(key)))
              },
            })
          return withTypingRules(extension, typingPreferences, getHighlightColor)
        })
      },
    }).configure({
      trailingNode: false,
      codeBlock: { enableTabIndentation: true },
      listItem: false,
      link: { openOnClick: false, autolink: false, markdownLinks: true, isAllowedUri: safeLink,
        // Web addresses are marked in the incoming slice so adjacent text and
        // existing HTML destinations survive. Keep the stock email paste rule.
        defaultProtocol: 'https', shouldAutoLink: value => /^(?:mailto:|[^\s/@:]+@[^\s/@:]+\.[^\s/@:]+$)/i.test(value) },
    }),
    ListItem.extend({
      content: itemContent,
      addAttributes() { return { ...this.parent?.(), taskChecked: listTaskAttribute } },
    }),
    TaskList,
    TypedTaskPrefix,
    TypedStarBullet,
    TaskItem.extend({ content: itemContent }).configure({
      nested: true,
      a11y: { checkboxLabel: node => {
        const name = node.firstChild?.textContent.trim()
        return name ? t('Tarefa') + ' ' + name : t('Tarefa')
      } },
    }),
    NoAutoLink,
    TextStyle,
    typography(Color, 'color', 'color'),
    typography(FontFamily, 'fontFamily', 'font-family'),
    typography(FontSize, 'fontSize', 'font-size'),
    Highlight.extend({
      addCommands() {
        return {
          ...this.parent?.(),
          toggleHighlight: (attrs = { color: preferredHighlight(getHighlightColor?.()) }) =>
            ({ commands, tr }) => {
              const { selection } = tr
              const firstStep = tr.steps.length
              const result = commands.toggleMark(this.name, attrs)
              if (result) finishHighlight(tr, selection, firstStep)
              return result
            },
        }
      },
      addAttributes() {
        const original: Attributes = this.parent?.() ?? {}
        return {
          ...original,
          color: {
            ...original.color,
            parseHTML: (el: HTMLElement) =>
              allowedStyle(
                'background-color',
                el.getAttribute('data-color') || el.style.backgroundColor,
              ) || null,
          },
        }
      },
    }).configure({ multicolor: true }),
    TextAlign.configure({ types: ['paragraph', 'heading'] }),
    LocalImage.configure({ animation }),
    ImageProperties,
    MediaFile.configure({ playback: mediaPlayback }),
    DocumentFile.configure({ documents }),
    WebsiteCard.configure({ websites }),
    YoutubeCard.configure({ playback }),
    ...tableExtensions(notify),
    RawMarkdown,
    FootnoteReference,
    InlineTag,
    InlineMath,
    BlockMath,
    LineSelection,
    ClipboardIndentHighlight,
    HeadingLines,
    HeadingPrefix,
    HeadingAnchors,
    HeadingFolding,
    FoldProtection,
    ParagraphFolding,
    Extension.create({ name: 'codeHighlighting', addProseMirrorPlugins: () => [codeHighlighting()] }),
    CleanPaste,
  ].map((extension) => withTypingRules(extension, typingPreferences, getHighlightColor))
}
