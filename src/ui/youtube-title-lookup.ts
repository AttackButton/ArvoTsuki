import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { isGenericYoutubeTitle } from '../editor/youtube-title'
import type { DesktopAPI } from '../shared/api'

const pending = new WeakSet<PMNode>()

// Editing takes precedence, including the time spent typing in the dialog.
export function stopAutomaticTitle(node: PMNode) {
  pending.delete(node)
}

export async function titleInsertedCards(editor: Editor, cards: Map<PMNode, number>,
  api: Pick<DesktopAPI, 'fetchYoutubeTitle'>, signal: AbortSignal) {
  const groups = new Map<string, PMNode[]>()
  for (const node of cards.keys()) {
    const id = node.attrs.videoId
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(node)
    pending.add(node)
  }
  await lookupYoutubeTitles(api, [...groups.keys()], signal, (id, title) => {
    if (editor.isDestroyed || !editor.isEditable) return
    const tr = editor.state.tr
    let remapped = false
    for (const node of groups.get(id)!) {
      if (!pending.delete(node) || !title) continue
      // Follow the exact immutable node if typing moved it while waiting.
      // A new card at the old position with the same ID is a different one.
      let pos = cards.get(node)!
      if (pos >= tr.doc.content.size || tr.doc.nodeAt(pos) !== node) {
        if (!remapped) {
          tr.doc.descendants((child, at) => {
            if (cards.has(child)) cards.set(child, at)
            return !child.isTextblock
          })
          remapped = true
        }
        pos = cards.get(node)!
        if (pos >= tr.doc.content.size || tr.doc.nodeAt(pos) !== node) continue
      }
      tr.setNodeAttribute(pos, 'title', title)
    }
    // Undo should still undo the insertion, even after a slow response.
    if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false))
  })
}

export async function lookupYoutubeTitles(api: Pick<DesktopAPI, 'fetchYoutubeTitle'>, videoIds: readonly string[],
  signal: AbortSignal, receive: (videoId: string, title: string | null) => void): Promise<void> {
  if (signal.aborted || !videoIds.length) return
  // Share a single iterator so even cards in different notes or at different
  // start times consume just one request for the same video.
  const queue = new Set(videoIds).values()
  async function worker() {
    for (const id of queue) {
      if (signal.aborted) return
      let title: string | null = null
      if (/^[\w-]{11}$/.test(id)) {
        try {
          const suggestion = await api.fetchYoutubeTitle(id)
          if (suggestion && !isGenericYoutubeTitle(suggestion)) title = suggestion.trim()
        } catch { /* Report the failed lookup and continue with other videos. */ }
      }
      if (signal.aborted) return
      receive(id, title)
    }
  }

  // An IPC call already in flight can outlive the dialog. Release the caller
  // immediately on cancellation and discard those replies in the workers.
  let stop!: () => void
  const cancelled = new Promise<void>(resolve => { stop = resolve })
  signal.addEventListener('abort', stop, { once: true })
  try {
    await Promise.race([cancelled, Promise.all([worker(), worker(), worker()])])
  } finally {
    signal.removeEventListener('abort', stop)
  }
}
