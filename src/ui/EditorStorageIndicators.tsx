import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { memo, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { blockMediaSelector, mediaAtTarget } from '../editor/media-range-selection'
import { videoURL } from '../editor/schema'
import { StorageIndicator } from './StorageIndicator'

export function mediaReference(node: PMNode) {
  const { src, videoId, start, name, alt, title } = node.attrs
  return { src: node.type.name === 'youtubeCard' ? videoURL(videoId, start) : src, name: name || alt || title }
}

const selector = blockMediaSelector + ', .animation-card, img[data-page-image]'
let serial = 0
interface Target {
  element: HTMLElement
  id: number
  src: string
  name?: string
  caption?: HTMLElement
}

export const EditorStorageIndicators = memo(function EditorStorageIndicators({ editor }: { editor: Editor }) {
  const [items, setItems] = useState<Target[]>([])
  useLayoutEffect(() => {
    const view = editor.view
    const root = view.dom
    const visible = new Map<HTMLElement, Target>()
    const observed = new Set<HTMLElement>()
    const observer = new IntersectionObserver(entries => {
      if (view.isDestroyed) return
      for (const entry of entries) {
        const element = entry.target as HTMLElement
        if (!entry.isIntersecting || !root.contains(element)) {
          visible.delete(element)
          continue
        }
        const media = mediaAtTarget(view, element)
        if (!media) continue
        const caption = element.querySelector<HTMLElement>(element.matches('.website-card') ? 'figcaption' : 'figcaption strong')
        visible.set(element, { element, id: ++serial, ...mediaReference(media.node), caption: caption ?? undefined })
      }
      setItems([...visible.values()])
    }, { rootMargin: '150px' })
    function watch(element: HTMLElement) {
      if (observed.has(element) || element.matches('img') && element.closest('.animation-card')) return
      observed.add(element)
      observer.observe(element)
    }
    root.querySelectorAll<HTMLElement>(selector).forEach(watch)
    // EditorContent can replace node views during moves, undo and tab switches.
    // Follow only added/removed media, without scanning the note as text is typed.
    const changes = new MutationObserver(records => {
      let removed = false
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (node instanceof HTMLElement && (observed.has(node) || node.querySelector(selector))) removed = true
        }
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue
          if (node.matches(selector)) watch(node)
          node.querySelectorAll<HTMLElement>(selector).forEach(watch)
        }
      }
      if (!removed) return
      for (const target of observed) {
        if (root.contains(target)) continue
        observer.unobserve(target)
        observed.delete(target)
        visible.delete(target)
      }
      setItems([...visible.values()])
    })
    changes.observe(root, { childList: true, subtree: true })
    return () => { changes.disconnect(); observer.disconnect() }
  }, [editor])
  // Keep the actual <img> as the editor's inline node. An anchor follows its
  // size, zoom and scroll position without inserting a wrapper or caret stop.
  return items.map(({ element, caption, src, name, id }) => caption ? createPortal(
    <StorageIndicator src={src} name={name} target={element} />, caption, id,
  ) : <StorageIndicator key={id} src={src} name={name} target={element} imageAnchor={'--storage-image-' + id} />)
})
