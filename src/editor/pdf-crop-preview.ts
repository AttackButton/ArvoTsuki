import { getDocument, PDFWorker, type RenderTask } from 'pdfjs-dist'
import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { HighlightBox } from '../shared/attachment-state'

// Only allocate the visible crop, never a bitmap the size of the source page.
export async function cropPreview(bytes: Uint8Array<ArrayBuffer>, pageNumber: number,
  [x, y, width, height]: HighlightBox, signal: AbortSignal) {
  if (signal.aborted || width <= 0 || height <= 0) return
  const port = new Worker(workerURL, { type: 'module' })
  const worker = PDFWorker.create({ port })
  const base = new URL('./pdfjs/', document.baseURI).href
  let loading: ReturnType<typeof getDocument> | undefined
  let render: RenderTask | undefined
  let closed = false
  function close() {
    if (closed) return
    closed = true
    render?.cancel()
    const release = () => { worker.destroy(); port.terminate() }
    if (loading) void loading.destroy().then(release, release)
    else release()
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    loading = getDocument({
      data: bytes, worker, useWorkerFetch: false, useWasm: false, enableXfa: false,
      cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/',
      wasmUrl: base + 'wasm/', iccUrl: base + 'iccs/',
    })
    const file = await loading.promise
    if (closed) return
    const page = await file.getPage(pageNumber)
    if (closed) return
    const size = page.getViewport({ scale: 1 })
    const scale = Math.min(720 / (width * size.width), 480 / (height * size.height), 8192 / Math.max(size.width, size.height))
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.min(720, Math.ceil(width * viewport.width)))
    canvas.height = Math.max(1, Math.min(480, Math.ceil(height * viewport.height)))
    render = page.render({ canvas, viewport, transform: [1, 0, 0, 1, -x * viewport.width, -y * viewport.height] })
    await render.promise
    render = undefined
    return canvas
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}
