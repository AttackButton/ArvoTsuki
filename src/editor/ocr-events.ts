// A completed manual refresh also supersedes transient search results in
// other open views. Never put the recognized text on the event.
type PdfPage = { src: string; page: number }
const eventName = 'ocr-rescanned'

export function notifyOcrRescan(pdf?: PdfPage) {
  window.dispatchEvent(new CustomEvent(eventName, { detail: pdf }))
}

export function onOcrRescan(handle: (pdf?: PdfPage) => void, signal?: AbortSignal) {
  const listener = (event: Event) => handle((event as CustomEvent<PdfPage | null>).detail ?? undefined)
  window.addEventListener(eventName, listener, { signal })
  return () => window.removeEventListener(eventName, listener)
}

// Clearing differs from refreshing. Re-running an active search now would
// immediately put the deleted entries back in the cache.
export function notifyOcrCleared(pdfs = true) {
  window.dispatchEvent(new CustomEvent('ocr-cleared', { detail: pdfs }))
}

export function onOcrCleared(handle: (pdfs: boolean) => void, signal?: AbortSignal) {
  const listener = (event: Event) => handle((event as CustomEvent<boolean>).detail)
  window.addEventListener('ocr-cleared', listener, { signal })
  return () => window.removeEventListener('ocr-cleared', listener)
}
