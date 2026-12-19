import { plainPage, readImageLayout } from './ocr-recognition'
import type { Raster } from './ocr-regions'

// Count bands cheaply before invoking the recognizer. A full exam page can
// contain dozens of text regions. One automatic segmentation is usually
// faster there and, unlike the single-block mode, it considers columns.
function pageMode({ width, height, data }: Raster) {
  const step = Math.max(1, Math.floor(width / 800))
  const samples = Math.ceil(width / step)
  let bands = 0, lastInk = -3, tinted = 0, lastRule = -2, busy = 0
  for (let y = 0; y < height; y++) {
    let dark = 0, shade = 0
    for (let i = y * width; i < (y + 1) * width; i += step) {
      if (data[i] < 180) dark++
      if (data[i] < 244) shade++
    }
    if (shade > samples * .82 && dark < samples * .1) {
      if (y > lastRule + 1) tinted++
      lastRule = y
    }
    if (dark > samples * .005) {
      if (y > lastInk + 2) bands++
      lastInk = y
      busy++
    }
  }
  // Leave lined paper, short columns, lists and low-contrast scans to the
  // image pipeline. A title alone shouldn't pay for multiple crop reads.
  if (tinted >= 4 && tinted <= 100 && bands <= 40) return 'layout'
  if (bands === 1 && busy < height * .4) return '6'
  if ((bands > 16 || busy > height * .85) && width * height > 800_000) return '3'
  return 'layout'
}

export async function readScannedPage(image: Uint8Array, size: Pick<Raster, 'width' | 'height'>,
  raster: Raster | undefined, read: Parameters<typeof readImageLayout>[3]) {
  const mode = raster ? pageMode(raster) : '3'
  if (mode === 'layout') {
    const result = await readImageLayout(image, size, raster, read)
    // PDF search only uses the primary reading order. Do not duplicate the
    // words in SQLite or transfer an image editor's alternate transcripts.
    if (result === 'too-long') return result
    return { text: result.text, words: result.words }
  }
  const page = await read(image, mode)
  return plainPage(page.text.trim() || mode === '3' ? page : await read(image, '11'), size)
}
