import { t } from '../i18n'
// All coordinates describe pixel boundaries in the oriented source image.
// The visible preview can be scaled independently of the output resolution.
export type Size = { width: number; height: number }
type Point = { x: number; y: number }
export type CropArea = Size & Point
export type CropEdit = {
  crop: CropArea
  turns: number
  mirrored: boolean
  brightness: number
  contrast: number
  grayscale: boolean
}
export const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
export type CropDrag = typeof handles[number] | 'draw' | 'move'
export type Orientation = 'left' | 'right' | 'horizontal' | 'vertical'

export function entire({ width, height }: Size): CropArea {
  return { x: 0, y: 0, width, height }
}

export function initialEdit(size: Size): CropEdit {
  return { crop: entire(size), turns: 0, mirrored: false, brightness: 0, contrast: 0, grayscale: false }
}

export function oriented({ width, height }: Size, turns: number): Size {
  return turns % 2 ? { width: height, height: width } : { width, height }
}

// The mirror is always applied last. With a mirror in place, a clockwise
// rotation of the displayed image is a counterclockwise turn of its source.
export function transformEdit(edit: CropEdit, size: Size, op: Orientation): CropEdit {
  const { turns, mirrored, crop: { x, y, width, height } } = edit
  const right = size.width - x - width
  const bottom = size.height - y - height
  if (op === 'horizontal') return { ...edit, mirrored: !mirrored, crop: { ...edit.crop, x: right } }
  if (op === 'vertical') return { ...edit, mirrored: !mirrored, turns: (turns + 2) % 4, crop: { ...edit.crop, y: bottom } }
  const clockwise = op === 'right'
  return { ...edit, turns: (turns + (clockwise !== mirrored ? 1 : 3)) % 4,
    crop: { x: clockwise ? bottom : y, y: clockwise ? x : right, width: height, height: width } }
}

function bound(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function adjustCrop(crop: CropArea, size: Size, field: keyof CropArea, value: number): CropArea {
  const { width, height } = size
  // Entering an origin on an uncropped image moves the leading edge inwards.
  switch (field) {
    case 'x': {
      const x = bound(value, 0, width - 1)
      return { ...crop, x, width: Math.min(crop.width, width - x) }
    }
    case 'y': {
      const y = bound(value, 0, height - 1)
      return { ...crop, y, height: Math.min(crop.height, height - y) }
    }
    case 'width': return { ...crop, width: bound(value, 1, width - crop.x) }
    case 'height': return { ...crop, height: bound(value, 1, height - crop.y) }
  }
}

export function dragCrop(crop: CropArea, size: Size, action: CropDrag, start: Point, end: Point): CropArea {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (action === 'move') return { ...crop,
    x: bound(crop.x + dx, 0, size.width - crop.width),
    y: bound(crop.y + dy, 0, size.height - crop.height) }
  if (action === 'draw') {
    const x = bound(Math.min(start.x, end.x), 0, size.width - 1)
    const y = bound(Math.min(start.y, end.y), 0, size.height - 1)
    return { x, y, width: bound(Math.max(start.x, end.x), x + 1, size.width) - x,
      height: bound(Math.max(start.y, end.y), y + 1, size.height) - y }
  }
  const right = crop.x + crop.width
  const bottom = crop.y + crop.height
  const x = action.includes('w') ? bound(crop.x + dx, 0, right - 1) : crop.x
  const y = action.includes('n') ? bound(crop.y + dy, 0, bottom - 1) : crop.y
  return { x, y, width: (action.includes('e') ? bound(right + dx, x + 1, size.width) : right) - x,
    height: (action.includes('s') ? bound(bottom + dy, y + 1, size.height) : bottom) - y }
}

export function colorFilter({ brightness, contrast, grayscale }: CropEdit) {
  if (!brightness && !contrast && !grayscale) return 'none'
  return 'brightness(' + (100 + brightness) + '%) contrast(' + (100 + contrast) + '%) grayscale(' + Number(grayscale) + ')'
}

export function drawOriented(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  image: ImageBitmap, turns: number, mirrored: boolean) {
  const { width, height } = oriented(image, turns)
  context.translate(width / 2, height / 2)
  if (mirrored) context.scale(-1, 1)
  context.rotate(turns * Math.PI / 2)
  context.drawImage(image, -image.width / 2, -image.height / 2)
}

export async function editedPNG(image: ImageBitmap, edit: CropEdit) {
  const { x, y, width, height } = edit.crop
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw Error(t('Não foi possível criar a imagem. Tente uma área menor.'))
  context.translate(-x, -y)
  context.filter = colorFilter(edit)
  drawOriented(context, image, edit.turns, edit.mirrored)
  return canvas.convertToBlob({ type: 'image/png' })
}
