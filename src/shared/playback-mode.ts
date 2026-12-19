import type { PlaybackMode } from './api'
import { webImageURL } from './animated-image'
import { assetPath } from './image-asset'

export function isPlaybackMode(value: unknown): value is PlaybackMode {
  return value === 'auto' || value === 'click' || value === 'file'
}

export function hasImagePlaybackMode(src: string) {
  return !!webImageURL(src) || assetPath.test(src) && !src.endsWith('.svg')
}
