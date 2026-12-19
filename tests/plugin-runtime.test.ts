// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { runPluginScript } from '../src/plugins/runtime'
import { evaluatePlugin } from '../src/plugins/sandbox'

const input = { command: 'demo', now: '2026-12-15T12:34:56.000Z', settings: { prefix: '→ ' } }

it('passa os dados como JSON sem interpretar a seleção ou expor o ambiente do aplicativo', async () => {
  const selection = 'a\0b\n` ${alert()} " \\ \' 𠮷'
  const json = await evaluatePlugin(`
    function run({ settings, selection }) {
      return {
        text: settings.prefix + selection,
        host: [typeof window, typeof document, typeof process, typeof require, typeof fetch,
               typeof postMessage, typeof XMLHttpRequest, typeof WebAssembly, typeof desktop]
      }
    }
  `, JSON.stringify({ ...input, selection }))
  expect(JSON.parse(json)).toEqual({ text: '→ ' + selection, host: Array(9).fill('undefined') })
})

it('descarta o contexto do comando mesmo após uma falha', async () => {
  await expect(evaluatePlugin('function run() { globalThis.secret = 42; throw Error() }', '{}'))
    .rejects.toThrow(/falhou/)
  const json = await evaluatePlugin('function run() { return typeof secret }', '{}')
  expect(JSON.parse(json)).toBe('undefined')
})

it.each([
  ['import fs from "node:fs"', /carregar/],
  ['function outra() {}', /run\(input\)/],
  ['async function run() { return {} }', /síncrono/],
  ['function run() { throw { toJSON() { while (true) {} } } }', /falhou/],
  ['function run() { return "a".repeat(262144) }', /muito grande/],
  ['function run() { return new ArrayBuffer(64 * 1024 * 1024) }', /memória/],
  ['function run() { while (true) {} }', /tempo limite/],
] as const)('interrompe e relata erros em %s', async (source, error) => {
  await expect(evaluatePlugin(source, '{}')).rejects.toThrow(error)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('recusa uma entrada grande antes de criar um worker', async () => {
  await expect(runPluginScript('', { ...input, text: 'x'.repeat(1024 * 1024) }, new AbortController().signal))
    .rejects.toThrow(/muito grande/)
})

it('encerra o worker ao cancelar e quando ele deixa de responder', async () => {
  vi.useFakeTimers()
  const terminate = vi.fn()
  vi.stubGlobal('Worker', class {
    postMessage() {}
    terminate = terminate
  })
  const controller = new AbortController()
  const cancelled = runPluginScript('', input, controller.signal)
  controller.abort()
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
  expect(terminate).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)

  const stalled = runPluginScript('', input, new AbortController().signal)
  vi.advanceTimersByTime(3000)
  await expect(stalled).rejects.toThrow(/tempo limite/)
  expect(terminate).toHaveBeenCalledTimes(2)
})
