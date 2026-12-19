import { t } from '../i18n'
import { commitObjectSize } from './object-size'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { documentFormat } from '../shared/document-file'

export function previewSizeCommand(view: EditorView, pos: number | undefined) {
  if (pos === undefined || view.isDestroyed || !view.editable) return
  const node = view.state.doc.nodeAt(pos)
  if (!node || !(node.type.name === 'websiteCard' ||
      node.type.name === 'documentFile' && documentFormat(node.attrs.src) === 'pdf')) return
  const half = !node.attrs.halfSize && node.attrs.widthPercent !== 50
  const website = node.type.name === 'websiteCard'
  return {
    restoresDefault: !half && !website,
    label: half ? t('Reduzir largura à metade') : t('Restaurar largura total'),
    title: (half ? t('Usar metade da largura disponível na nota e reduzir a altura da prévia.')
      : t('Voltar a usar toda a largura disponível na nota.')) +
      (node.type.name === 'documentFile' ? ' ' + t('O zoom do PDF é independente.') : ''),
    run() {
      if (view.isDestroyed || !view.editable || view.state.doc.nodeAt(pos) !== node) return
      // A site's automatic width is compact when closed. An explicit 100%
      // keeps "Restaurar largura total" true in both states.
      commitObjectSize(view, pos, node, !half && website
        ? { widthPercent: 100, height: node.attrs.height } : { halfSize: half })
    },
  }
}

// Resizing must not remount the web guest or restart a document request.
export function updatePreviewSize(dom: HTMLElement, current: PMNode, next: PMNode) {
  const { width, height, widthPercent, halfSize } = next.attrs
  if (!next.hasMarkup(current.type, { ...current.attrs, width, height, widthPercent, halfSize }, current.marks)) return false
  dom.toggleAttribute('data-half-size', !!next.attrs.halfSize)
  return true
}
