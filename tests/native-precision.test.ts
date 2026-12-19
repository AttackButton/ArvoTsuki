import { afterEach, expect, it, vi } from 'vitest'
import { NativePrecision } from '../src/editor/native-precision'

const source = 'folio-media://local/11111111-1111-1111-1111-111111111111.mp4'
const points = [0, .035, .071, .109, .2, .21, .32, .48]

function fixture(read = vi.fn(async (_src: string, _around: number) => points), src = source) {
  const video = document.createElement('video')
  video.src = src
  Object.defineProperties(video, {
    duration: { value: .58 }, videoWidth: { value: 64 }, paused: { writable: true, value: false },
  })
  const pause = vi.spyOn(video, 'pause').mockImplementation(() => { Object.assign(video, { paused: true }) })
  const controls = new NativePrecision('video', src, {
    videoFrameTimes: read, time: () => video.currentTime, open: vi.fn(), changed: vi.fn(),
  })
  controls.attach(video)
  return { video, controls, pause, read }
}

afterEach(() => { vi.restoreAllMocks() })

it('usa o tempo de apresentação de cada quadro, inclusive com intervalos variáveis e teclas rápidas', async () => {
  const { controls, video, pause, read } = fixture()
  controls.loaded()
  video.currentTime = .12
  expect(read).not.toHaveBeenCalled()
  controls.step!(1)
  controls.step!(1)
  controls.step!(1)
  controls.step!(-1)
  expect(controls.state().pending).toBe(true)
  expect(pause).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(controls.state().pending).toBe(false))
  expect(video.currentTime).toBe(.21)
  controls.step!(-1)
  expect(video.currentTime).toBe(.2)
  controls.step!(-1)
  expect(video.currentTime).toBe(.109)
  expect(read).toHaveBeenCalledExactlyOnceWith(source, .12)
  expect(controls.state()).toMatchObject({ paused: true, approximate: false })
})

it('espera a retomada, avança entre janelas e limita os passos ao primeiro e último quadros', async () => {
  const { controls, video } = fixture(vi.fn(async (_src, around) =>
    around >= .2 ? points.slice(3) : points.slice(0, 5)))
  controls.step!(1)
  controls.step!(1)
  video.currentTime = .109
  controls.loaded()
  await vi.waitFor(() => expect(video.currentTime).toBe(.21))
  for (let i = 0; i < 5; i++) controls.step!(1)
  await vi.waitFor(() => expect(controls.state().pending).toBe(false))
  expect(video.currentTime).toBe(.48)
  for (let i = 0; i < 10; i++) controls.step!(-1)
  controls.step!(1)
  await vi.waitFor(() => expect(video.currentTime).toBe(.035))
})

it.each(['fechar', 'arrastar', 'reproduzir'])('não aplica o passo pendente após %s', async action => {
  const { controls, video } = fixture()
  controls.loaded()
  controls.step!(1)
  if (action === 'fechar') controls.detach()
  else if (action === 'arrastar') video.currentTime = .48
  else Object.assign(video, { paused: false })
  await vi.waitFor(() => expect(controls.state().pending).toBe(false))
  expect(video.currentTime).toBe(action === 'arrastar' ? .48 : 0)
})

it('sinaliza que o passo é aproximado sem uma tabela local e não envia links externos para sondagem', async () => {
  const read = vi.fn(async () => [])
  const remote = fixture(read, 'folio-media://web/play?src=https%3A%2F%2Fexample.org%2Fteste.webm')
  remote.controls.loaded()
  expect(remote.controls.state().approximate).toBe(true)
  remote.controls.step!(1)
  expect(remote.video.currentTime).toBeCloseTo(1 / 30)
  expect(read).not.toHaveBeenCalled()
  const local = fixture(read)
  local.controls.loaded()
  local.controls.step!(1)
  await vi.waitFor(() => expect(local.controls.state().approximate).toBe(true))
  expect(local.video.currentTime).toBeCloseTo(1 / 30)
})

it('o áudio aceita velocidade antes da abertura e respeita o controle nativo sem oferecer quadros', () => {
  const audio = document.createElement('audio')
  const controls = new NativePrecision('audio', 'audio.mp3', { time: () => 0, open: vi.fn(), changed: vi.fn() })
  expect(controls.step).toBeUndefined()
  controls.setRate(.1)
  controls.attach(audio)
  expect(audio.playbackRate).toBe(.1)
  controls.setRate(4)
  controls.setRate(4.1)
  expect(audio.playbackRate).toBe(4)
  audio.playbackRate = .75
  audio.dispatchEvent(new Event('ratechange'))
  expect(controls.state().rate).toBe(.75)
  expect(audio.defaultPlaybackRate).toBe(.75)
  controls.detach()
})
