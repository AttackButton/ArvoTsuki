import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { MAX_IMAGE_DIMENSION } from '../shared/image-size'
import type { MediaOccurrence } from './media-actions'
import {
  commitObjectSize, commitSizeBatch, objectKind, objectMinimum, objectSize, setObjectSize, videoRatio, viewportKind,
  type Axis, type Dimensions, type ObjectKind, type Preference,
} from './object-size'
import { imageMinimum, pageImageElement } from './sized-image-view'

export const objectLabels: Record<ObjectKind, string> = {
  image: t('Imagens'), mediaFile: t('Vídeos'), youtubeCard: 'YouTube', documentFile: 'PDFs', websiteCard: t('Sites'),
}
export const allObjectKinds = Object.keys(objectLabels) as ObjectKind[]
export type MediaKind = ObjectKind | 'videos' | readonly ObjectKind[]
export function mediaKinds(kind: MediaKind): readonly ObjectKind[] {
  if (kind === 'videos') return ['mediaFile', 'youtubeCard']
  return typeof kind === 'string' ? [kind] : kind
}

export const sizeChoices = {
  minWidth: t('Igualar à menor largura'),
  maxWidth: t('Igualar à maior largura'),
  minHeight: t('Igualar à menor altura'),
  maxHeight: t('Igualar à maior altura'),
  auto: t('Restaurar tamanho automático'),
} as const
export type SizeChoice = keyof typeof sizeChoices
type RelativeSize = Exclude<SizeChoice, 'auto'>
type Measurement = { minimum: Dimensions; size?: Partial<Dimensions> }
export type MediaMeasurements = Map<number, Measurement>

export function mediaRows(doc: PMNode, filter: MediaKind) {
  const kinds = mediaKinds(filter)
  const rows: { node: PMNode; pos: number; kind: ObjectKind }[] = []
  doc.descendants((node, pos) => {
    const kind = objectKind(node)
    if (kind && kinds.includes(kind)) rows.push({ node, pos, kind })
  })
  return rows
}

export function measureObject(element: HTMLElement, node: PMNode, kind: ObjectKind): Measurement {
  const image = kind === 'image' ? pageImageElement(element) : null
  const size = objectSize(element, kind)
  const expanded = kind === 'mediaFile' ? !!element.querySelector('video') : element.hasAttribute('data-player-open')
  const ratio = image?.naturalHeight ? image.naturalWidth / image.naturalHeight :
    kind === 'image' ? 1 : kind === 'mediaFile' ? videoRatio(element) : 16 / 9
  const minimum = image ? imageMinimum(image, ratio) : objectMinimum(kind, ratio, expanded)
  // A closed note has no live guest. Only explicit measurements can be used
  // for these previews. Never infer the size from a collapsed caption.
  if (element.hasAttribute('data-size-placeholder') && (!size || viewportKind(kind))) {
    const { width, height, halfSize, widthPercent } = node.attrs
    return { minimum, size: {
      width: (width || halfSize || widthPercent) ? size?.width ?? width : undefined,
      height: (height || halfSize) ? size?.height ?? height : undefined,
    } }
  }
  return { minimum, size }
}

export function measureMedia(view: EditorView, kind: MediaKind) {
  return measureOccurrences(view, mediaRows(view.state.doc, kind))
}

export function measureOccurrences(view: EditorView, cards: readonly MediaOccurrence[]) {
  const measurements: MediaMeasurements = new Map()
  for (const { node, pos } of cards) {
    const kind = objectKind(node)
    if (!kind) continue
    const element = view.nodeDOM(pos)
    if (element instanceof HTMLElement) measurements.set(pos, measureObject(element, node, kind))
  }
  return measurements
}

function sizeAxis(choice: SizeChoice): Axis {
  return choice.endsWith('Height') ? 'height' : 'width'
}

export function referenceSize(measurements: MediaMeasurements, choice: SizeChoice) {
  let reference: number | undefined
  const axis = sizeAxis(choice)
  for (const { size } of measurements.values()) {
    const value = size?.[axis]
    if (value && value > 0) reference = reference === undefined ? value : combineSize(reference, value, choice)
  }
  return reference
}

export function combineSize(first: number, next: number, choice: SizeChoice) {
  return choice.startsWith('min') ? Math.min(first, next) : Math.max(first, next)
}

function dimension(value: number, min: number) {
  return Math.min(MAX_IMAGE_DIMENSION, Math.max(1, Math.round(value), Math.ceil(min)))
}

type SizeField = Axis | 'widthPercent'

function attributes(node: PMNode, kind: ObjectKind, axis: SizeField, value?: number, measured?: Measurement): Preference {
  if (value === undefined) return {}
  const min = measured?.minimum ?? objectMinimum(kind, kind === 'image' ? 1 : 16 / 9)
  if (viewportKind(kind)) {
    const { width, height, halfSize, widthPercent } = node.attrs
    if (axis === 'height') return { height: dimension(value, min.height), width, widthPercent: halfSize ? 50 : widthPercent }
    // Changing a half-sized viewport's width should keep its displayed height.
    return {
      [axis]: axis === 'widthPercent' ? value : dimension(value, min.width),
      height: halfSize && measured?.size?.height ? dimension(measured.size.height, min.height) : height,
    }
  }
  if (axis === 'widthPercent') return { widthPercent: value }
  // Keep the canonical YouTube width. Its height always means 9/16 of the
  // player width, even in a mixed group containing captions or PDF controls.
  if (kind === 'youtubeCard') return { width: dimension(axis === 'height' ? value * 16 / 9 : value, min.width) }
  return { [axis]: dimension(value, min[axis]) }
}

