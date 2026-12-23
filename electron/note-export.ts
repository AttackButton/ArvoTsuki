import { t } from '../src/i18n'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, mkdir, open, realpath, rm, writeFile } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, posix, relative, sep } from 'node:path'
import type { Nodes } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { markdownSyntax } from '../src/shared/math-markdown-syntax'
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'
import type { TreeItem } from '../src/shared/api'
import { attachmentId } from '../src/shared/attachment-identity'
import { externalProjectPath, projectAssetPath } from '../src/shared/project-file'
import { escapeHTML } from '../src/shared/escape-html'
import { type HeaderState, materialMarkKind } from '../src/shared/headers'
import { readInlineTagLink } from '../src/shared/inline-tag'
import { frontMatterEnd } from '../src/shared/markdown-frontmatter'
import { isLibraryId, libraryDestination, noteLink } from '../src/shared/note-link'
import type { TransferSummary } from '../src/shared/note-transfer'
import { tagPath, type TagState } from '../src/shared/tags'
import { childrenByParent } from '../src/shared/tree'
import { readYamlHeader } from './import-markdown'

export interface ExportSnapshot {
  items: TreeItem[]
  headers: HeaderState
  tags: TagState
  readPage(id: string): Promise<string>
}

const resources = '_resources'
const parseOptions = markdownSyntax()
type Asset = { source: string; path: string; stat: BigIntStats }
type Folder = Map<string, number>

// A name is a single path component, including on case-insensitive drives.
// Keep room for the extension, a numeric suffix and multibyte characters.
function filename(name: string) {
  let clean = name.normalize().replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '_').trim().replace(/^[. ]+|[. ]+$/g, '')
  if (Buffer.byteLength(clean) > 200) {
    let bytes = 0, end = 0
    for (const c of clean) {
      bytes += Buffer.byteLength(c)
      if (bytes > 200) break
      end += c.length
    }
    clean = clean.slice(0, end).replace(/[. ]+$/, '')
  }
  if (!clean) return t('Sem título')
  if (/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(clean)) return '_' + clean
  return clean
}

function unique(taken: Folder, stem: string, extension = '') {
  const key = (stem + extension).toLowerCase()
  let n = taken.get(key) ?? 0
  let value: string
  do {
    ++n
    value = stem + (n === 1 ? '' : ' (' + n + ')') + extension
  } while (taken.has(value.toLowerCase()))
  taken.set(key, n)
  taken.set(value.toLowerCase(), n)
  return value
}

function pathsFor(items: TreeItem[], selected?: TreeItem) {
  const paths = new Map<string, string>()
  const children = childrenByParent(items)
  function visit(siblings: TreeItem[], base: string) {
    const taken: Folder = new Map()
    if (!base) taken.set(resources, 1)
    for (const item of siblings.sort((a, b) => a.position - b.position)) {
      const leaf = unique(taken, filename(item.name), item.kind === 'page' ? '.md' : '')
      const path = posix.join(base, leaf)
      paths.set(item.id, path)
      if (item.kind === 'notebook') visit(children.get(item.id) ?? [], path)
    }
  }
  if (selected?.kind === 'notebook') paths.set(selected.id, '')
  visit(selected?.kind === 'page' ? [selected] : children.get(selected?.id ?? null) ?? [], '')
  return paths
}

