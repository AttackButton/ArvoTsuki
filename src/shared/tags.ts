import { t } from '../i18n'
import { isLibraryId } from './note-link'

export interface Tag {
  id: string
  name: string
  color: string
  parentId: string | null
  /** Union of manual and inline assignments, including pages in the trash. */
  pageIds: string[]
  /** Both lists are present when any page mentions this tag in its body. */
  manualPageIds?: string[]
  inlinePageIds?: string[]
  /** IDs referenced in Markdown before a merge. */
  aliases?: string[]
}

export function withTagPages(tag: Tag, manual: string[], inline: string[]): Tag {
  if (inline.length) return {
    ...tag, manualPageIds: manual, inlinePageIds: inline,
    pageIds: [...new Set([...manual, ...inline])],
  }
  const { manualPageIds, inlinePageIds, ...rest } = tag
  return { ...rest, pageIds: manual }
}

export interface TagState {
  revision: number
  tags: Tag[]
}

export type TagNameFormat = 'original' | 'upper' | 'lower' | 'title' | 'camel' | 'pascal' | 'snake' | 'kebab' | 'words'

export type TagAction =
  | { type: 'create'; path: string; color?: string; pageId?: string }
  | { type: 'assign'; id: string; pageId: string; assigned: boolean }
  | { type: 'edit'; id: string; name: string; parentId: string | null; color: string; format?: TagNameFormat }
  | { type: 'rename'; ids: string[]; prefix: string; suffix: string; format?: TagNameFormat }
  | { type: 'merge'; ids: string[]; target: { id: string } | { path: string; color?: string } }
  | { type: 'delete'; ids: string[]; unusedOnly?: boolean }

export const MAX_TAG_DEPTH = 6
export const TAG_COLORS = [
  '#8b73de', '#2a9c92', '#d78c38', '#528dda', '#cf6489', '#73a448',
  '#bd77cd', '#2698b2', '#c3952c', '#da6957', '#717cce', '#778695',
]

const depthError = () => t('Use no máximo {0} níveis de tags.', MAX_TAG_DEPTH)

function tagName(value: string) {
  if (typeof value !== 'string' || /[\/\x00-\x1f\x7f]/.test(value)) throw Error(t('Nome de tag inválido.'))
  const name = value.trim().normalize('NFC')
  if (!name || name.length > 200) throw Error(t('Use de 1 a 200 caracteres em cada nível da tag.'))
  if (name.startsWith('#')) throw Error(t('Use # apenas no início do caminho da tag.'))
  return name
}

function initialUpper(word: string) {
  return word.replace(/\p{L}/u, letter => letter.toLocaleUpperCase('pt-BR'))
}

// Work on a single level. A separator change must never move a tag to another parent.
function formattedName(value: string, format: TagNameFormat = 'original') {
  const name = tagName(value)
  switch (format) {
    case 'original': return name
    case 'upper': return tagName(name.toLocaleUpperCase('pt-BR'))
    case 'lower': return tagName(name.toLocaleLowerCase('pt-BR'))
    case 'title': return tagName(name.toLocaleLowerCase('pt-BR').replace(/[^\s_\p{Pd}]+/gu, initialUpper))
    case 'camel': case 'pascal': case 'snake': case 'kebab': case 'words': {
      // Recognize existing word boundaries in "minhaNota" and "PDFAnotado".
      const words = name.replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
        .replace(/([\p{Ll}\p{Nd}])(\p{Lu})/gu, '$1 $2')
        .toLocaleLowerCase('pt-BR').split(/[\s_\p{Pd}]+/u).filter(Boolean)
      if (format === 'camel' || format === 'pascal')
        return tagName(words.map((word, i) => i === 0 && format === 'camel' ? word : initialUpper(word)).join(''))
      return tagName(words.join(format === 'snake' ? '_' : format === 'kebab' ? '-' : ' '))
    }
    default: throw Error(t('Formato de nome de tag inválido.'))
  }
}

