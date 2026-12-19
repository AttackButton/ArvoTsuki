import { Editor } from '@tiptap/core'
import { act, StrictMode, type PropsWithChildren } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import type { Plugin } from '../src/plugins/registry'
import { runPluginScript } from '../src/plugins/runtime'
import { PluginCommands, pluginCommands } from '../src/ui/PluginCommands'

vi.mock('../src/plugins/runtime', () => ({ runPluginScript: vi.fn() }))
vi.mock('../src/ui/Controls', () => ({ Dialog: ({ children }: PropsWithChildren) => <section>{children}</section> }))

const command = { pluginId: 'revisao', commandId: 'ajustar' }
const plugin: Plugin = {
  config: { enabled: true, values: {}, fingerprint: 'a'.repeat(64) },
  source: 'revisao.js',
  manifest: {
    id: command.pluginId, name: 'Revisão', version: '1.0.0', apiVersion: 1, description: 'Corrigir espaços',
    permissions: ['selection.read', 'editor.write'], settings: [], main: 'main.js',
    commands: [{ id: command.commandId, name: 'Ajustar espaços' }],
  },
}
const run = vi.mocked(runPluginScript)
let editor: Editor, root: Root, host: HTMLDivElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  editor = new Editor({ extensions: editorExtensions() })
  editor.view.dispatch(editor.state.tr.insertText('Um  exemplo'))
  editor.commands.setTextSelection({ from: 1, to: 5 })
  run.mockResolvedValue({ type: 'replaceSelection', text: 'Um ' })
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  editor.destroy()
  run.mockReset()
  vi.unstubAllGlobals()
})

async function open(plugins = [plugin]) {
  const back = vi.fn(() => root.render(null))
  await act(async () => root.render(<StrictMode>
    <PluginCommands editor={editor} title="Nota" current={() => true} plugins={plugins}
      manage={vi.fn()} close={vi.fn()} initialCommand={command} back={back} />
  </StrictMode>))
  return back
}

test('a paleta executa o comando uma única vez e exige confirmação da alteração proposta', async () => {
  await open()
  expect(run).toHaveBeenCalledTimes(1)
  expect(run.mock.calls[0][1].selection).toBe('Um  ')
  expect(host.querySelector('pre')?.textContent).toBe('Um ')
  expect(editor.state.doc.textContent).toBe('Um  exemplo')
  await act(() => host.querySelector<HTMLButtonElement>('.primary')!.click())
  expect(editor.state.doc.textContent).toBe('Um exemplo')
})

test('a prévia vinda da paleta protege a seleção se o cursor mudar antes de confirmar', async () => {
  await open()
  editor.commands.setTextSelection(1)
  await act(() => host.querySelector<HTMLButtonElement>('.primary')!.click())
  expect(host.querySelector('[role=alert]')?.textContent).toContain('seleção mudou')
  expect(editor.state.doc.textContent).toBe('Um  exemplo')
})

test('um comando de plugin desativado não aparece na paleta nem pode ser executado pelo identificador', async () => {
  const disabled = { ...plugin, config: { ...plugin.config, enabled: false } }
  expect(pluginCommands([disabled])).toEqual([])
  await open([disabled])
  expect(run).not.toHaveBeenCalled()
  expect(host.querySelector('[role=alert]')?.textContent).toContain('não está disponível')
})

test('Voltar interrompe a execução pendente e retorna à paleta sem alterar a nota', async () => {
  run.mockImplementation(() => new Promise(() => {}))
  const back = await open()
  const signal = run.mock.calls[0][2]
  await act(() => host.querySelector<HTMLButtonElement>('.cancel')!.click())
  expect(back).toHaveBeenCalledOnce()
  expect(signal.aborted).toBe(true)
  expect(editor.state.doc.textContent).toBe('Um  exemplo')
})
