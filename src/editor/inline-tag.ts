import { t } from '../i18n'
import { Node, type Editor } from '@tiptap/core'
import { isInlineTagPath, readInlineTagLabel } from '../shared/inline-tag'
import { isLibraryId } from '../shared/note-link'
import { tagPath, type Tag } from '../shared/tags'

export function readInlineTagElement(el: Element) {
  if (el.tagName !== 'SPAN' || el.childNodes.length !== 1 || el.firstChild?.nodeType !== 3) return null
  return readInlineTagLabel(el.getAttribute('data-notarium-tag'), el.textContent ?? '')
}

interface Catalog {
  byId: Map<string, { path: string; color: string }>
  refresh: Set<() => void>
}

// The catalog belongs to a view. Updating it must not dirty the page, enter
// the undo stack or rewrite the fallback text stored in the Markdown.
const catalogs = new WeakMap<Editor, Catalog>()
function catalogFor(editor: Editor) {
  let catalog = catalogs.get(editor)
  if (!catalog) {
    catalog = { byId: new Map(), refresh: new Set() }
    catalogs.set(editor, catalog)
  }
  return catalog
}

export function setInlineTagCatalog(editor: Editor, tags: Tag[]): void {
  if (editor.isDestroyed) return
  const catalog = catalogFor(editor)
  catalog.byId.clear()
  for (const tag of tags) {
    const display = { path: tagPath(tags, tag.id), color: tag.color }
    catalog.byId.set(tag.id, display)
    for (const alias of tag.aliases ?? []) catalog.byId.set(alias, display)
  }
  for (const refresh of catalog.refresh) refresh()
}

export const InlineTag = Node.create({
  name: 'inlineTag',
  inline: true,
  group: 'inline',
  atom: true,
  // getAttrs reads the validated pair. Ignore unrelated id and path HTML
  // attributes that Tiptap would otherwise import by name.
  addAttributes: () => ({
    id: {
      default: null, rendered: false, parseHTML: () => null,
      validate(value: unknown) { if (!isLibraryId(value)) throw Error(t('Identificador de tag inválido.')) },
    },
    path: {
      default: null, rendered: false, parseHTML: () => null,
      validate(value: unknown) { if (!isInlineTagPath(value)) throw Error(t('Caminho de tag inválido.')) },
    },
  }),
  parseHTML: () => [{
    tag: 'span[data-notarium-tag]',
    priority: 100,
    getAttrs: el => readInlineTagElement(el) ?? false,
  }],
  renderHTML: ({ node }) => ['span', { 'data-notarium-tag': node.attrs.id }, '#' + node.attrs.path],
  renderText: ({ node }) => '#' + node.attrs.path,
  addNodeView() {
    return ({ editor, node }) => {
      const dom = document.createElement('span')
      dom.className = 'inline-tag'
      dom.dataset.notariumTag = node.attrs.id
      const catalog = catalogFor(editor)
      function refresh() {
        const display = catalog.byId.get(node.attrs.id)
        const label = '#' + (display?.path ?? node.attrs.path)
        if (dom.textContent !== label) dom.textContent = label
        if (display) {
          delete dom.dataset.missing
          dom.style.setProperty('--tag-color', display.color)
        } else {
          dom.dataset.missing = 'true'
          dom.style.removeProperty('--tag-color')
        }
      }
      refresh()
      catalog.refresh.add(refresh)
      return { dom, ignoreMutation: () => true, destroy: () => { catalog.refresh.delete(refresh) } }
    }
  },
})
