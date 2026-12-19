import { t } from '../src/i18n'
import { webAddress } from '../src/shared/web-links'
import type { FetchImage } from './image-import'

export async function fetchWithMediaRedirects(source: URL, init: RequestInit, fetcher: FetchImage) {
  let url: URL | undefined = source
  for (let redirects = 0; url && redirects <= 5; redirects++) {
    const response = await fetcher(url.href, { ...init, redirect: 'manual', credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (![301, 302, 303, 307, 308].includes(response.status)) return response
    const next = response.headers.get('location')
    await response.body?.cancel()
    url = next ? webAddress(new URL(next, url).href) : undefined
  }
  throw Error(t('O redirecionamento do endereço de mídia é inválido.'))
}

/** A response cached as an attachment must contain the complete original. */
export function mediaBodySize(response: Response) {
  const length = response.headers.get('content-encoding') ? null : response.headers.get('content-length')
  let expected = length === null ? undefined : Number(length)
  const range = response.headers.get('content-range')
  if (response.status === 206 || range) {
    const full = /^bytes 0-(\d+)\/(\d+)$/i.exec(range ?? '')
    if (!full || Number(full[1]) + 1 !== Number(full[2]) || (expected !== undefined && expected !== Number(full[2])))
      throw Error(t('O servidor enviou somente parte do arquivo de mídia.'))
    expected = Number(full[2])
  }
  if (expected !== undefined && (!Number.isSafeInteger(expected) || expected < 0)) throw Error(t('Tamanho de mídia inválido.'))
  return expected
}

export async function* checkedDownload(response: Response, signal: AbortSignal,
  checkHeader: (header: Buffer, size: number) => void, checkSize?: (size: number) => void) {
  const reader = response.body!.getReader()
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  const header = Buffer.alloc(4096)
  let size = 0
  let captured = 0
  try {
    const expected = mediaBodySize(response)
    if (expected !== undefined) checkSize?.(expected)
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (!Number.isSafeInteger(size) || (expected !== undefined && size > expected)) throw Error(t('Tamanho de mídia inválido.'))
      checkSize?.(size)
      if (captured < header.length) {
        const prefix = value.subarray(0, header.length - captured)
        header.set(prefix, captured)
        captured += prefix.length
        if (captured === header.length) checkHeader(header, expected ?? Number.MAX_SAFE_INTEGER)
      }
      yield value
    }
    signal.throwIfAborted()
    if (expected !== undefined && expected !== size) throw Error(t('O download de mídia ficou incompleto.'))
    checkHeader(header.subarray(0, captured), size)
  } finally {
    signal.removeEventListener('abort', cancel)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
