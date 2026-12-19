export const TABLE_LIMITS = { rows: 200, columns: 50, cells: 4000, maxSize: 4096 } as const
export const defaultColumnWidth = 128
export const minimumTableRoom = 160

export function validTableSize(rows: number, cols: number) {
  return Number.isInteger(rows) && Number.isInteger(cols) &&
    rows >= 1 && rows <= TABLE_LIMITS.rows && cols >= 1 && cols <= TABLE_LIMITS.columns &&
    rows * cols <= TABLE_LIMITS.cells
}
