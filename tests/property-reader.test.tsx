import { act, type PropsWithChildren } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { DesktopAPI } from '../src/shared/api'
import type { AttachmentState } from '../src/shared/attachment-state'
import { DocumentReader } from '../src/plugins/properties/DocumentReader'
import { flushPropertyPlayback } from '../src/plugins/properties/MediaReader'
import { formatTime, parsePosition } from '../src/plugins/properties/PositionControls'

vi.mock('../src/ui/Controls', async original => ({
  ...await original<typeof import('../src/ui/Controls')>(),
  Dialog: ({ children }: PropsWithChildren) => <section role="dialog">{children}</section>,
}))

vi.mock('pdfjs-dist', () => ({
  PDFWorker: { create: () => ({ destroy() {} }) },
  getDocument: () => ({
    async destroy() {},
    promise: Promise.resolve({
      numPages: 3,
      getPage: async () => ({
        getViewport: () => ({ width: 200, height: 300 }),
        render: () => ({ promise: Promise.resolve(), cancel() {} }),
        cleanup() {}, streamTextContent() {},
      }),
    }),
  }),
  TextLayer: class { async render() {} cancel() {} },
}))

const asset = '../assets/11111111-1111-1111-1111-111111111111.'
const copy = '22222222-2222-2222-2222-222222222222'
let host: HTMLElement
let root: ReturnType<typeof createRoot>
const mark = vi.fn(async (value: number | null) => {})
const attachmentDocument = vi.fn<DesktopAPI['attachmentDocument']>()
const readDocument = vi.fn<DesktopAPI['readDocument']>()
const mediaBookmarks = vi.fn<DesktopAPI['mediaBookmarks']>()
const api = {
  attachmentDocument, readDocument, mediaBookmarks, cancelDocumentRead: vi.fn(async () => {}), copyDraft: vi.fn(async () => {}),
  onSuspend: () => () => {},
} as unknown as DesktopAPI

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('Worker', class { terminate() {} })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  attachmentDocument.mockResolvedValue({ position: 3, marks: [] } as unknown as AttachmentState)
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

async function open(value: string, pin?: number, title?: string) {
  const field = { kind: 'file' as const, name: 'Material', value, mark: pin, title, documentId: copy }
  await act(async () => root.render(<DocumentReader api={api} field={field} mark={mark} />))
  await act(async () => { await vi.dynamicImportSettled() })
}
function input() { return host.querySelector('input')! }
async function type(value: string) {
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function click(text: string) {
  const button = [...document.querySelectorAll('button')].find(item => (item.ariaLabel || item.textContent) === text)
  await act(() => button!.click())
}

test('valida páginas e instantes, incluindo durações acima de uma hora', () => {
  for (const value of ['0', '-1', '4', '1.5', '1e0', '+2', '']) expect(parsePosition('page', value, 3)).toBeUndefined()
  expect(parsePosition('page', ' 3 ', 3)).toBe(3)
  for (const value of ['0', '-01:00', '59:60', '1:60:00', '1:2:04', '10:03:1', '01:00:00.0'])
    expect(parsePosition('time', value)).toBeUndefined()
  expect(parsePosition('time', '00:00', 0)).toBe(0)
  expect(parsePosition('time', '03:16', 195.8)).toBeUndefined()
  expect(parsePosition('time', '67:30')).toBe(4050)
  expect(parsePosition('time', '1:07:30', 4050)).toBe(4050)
  expect(formatTime(4050.9)).toBe('1:07:30')
})

test('o PDF permite retomar a leitura da cópia sem deslocar a marca da propriedade', async () => {
  readDocument.mockResolvedValue({ format: 'pdf', bytes: new Uint8Array() })
  await open(asset + 'pdf', 2)
  expect(input().value).toBe('2')
  expect(host.querySelector('canvas')?.ariaLabel).toBe('Página 2')
  expect(attachmentDocument).toHaveBeenCalledExactlyOnceWith({ src: asset + 'pdf', name: 'Material', documentId: copy })
  await click('Retomar em pág. 3')
  expect(input().value).toBe('3')
  expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), { type: 'position', position: 3 })
  await click('Ir à marca')
  expect(attachmentDocument).toHaveBeenCalledTimes(2)
  expect(mark).not.toHaveBeenCalled()
  await type('4')
  await click('Marcar página')
  expect(host.querySelector('[role=alert]')?.textContent).toContain('1 a 3')
  expect(mark).not.toHaveBeenCalled()
  await type('1')
  await click('Marcar página')
  expect(mark).toHaveBeenCalledWith(1)
  expect(input().value).toBe('1')
  await open(asset + 'pdf', 1)
  expect(readDocument).toHaveBeenCalledTimes(1)
  await click('Adicionar marcador')
  expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ type: 'mark', page: 1 }))
})

test('o áudio mantém a posição anterior até a primeira navegação e salva o progresso ao fechar', async () => {
  await open(asset + 'mp3', 12)
  const audio = host.querySelector('audio')!
  Object.defineProperty(audio, 'duration', { value: 130.8 })
  await act(() => { audio.dispatchEvent(new Event('loadedmetadata')) })
  expect(audio.currentTime).toBe(12)
  await act(() => { audio.dispatchEvent(new Event('seeked')) })
  await flushPropertyPlayback()
  expect(attachmentDocument).toHaveBeenCalledTimes(1)
  await click('Retomar em 00:03')
  expect(audio.currentTime).toBe(3)
  await type('02:11')
  await click('Marcar instante')
  expect(mark).not.toHaveBeenCalled()
  await type('01:45')
  await click('Ir')
  expect(audio.currentTime).toBe(105)
  expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), { type: 'position', position: 105 })
  await click('Remover marca')
  expect(mark).toHaveBeenCalledWith(null)
  audio.currentTime = 105.7
  await flushPropertyPlayback()
  expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), { type: 'position', position: 105.7 })
})

