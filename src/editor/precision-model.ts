import type { DesktopAPI, Preferences } from '../shared/api'
import { getLanguage, t } from '../i18n'

export interface PrecisionState {
  rate: number
  paused: boolean
  seconds: number
  frame?: number
  total?: number
  approximate?: boolean
  unavailable?: boolean
  requiresRemoteLoad?: boolean
  pending?: boolean
  // Undefined means continuous adjustment. An empty list means the provider is loading.
  rates?: number[]
}

export interface AnimationTrack {
  total: number
  timeAt(frame: number): Promise<number>
}

export interface PrecisionController {
  kind: 'video' | 'audio' | 'animation' | 'youtube'
  src: string
  state(): PrecisionState
  setRate(rate: number): void
  toggle(): void
  step?(direction: -1 | 1): void
  seek?(seconds: number): void
  seekFrame?(frame: number): void
  frameTrack?(): Promise<AnimationTrack | undefined>
  prepare?(): void
}

export type PrecisionAnchor = { x: number; y: number }
export type PrecisionAction = { icon: 'speed' | 'previous' | 'next' | 'controls' | 'position'; label: string; hint?: string; shortcut?: string; pressed?: boolean; run(at: PrecisionAnchor): void }
export type SpeedAPI = Pick<DesktopAPI, 'mediaSpeed'>

export function frameAction(keys: Preferences['mediaFrameKeys'], direction: -1 | 1, approximate = false) {
  const next = direction === 1
  const label = approximate ? (next ? t('Avançar um quadro') : t('Recuar um quadro'))
    : (next ? t('Próximo quadro') : t('Quadro anterior'))
  const shortcut = keys === 'off' ? undefined :
    keys === 'brackets' ? (next ? ']' : '[') :
    keys === 'punctuation' ? (next ? '.' : ',') :
    next ? 'Shift+ArrowRight' : 'Shift+ArrowLeft'
  return { label, shortcut }
}

export function speedLabel(rate: number) {
  return rate.toLocaleString(getLanguage(), { maximumFractionDigits: 3 }) + '×'
}

export function adjacentSpeed(state: PrecisionState, direction: -1 | 1) {
  if (state.rates) return direction === 1
    ? state.rates.find(rate => rate > state.rate)
    : state.rates.findLast(rate => rate < state.rate)
  const next = Math.round((state.rate + direction / 10) * 100) / 100
  return next >= 0.1 && next <= 4 ? next : undefined
}
