import { afterEach, expect, it, vi } from 'vitest'
import { externalEditNotice, saveLinkedMarkdown, watchMarkdown, type MarkdownAPI, type MarkdownSnapshot } from '../src/editor/markdown-session'
import { projectLinkPrefix } from '../src/shared/link-scheme'

const src = projectLinkPrefix + crypto.randomUUID() + '.md'
const snapshot = (text: string) => ({ text, revision: text, fingerprint: text })
const close = new Set<() => void>()

function session(path = src) {
  vi.useFakeTimers()
  const host = document.createElement('div')
  const update = vi.fn(), failed = vi.fn(), unsubscribe = vi.fn()
  let notify!: () => void
  const api = {
    onMarkdownFileChanged: vi.fn((_src: string, callback: () => void) => {
      notify = callback
      return unsubscribe
    }),
    openMarkdownFile: vi.fn(async () => snapshot('atual')),
    saveMarkdownFile: vi.fn(), readMarkdownDraft: vi.fn(), writeMarkdownDraft: vi.fn(),
  } satisfies MarkdownAPI
  const watch = watchMarkdown(api, path, host, update, failed)
  if (watch) close.add(watch.close)
  return { watch, host, update, failed, unsubscribe, notify, api }
}

afterEach(() => {
  for (const stop of close) stop()
  close.clear()
  vi.useRealTimers()
})

it('distingue uma gravação do próprio aplicativo por outro vínculo de uma nova versão externa', async () => {
  const { api } = session()
  const fingerprint = crypto.randomUUID()
  api.saveMarkdownFile.mockResolvedValue({ src, revision: 'salva', fingerprint })
  await saveLinkedMarkdown(api, src, 'anterior', 'Texto')
  const otherLink = { text: 'Texto', revision: 'outra referência', fingerprint }
  expect(externalEditNotice(otherLink)).toBe('')
  expect(externalEditNotice({ ...otherLink, fingerprint: crypto.randomUUID() })).toContain('Edição externa recebida às')
})

it('só observa vínculos e não mantém consultas periódicas', async () => {
  const copy = session('../assets/' + crypto.randomUUID() + '.md')
  expect(copy.watch).toBeUndefined()
  expect(copy.api.onMarkdownFileChanged).not.toHaveBeenCalled()
  const { api, watch } = session()
  watch!.resume()
  await vi.advanceTimersByTimeAsync(60000)
  expect(api.openMarkdownFile).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('focus'))
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(60000)
  expect(api.openMarkdownFile).toHaveBeenCalledTimes(1)
  expect(api.openMarkdownFile).toHaveBeenCalledWith(src)
})

it('agrupa mudanças durante a abertura e adia a troca até terminar a composição de texto', async () => {
  const { api, watch, host, notify, update } = session()
  notify()
  notify()
  host.dispatchEvent(new Event('compositionstart'))
  watch!.resume()
  notify()
  expect(api.openMarkdownFile).not.toHaveBeenCalled()
  host.dispatchEvent(new Event('compositionend'))
  await vi.advanceTimersByTimeAsync(0)
  expect(update.mock.calls).toEqual([[snapshot('atual')]])
})

it('descarta uma leitura anterior ao salvamento e ignora respostas que chegam após fechar', async () => {
  const { api, watch, update, notify, failed, unsubscribe } = session()
  let resolve!: (value: MarkdownSnapshot) => void
  api.openMarkdownFile.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  watch!.resume()
  notify()
  watch!.pause()
  resolve(snapshot('obsoleto'))
  await vi.advanceTimersByTimeAsync(0)
  expect(update).not.toHaveBeenCalled()
  watch!.resume()
  await vi.advanceTimersByTimeAsync(0)
  expect(update.mock.calls).toEqual([[snapshot('atual')]])
  api.openMarkdownFile.mockRejectedValueOnce(new Error('removido'))
  notify()
  window.dispatchEvent(new Event('focus'))
  watch!.close()
  watch!.close()
  await vi.advanceTimersByTimeAsync(5000)
  expect(unsubscribe).toHaveBeenCalledTimes(1)
  expect(api.openMarkdownFile).toHaveBeenCalledTimes(3)
  expect(failed).not.toHaveBeenCalled()
})
