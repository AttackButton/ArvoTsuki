import type { Preferences } from './api'

export function frameCommand(mode: Preferences['mediaFrameKeys'], key: string, shift: boolean) {
  if (mode === 'brackets') {
    if (key === '[' || key === ']') return { direction: key === '[' ? -1 as const : 1 as const, pausedOnly: false }
    return
  }
  const punctuation = !shift && (key === ',' || key === '.')
  const arrow = key === 'ArrowLeft' || key === 'ArrowRight'
  if (mode === 'off' || (!punctuation && !arrow)) return
  if (mode === 'shift' && !(shift && arrow) || mode === 'punctuation' && !punctuation) return
  const direction: -1 | 1 = key === ',' || key === 'ArrowLeft' ? -1 : 1
  return { direction, pausedOnly: arrow && !shift }
}
