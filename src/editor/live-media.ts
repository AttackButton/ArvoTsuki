import { t } from '../i18n'
import type { EditorView } from '@tiptap/pm/view'
import type { YoutubePlayback } from './youtube-playback'

export type LiveKind = 'youtube' | 'video' | 'audio' | 'animation' | 'pdf' | 'site' | 'document'
export interface LiveMedia {
  kind: LiveKind
  title: string
  status: string
  playing: boolean
  paused?: boolean
  /** Monotonic timestamp of a pause event, distinct from merely opening a paused player. */
  pausedAt?: number
  element: HTMLElement
  pos: number
  pause?(): void
  resume?(): void
  /** A retry may reload the provider. Only offer it on the affected occurrence. */
  retry?(): void
  /** Only an individual request may navigate back to resume this occurrence. */
  resumeInNote?: boolean
  close(): void
}

type Activity = Omit<LiveMedia, 'element' | 'pos'> & { position(): number | undefined }

// State belongs to one mounted occurrence. A URL or file name can appear
// several times in the same note, each with independent controls and state.
const activities = new WeakMap<HTMLElement, Activity>()

export function liveMediaChanged(element: HTMLElement) {
  element.dispatchEvent(new Event('live-media-change', { bubbles: true }))
}

export function reportLiveMedia(element: HTMLElement, next?: Activity) {
  const previous = activities.get(element)
  if (!next && !previous) return
  if (next) activities.set(element, next)
  else activities.delete(element)
  if (!!previous !== !!next) element.toggleAttribute('data-live-media', !!next)
  if (previous?.status !== next?.status || previous?.playing !== next?.playing || previous?.title !== next?.title ||
      previous?.pausedAt !== next?.pausedAt || previous?.resumeInNote !== next?.resumeInNote ||
      !!previous?.pause !== !!next?.pause || !!previous?.resume !== !!next?.resume)
    liveMediaChanged(element)
}

// A bare URL can include private query parameters. The panel needs only
// a recognisable source, not the credentials or the current navigation state.
function displayTitle(value: string) {
  if (!/^https?:\/\//i.test(value.trim())) return value
  try { return new URL(value).host } catch { return t('Endereço da web') }
}

// Resolve positions only when the list is requested. Reading the list must
// never expand a card, access a file, or initiate a network request.
export function liveMedia(view: EditorView, playback?: YoutubePlayback): LiveMedia[] {
  if (view.isDestroyed || !view.dom.isConnected) return []
  const rows: LiveMedia[] = []
  for (const element of view.dom.querySelectorAll<HTMLElement>('[data-live-media]')) {
    const activity = activities.get(element)
    if (!activity) continue
    const { position, title, ...controls } = activity
    const pos = position()
    if (pos === undefined || view.nodeDOM(pos) !== element) continue
    rows.push({ ...controls, title: displayTitle(title), element, pos })
  }
  // A floating player still belongs to its original card in the hidden editor.
  const youtube = playback?.liveMedia()
  if (youtube && view.nodeDOM(youtube.pos) === youtube.element) rows.push({ ...youtube, title: displayTitle(youtube.title) })
  return rows.sort((a, b) => a.pos - b.pos)
}
