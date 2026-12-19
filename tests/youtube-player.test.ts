// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { playerOrigin, youtubeEmbed, youtubeExternalLink, youtubePlayerResponse } from '../electron/youtube-player'
import { mediaStartTime } from '../src/shared/web-media'

it('lê a marca de tempo do endereço em segundos, horas, minutos ou fragmento', () => {
  const link = 'https://youtu.be/M7lc1UVf-VE'
  for (const suffix of ['?t=191', '?si=abc&t=191s', '?t=3m11s', '?start=191', '#t=3m11s'])
    expect(mediaStartTime(link + suffix)).toBe(191)
  expect(mediaStartTime(link + '?t=1h3m11s')).toBe(3791)
  for (const suffix of ['', '?t=', '?t=-1', '?t=3abc', '?start=1.5', '?t=9007199254740992'])
    expect(mediaStartTime(link + suffix)).toBe(0)
  expect(mediaStartTime('endereço inválido')).toBe(0)
})

it('serve somente o documento e o script do player isolado', async () => {
  const script = vi.fn(async () => new Response('bridge', { headers: { 'Content-Type': 'text/javascript' } }))
  const request = (suffix: string) => youtubePlayerResponse(new Request(playerOrigin + suffix), script)
  const response = await request('/player.html?video=M7lc1UVf-VE&start=43')
  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Security-Policy')).toContain("frame-ancestors file:")
  const markup = await response.text()
  expect(markup).toContain('https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?')
  expect(markup).toContain('start=43')
  expect((await request('/player.html?video=invalid')).status).toBe(404)
  expect((await request('/preload.cjs')).status).toBe(404)
  expect((await youtubePlayerResponse(new Request('folio-player://other/bridge.js'), script)).status).toBe(404)
  expect((await youtubePlayerResponse(new Request(playerOrigin + '/bridge.js', { method: 'POST' }), script)).status).toBe(404)
  expect(script).not.toHaveBeenCalled()
  expect(await (await request('/bridge.js')).text()).toBe('bridge')
})

it('restringe os privilégios ao player do YouTube e abre links dele no navegador', () => {
  const frame = 'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?autoplay=1'
  const watch = 'https://www.youtube.com/watch?v=M7lc1UVf-VE'
  expect(youtubeEmbed(frame)).toBe(true)
  expect(youtubeEmbed('https://www.youtube-nocookie.com.evil.test/embed/M7lc1UVf-VE')).toBe(false)
  expect(youtubeEmbed('https://www.youtube-nocookie.com/watch?v=M7lc1UVf-VE')).toBe(false)
  expect(youtubeExternalLink(watch, frame)).toBe(watch)
  expect(youtubeExternalLink(watch, 'file:///nota.html')).toBeUndefined()
  expect(youtubeExternalLink('https://www.youtube.com.evil.test/', frame)).toBeUndefined()
  expect(youtubeExternalLink('file:///nota.html', frame)).toBeUndefined()
})