// Measure once before any edits. Preserve automatic and percentage sizing
// on the reference, ties and objects already at their own size limit.
export function relativeSize(measurements: MediaMeasurements, choice: RelativeSize) {
  const axis = sizeAxis(choice)
  const reference = referenceSize(measurements, choice)
  const value = reference ? Math.max(1, Math.round(reference)) : 0
  function adjustment({ node, pos }: MediaOccurrence) {
    const kind = objectKind(node)
    if (!kind || !reference) return
    const measured = measurements.get(pos)
    const current = Math.round(measured?.size?.[axis] ?? 0)
    if (current === value) return
    if (current && measured) {
      const target = dimension(reference, measured.minimum[axis])
      if (choice.startsWith('min') ? current <= target : current >= target) return
    }
    const attrs = attributes(node, kind, axis, reference, measured)
    // A collapsed preview may already have the requested size stored.
    if (!node.attrs.halfSize && Object.entries(attrs).every(([key, v]) => node.attrs[key] === v)) return
    return attrs
  }
  return { axis, value, adjustment }
}

// Keep the exact occurrences captured by the menu, including disjoint ranges.
export function resizeSelection(view: EditorView, cards: readonly MediaOccurrence[], size: Preference | RelativeSize) {
  if (view.isDestroyed || !view.editable || cards.length < 2) return false
  const { state } = view
  if (cards.some(({ node, pos }) => state.doc.nodeAt(pos) !== node || !objectKind(node))) return false
  const measurements = measureOccurrences(view, cards)
  let adjustment: (card: MediaOccurrence) => Preference | undefined
  if (typeof size === 'string') {
    adjustment = relativeSize(measurements, size).adjustment
  } else {
    const field = size.widthPercent != null ? 'widthPercent' : size.height != null ? 'height' : 'width'
    const value = size[field] ?? undefined
    const max = field === 'widthPercent' ? 100 : MAX_IMAGE_DIMENSION
    if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > max)) return false
    adjustment = ({ node, pos }) => attributes(node, objectKind(node)!, field, value, measurements.get(pos))
  }
  const tr = state.tr
  for (const card of cards) {
    const attrs = adjustment(card)
    if (attrs) setObjectSize(tr, card.pos, card.node, attrs)
  }
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  return commitSizeBatch(view, tr)
}

export function mediaSizeTransaction(state: EditorState, filter: MediaKind, choice: SizeChoice, reference?: number,
  measurements?: MediaMeasurements, source?: number) {
  const tr = state.tr
  if (choice !== 'auto' && reference === undefined) return tr
  const axis = sizeAxis(choice)
  for (const { node, pos, kind } of mediaRows(state.doc, filter)) {
    if (pos === source) continue
    const attrs = attributes(node, kind, axis, choice === 'auto' ? undefined : reference, measurements?.get(pos))
    setObjectSize(tr, pos, node, attrs)
  }
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  return tr
}

export function sizeCurrentPage(editor: Editor, kind: MediaKind, choice: SizeChoice) {
  if (!editor.isEditable) return
  const measurements = choice === 'auto' ? undefined : measureMedia(editor.view, kind)
  const reference = measurements && referenceSize(measurements, choice)
  const tr = mediaSizeTransaction(editor.state, kind, choice, reference, measurements)
  commitSizeBatch(editor.view, tr)
}

// Only the clicked occurrence changes. Read the note again on activation,
// particularly after a fullscreen preview has returned to its normal size.
export function matchNoteSize(view: EditorView, pos: number, choice: RelativeSize) {
  if (view.isDestroyed || !view.editable) return
  const node = view.state.doc.nodeAt(pos)
  if (!node || !objectKind(node)) return
  const sizes = measureMedia(view, allObjectKinds)
  const attrs = relativeSize(sizes, choice).adjustment({ node, pos })
  if (attrs) commitObjectSize(view, pos, node, attrs)
}

export function matchObjectSize(view: EditorView, pos: number, axis: Axis, kinds?: readonly ObjectKind[]) {
  if (view.isDestroyed || !view.editable) return false
  const node = view.state.doc.nodeAt(pos)
  const kind = node && objectKind(node)
  if (!kind) return false
  const measurements = measureMedia(view, kinds && !kinds.includes(kind) ? [...kinds, kind] : kinds ?? kind)
  const reference = measurements.get(pos)?.size?.[axis]
  if (!reference) return false
  const choice = axis === 'width' ? 'maxWidth' : 'maxHeight'
  const tr = mediaSizeTransaction(view.state, kinds ?? kind, choice, reference, measurements, pos)
  return commitSizeBatch(view, tr)
}
