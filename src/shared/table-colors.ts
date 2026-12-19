export interface TableColorPalette { primary: string; secondary: string }
export const DEFAULT_TABLE_PALETTE: TableColorPalette = { primary: '#315b78', secondary: '#dcebf3' }

export const tableColorPatterns = ['cells', 'rows', 'columns', 'table', 'header', 'alternateRows', 'alternateColumns', 'checkerboard'] as const
export type TableColorPattern = typeof tableColorPatterns[number]

export function isTableColorPalette(value: unknown): value is TableColorPalette {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2 ||
      !('primary' in value) || !('secondary' in value)) return false
  return [value.primary, value.secondary].every(color => typeof color === 'string' && /^#[a-f\d]{6}$/i.test(color))
}
