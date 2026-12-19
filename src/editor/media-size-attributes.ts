import { parseImageDimension } from '../shared/image-size'

// Images and YouTube thumbnails retain their standard HTML width/height.
// Block cards carry dimensions of their content, not of their captions.
export const imageSizeNames = ['width', 'height', 'data-width-percent'] as const
export const figureSizeNames = ['data-width', 'data-height', 'data-width-percent'] as const
export type SizeMode = 'image' | 'video' | 'viewport' | 'none'
type Size = { width?: number; height?: number; widthPercent?: number }
const names = (mode: SizeMode) => mode === 'image' ? imageSizeNames : figureSizeNames

// Figure parsers read the attributes as a group. Don't let Tiptap inject
// generic width/height attributes from the outer figure a second time.
const fromFigure = { default: null, rendered: false, parseHTML: () => null }
export const figureSizeAttributes = { width: fromFigure, height: fromFigure, widthPercent: fromFigure }

export function parseWidthPercent(value: unknown) {
  const number = parseImageDimension(value)
  return number !== null && number <= 100 ? number : null
}

function validSize({ width, height, widthPercent }: Record<string, unknown>, mode: SizeMode) {
  if (width == null && height == null && widthPercent == null) return true
  if (mode === 'none' || (width != null && widthPercent != null)) return false
  if (mode !== 'viewport' && height != null && (width != null || widthPercent != null)) return false
  return (width == null || parseImageDimension(width) === width) &&
    (height == null || parseImageDimension(height) === height) &&
    (widthPercent == null || parseWidthPercent(widthPercent) === widthPercent)
}

// Omit absent values so legacy unsized cards retain their Markdown shape.
export function readMediaSize(el: Element, mode: SizeMode): Size | undefined {
  const [w, h, percent] = names(mode)
  const size = {
    ...(el.hasAttribute(w) && { width: parseImageDimension(el.getAttribute(w)) ?? 0 }),
    ...(el.hasAttribute(h) && { height: parseImageDimension(el.getAttribute(h)) ?? 0 }),
    ...(el.hasAttribute(percent) && { widthPercent: parseWidthPercent(el.getAttribute(percent)) ?? 0 }),
  }
  return validSize(size, mode) ? size : undefined
}

export function mediaSizeHTML(attrs: Record<string, unknown>, mode: SizeMode): Record<string, unknown> | undefined {
  if (!validSize(attrs, mode)) return
  const [w, h, percent] = names(mode)
  const { width, height, widthPercent } = attrs
  return {
    ...(width != null && { [w]: width }),
    ...(height != null && { [h]: height }),
    ...(widthPercent != null && { [percent]: widthPercent }),
  }
}
