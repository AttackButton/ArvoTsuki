import { isLibraryId } from './note-link'

export function isVisualGroup(value: unknown): value is string {
  return typeof value === 'string' && (value.startsWith('h-') || value.startsWith('v-')) && isLibraryId(value.slice(2))
}

export function isCellVerticalAlign(value: unknown): value is 'top' | 'middle' | 'bottom' {
  return value === 'top' || value === 'middle' || value === 'bottom'
}

export function cellRotation(value: string | null) {
  return value === '90' ? 90 : value === '270' ? 270 : null
}

export function hiddenBorderMask(value: string | null) {
  return value !== null && /^(?:\d|1[0-5])$/.test(value) ? Number(value) : null
}

export function isHiddenDividers(value: unknown): value is 'rows' | 'columns' | 'both' {
  return value === 'rows' || value === 'columns' || value === 'both'
}