test('o backup recebe a falha de uma propriedade e pode repetir a gravação no mesmo instante', async () => {
  await open(asset + 'mp3')
  const audio = host.querySelector('audio')!
  Object.defineProperty(audio, 'duration', { value: 90 })
  await act(() => { audio.dispatchEvent(new Event('loadedmetadata')) })
  audio.currentTime = 6.875
  attachmentDocument.mockRejectedValueOnce(Error('Falha ao gravar'))
  await act(async () => { expect(await flushPropertyPlayback()).toBe(false) })
  expect(host.querySelector('[role=alert]')?.textContent).toContain('posição de reprodução')
  await act(async () => { expect(await flushPropertyPlayback()).toBe(true) })
  expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), { type: 'position', position: 6.875 })
  expect(host.querySelector('[role=alert]')).toBeNull()
})

test.each(['mp3', 'mp4'])('usa os marcadores da cópia de %s sem editar a marca da propriedade ao abrir', async format => {
  const src = asset + format
  mediaBookmarks.mockResolvedValueOnce([{ id: 'a', seconds: 63, title: 'Exemplo' }])
  await open(src, 12)
  const player = host.querySelector<HTMLMediaElement>('audio, video')!
  await click('Marcadores de tempo')
  await click('Marcadores desta mídia')
  expect(mediaBookmarks).toHaveBeenCalledExactlyOnceWith(src, undefined, copy)
  await click('1:03 Exemplo')
  Object.defineProperty(player, 'duration', { value: 130.8 })
  await act(() => { player.dispatchEvent(new Event('loadedmetadata')) })
  expect(player.currentTime).toBe(63)
  expect(input().value).toBe('01:03')
  await click('Ir à marca')
  expect(player.currentTime).toBe(12)
  expect(mark).not.toHaveBeenCalled()
})

test('não desloca o vídeo remoto quando o marcador excede a duração conhecida', async () => {
  const src = 'https://example.org/aula.mp4'
  mediaBookmarks.mockResolvedValueOnce([{ id: 'a', seconds: 191, title: 'Exemplo' }])
  await open(src, 12)
  const video = host.querySelector('video')!
  Object.defineProperty(video, 'duration', { value: 80 })
  await act(() => { video.dispatchEvent(new Event('loadedmetadata')) })
  await click('Marcadores de tempo')
  await click('Marcadores desta mídia')
  await click('3:11 Exemplo')
  expect(mediaBookmarks).toHaveBeenCalledExactlyOnceWith(src)
  expect(video.currentTime).toBe(12)
  expect(host.querySelector('[role=alert]')?.textContent).toContain('fora dos limites')
  expect(mark).not.toHaveBeenCalled()
})

test('sem edição da propriedade o PDF permite avançar, retomar e voltar à página marcada', async () => {
  readDocument.mockResolvedValue({ format: 'pdf', bytes: new Uint8Array() })
  const field = { kind: 'file' as const, value: asset + 'pdf', name: 'Apostila', documentId: copy, mark: 2 }
  await act(async () => root.render(<DocumentReader api={api} field={field} />))
  await act(async () => { await vi.dynamicImportSettled() })
  expect(host.textContent).not.toMatch(/Marcar página|Remover marca/)
  await click('Retomar em pág. 3')
  expect(input().value).toBe('3')
  await click('Ir à marca')
  expect(input().value).toBe('2')
  await click('Próxima página')
  expect(input().value).toBe('3')
})

test('vídeo remoto usa o protocolo do aplicativo e mantém uma marca inválida até correção', async () => {
  await open('https://exemplo.org/aula.mp4?texto=1', 400)
  const video = host.querySelector('video')!
  expect(video.src).toMatch(/^folio-media:\/\/web\/play\?src=/)
  Object.defineProperty(video, 'duration', { value: 123 })
  await act(() => { video.dispatchEvent(new Event('loadedmetadata')) })
  expect(host.querySelector('[role=alert]')?.textContent).toContain('fora dos limites')
  expect(video.currentTime).toBe(0)
  expect(mark).not.toHaveBeenCalled()
  await type('01:03')
  await click('Marcar instante')
  expect(mark).toHaveBeenCalledWith(63)
  expect(video.currentTime).toBe(63)
  expect(attachmentDocument).not.toHaveBeenCalled()
})

test('mantém o texto inerte e a indentação ao pesquisar sem acentos e copiar', async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn()
  const text = '<script>fn()</script>\n  Correção e correcao'
  readDocument.mockResolvedValue({ format: 'txt', text })
  await open(asset + 'txt', undefined, 'arquivo.js')
  expect(host.querySelector('script')).toBeNull()
  await type('correcao')
  expect(host.querySelector('mark')?.textContent).toBe('Correção')
  await click('Próxima ocorrência')
  expect(host.querySelector('mark')?.textContent).toBe('correcao')
  expect(host.querySelector('pre')?.textContent).toBe(text)
  await click('Copiar texto')
  expect(api.copyDraft).toHaveBeenCalledWith(text)
})
