import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { blockResize } from './block-resize'
import type { EditorView, NodeView } from '@tiptap/pm/view'
import { mountMediaCard, type MediaPlaybackOptions } from './media-file-view'

type Card = NonNullable<ReturnType<typeof mountMediaCard>>
type Position = () => number | undefined
interface MediaHost {
  dom: HTMLElement
  getPos: Position
  node: PMNode
  card?: Card
  mount(): void
}

function sameContainer(before: ResolvedPos, after: ResolvedPos) {
  if (before.depth !== after.depth) return false
  for (let depth = 1; depth <= before.depth; depth++) {
    if (!before.node(depth).sameMarkup(after.node(depth))) return false
  }
  return true
}

/** A moved media block can get a fresh ProseMirror NodeView. Keep its controls
 * and decoder connected through that edit, then bind them to the new position. */
export class MediaFileViews {
  private hosts = new Set<MediaHost>()
  private relocating = false

  attach(node: PMNode, options: MediaPlaybackOptions | undefined, getPos: Position, view: EditorView): NodeView {
    const dom = document.createElement('figure')
    dom.className = 'media-file'
    dom.contentEditable = 'false'
    const host: MediaHost = { dom, node, getPos,
      mount() { host.card = mountMediaCard(dom, host.node, options, getPos, view) },
    }
    const sizing = blockResize(view, dom, getPos, node)
    this.hosts.add(host)
    if (!this.relocating) host.mount()
    return {
      dom,
      update(next) {
        if (next.type !== node.type || next.attrs.src !== node.attrs.src || next.attrs.name !== node.attrs.name ||
            next.attrs.sourceUrl !== node.attrs.sourceUrl || next.attrs.documentId !== node.attrs.documentId) return false
        sizing?.update(next)
        host.node = next
        host.card?.update(next)
        return true
      },
      stopEvent: event => event.target instanceof Element && !!event.target.closest('button, audio, video'),
      ignoreMutation: record => record.type !== 'selection',
      destroy: () => { this.hosts.delete(host); sizing?.destroy(); host.card?.destroy() },
    }
  }

  beforeEdit(tr: Transaction, currentDoc: () => PMNode) {
    if (!tr.docChanged || this.relocating || !this.hosts.size) return
    const liveSources = new Set<string>()
    for (const host of this.hosts) if (host.card?.hasState()) liveSources.add(host.node.attrs.src)
    if (!liveSources.size) return
    const touched = new Set<string>()
    const occurrences = new Map<PMNode, number>()
    const live = []
    for (const host of this.hosts) {
      if (!liveSources.has(host.node.attrs.src) || !host.dom.isConnected) continue
      const pos = host.getPos()
      if (pos === undefined) continue
      const node = tr.before.nodeAt(pos)
      if (!node) continue
      occurrences.set(node, (occurrences.get(node) ?? 0) + 1)
      const mapped = tr.mapping.mapResult(pos)
      if (mapped.deleted || !sameContainer(tr.before.resolve(pos), tr.doc.resolve(mapped.pos)))
        touched.add(node.attrs.src)
      if (host.card?.hasState()) live.push({ host, card: host.card, node, pos, mapped })
    }
    const parked: { card: Card; staging: HTMLElement; node: PMNode; oldPos: number; mappedPos?: number }[] = []
    for (const { host, card, node, pos, mapped } of live) {
      // ProseMirror can reuse one occurrence's shell for an equal sibling.
      // Rebind every live occurrence of an affected source, even the stationary one.
      if (!touched.has(node.attrs.src)) continue
      const staging = host.dom.ownerDocument.createElement('figure')
      staging.hidden = true
      host.dom.ownerDocument.body.append(staging)
      card.moveTo(staging, () => undefined)
      parked.push({ card, staging, node, oldPos: pos, mappedPos: !mapped.deleted ? mapped.pos : undefined })
      host.card = undefined
    }
    if (!parked.length) return
    this.relocating = true
    return () => {
      this.relocating = false
      const doc = currentDoc()
      const byPosition = new Map<number, MediaHost>()
      const byModel = new Map<PMNode, MediaHost | null>()
      for (const host of this.hosts) {
        const pos = host.getPos()
        if (pos === undefined) continue
        const node = doc.nodeAt(pos)
        if (!node) continue
        byPosition.set(pos, host)
        byModel.set(node, byModel.has(node) ? null : host)
      }
      for (const { card, staging, node, oldPos, mappedPos } of parked) {
        // A paste of the same file is a distinct occurrence. The moved model
        // node itself is shared across the old/new document, even across lists.
        const pos = doc === tr.before ? oldPos : mappedPos
        const target = pos !== undefined && doc.nodeAt(pos) === node ? byPosition.get(pos) :
          occurrences.get(node) === 1 ? byModel.get(node) : null
        if (target) {
          target.card?.destroy()
          for (const child of [...target.dom.children]) if (!child.classList.contains('object-handles')) child.remove()
          card.moveTo(target.dom, target.getPos)
          target.card = card
          card.update(target.node)
          target.dom.dispatchEvent(new Event('thumbnail-ready'))
        } else card.destroy()
        staging.remove()
      }
      for (const host of this.hosts) if (!host.card) host.mount()
    }
  }
}