/** Case and Unicode composition do not create new tags. Keep accents distinct. */
export function tagKey(text: string) {
  return text.trim().replace(/^#/, '').split('/').map(part => part.trim().normalize('NFC').toLowerCase()).join('/')
}

export function tagParts(path: string) {
  if (typeof path !== 'string') throw Error(t('Informe o caminho da tag.'))
  const parts = path.trim().replace(/^#/, '').split('/')
  if (parts.length > MAX_TAG_DEPTH) throw Error(depthError())
  return parts.map(tagName)
}

function tagColor(value: string) {
  if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) throw Error(t('Escolha uma cor válida para a tag.'))
  return value.toLowerCase()
}

function ancestors(tag: Tag, byId: Map<string, Tag>) {
  const chain = [tag]
  while (tag.parentId !== null) {
    const parent = byId.get(tag.parentId)
    if (!parent) throw Error(t('A tag pai não existe.'))
    if (chain.includes(parent)) throw Error(t('A operação criaria uma referência circular entre as tags.'))
    if (chain.length >= MAX_TAG_DEPTH) throw Error(depthError())
    chain.push(parent)
    tag = parent
  }
  return chain
}

export function validateTagState(value: unknown): asserts value is TagState {
  const state = value as TagState
  if (!state || !Number.isSafeInteger(state.revision) || state.revision < 0 || !Array.isArray(state.tags))
    throw Error(t('O registro de tags é inválido.'))
  const byId = new Map<string, Tag>()
  const reserved = new Set<string>()
  const siblings = new Set<string>()
  for (const tag of state.tags) {
    if (!tag || !isLibraryId(tag.id) || reserved.has(tag.id) || tagName(tag.name) !== tag.name ||
        (tag.parentId !== null && !isLibraryId(tag.parentId)) ||
        tagColor(tag.color) !== tag.color || !Array.isArray(tag.pageIds))
      throw Error(t('O registro de tags contém dados inválidos.'))
    reserved.add(tag.id)
    if (tag.aliases !== undefined) {
      if (!Array.isArray(tag.aliases)) throw Error(t('Referências de tags mescladas inválidas.'))
      for (const id of tag.aliases) {
        if (!isLibraryId(id) || reserved.has(id)) throw Error(t('Referência de tag mesclada inválida.'))
        reserved.add(id)
      }
    }
    const pages = new Set<string>()
    for (const id of tag.pageIds) {
      if (!isLibraryId(id) || pages.has(id)) throw Error(t('O vínculo entre a nota e a tag é inválido.'))
      pages.add(id)
    }
    const { manualPageIds, inlinePageIds } = tag
    if (manualPageIds !== undefined || inlinePageIds !== undefined) {
      if (!Array.isArray(manualPageIds) || !Array.isArray(inlinePageIds) || !inlinePageIds.length ||
          new Set(manualPageIds).size !== manualPageIds.length || new Set(inlinePageIds).size !== inlinePageIds.length)
        throw Error(t('Os vínculos manuais e no texto da nota são inválidos.'))
      const union = new Set([...manualPageIds, ...inlinePageIds])
      if (union.size !== pages.size || tag.pageIds.some(id => !union.has(id)))
        throw Error(t('Os vínculos da tag não correspondem às notas.'))
    }
    const key = tag.parentId + '/' + tagKey(tag.name)
    if (siblings.has(key)) throw Error(t('Já existe uma tag “{0}” nesse nível. Escolha outro nome ou mescle as tags.', tag.name))
    siblings.add(key)
    byId.set(tag.id, tag)
  }
  for (const tag of state.tags) ancestors(tag, byId)
}

// The library sends immutable snapshots. Build paths once per snapshot and
// defer indexing page assignments until a search actually uses them.
interface TagIndex {
  paths: Map<string, string>
  direct?: Map<string, Set<string>>
  inclusive?: Map<string, Set<string>>
}
const indexes = new WeakMap<readonly Tag[], TagIndex>()

function indexFor(tags: readonly Tag[]) {
  let index = indexes.get(tags)
  if (!index) {
    const byId = new Map(tags.map(tag => [tag.id, tag]))
    const paths = new Map<string, string>()
    for (const tag of tags) {
      const path = ancestors(tag, byId).reverse().map(parent => parent.name).join('/')
      paths.set(tag.id, path)
      for (const alias of tag.aliases ?? []) paths.set(alias, path)
    }
    index = { paths }
    indexes.set(tags, index)
  }
  return index
}

export function tagPath(tags: readonly Tag[], id: string) {
  return indexFor(tags).paths.get(id) ?? ''
}

export function tagMatches(tags: readonly Tag[], pageId: string, ids: readonly string[], mode: 'all' | 'any', descendants: boolean) {
  if (!ids.length) return true
  const index = indexFor(tags)
  const key = descendants ? 'inclusive' : 'direct'
  if (!index[key]) {
    const byPage = new Map<string, Set<string>>()
    const byId = new Map(tags.map(tag => [tag.id, tag]))
    for (const tag of tags) {
      const matches = descendants ? ancestors(tag, byId) : [tag]
      for (const page of tag.pageIds) {
        const assigned = byPage.get(page) ?? new Set<string>()
        for (const match of matches) assigned.add(match.id)
        byPage.set(page, assigned)
      }
    }
    index[key] = byPage
  }
  const assigned = index[key].get(pageId)
  return !!assigned && (mode === 'all' ? ids.every(id => assigned.has(id)) : ids.some(id => assigned.has(id)))
}

/** Apply a single atomic command. Page permissions apply only to a new
 * assignment or removal, never to existing links that may be in the trash. */
export function applyTagAction(state: TagState, action: TagAction, pageIds: ReadonlySet<string>): TagState {
  validateTagState(state)
  if (!action || typeof action !== 'object') throw Error(t('Ação de tags inválida.'))
  const tags = new Map(state.tags.map(tag => [tag.id, tag]))
  function requireTag(id: string) {
    const tag = tags.get(id)
    if (!tag) throw Error(t('A tag não existe mais.'))
    return tag
  }
  function selection(ids: string[]) {
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length)
      throw Error(t('Selecione uma ou mais tags distintas.'))
    return Array.from(ids, requireTag)
  }
  function assign(tag: Tag, pageId: string, assigned: boolean) {
    if (!isLibraryId(pageId) || !pageIds.has(pageId)) throw Error(t('A nota não está disponível.'))
    if (typeof assigned !== 'boolean') throw Error(t('Vínculo de tag inválido.'))
    const manual = tag.manualPageIds ?? tag.pageIds
    if (manual.includes(pageId) === assigned) return
    const next = assigned ? [...manual, pageId] : manual.filter(id => id !== pageId)
    tags.set(tag.id, withTagPages(tag, next, tag.inlinePageIds ?? []))
  }
  function create(path: string, color?: string) {
    const parts = tagParts(path)
    const chosen = color === undefined ? undefined : tagColor(color)
    let parentId: string | null = null
    let tag: Tag | undefined
    for (const [index, name] of parts.entries()) {
      const key = tagKey(name)
      tag = state.tags.find(item => item.parentId === parentId && tagKey(item.name) === key)
      if (!tag) {
        const automatic = TAG_COLORS[tags.size % TAG_COLORS.length]
        tag = { id: crypto.randomUUID(), name, parentId, pageIds: [],
          color: index === parts.length - 1 && chosen ? chosen : automatic }
        tags.set(tag.id, tag)
      }
      parentId = tag.id
    }
    return tag!
  }

  switch (action.type) {
    case 'create': {
      const tag = create(action.path, action.color)
      if (action.pageId !== undefined) assign(tag, action.pageId, true)
      break
    }
    case 'assign':
      assign(requireTag(action.id), action.pageId, action.assigned)
      break
    case 'edit': {
      const tag = requireTag(action.id)
      const { parentId } = action
      if (parentId !== null) requireTag(parentId)
      const name = formattedName(action.name, action.format)
      const color = tagColor(action.color)
      if (tag.parentId !== parentId || tag.name !== name || tag.color !== color)
        tags.set(tag.id, { ...tag, parentId, name, color })
      break
    }
    case 'rename': {
      const { prefix, suffix, format = 'original' } = action
      if (typeof prefix !== 'string' || typeof suffix !== 'string' || (format === 'original' && !prefix.trim() && !suffix.trim()))
        throw Error(t('Escolha um formato ou digite um prefixo ou sufixo.'))
      for (const tag of selection(action.ids)) {
        const name = formattedName(prefix + tag.name + suffix, format)
        if (tag.name !== name) tags.set(tag.id, { ...tag, name })
      }
      break
    }
    case 'merge': {
      const selected = selection(action.ids)
      const { target } = action
      if (!target || typeof target !== 'object' || ('id' in target) === ('path' in target))
        throw Error(t('Escolha a tag de destino.'))
      const destination = 'id' in target ? requireTag(target.id) : create(target.path, target.color)
      if ('path' in target && state.tags.includes(destination))
        throw Error(t('A tag de destino já existe. Escolha essa tag ou indique um novo caminho.'))
      const sources = new Set(selected.map(tag => tag.id))
      sources.delete(destination.id)
      if (!sources.size || ('path' in target && sources.size < 2)) throw Error(t('Escolha ao menos duas tags para mesclar.'))
      if (ancestors(destination, tags).some(tag => sources.has(tag.id)))
        throw Error(t('O destino não pode ficar dentro de uma tag que será mesclada.'))
      const manual = new Set(destination.manualPageIds ?? destination.pageIds)
      const inline = new Set(destination.inlinePageIds)
      const aliases = [...destination.aliases ?? []]
      for (const id of sources) {
        const source = requireTag(id)
        for (const pageId of source.manualPageIds ?? source.pageIds) manual.add(pageId)
        for (const pageId of source.inlinePageIds ?? []) inline.add(pageId)
        aliases.push(id, ...source.aliases ?? [])
        tags.delete(id)
      }
      tags.set(destination.id, withTagPages({ ...destination, aliases }, [...manual], [...inline]))
      for (const tag of tags.values()) {
        if (tag.parentId && sources.has(tag.parentId)) tags.set(tag.id, { ...tag, parentId: destination.id })
      }
      break
    }
    case 'delete': {
      const selected = selection(action.ids)
      if (action.unusedOnly !== undefined && typeof action.unusedOnly !== 'boolean') throw Error(t('Ação de tags inválida.'))
      if (action.unusedOnly && selected.some(tag => tag.pageIds.length))
        throw Error(t('Uma das tags está em uso. Confira a seleção de tags sem uso.'))
      const removed = new Set(action.ids)
      for (const tag of state.tags) {
        if (removed.has(tag.id)) continue
        let { parentId } = tag
        while (parentId && removed.has(parentId)) parentId = requireTag(parentId).parentId
        if (parentId !== tag.parentId) tags.set(tag.id, { ...tag, parentId })
      }
      for (const id of removed) tags.delete(id)
      break
    }
    default:
      throw Error(t('Ação de tags inválida.'))
  }

  if (tags.size === state.tags.length && state.tags.every(tag => tags.get(tag.id) === tag)) return state
  const result = { revision: state.revision + 1, tags: [...tags.values()] }
  validateTagState(result)
  return result
}
