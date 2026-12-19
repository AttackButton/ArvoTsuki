import { Extension } from '@tiptap/core'
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { assetPath } from '../shared/image-asset'
import { pageImageElement } from './sized-image-view'

const formats: Record<string, string> = { png: 'PNG', jpg: 'JPEG', jpeg: 'JPEG', svg: 'SVG', gif: 'GIF', webp: 'WebP' }
export const imagePropertiesChanged = 'folio-image-properties'

export function imageFormatLabel(type: string) { return formats[type] }

export function imagePropertiesText(format: string | undefined, width: number, height: number) {
  if (!(width > 0 && height > 0)) return ''
  return (format ? format + ' · ' : '') + width + ' × ' + height + ' px'
}

// Local attachments have an extension assigned from their bytes on import.
// A remote image's URL may have a different suffix from the decoded format.
function displayProperties(image: HTMLImageElement, src: string) {
  if (image.hidden) return ''
  if (image.closest('.animation-card')) return image.dataset.imageProperties ?? ''
  const filename = assetPath.exec(src)?.[1]
  const format = filename && imageFormatLabel(filename.slice(filename.lastIndexOf('.') + 1))
  return imagePropertiesText(format, image.naturalWidth, image.naturalHeight)
}

const selectedImageInfo = new PluginKey<boolean>('folioImageProperties')

export function setSelectedImageInfo(view: EditorView, enabled: boolean) {
  if (view.isDestroyed || selectedImageInfo.getState(view.state) === enabled) return
  view.dispatch(view.state.tr.setMeta(selectedImageInfo, enabled).setMeta('addToHistory', false))
}

// A view decoration keeps the caption outside the document, its undo history
// and the slice copied to the clipboard. The original image stays selectable.
const imagePropertiesPlugin = new Plugin({
  key: selectedImageInfo,
  state: {
    init: () => false,
    apply: (tr, enabled) => tr.getMeta(selectedImageInfo) ?? enabled,
  },
  props: {
    decorations(state) {
      if (!selectedImageInfo.getState(state)) return null
      const selection = state.selection
      if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'image') return null
      return DecorationSet.create(state.doc, [Decoration.widget(selection.to, view => {
        const caption = view.dom.ownerDocument.createElement('span')
        caption.className = 'image-properties'
        caption.setAttribute('role', 'status')
        caption.hidden = true
        return caption
      }, { key: 'image-properties', marks: [], ignoreSelection: true })])
    },
  },
  view(view) {
    function update() {
      if (!selectedImageInfo.getState(view.state)) return
      const selection = view.state.selection
      if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'image') return
      const caption = view.dom.querySelector<HTMLElement>('.image-properties')
      if (!caption) return
      const image = pageImageElement(view.nodeDOM(selection.from))
      const text = image ? displayProperties(image, selection.node.attrs.src) : ''
      if (caption.textContent !== text) caption.textContent = text
      caption.hidden = !text
    }
    view.dom.addEventListener('load', update, true)
    view.dom.addEventListener('error', update, true)
    view.dom.addEventListener(imagePropertiesChanged, update)
    update()
    return { update, destroy() {
      view.dom.removeEventListener('load', update, true)
      view.dom.removeEventListener('error', update, true)
      view.dom.removeEventListener(imagePropertiesChanged, update)
    } }
  },
})

export const ImageProperties = Extension.create({
  name: 'imageProperties',
  addProseMirrorPlugins: () => [imagePropertiesPlugin],
})
