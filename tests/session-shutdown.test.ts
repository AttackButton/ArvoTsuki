import { afterEach, expect, it, vi } from 'vitest'
import { SessionShutdown } from '../electron/session-shutdown'

function setup() {
  vi.useFakeTimers()
  const actions = {
    requestSave: vi.fn(), close: vi.fn(async () => {}), resume: vi.fn(), exit: vi.fn(),
  }
  return { ...actions, shutdown: new SessionShutdown(actions) }
}

afterEach(() => vi.useRealTimers())

it('pedidos simultâneos aguardam uma gravação e uma única drenagem da biblioteca', async () => {
  const { shutdown, requestSave, close, resume, exit } = setup()
  shutdown.start(false)
  shutdown.start(false)
  expect(requestSave).toHaveBeenCalledTimes(1)
  shutdown.saved(false)
  await vi.advanceTimersToNextTimerAsync()
  expect(requestSave).toHaveBeenCalledTimes(2)
  shutdown.saved(true)
  shutdown.start(true)
  shutdown.saved(true)
  await vi.runAllTimersAsync()
  expect(close).toHaveBeenCalledTimes(1)
  expect(resume).not.toHaveBeenCalled()
  expect(exit).toHaveBeenCalledExactlyOnceWith(0)
})

it('falha persistente em um pedido cancelável preserva a janela e admite um novo pedido', async () => {
  const { shutdown, requestSave, close, resume, exit } = setup()
  requestSave.mockImplementation(() => shutdown.saved(false))
  shutdown.start(false)
  await vi.runAllTimersAsync()
  expect(resume).toHaveBeenCalledTimes(1)
  expect(close).not.toHaveBeenCalled()
  expect(exit).not.toHaveBeenCalled()
  requestSave.mockImplementation(() => shutdown.saved(true))
  shutdown.start(false)
  await vi.runAllTimersAsync()
  expect(exit).toHaveBeenCalledExactlyOnceWith(0)
})

it('expirar um sinal isolado cancela a repetição e ignora a resposta tardia', async () => {
  const { shutdown, requestSave, resume, exit } = setup()
  shutdown.start(false)
  await vi.advanceTimersByTimeAsync(3_990)
  shutdown.saved(false)
  await vi.runAllTimersAsync()
  shutdown.saved(true)
  expect(requestSave).toHaveBeenCalledTimes(1)
  expect(resume).toHaveBeenCalledTimes(1)
  expect(exit).not.toHaveBeenCalled()
})

it('a confirmação do desligamento não reinicia o limite mesmo sem resposta do editor', async () => {
  const { shutdown, requestSave, resume, exit } = setup()
  shutdown.start(false)
  await vi.advanceTimersByTimeAsync(3_500)
  shutdown.start(true)
  await vi.advanceTimersByTimeAsync(500)
  expect(requestSave).toHaveBeenCalledTimes(1)
  expect(resume).not.toHaveBeenCalled()
  expect(exit).toHaveBeenCalledExactlyOnceWith(1)
})

it('a limpeza também obedece ao limite e nunca tenta sair duas vezes', async () => {
  const { shutdown, close, exit } = setup()
  let finish!: () => void
  close.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
  shutdown.start(true)
  shutdown.saved(true)
  await vi.advanceTimersByTimeAsync(4_000)
  expect(exit).toHaveBeenCalledExactlyOnceWith(1)
  finish()
  await vi.runAllTimersAsync()
  expect(exit).toHaveBeenCalledTimes(1)
})