function href(from: string, to: string) {
  // Prefix both paths with a virtual root. Avoid leaking the process cwd.
  const path = posix.relative('/' + posix.dirname(from), '/' + to)
  return path.split('/').map(s => encodeURIComponent(s).replace(/[!'()*]/g, c =>
    '%' + c.charCodeAt(0).toString(16))).join('/') || '.'
}

function label(text: string) {
  return text.replace(/[\r\n]+/g, ' ').replace(/[\\[\]*_`<>|]/g, '\\$&')
}

type Element = DefaultTreeAdapterTypes.Element
function attr(el: Element, key: string) { return el.attrs.find(a => a.name === key)?.value }
type Patch = { from: number; to: number; value: string }

// Patch only the source ranges that need translation. Reserializing a whole
// third-party document could change indentation, escapes or plugin syntax.
async function portableBody(source: string, resolve: (url: string, title: string) => Promise<string>,
  tag: (id: string) => string, warn: (reason: string) => void) {
  const patches: Patch[] = []
  const patch = (from: number, to: number, value: string) => patches.push({ from, to, value })
  async function html(el: Element, offset: number, top: boolean) {
    if (/^(?:code|pre|script|style|template|textarea)$/.test(el.tagName)) return
    const loc = el.sourceCodeLocation
    const link = el.tagName === 'a'
    const image = el.tagName === 'img'
    const text = el.childNodes.map(c => 'value' in c ? c.value : '').join('')
    if (loc) {
      if (top && el.tagName === 'figure' && loc.endTag && (attr(el, 'data-notarium') || attr(el, 'data-video-id'))) {
        const anchor = el.childNodes[0]
        if (el.childNodes.length === 1 && 'tagName' in anchor && anchor.tagName === 'a' &&
          anchor.childNodes.length === 1) {
          const url = attr(anchor, 'href')
          const content = anchor.childNodes[0]
          const name = 'value' in content ? content.value : 'tagName' in content && content.tagName === 'img'
            ? attr(content, 'alt') || 'YouTube' : ''
          if (name && url && (attachmentId(url) || projectAssetPath.test(url) || /^https?:\/\//i.test(url))) {
            const path = await resolve(url, name)
            patch(offset + loc.startOffset, offset + loc.endOffset,
              '[' + label(name) + '](' + path.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')')
            return
          }
        }
      }
      if (el.tagName === 'span' && loc.endTag && attr(el, 'data-notarium-tag') && text.startsWith('#')) {
        const path = tag(attr(el, 'data-notarium-tag')!)
        patch(offset + loc.startOffset, offset + loc.endOffset, escapeHTML(path ? '#' + path : text))
        return
      }
      if (link || image) {
        const key = link ? 'href' : 'src'
        const url = attr(el, key), where = loc.attrs?.[key]
        if (url && where) {
          const value = await resolve(url, link ? text : attr(el, 'alt') || attr(el, 'title') || '')
          if (url !== value)
            patch(offset + where.startOffset, offset + where.endOffset, key + '="' + escapeHTML(value) + '"')
        }
      }
      for (const key of ['data-document-id', 'data-source-url']) {
        const where = loc.attrs?.[key]
        if (where) patch(offset + where.startOffset, offset + where.endOffset, '')
      }
      const kind = el.tagName === 'table' ? 'table' : 'heading'
      const id = attr(el, 'data-' + kind + '-id')
      if (isLibraryId(id) && !attr(el, 'id') && loc.startTag)
        patch(offset + loc.startTag.endOffset - 1, offset + loc.startTag.endOffset - 1, ' id="' + kind + '-' + id + '"')
      if (loc.attrs?.['data-footnote-id'] || loc.attrs?.['data-indent'] || loc.attrs?.['data-marker-style'] ||
          loc.attrs?.['data-fold-group'])
        warn(t('Alguns estilos e notas de rodapé em HTML dependem do {app}.'))
    }
    for (const child of el.childNodes) if ('tagName' in child) await html(child, offset, false)
  }

  async function visit(node: Nodes) {
    const start = node.position?.start.offset, end = node.position?.end.offset
    if (start === undefined || end === undefined) return
    if (node.type === 'link' || node.type === 'image' || node.type === 'definition') {
      const inline = node.type === 'link' && readInlineTagLink(node)
      if (inline) {
        patch(start, end, '#' + label(tag(inline.id) || inline.path))
        return
      }
      const next = await resolve(node.url, (node.type === 'image' ? node.alt : node.title) || '')
      if (next !== node.url) {
        const raw = source.slice(start, end)
        const first = node.type === 'link' ? (node.children.at(-1)?.position?.end.offset ?? start) - start :
          node.type === 'image' ? raw.indexOf('](') + 2 : raw.indexOf(']:') + 2
        const from = raw.indexOf(node.url, first)
        if (raw === '<' + node.url + '>') patch(start, end, '[' + label(node.url) + '](' + next + ')')
        else if (from >= 0) patch(start + from, start + from + node.url.length, next)
        else warn(t('Um endereço com escapes especiais não pôde ser convertido.'))
      }
    }
    if (node.type === 'html') {
      const inert = parseFragment(source.slice(start, end), { sourceCodeLocationInfo: true })
      for (const el of inert.childNodes) if ('tagName' in el) await html(el, start, true)
    } else if ('children' in node) {
      let literal = ''
      for (let i = 0; i < node.children.length; ++i) {
        const child = node.children[i]
        if (literal) {
          if (child.type === 'html' && child.value.toLowerCase() === '</' + literal + '>') literal = ''
          continue
        }
        if (child.type === 'html') {
          const open = /^<(code|pre|script|style|template|textarea)\b[^>]*>$/i.exec(child.value)
          if (open) literal = open[1].toLowerCase()
          // GFM tokenizes inline spans separately from their text and closing tag.
          const id = /^<span data-notarium-tag="([a-f0-9-]+)">$/i.exec(child.value)?.[1]
          const name = node.children[i + 1], endTag = node.children[i + 2]
          if (id && name?.type === 'text' && name.value.startsWith('#') &&
            endTag?.type === 'html' && endTag.value === '</span>') {
            patch(child.position!.start.offset!, endTag.position!.end.offset!, '#' + label(tag(id) || name.value.slice(1)))
            i += 2
            continue
          }
        }
        await visit(child)
      }
    }
  }
  await visit(fromMarkdown(source, parseOptions))
  let result = '', at = 0
  for (const { from, to, value } of patches.sort((a, b) => a.from - b.from)) {
    if (from < at) throw Error(t('Referências sobrepostas no Markdown.'))
    result += source.slice(at, from) + value
    at = to
  }
  return result + source.slice(at)
}

function metadata(original: string, values: Map<string, string | string[]>, warn: (reason: string) => void) {
  const lines: string[] = []
  const existing = new Set<string>()
  if (original) {
    const parsed = readYamlHeader(original)
    if (!parsed) {
      warn(t('Cabeçalho original preservado sem acrescentar campos do {app}.'))
      return original
    }
    for (const [name, value] of Object.entries(parsed)) {
      const key = name.toLowerCase()
      existing.add(key)
      if (key === 'created_at' || key === 'created_time') existing.add('created')
      if (values.has(name) && JSON.stringify(value) !== JSON.stringify(values.get(name)))
        warn(t('Nos campos já preenchidos, o cabeçalho original tem prioridade.'))
    }
  }
  for (const [key, value] of values) {
    if (existing.has(key.toLowerCase())) continue
    const name = ['title', 'created', 'tags'].includes(key) ? key : JSON.stringify(key)
    lines.push(name + ': ' + JSON.stringify(value))
  }
  if (!lines.length) return original
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  if (!original) return '---\n' + lines.join('\n') + '\n---\n\n'
  const end = original.lastIndexOf('\n') + 1
  const next = original.slice(0, end) + lines.join(eol) + eol + original.slice(end)
  if (readYamlHeader(next)) return next
  warn(t('Cabeçalho original preservado sem acrescentar campos do {app}.'))
  return original
}

async function inspectAsset(root: string, url: string) {
  const directory = join(root, 'assets')
  const source = join(directory, basename(url))
  try {
    if (!(await lstat(directory)).isDirectory()) return
    const stat = await lstat(source, { bigint: true })
    if (stat.isFile()) return { source, stat }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

async function copyAsset(asset: Asset, destination: string) {
  const input = await open(asset.source, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    const verify = async () => {
      const initial = asset.stat, current = await input.stat({ bigint: true })
      if (!current.isFile() || current.size !== initial.size || current.mtimeNs !== initial.mtimeNs || current.ctimeNs !== initial.ctimeNs ||
        current.dev !== initial.dev || current.ino !== initial.ino)
        throw Error(t('Um anexo mudou. Confira a prévia novamente.'))
    }
    await verify()
    const output = await open(destination, 'wx', 0o600)
    try {
      await output.writeFile(input.createReadStream({ autoClose: false }))
      await verify()
      if ((await output.stat({ bigint: true })).size !== asset.stat.size) throw Error(t('Cópia do anexo incompleta.'))
    } finally { await output.close() }
  } finally { await input.close() }
}

async function newFolder(directory: string, root: string, name: string) {
  const folder = await realpath(directory)
  const rel = relative(await realpath(root), folder)
  if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
    throw Error(t('Escolha uma pasta fora da biblioteca do {app}.'))
  for (let n = 1; ; ++n) {
    const path = join(folder, name + (n > 1 ? ' (' + n + ')' : ''))
    try { await mkdir(path, { mode: 0o700 }); return path }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

export async function planNoteExport(root: string, snapshot: ExportSnapshot, id: string | null) {
  const { items, headers, tags } = snapshot
  const selected = items.find(item => item.id === id)
  if (id !== null && !selected) throw Error(t('A nota ou o caderno não está disponível.'))
  const paths = pathsFor(items, selected)
  const summary: TransferSummary = {
    name: filename(selected?.name ?? t('Biblioteca do {app}')), notes: 0, notebooks: 0,
    assets: 0, bytes: 0, links: 0, warnings: [],
  }
  const documents = new Map<string, string>()
  const folders: string[] = []
  const assets = new Map<string, Asset>()
  const filenames: Folder = new Map()
  const byId = new Map(items.map(i => [i.id, i]))
  const tagsByPage = new Map<string, string[]>()
  for (const tag of tags.tags) {
    const path = tagPath(tags.tags, tag.id)
    for (const page of tag.pageIds) if (paths.has(page)) {
      const names = tagsByPage.get(page) ?? []
      names.push(path)
      tagsByPage.set(page, names)
    }
  }

  for (const [itemId, path] of paths) {
    const item = byId.get(itemId)!
    if (item.kind === 'notebook') {
      if (path) folders.push(path)
      ++summary.notebooks
      continue
    }
    const warnings = new Set<string>()
    const warn = (message: string) => { warnings.add(message) }
    let external = 0
    async function resolve(url: string, title: string) {
      const target = libraryDestination(url)
      if (target) {
        const to = paths.get(target.id)
        if (to === undefined || (target.kind === 'notebook') !== (byId.get(target.id)?.kind === 'notebook')) {
          warn(t('Links para destinos fora da seleção ou indisponíveis permanecem como links do {app}.'))
          return url
        }
        ++summary.links
        const suffix = target.kind === 'notebook' ? '/' : 'anchorId' in target ? '#' + target.kind + '-' + target.anchorId : ''
        return href(path, to) + suffix
      }
      if (/^(?:https?:\/\/|mailto:)/i.test(url)) ++external
      if (externalProjectPath.test(url)) warn(t('Arquivos externos continuam vinculados à biblioteca de origem.'))
      if (!attachmentId(url) && !projectAssetPath.test(url)) return url
      let asset = assets.get(url)
      if (!asset) {
        const info = await inspectAsset(root, url)
        if (!info) {
          warn(t('Anexo ausente ou inacessível. {0}', (title || basename(url))))
          return url
        }
        const extension = extname(url)
        const name = title.split(/[\\/]/).at(-1) ?? ''
        const stem = name.toLowerCase().endsWith(extension) ? name.slice(0, -extension.length) : name
        const file = unique(filenames, filename(stem || t('Anexo')), extension)
        asset = { ...info, path: resources + '/' + file }
        assets.set(url, asset)
        ++summary.assets
        summary.bytes += Number(asset.stat.size)
      }
      if (url.endsWith('.pdf')) warn(t('O PDF é copiado sem as marcações do leitor do {app}.'))
      return href(path, asset.path)
    }

    const source = await snapshot.readPage(itemId)
    const bom = source.startsWith('\uFEFF') ? 1 : 0
    const offset = frontMatterEnd(source, bom)
    const data = new Map<string, string | string[]>([['title', item.name]])
    if (headers.createdAt[itemId]) data.set('created', headers.createdAt[itemId])
    const pageTags = tagsByPage.get(itemId)
    if (pageTags?.length) data.set('tags', pageTags)
    const materials: string[] = []
    for (const field of headers.pages[itemId]?.fields ?? []) {
      if (!('name' in field)) continue
      let value = field.value
      if (value && ['file', 'note', 'url'].includes(field.kind)) {
        const title = field.title || (field.kind === 'note' && byId.get(value)?.name) || field.name
        value = await resolve(field.kind === 'note' ? noteLink(value) : value, title)
        const mark = field.mark === undefined ? '' :
          materialMarkKind(field) === 'page' ? t(' · página {0}', field.mark) : ' · ' + field.mark + ' s'
        materials.push('[' + label(field.name) + '](' + value.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')' + mark)
      }
      if (field.kind !== 'text') warn(t('Propriedades personalizadas são exportadas como texto e links.'))
      data.set(['title', 'created', 'tags'].includes(field.name.toLowerCase()) ? t('Nota · {0}', field.name) : field.name, value)
    }
    const header = metadata(source.slice(bom, offset), data, warn)
    const body = await portableBody(source.slice(offset), resolve, tag => tagPath(tags.tags, tag), warn)
    const extra = materials.length ? '\n\n' + materials.join('\n\n') + '\n' : ''
    const content = source.slice(0, bom) + header + body + extra
    if (external) warn(external === 1 ? t('1 link externo preservado.') : t('{0} links externos preservados.', external))
    for (const message of warnings) summary.warnings.push({ path, message })
    documents.set(path, content)
    ++summary.notes
    summary.bytes += Buffer.byteLength(content)
  }

  summary.examples = [...documents.keys()].slice(0, 3)
  async function commit(directory: string) {
    const out = await newFolder(directory, root, summary.name)
    try {
      for (const path of folders) await mkdir(join(out, path), { mode: 0o700 })
      if (assets.size) await mkdir(join(out, resources), { mode: 0o700 })
      for (const asset of assets.values()) await copyAsset(asset, join(out, asset.path))
      for (const [path, content] of documents) await writeFile(join(out, path), content, { flag: 'wx', mode: 0o600 })
      return out
    } catch (error) {
      await rm(out, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  }
  return { summary, commit }
}
