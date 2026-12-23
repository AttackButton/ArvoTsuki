import { useLayoutEffect, useState } from 'react'
import { liveMedia, type LiveMedia } from '../editor/live-media'
import type { PageSession } from './PageSession'

export type OpenItem = LiveMedia & { pageId: string }
export interface Sources {
  sessions: ReadonlyMap<string, PageSession>
  ids: readonly string[]
}

// Subscribe only while the user has the menu or the dialog open. The page
// sessions are the source of truth, including tabs with a floating player.
export function useOpenItems({ sessions, ids }: Sources) {
  const [, refresh] = useState(0)
  const tabs = ids.map(id => sessions.get(id)).filter((tab): tab is PageSession => !!tab && !tab.editor.isDestroyed && tab.editor.view.dom.isConnected)
  // Replace the listeners during the commit. A passive cleanup can cancel
  // the next batch's redraw if the user resumes immediately after pausing.
  useLayoutEffect(() => {
    let frame = 0
    const redraw = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; refresh(n => n + 1) })
    }
    const cleanups = tabs.map(tab => {
      const editor = tab.editor
      const dom = editor.view.dom
      dom.addEventListener('live-media-change', redraw)
      editor.on('update', redraw)
      return () => {
        dom.removeEventListener('live-media-change', redraw)
        editor.off('update', redraw)
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      cleanups.forEach(cleanup => cleanup())
    }
  })
  return tabs.flatMap(tab => liveMedia(tab.editor.view, tab.playback).map(row => ({ ...row, pageId: tab.id })))
}

export type MediaCommand = 'Pausar' | 'Retomar' | 'Fechar'

// Starting another file in the same note pauses its predecessor. YouTube
// also has a single floating player shared between tabs. Respect those
// constraints even when the currently playing item is outside the filter.
function playbackGroup(item: OpenItem) {
  if (item.kind === 'youtube') return 'youtube'
  if (item.kind === 'video' || item.kind === 'audio') return item.pageId
}

export function actionTargets(command: MediaCommand, list: OpenItem[], all: OpenItem[]) {
  if (command === 'Fechar') return list
  // A pending YouTube start can be cancelled and reserves its playback
  // group without being counted as confirmed playback in the filters.
  if (command === 'Pausar') return list.filter(item => item.pause)
  const busy = new Set(all.filter(item => item.playing || item.pause).map(playbackGroup))
  const latest = new Map<string, OpenItem>()
  const animations: OpenItem[] = []
  for (const item of list) {
    if (!item.paused || !item.resume) continue
    if (item.kind === 'animation') animations.push(item)
    // A restored but idle YouTube iframe is not a paused stream. Never
    // trigger a first play or reopen a suspended iframe from a batch.
    const group = playbackGroup(item)
    if (!group || busy.has(group) || item.pausedAt === undefined) continue
    const previous = latest.get(group)
    if (!previous || previous.pausedAt! < item.pausedAt) latest.set(group, item)
  }
  return [...animations, ...latest.values()]
}

export function runMediaAction(command: MediaCommand, targets: OpenItem[]) {
  // Closing a card can synchronously change other views. Operate only on
  // the snapshot whose count was shown to the user.
  for (const item of targets) {
    if (!item.element.isConnected) continue
    if (command === 'Fechar') item.close()
    else if (command === 'Pausar') item.pause?.()
    else item.resume?.()
  }
}
