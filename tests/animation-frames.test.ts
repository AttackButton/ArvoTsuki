import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { animationFrames } from '../src/editor/animation-frames'

let animation: ReturnType<typeof animationFrames>
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  animation.destroy()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup() {
  let visible!: (value: boolean) => void
  const draw = vi.fn()
  const close = vi.fn()
  const failed = vi.fn()
  const ended = vi.fn()
  const durations = [40, 125, 300]
  function result(frameIndex: number) {
    return { image: { frameIndex, displayWidth: 64, displayHeight: 40, duration: durations[frameIndex] * 1000, close } }
  }
  const decode = vi.fn(async ({ frameIndex }: { frameIndex: number }) => result(frameIndex))
  const release = vi.fn()
  vi.stubGlobal('ImageDecoder', class {
    tracks = { ready: Promise.resolve(), selectedTrack: { frameCount: durations.length, repetitionCount: 1 } }
    decode = decode
    close = release
  })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      visible = value => callback([{ isIntersecting: value }])
    }
    observe() {}
    disconnect() {}
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as unknown as CanvasRenderingContext2D)
  const img = document.createElement('img')
  const blob = { type: 'image/gif', arrayBuffer: async () => new ArrayBuffer(1) } as Blob
  animation = animationFrames(img, blob, failed, ended)
  const shown = () => draw.mock.calls.map(([frame]) => frame.frameIndex + 1)
  return { visible, failed, ended, decode, result, shown, close, release }
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

it('um quadro é contado a partir de 1 e só o destino aparece, mesmo antes de conhecer as durações', async () => {
  const { visible, shown, failed } = setup()
  animation.setRate(4)
  animation.seek(.01)
  animation.seekFrame(3)
  expect(animation.secondsAt(3)).toBeUndefined()
  visible(true)
  await tick(2000)
  expect(shown()).toEqual([3])
  expect(animation.secondsAt(3)).toBe(.165)
  expect(animation.state()).toMatchObject({ frame: 3, seconds: .165, pending: false })
  for (const invalid of [0, 1.5, -1, NaN]) animation.seekFrame(invalid)
  await tick()
  expect(shown()).toEqual([3])
  visible(false)
  animation.seekFrame(1)
  animation.seek(.04)
  visible(true)
  await tick()
  expect(shown()).toEqual([3, 2])
  animation.seekFrame(15)
  await tick()
  expect(shown()).toEqual([3, 2, 3])
  expect(failed).not.toHaveBeenCalled()
})

it('passos em sequência ficam em pausa, respeitam cada extremo e usam os tempos reais dos quadros', async () => {
  const { visible, decode, shown, close, release } = setup()
  for (const direction of [1, 1, 1, -1] as const) animation.step(direction)
  await tick()
  expect(decode).not.toHaveBeenCalled()
  visible(true)
  await tick()
  expect(animation.state()).toEqual({ frame: 2, total: 3, seconds: .04, pending: false })
  expect(shown()).toEqual([2])
  animation.step(-1)
  animation.step(-1)
  await tick()
  expect(animation.state().frame).toBe(1)
  for (const [seconds, frame, time] of [[.04, 2, .04], [.164, 2, .04], [.165, 3, .165], [20, 3, .165], [0, 1, 0]]) {
    animation.seek(seconds)
    await tick()
    expect(animation.state()).toMatchObject({ frame, seconds: time, pending: false })
  }
  await tick(3000)
  expect(animation.state().frame).toBe(1)
  expect(close).toHaveBeenCalledTimes(decode.mock.calls.length)
  expect(release).toHaveBeenCalledOnce()
})

it('recalcula somente o tempo restante ao alterar a velocidade, ocultar ou pausar e respeita as repetições', async () => {
  const { visible, ended, shown } = setup()
  visible(true)
  await tick(20)
  animation.setRate(.1)
  await tick(199)
  expect(shown()).toEqual([1])
  await tick(1)
  expect(shown()).toEqual([1, 2])
  animation.setRate(4)
  await tick(20)
  animation.setPaused(true)
  await tick(1200)
  animation.setRate(1)
  animation.setPaused(false)
  await tick(44)
  expect(shown()).toEqual([1, 2])
  await tick(1)
  expect(shown()).toEqual([1, 2, 3])
  await tick(57)
  visible(false)
  await tick(2500)
  visible(true)
  await tick(242)
  expect(shown()).toEqual([1, 2, 3])
  await tick(1)
  expect(shown()).toEqual([1, 2, 3, 1])
  await tick(465)
  expect(ended).toHaveBeenCalledOnce()
  await tick(2000)
  expect(shown()).toEqual([1, 2, 3, 1, 2, 3])
  animation.setPaused(false)
  await tick(5)
  expect(shown().at(-1)).toBe(1)
})

it('um passo durante a decodificação substitui o quadro pendente e destruir cancela a pintura atrasada', async () => {
  const { visible, decode, failed, result, shown, close } = setup()
  let finish!: () => void
  function delay() {
    decode.mockImplementationOnce(({ frameIndex }) => new Promise(resolve => {
      finish = () => resolve(result(frameIndex))
    }))
  }
  visible(true)
  await tick()
  delay()
  await tick(40)
  animation.step(1)
  animation.step(1)
  finish()
  await tick()
  expect(shown()).toEqual([1, 3])
  expect(animation.state()).toMatchObject({ frame: 3, seconds: .165 })
  delay()
  animation.step(-1)
  animation.destroy()
  finish()
  await tick()
  expect(shown()).toEqual([1, 3])
  expect(close).toHaveBeenCalledTimes(decode.mock.calls.length)
  expect(failed).not.toHaveBeenCalled()
})

it('interrompe uma origem incompatível sem repetir a decodificação nem manter o leitor aberto', async () => {
  const { visible, decode, failed, release } = setup()
  decode.mockRejectedValueOnce(Error('Imagem incompleta'))
  visible(true)
  await tick(1000)
  expect(failed).toHaveBeenCalledOnce()
  expect(decode).toHaveBeenCalledOnce()
  expect(release).toHaveBeenCalledOnce()
})
