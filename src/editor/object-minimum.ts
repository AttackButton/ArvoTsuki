export type ObjectKind = 'image' | 'youtubeCard' | 'mediaFile' | 'documentFile' | 'websiteCard'
export type Axis = 'width' | 'height'
export type Dimensions = { width: number; height: number }
export const viewportKind = (kind: ObjectKind) => kind === 'documentFile' || kind === 'websiteCard'
export function objectMinimum(kind: ObjectKind, ratio: number, expanded = false): Dimensions {
  if (viewportKind(kind)) return { width: 320, height: 240 }
  if (!Number.isFinite(ratio) || ratio <= 0) ratio = kind === 'image' ? 1 : 16 / 9
  const width = kind === 'image' ? Math.min(64, 64 * ratio) : !expanded ? 128 : kind === 'youtubeCard' ? 360 : 240
  return { width: Math.max(1, Math.ceil(width)), height: Math.max(1, Math.ceil(width / ratio)) }
}

