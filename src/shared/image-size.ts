// An image has at most one preferred dimension, measured in unzoomed CSS pixels.
export const MAX_IMAGE_DIMENSION = 6000

export function parseImageDimension(value: unknown): number | null {
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) value = Number(value)
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_IMAGE_DIMENSION
    ? value : null
}
