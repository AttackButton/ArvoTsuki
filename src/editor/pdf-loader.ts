import { getDocument, PDFWorker } from 'pdfjs-dist'
import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// The visible reader and library search use the same bundled, offline PDF.js resources.
export function loadPdfDocument(bytes: Uint8Array<ArrayBuffer>) {
  const port = new Worker(workerURL, { type: 'module' })
  const worker = PDFWorker.create({ port })
  const base = new URL('./pdfjs/', document.baseURI).href
  function release() {
    worker.destroy()
    port.terminate()
  }
  try {
    const loading = getDocument({
      data: bytes, worker, useWorkerFetch: false, useWasm: false, enableXfa: false,
      cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/',
      wasmUrl: base + 'wasm/', iccUrl: base + 'iccs/',
    })
    let closing: Promise<void> | undefined
    return {
      promise: loading.promise,
      destroy: () => closing ??= loading.destroy().then(release, release),
    }
  } catch (error) {
    release()
    throw error
  }
}
