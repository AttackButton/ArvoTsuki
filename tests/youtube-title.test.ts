// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fetchYoutubeTitle } from '../electron/youtube-title'

const id = 'a_B-cdE0123'
const request = vi.fn<typeof fetch>()
beforeEach(() => { vi.stubGlobal('fetch', request.mockReset()) })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('consultas simultâneas compartilham a resposta sem bloquear novas tentativas explícitas', async () => {
  request.mockResolvedValueOnce(Response.json({ title: 'Lua' }))
  expect(await Promise.all([fetchYoutubeTitle(id), fetchYoutubeTitle(id)])).toEqual(['Lua', 'Lua'])
  expect(request).toHaveBeenCalledTimes(1)
  request.mockResolvedValueOnce(Response.json({ title: 'Lua e Sol' }))
  expect(await fetchYoutubeTitle(id)).toBe('Lua e Sol')
  expect(request).toHaveBeenCalledTimes(2)
})

test('pede apenas o ID ao oEmbed do YouTube e devolve só o título como texto em uma linha', async () => {
  request.mockResolvedValueOnce(Response.json({
    title: '  Aula [1] — ciência\r\n&\u0000 ação 🎬  ',
    html: '<iframe src="https://example.org"></iframe>',
    thumbnail_url: 'https://example.org/image.jpg',
  }, { headers: { 'Content-Type': 'application/json; charset=utf-8' } }))
  expect(await fetchYoutubeTitle(id)).toBe('Aula [1] — ciência & ação 🎬')
  expect(request).toHaveBeenCalledExactlyOnceWith(
    'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Da_B-cdE0123&format=json',
    { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: expect.any(AbortSignal) },
  )
})

test('rejeita URLs, parâmetros, IDs inválidos e valores de IPC de outro tipo antes de consultar a rede', async () => {
  for (const invalid of [null, 12345678901, [id], '', id.slice(1), id + 'x', id + '\n', 'https://youtu.be/' + id,
    id + '?si=ABC', id + '&t=20s', 'a_B-cdE012/', 'a_B-cdE012.']) {
    expect(await fetchYoutubeTitle(invalid as string)).toBeNull()
  }
  expect(request).not.toHaveBeenCalled()
})

test('falhas de rede, redirecionamentos, respostas inválidas e títulos ausentes não produzem uma legenda', async () => {
  request.mockRejectedValueOnce(new TypeError('offline'))
  expect(await fetchYoutubeTitle(id)).toBeNull()
  const headers = { 'content-type': 'application/json' }
  for (const response of [
    Response.redirect('https://example.org'), Response.json({ title: 'Indisponível' }, { status: 404 }),
    new Response('{"title":"Página de erro"}', { headers: { 'content-type': 'text/html' } }),
    new Response('{', { headers }), Response.json({ html: 'Sem título' }), Response.json({ title: 42 }),
    Response.json({ title: ' \t\n' }), Response.json({ title: '\ud800' }), Response.json({ title: 'x'.repeat(513) }),
  ]) {
    request.mockResolvedValueOnce(response)
    expect(await fetchYoutubeTitle(id)).toBeNull()
  }
})

test('cancela um corpo excessivo com ou sem Content-Length, inclusive quando os bytes chegam aos poucos', async () => {
  for (const declared of [true, false]) {
    const cancel = vi.fn()
    const headers = new Headers({ 'content-type': 'application/json' })
    if (declared) headers.set('content-length', '32769')
    const stream = new ReadableStream({
      start(writer) {
        if (!declared) {
          writer.enqueue(new Uint8Array(16_384))
          writer.enqueue(new Uint8Array(16_385))
        }
      }, cancel,
    })
    request.mockResolvedValueOnce(new Response(stream, { headers }))
    expect(await fetchYoutubeTitle(id)).toBeNull()
    expect(cancel).toHaveBeenCalledOnce()
  }
})

test('o limite de tempo também interrompe uma resposta parada depois dos cabeçalhos', async () => {
  const controller = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
  const cancel = vi.fn()
  const stream = new ReadableStream({
    pull() { controller.abort() }, cancel,
  }, { highWaterMark: 0 })
  request.mockResolvedValueOnce(new Response(stream, { headers: { 'content-type': 'application/json' } }))
  expect(await fetchYoutubeTitle(id)).toBeNull()
  expect(timeout).toHaveBeenCalledWith(8_000)
  expect(cancel).toHaveBeenCalledOnce()
})
