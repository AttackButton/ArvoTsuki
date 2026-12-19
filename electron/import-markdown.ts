import { t } from '../src/i18n'
import { FAILSAFE_SCHEMA, load } from 'js-yaml'
import type { Definition, Nodes } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { markdownSyntax } from '../src/shared/math-markdown-syntax'
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'
import { avAssetPath } from '../src/shared/av-media'
import { documentAssetPath } from '../src/shared/document-file'
import { projectAssetPath } from '../src/shared/project-file'
import { escapeHTML } from '../src/shared/escape-html'
import { validatedPropertyKey, validHeaderDate } from '../src/shared/headers'
import { assetPath } from '../src/shared/image-asset'
import { parseImageDimension } from '../src/shared/image-size'
import { frontMatterEnd } from '../src/shared/markdown-frontmatter'
import { libraryDestination, notebookLink, noteLink } from '../src/shared/note-link'
import { tagParts } from '../src/shared/tags'
import { webAddress } from '../src/shared/web-links'

interface Metadata {
  id?: string
  title?: string
  createdAt?: string
  tags?: string[]
  properties?: Record<string, string>
}
type Target = { kind: 'page' | 'notebook'; id: string } | { kind: 'asset'; src: string }
type Resolver = (target: string, wiki: boolean) => Target | undefined
type Warn = (message: string) => void
type Edit = { from: number; to: number; value: string }

function createdAt(value: string) {
  const date = /^([0-9]{4}-[0-9]{2}-[0-9]{2})(?:[T ](\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?)(Z|[+-]\d\d:?\d\d)?)?$/.exec(value)
  if (!date || !validHeaderDate(date[1])) return
  const time = new Date(date[1] + 'T' + (date[2] ?? '00:00') + (date[3] ?? ''))
  if (Number.isFinite(time.getTime())) return time.toISOString()
}

export function readYamlHeader(front: string): Record<string, unknown> | undefined {
  if (!front.startsWith('---') || front.length > 65536) return
  try {
    const data = load(front.slice(3).replace(/(?:---|\.\.\.)[ \t]*$/, ''), {
      schema: FAILSAFE_SCHEMA, maxDepth: 8, maxTotalMergeKeys: 0,
      listener(event, state) {
        if (event === 'close' && state.anchor !== null) throw Error()
      },
    })
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>
  } catch { /* Unknown metadata stays in the source. */ }
}

// Leave the original front matter verbatim, including unknown or nested fields.
// Only a bounded set of plain scalars and tag paths goes into the native header.
export function readMarkdownMetadata(source: string, warn?: Warn): Metadata {
  const start = source.startsWith('\uFEFF') ? 1 : 0
  const end = frontMatterEnd(source, start)
  if (end === start) return {}
  const data = readYamlHeader(source.slice(start, end))
  if (!data) {
    warn?.(t('Metadados mantidos no Markdown sem convertê-los em propriedades.'))
    return {}
  }

  const result: Metadata = {}
  const tags = new Set<string>()
  const keys = new Set<string>()
  const properties: [string, string][] = []
  let ignored = false
  for (const [name, value] of Object.entries(data)) {
    const lower = name.toLowerCase()
    if (lower === 'tags') {
      const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
      if (!Array.isArray(value) && !values.length) ignored = true
      for (const tag of values) {
        try {
          if (typeof tag !== 'string' || tags.size >= 128) throw Error()
          tags.add(tagParts(tag).join('/'))
        } catch { ignored = true }
      }
      continue
    }
    if (typeof value !== 'string' || /[\x00-\x1f\x7f\u2028\u2029]/.test(value) || value.length > 1000) {
      ignored = true
      continue
    }
    if (lower === 'title' && value.trim() && value.trim().length <= 200) result.title = value.trim()
    else if (lower === 'id' && /^[\da-f]{32}$/i.test(value)) result.id = value.toLowerCase()
    else if (['created', 'created_at', 'created_time'].includes(lower) && createdAt(value))
      result.createdAt = createdAt(value)
    else {
      try {
        const key = validatedPropertyKey(name)
        if (keys.has(key) || properties.length >= 60 || ['__proto__', 'constructor', 'prototype'].includes(lower)) throw Error()
        keys.add(key)
        properties.push([name.trim(), value])
      } catch { ignored = true }
    }
  }
  if (ignored) warn?.(t('Alguns campos complexos ou inválidos ficaram apenas no Markdown.'))
  if (tags.size) result.tags = [...tags]
  if (properties.length) result.properties = Object.fromEntries(properties)
  return result
}

