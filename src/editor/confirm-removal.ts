import { getLanguage, t } from '../i18n'
import { Extension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, type Transaction } from '@tiptap/pm/state'
import { webImageFormatHint, webImageURL } from '../shared/animated-image'
import { avKind } from '../shared/av-media'
import { documentFormat } from '../shared/document-file'
import { tableHasContent } from './table-batch'
import { tablePick } from './table-ranges'

const labels = {
  image: [t('imagem'), t('imagens')],
  gif: ['GIF', 'GIFs'],
  video: [t('vídeo'), t('vídeos')],
  youtube: [t('vídeo do YouTube'), t('vídeos do YouTube')],
  audio: [t('áudio'), t('áudios')],
  pdf: ['PDF', 'PDFs'],
  document: [t('documento'), t('documentos')],
  site: [t('site'), t('sites')],
  table: [t('tabela'), t('tabelas')],
}
type Kind = keyof typeof labels

function kindOf(node: PMNode): Kind | undefined {
  const src = node.attrs.src
  switch (node.type.name) {
    case 'image': {
      const url = webImageURL(src)
      return (url ? webImageFormatHint(url) === 'gif' : /\.gif$/i.test(src)) ? 'gif' : 'image'
    }
    case 'mediaFile': return avKind(src)
    case 'youtubeCard': return 'youtube'
    case 'websiteCard': return 'site'
    case 'documentFile': return documentFormat(src) === 'pdf' ? 'pdf' : 'document'
    case 'table': return 'table'
  }
}

// A delete can also join paragraphs or rebuild list items. Count only whole
// objects lost in the changed ranges, discounting those inserted back.
export function removedObjects(tr: Transaction) {
  const counts = new Map<Kind, number>()
  let filledTables = 0, text = 0
  let removedSize = 0, mediaSize = 0
  function collect(doc: PMNode, from: number, to: number, delta: number) {
    if (to <= from) return
    doc.nodesBetween(from, to, (node, pos) => {
      if (node.isText) {
        text += delta * (Math.min(to, pos + node.nodeSize) - Math.max(pos, from))
        return false
      }
      if (pos < from || pos + node.nodeSize > to) return
      const kind = kindOf(node)
      if (!kind) return
      if (delta > 0 && kind !== 'table') mediaSize = node.nodeSize
      if (kind === 'table' && tableHasContent(node)) filledTables += delta
      counts.set(kind, (counts.get(kind) ?? 0) + delta)
      // A whole table is one object, including any media inside its cells.
      return false
    })
  }
  tr.mapping.maps.forEach((map, i) => map.forEach((a, b, c, d) => {
    removedSize += b - a
    collect(tr.docs[i], a, b, 1)
    collect(tr.docs[i + 1] ?? tr.doc, c, d, -1)
  }))
  let count = 0
  const items: string[] = []
  for (const [kind, number] of counts) {
    if (number <= 0) continue
    count += number
    items.push(number + ' ' + labels[kind][number === 1 ? 0 : 1])
  }
  if (!count) return
  const tables = Math.max(0, counts.get('table') ?? 0)
  return {
    count, media: count > tables, filledTable: tables > 0 && filledTables > 0,
    // The opt-out applies only to the exact media node. Net counts can hide
    // replaced text, other inline objects or a whole block rebuilt by a step.
    singleMedia: count === 1 && tables === 0 && removedSize === mediaSize,
    summary: new Intl.ListFormat(getLanguage()).format(items) + '.' + (text > 0 ? ' ' + t('O texto selecionado também será removido.') : ''),
  }
}

export type RemovalRequest = NonNullable<ReturnType<typeof removedObjects>> & { run: () => void }

// Inspect the transaction before the playback views are detached. Normal
// editing, moving, cutting, pasting and history never arm the guard.
export const ConfirmRemoval = Extension.create({
  name: 'confirmRemoval',
  priority: 1600,
  addStorage: () => ({ deleting: false }),
  addProseMirrorPlugins() {
    const storage = this.storage
    return [new Plugin({ props: {
      handleKeyDown(view, event) {
        if ((event.key === 'Delete' || event.key === 'Backspace') && !event.isComposing && !view.composing &&
            view.editable && (!event.target || event.target === view.dom) && tablePick.getState(view.state)?.axis !== 'table') {
          storage.deleting = true
          queueMicrotask(() => { storage.deleting = false })
        }
        return false
      },
    } })]
  },
  dispatchTransaction({ transaction: tr, next }) {
    if (!tr.docChanged || !(this.storage.deleting || tr.getMeta('removeMedia'))) return next(tr)
    const removed = removedObjects(tr)
    if (!removed) return next(tr)
    const view = this.editor.view
    const run = () => {
      if (view.isDestroyed || !view.editable || view.state.doc !== tr.before) return
      next(closeHistory(tr).setTime(Date.now()))
      view.dispatch(closeHistory(view.state.tr))
    }
    const request = new CustomEvent<RemovalRequest>('remove-objects', { cancelable: true, detail: { ...removed, run } })
    if (view.dom.dispatchEvent(request)) run()
  },
})
