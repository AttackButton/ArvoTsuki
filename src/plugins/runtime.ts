import { t } from '../i18n'
import type { PluginInput } from '../shared/plugins'
import type { PluginReply } from './runtime.worker'

const maxInput = 1024 * 1024

export async function runPluginScript(source: string, input: PluginInput, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted()
  const tooLarge = t('O conteúdo enviado ao plugin é muito grande. Tente um trecho menor.')
  if ((input.text?.length ?? 0) + (input.selection?.length ?? 0) > maxInput) throw Error(tooLarge)
  const payload = JSON.stringify(input)
  if (payload.length > maxInput) throw Error(tooLarge)

  // One worker per invocation. The outer deadline also covers loading Wasm
  // and operations that may not reach the interpreter's interrupt handler.
  const worker = new Worker(new URL('./runtime.worker.ts', import.meta.url), { type: 'module' })
  let timer: ReturnType<typeof setTimeout> | undefined
  let abort: () => void
  try {
    const json = await new Promise<string>((resolve, reject) => {
      abort = () => reject(signal.reason)
      timer = setTimeout(() => reject(Error(t('O plugin excedeu o tempo limite.'))), 3000)
      signal.addEventListener('abort', abort, { once: true })
      worker.onmessage = ({ data }: MessageEvent<PluginReply>) => {
        if ('error' in data) reject(Error(t(data.error)))
        else resolve(data.json)
      }
      worker.onerror = event => {
        event.preventDefault()
        reject(Error(t('Não foi possível executar o plugin.')))
      }
      worker.postMessage({ source, payload })
    })
    return JSON.parse(json)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort!)
    worker.terminate()
  }
}
