import { expect, it, vi } from 'vitest'
import { videoThumbnail } from '../src/editor/video-thumbnail'

it('limita os decodificadores simultâneos e libera o stream ao esconder ou remover prévias', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  const create = vi.spyOn(document, 'createElement')
  const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  const videos = () => create.mock.results.map(call => call.value).filter(el => el instanceof HTMLVideoElement)
  const previews = Array.from({ length: 5 }, (_, index) =>
    videoThumbnail(host.appendChild(document.createElement('figure')), 'folio-media://local/video' + index, undefined, 'Aula', vi.fn()))
  try {
    for (const item of previews) item.setVisible(true)
    await Promise.resolve()
    expect(videos()).toHaveLength(3)
    previews[3].setVisible(false)
    previews[0].destroy()
    expect(videos()[0].hasAttribute('src')).toBe(false)
    await Promise.resolve()
    expect(videos()).toHaveLength(4)
    expect(videos()[3].getAttribute('src')).toBe('folio-media://local/video4')
    expect(videos().every(video => video.muted && !video.autoplay)).toBe(true)
    expect(play).not.toHaveBeenCalled()
    expect(host.querySelector('video')).toBeNull()
    previews.forEach(preview => preview.destroy())
    expect(load).toHaveBeenCalledTimes(4)
    expect(videos().every(video => !video.hasAttribute('src'))).toBe(true)
  } finally {
    previews.forEach(preview => preview.destroy())
    host.remove()
    vi.restoreAllMocks()
  }
})