// Positionless auto-link transforms would also discard the source offsets
// of adjacent text. Keep the syntax extensions, skip their post-processing.
const syntax = markdownSyntax(true)

function apply(source: string, edits: Edit[], base = 0) {
  let offset = base
  const chunks: string[] = []
  for (const { from, to, value } of edits.sort((a, b) => a.from - b.from)) {
    if (from < offset) throw Error(t('Referências sobrepostas no Markdown.'))
    chunks.push(source.slice(offset - base, from - base), value)
    offset = to
  }
  chunks.push(source.slice(offset - base))
  return chunks.join('')
}

function escapeLabel(text: string) {
  return escapeHTML(text).replace(/([\\[\]*_`~|])/g, '\\$1')
}

function inert(value: string) {
  let longest = 0
  for (const run of value.matchAll(/`+/g)) longest = Math.max(longest, run[0].length)
  if (value.includes('\n')) {
    const marker = '`'.repeat(Math.max(3, longest + 1))
    return '\n\n' + marker + '\n' + value + '\n' + marker + '\n\n'
  }
  const fence = '`'.repeat(longest + 1)
  return fence + ' ' + value + ' ' + fence
}

function displayName(target: string) {
  const name = target.split('/').at(-1) || target
  try { return decodeURIComponent(name) }
  catch { return name }
}

function text(node: Nodes): string {
  if ('children' in node) return node.children.map(text).join('')
  if ('alt' in node) return node.alt ?? ''
  return 'value' in node ? node.value : ''
}

function external(url: string) {
  return webAddress(url) || /^mailto:[^<>\s]+$/i.test(url)
}

export function convertMarkdown(source: string, resolve: Resolver, warn: Warn): Metadata & { markdown: string; links: number } {
  const start = source.startsWith('\uFEFF') ? 1 : 0
  const offset = frontMatterEnd(source, start)
  const body = source.slice(offset)
  const metadata = readMarkdownMetadata(source, warn)
  const doc = fromMarkdown(body, syntax)
  const edits: Edit[] = []
  const definitions = new Map<string, Definition>()
  const used = new Set<Definition>()
  let links = 0
  const notified = new Set<string>()
  function notice(message: string) {
    if (!notified.has(message)) warn(message)
    notified.add(message)
  }
  function target(url: string, wiki = false) {
    // Absolute paths, private app URLs and unrecognized protocols cannot
    // address the user's existing library. Only the scanner grants access.
    if (!url.trim() || /^(?:[a-z][\w+.-]*:|[\\/]{2})/i.test(url.trim()) ||
        /[\x00-\x1f\x7f]/.test(url)) {
      notice(t('Endereço privado ou incompatível mantido como texto.'))
      return
    }
    const [path] = url.split(/[?#]/, 1)
    const resolved = resolve(path, wiki)
    if (!resolved) return
    const fragment = url.indexOf('#')
    const anchor = fragment < 0 ? '' : url.slice(fragment)
    if (resolved.kind === 'asset') {
      if (anchor) notice(t('Referência a um trecho de anexo adaptada para o arquivo inteiro.'))
      return resolved
    }
    links++
    const href = resolved.kind === 'page' ? noteLink(resolved.id) : notebookLink(resolved.id)
    if (anchor && libraryDestination(href + anchor)) return { kind: 'link' as const, href: href + anchor }
    if (anchor) notice(t('Link para seção ou bloco direcionado ao início da nota.'))
    return { kind: 'link' as const, href, anchor }
  }

  function collect(node: Nodes) {
    if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node)
    if ('children' in node) node.children.forEach(collect)
  }
  collect(doc)
  for (const block of doc.children) {
    const cards: string[] = []
    const blockStart = block.position!.start.offset!, blockEnd = block.position!.end.offset!
    let literal = ''
    function asset(src: string, name: string, standalone: boolean, width?: number) {
      if (assetPath.test(src)) return width
        ? '<img src="' + src + '" width="' + width + '" alt="' + escapeHTML(name) + '">'
        : '![' + escapeLabel(name) + '](' + src + ')'
      const type = documentAssetPath.test(src) || projectAssetPath.test(src) ? 'document' : avAssetPath.test(src) ? 'media' : undefined
      if (!type) throw Error(t('Tipo de anexo incompatível.'))
      const card = '<figure data-notarium="' + type + '"><a href="' + src + '">' + escapeHTML(name) + '</a></figure>'
      if (standalone) return card
      notice(t('Anexo no meio do texto colocado após o bloco que o menciona.'))
      cards.push(card)
      return escapeLabel(name)
    }

    function rewrite(url: string, label: string, from: number, to: number, wiki: boolean, embed: boolean,
      title?: string | null, nested = false, formatted?: () => string) {
      const raw = body.slice(from, to)
      const bare = url.split(/[?#]/, 1)[0]
      const filename = displayName(bare)
      const name = label.trim() || filename || url
      const item = external(url) ? { kind: 'link' as const, href: url } : target(url, wiki)
      if (!item) return wiki ? raw : inert(raw)
      if (item.kind === 'link') {
        if (embed) {
          notice(external(url) ? t('Imagens da internet mantidas como links, sem download.') :
            t('Notas incorporadas convertidas em links para as notas de origem.'))
          if (nested) return escapeLabel(name)
        }
        const shown = label || (wiki ? filename.replace(/\.md$/i, '') + url.slice(bare.length) : name)
        const tooltip = title || ('anchor' in item && item.anchor)
        const href = item.href.replace(/([\\()])/g, '\\$1')
        return '[' + (formatted?.() || escapeLabel(shown)) + '](' + href + (tooltip ? ' "' + escapeHTML(tooltip) + '"' : '') + ')'
      }
      const size = wiki && embed && assetPath.test(item.src) && /^(\d+)(?:x(\d+))?$/i.exec(label)
      const width = size ? parseImageDimension(size[1]) : undefined
      if (size && (!width || size[2])) notice(t('Dimensões da imagem ajustadas mantendo a proporção original.'))
      return asset(item.src, size ? filename : name, blockStart === from && blockEnd === to, width || undefined)
    }

    function html(raw: string) {
      // parse5 is inert. Patch individual attributes in the original source,
      // preserving supported formatting without loading embedded content.
      const fragment = parseFragment(raw, { sourceCodeLocationInfo: true })
      const changes: Edit[] = []
      let unsafe = false
      function scan(node: DefaultTreeAdapterTypes.ChildNode) {
        if (!('tagName' in node)) return
        const { attrs, tagName, sourceCodeLocation: loc } = node
        if (/^(script|style|iframe|form|object|embed|template|svg|audio|video|source|link|base|meta)$/.test(tagName) ||
          attrs.some(a => /^(?:on\w+|srcset|data-notarium-tag|data-video-id)$/.test(a.name) ||
            a.name === 'data-notarium' && a.value === 'website' || a.name === 'style' && /url\s*\(/i.test(a.value))) {
          unsafe = true
          return
        }
        if (tagName === 'img' && loc) {
          const url = attrs.find(a => a.name === 'src')?.value
          if (url && external(url)) {
            notice(t('Imagens da internet mantidas como links, sem download.'))
            const label = attrs.find(a => a.name === 'alt')?.value || t('Imagem')
            changes.push({ from: loc.startOffset, to: loc.endOffset,
              value: '<a href="' + escapeHTML(url) + '">' + escapeHTML(label) + '</a>' })
            return
          }
        }
        for (const { name, value } of attrs) {
          const pos = loc?.attrs?.[name]
          if (!pos) continue
          const edit = (value: string) => changes.push({ from: pos.startOffset, to: pos.endOffset, value })
          if (name === 'data-document-id' || name === 'data-source-url' ||
              (name === 'id' && attrs.some(a => (a.name === 'data-table-id' && value === 'table-' + a.value) ||
                (a.name === 'data-heading-id' && value === 'heading-' + a.value)))) {
            edit('')
            continue
          }
          if (name !== 'href' && name !== 'src') continue
          if (external(value)) {
            if (tagName === 'a' && node.parentNode && 'tagName' in node.parentNode && node.parentNode.tagName === 'figure') {
              unsafe = true
            }
            continue
          }
          const item = target(value)
          if (!item) { unsafe = true; continue }
          if (item.kind === 'asset') {
            if (!assetPath.test(item.src) && !documentAssetPath.test(item.src) && !avAssetPath.test(item.src) && !projectAssetPath.test(item.src))
              throw Error(t('Tipo de anexo incompatível.'))
            edit(name + '="' + item.src + '"')
          } else edit(name + '="' + item.href + '"')
        }
        node.childNodes.forEach(scan)
      }
      fragment.childNodes.forEach(scan)
      if (!unsafe) return apply(raw, changes)
      notice(t('HTML ativo, privado ou incompatível mantido como código.'))
      return inert(raw)
    }

    function visit(node: Nodes, nested = false) {
      if (!node.position) return
      const from = node.position.start.offset!, to = node.position.end.offset!
      const raw = body.slice(from, to)
      if (literal) {
        if (node.type === 'html' && /^<\/(\w+)\s*>$/i.exec(raw)?.[1].toLowerCase() === literal) literal = ''
        if (node.type === 'text') return
      }
      if (node.type === 'html') {
        const open = /^<(code|pre|script|style|template|textarea)\b[^>]*>$/i.exec(raw.trim())
        if (open) literal = open[1].toLowerCase()
        // GFM splits a formula with saved block settings into a span, its
        // TeX and the closing tag. Leave apparent wiki links in that TeX alone.
        else if (/^<span\b[^>]*\sdata-notarium-math="inline"[^>]*>$/i.test(raw)) literal = 'span'
        const value = html(raw)
        if (raw !== value) edits.push({ from, to, value })
      } else if (node.type === 'text' && !nested) {
        // Only literal text runs are eligible, excluding inline/fenced code,
        // destinations, escaped opening brackets and front matter.
        const links = /(?<![!\\])(!?)(?:\[\[([^\r\n\[\]|]+?)(?:\\?\|([^\r\n\[\]]*))?\]\]|\[([^\r\n\[\]]*)\]\(([^()\r\n\[\]]+)\))/g
        for (const match of raw.matchAll(links)) {
          const wiki = match[2] !== undefined
          const target = (match[2] ?? match[5]).trim()
          if (!target) continue
          // A few exporters put literal spaces in unquoted local paths.
          // These are plain text under CommonMark, unlike normal links.
          if (!wiki && (!target.includes(' ') || target.includes(':') || !/\.\w+(?:[#?].*)?$/.test(target))) continue
          const start = from + match.index
          const end = start + match[0].length
          const value = rewrite(target, (match[3] || match[4] || '').trim(), start, end, wiki, !!match[1])
          if (value !== match[0]) edits.push({ from: start, to: end, value })
        }
      } else if (node.type === 'link' || node.type === 'image' || node.type === 'imageReference' || node.type === 'linkReference') {
        const def = 'identifier' in node ? definitions.get(node.identifier) : undefined
        if (def) used.add(def)
        const ref = 'url' in node ? node : def
        if (!ref) return
        if (node.type === 'link' && external(node.url)) {
          node.children.forEach(child => visit(child, true))
          return
        }
        const image = node.type === 'image' || node.type === 'imageReference'
        // Preserve formatted labels after resolving their nested image URLs.
        const end = !image && raw.startsWith('[') && node.children.at(-1)?.position?.end.offset
        const formatted = !image && end && body[end] === ']' ? () => {
          const prior = edits.length
          node.children.forEach(child => visit(child, true))
          return apply(body.slice(from + 1, end), edits.splice(prior), from + 1)
        } : undefined
        const value = rewrite(ref.url, text(node), from, to, false, image, ref.title, nested, formatted)
        edits.push({ from, to, value })
      } else if (node.type === 'code' || node.type === 'inlineCode') {
        if (node.type === 'code' && /^(?:dataview(?:js)?|mermaid|tasks|query|templater|ad-[\w-]+)$/i.test(node.lang ?? '') ||
            node.type === 'inlineCode' && /^[$=]/.test(node.value))
          notice(t('Trechos de plugins mantidos como código, sem execução.'))
      } else if ('children' in node) node.children.forEach(child => visit(child, nested))
    }
    visit(block)
    if (cards.length) edits.push({ from: blockEnd, to: blockEnd, value: '\n\n' + cards.join('\n\n') + '\n\n' })
  }
  for (const def of used) edits.push({ from: def.position!.start.offset!, to: def.position!.end.offset!, value: '' })
  return { ...metadata, markdown: source.slice(0, offset) + apply(body, edits), links }
}
