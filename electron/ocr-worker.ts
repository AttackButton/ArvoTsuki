import { readFormula } from './ocr-formula'
import { parentPort, workerData } from 'node:worker_threads'
import { gunzipSync } from 'node:zlib'
import { imageSize } from 'image-size'
import type { Page } from 'tesseract.js'
import type { OcrRegion } from '../src/shared/ocr'
import { readImageLayout } from './ocr-recognition'
import { readScannedPage } from './ocr-page'
import type { Raster } from './ocr-regions'

// Read the oriented, decoded pixels from Leptonica. Only decode PNGs
// produced by the engine here, never an untrusted PNG passed in directly.
const upng: typeof import('@pdf-lib/upng') = require('@pdf-lib/upng').default

// Use the Tesseract.js v7 worker entry points directly. This keeps one thread
// that the Main process can terminate even while loading the core. There is
// deliberately no fetch adapter, file cache, or default model URL.
const { dispatchHandlers, setAdapter } = require('tesseract.js/src/worker-script')
const getCore = require('tesseract.js/src/worker-script/node/getCore')
const lstmOnly = 1
setAdapter({
  getCore,
  gunzip: (data: Uint8Array) => gunzipSync(data, { maxOutputLength: 32 * 1024 * 1024 }),
})

function run<T = void>(action: string, payload: object) {
  return new Promise<T>((resolve, reject) => {
    dispatchHandlers({ action, payload }, (reply: { status: string; data: T }) => {
      if (reply.status === 'resolve') resolve(reply.data)
      if (reply.status === 'reject') reject(Error('OCR ' + action))
    })
  })
}

async function initialize(models: { code: string; data: Uint8Array }[]) {
  // The Node core selector in v7 takes the numeric OEM value, not a boolean.
  await run('load', { options: { lstmOnly } })
  const langs = models.map(m => m.code)
  await run('loadLanguage', { langs: models, options: { cacheMethod: 'none' } })
  await run('initialize', { langs, oem: lstmOnly })
  models.length = 0
}

const maxLayoutPixels = 4_000_000

async function rasterOf(image: Uint8Array, width: number, height: number, masked = false) {
  if (width * height > (masked ? 16_000_000 : maxLayoutPixels)) return
  const channel = width * height <= 2_500_000 ? 'imageColor' : 'imageGrey'
  const page = await run<Page>('recognize', {
    image, options: {}, output: { text: false, blocks: false, [channel]: true },
  })
  const url = page[channel]
  if (!url) return
  const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  const png = upng.decode(Uint8Array.from(bytes).buffer)
  if (png.width !== width || png.height !== height) return
  const rgba = new Uint8Array(upng.toRGBA8(png)[0])
  const data = new Uint8Array(width * height)
  for (let i = 0, j = 0; i < data.length; i++, j += 4)
    data[i] = Math.round(.2126 * rgba[j] + .7152 * rgba[j + 1] + .0722 * rgba[j + 2])
  return { width, height, data }
}

// Keep the oriented dimensions so even a whole-page retry respects all the
// boundaries and returns word boxes in the original image's coordinate space.
function maskedImage({ width, height, data }: Raster, regions: OcrRegion[]) {
  const header = Buffer.from('P5\n' + width + ' ' + height + '\n255\n')
  const image = Buffer.alloc(header.length + width * height, 255)
  header.copy(image)
  const pixels = image.subarray(header.length)
  if (!regions.some(r => r.kind === 'include')) pixels.set(data)
  // Includes form a union. Exclusions always win, regardless of drawing order.
  for (const pass of ['include', 'exclude', 'preserve']) {
    for (const region of regions) {
      if (region.kind !== pass) continue
      const left = Math.round(region.x * width), right = Math.round((region.x + region.width) * width)
      const top = Math.round(region.y * height), bottom = Math.round((region.y + region.height) * height)
      for (let y = top; y < bottom; y++) {
        const start = y * width + left, end = y * width + right
        if (pass === 'include') pixels.set(data.subarray(start, end), start)
        else pixels.fill(255, start, end)
      }
    }
  }
  return { image, raster: { width, height, data: pixels } }
}

function read(image: Uint8Array, mode: string) {
  return run<Page>('recognize', {
    image, options: { tessedit_pageseg_mode: mode }, output: { text: true, blocks: true },
  })
}

let ready: Promise<void> | undefined
type Request = { image: Uint8Array; layout: 'image' | 'page'; regions?: OcrRegion[] }
parentPort!.on('message', async ({ image, layout, regions }: Request) => {
  try {
    ready ??= initialize(workerData)
    await ready
    const { width, height, orientation } = imageSize(image)
    const size = orientation && orientation >= 5 ? { width: height, height: width } : { width, height }
    if (layout === 'page') {
      const raster = await rasterOf(image, size.width, size.height).catch(() => undefined)
      parentPort!.postMessage(await readScannedPage(image, size, raster, read))
    } else {
      let raster = await rasterOf(image, size.width, size.height, !!regions?.length).catch(() => undefined)
      if (regions?.length) {
        if (!raster) throw Error('Cannot mask OCR regions')
        if (regions.length === 1 && regions[0].kind === 'formula') {
          const text = await readFormula(raster, regions[0], read)
          parentPort!.postMessage({ text, words: [] })
          return
        }
        const masked = maskedImage(raster, regions)
        image = masked.image
        raster = size.width * size.height <= maxLayoutPixels ? masked.raster : undefined
      }
      const result = await readImageLayout(image, size, raster, read)
      parentPort!.postMessage(result)
    }
  } catch {
    parentPort!.postMessage('failed')
  }
})
