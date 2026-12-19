import { evaluatePlugin } from './sandbox'

export type PluginReply = { json: string } | { error: string }

self.onmessage = async ({ data }: MessageEvent<{ source: string; payload: string }>) => {
  let reply: PluginReply
  try {
    reply = { json: await evaluatePlugin(data.source, data.payload) }
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : 'Não foi possível executar o plugin.' }
  }
  self.postMessage(reply)
}
