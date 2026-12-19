import { act, type PropsWithChildren } from 'react'
import { createRoot } from 'react-dom/client'
import type { WebviewTag } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DesktopAPI } from '../src/shared/api'
import { webMedia } from '../src/shared/web-media'
import { websitePartition } from '../src/shared/website'
import { WebReader } from '../src/plugins/properties/WebReader'

vi.mock('../src/ui/Controls', async original => ({
  ...await original<typeof import('../src/ui/Controls')>(),
  Dialog: ({ children }: PropsWithChildren) => <section role="dialog">{children}</section>,
}))

const episode = '7makk4oTQel546B0PZlDM5'
const video = 'M7lc1UVf-VE'
const openLink = vi.fn().mockResolvedValue(true)
const mediaBookmarks = vi.fn<DesktopAPI['mediaBookmarks']>().mockResolvedValue([])
const mark = vi.fn().mockResolvedValue(undefined)
const replaceURL = vi.fn().mockResolvedValue(undefined)
let host: HTMLElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function render(value: string, pinned?: number) {
  return act(() => root.render(<WebReader key={value} api={{ openLink, mediaBookmarks } as unknown as DesktopAPI}
    field={{ kind: 'url', value, name: 'Aula', mark: pinned }} mark={mark} replaceURL={replaceURL} />))
}
function click(label: string) {
  const button = Array.from(document.querySelectorAll('button')).find(el => el.textContent?.trim() === label || el.ariaLabel === label)
  expect(button, label).toBeDefined()
  return act(async () => button!.click())
}
function type(label: string, value: string) {
  const input = host.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!
  return act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('reconhece apenas vídeos e episódios de origens previstas, com identificador completo', () => {
  expect(webMedia('https://www.youtube-nocookie.com/embed/' + video)).toEqual({ kind: 'youtube', id: video })
  expect(webMedia('https://open.spotify.com/intl-pt/episode/' + episode)).toEqual({ kind: 'spotify', id: episode })
  expect(webMedia('https://open.spotify.com/embed/episode/' + episode)).toEqual({ kind: 'spotify', id: episode })
  for (const link of [
    'https://open.spotify.com.evil.test/episode/' + episode, 'https://open.spotify.com/show/' + episode,
    'https://open.spotify.com/episode/abc', 'https://youtu.be:8080/' + video, 'https://user@youtu.be/' + video,
    'https://youtu.be.evil.test/' + video, 'file:///caminho', 'javascript:alert(1)',
  ]) expect(webMedia(link)).toBeUndefined()
})

it('navega em sessão isolada e só substitui o endereço confirmado, mesmo se a página mudar', async () => {
  const saved = 'https://example.org/'
  const next = 'https://example.org/segunda'
  await render(saved)
  expect(host.querySelector('button[aria-label="Marcadores de tempo"]')).toBeNull()
  const guest = Object.assign(host.querySelector<WebviewTag>('webview')!, { canGoBack: () => true, canGoForward: () => false })
  expect(guest.partition).toBe(websitePartition)
  expect(guest.src).toBe(saved)
  const navigate = (url: string, isMainFrame = true) => act(() => {
    guest.dispatchEvent(Object.assign(new Event('did-navigate-in-page'), { url, isMainFrame }))
  })
  await type('Endereço do site', 'javascript:alert(1)')
  await click('Ir')
  expect(guest.src).toBe(saved)
  expect(host.querySelector('[role=status]')?.textContent).toContain('HTTP')
  await type('Endereço do site', 'example.org/segunda')
  await click('Ir')
  expect(guest.src).toBe(next)
  await navigate('file:///caminho')
  await navigate(next, false)
  expect(host.textContent).not.toContain('Atualizar link original')
  await navigate(next)
  await click('Abrir no navegador')
  expect(openLink).toHaveBeenCalledWith(next)
  await click('Atualizar link original…')
  expect(host.querySelector('[role=dialog]')?.textContent).toContain(saved)
  expect(host.querySelector('[role=dialog]')?.textContent).toContain(next)
  await click('Cancelar')
  expect(replaceURL).not.toHaveBeenCalled()
  await click('Atualizar link original…')
  await navigate('https://example.org/terceira')
  await click('Atualizar link')
  expect(replaceURL).toHaveBeenCalledExactlyOnceWith(next)
})

it('captura o instante ao abrir o menu do YouTube sem interromper o vídeo ou editar a propriedade', async () => {
  const source = 'https://youtu.be/aqz-KE-bpKQ?t=5'
  await render(source, 40)
  const frame = host.querySelector('iframe')!
  const report = (seconds: number) => act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'folio-player://youtube', source: frame.contentWindow,
      data: { type: 'folio-youtube-progress', seconds, state: 1 },
    }))
  })
  await report(191.4)
  await click('Marcadores de tempo')
  await report(194)
  await click('Marcar este instante (3:11)')
  expect(document.querySelector<HTMLInputElement>('[role=dialog] input')?.value).toBe('3:11')
  await click('Salvar')
  expect(mediaBookmarks).toHaveBeenCalledExactlyOnceWith(source, { type: 'add', seconds: 191, title: '' })
  expect(host.querySelector('iframe')).toBe(frame)
  expect(host.textContent).toContain('Ao abrir · 00:40')
  expect(mark).not.toHaveBeenCalled()
})

it('abre o Spotify no marcador da biblioteca em modo de leitura e mantém a marca do campo', async () => {
  const source = 'https://open.spotify.com/episode/' + episode + '?t=30'
  mediaBookmarks.mockResolvedValueOnce([{ id: 'a', seconds: 191, title: 'Exemplo' }])
  await act(() => root.render(<WebReader api={{ openLink, mediaBookmarks } as unknown as DesktopAPI}
    field={{ kind: 'url', value: source, name: 'Podcast', mark: 44 }} />))
  await click('Marcadores de tempo')
  await click('Marcadores desta mídia')
  expect(mediaBookmarks).toHaveBeenCalledExactlyOnceWith(source)
  await click('3:11 Exemplo')
  expect(host.querySelector<WebviewTag>('webview')?.src).toBe('https://open.spotify.com/embed/episode/' + episode + '?t=191')
  expect(host.textContent).toContain('Ao abrir · 00:44')
  expect(host.textContent).not.toContain('Remover marca')
  expect(document.querySelector('[role=dialog]')).toBeNull()
  await click('Abrir como site')
  expect(host.querySelector('button[aria-label="Marcadores de tempo"]')).toBeNull()
})

it('aceita o tempo digitado para o Spotify e fecha só o menu ao pressionar Esc', async () => {
  const source = 'https://open.spotify.com/episode/' + episode
  await render(source)
  const player = host.querySelector('webview')
  await click('Marcadores de tempo')
  const escape = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' })
  await act(() => { document.activeElement!.dispatchEvent(escape) })
  expect(escape.defaultPrevented).toBe(true)
  expect(document.querySelector('.popup')).toBeNull()
  await click('Marcadores de tempo')
  await click('Marcar este instante (0:00)')
  const input = document.querySelector<HTMLInputElement>('[role=dialog] input')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '05:12')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Salvar')
  expect(mediaBookmarks).toHaveBeenCalledExactlyOnceWith(source, { type: 'add', seconds: 312, title: '' })
  expect(host.querySelector('webview')).toBe(player)
  expect(mark).not.toHaveBeenCalled()
})

it('abre o YouTube com marca, valida remetente e mantém a retomada separada da edição da marca', async () => {
  const source = 'https://youtu.be/' + video + '?t=1m30s'
  await render(source)
  const frame = host.querySelector('iframe')!
  expect(frame.src).toContain('folio-player://youtube/player.html?video=' + video + '&start=90')
  const report = (origin: string, sender: Window | null) => act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      origin, source: sender, data: { type: 'folio-youtube-progress', seconds: 122.8, state: 1 },
    }))
  })
  const time = host.querySelector<HTMLInputElement>('input[aria-label=Instante]')!
  await report('folio-player://youtube', window)
  await report('https://example.org', frame.contentWindow)
  expect(time.value).toBe('01:30')
  await report('folio-player://youtube', frame.contentWindow)
  expect(time.value).toBe('02:02')
  await type('Instante', '01:12:30')
  await click('Marcar instante')
  expect(mark).toHaveBeenCalledWith(4350)
  await render(source, 4350)
  expect(host.querySelector('iframe')).toBe(frame)
  await act(() => root.render(null))
  await render(source, 4350)
  expect(host.querySelector('iframe')?.src).toContain('start=4350')
  await click('Retomar em 02:02')
  expect(host.querySelector('iframe')?.src).toContain('start=122')
  await click('Remover marca')
  expect(mark).toHaveBeenLastCalledWith(null)
  await click('Voltar a 01:30')
  expect(host.querySelector('iframe')?.src).toContain('start=90&')
  await render('https://www.youtube.com/watch?v=' + video + '&t=191')
  expect(host.querySelector('iframe')?.src).toContain('start=191&')
  await render(source)
  expect(host.querySelector('iframe')?.src).toContain('start=122&')
})

it('em leitura o site navega sem oferecer substituição do link original', async () => {
  const saved = 'https://example.org/'
  const next = 'https://example.org/segunda'
  await act(() => root.render(<WebReader api={{ openLink } as unknown as DesktopAPI}
    field={{ kind: 'url', value: saved, name: 'Aula' }} />))
  const guest = Object.assign(host.querySelector<WebviewTag>('webview')!, { canGoBack: () => true, canGoForward: () => false })
  await type('Endereço do site', next)
  await click('Ir')
  await act(() => { guest.dispatchEvent(Object.assign(new Event('did-navigate'), { url: next })) })
  expect(guest.src).toBe(next)
  expect(host.textContent).not.toContain('Atualizar link original')
  await click('Abrir no navegador')
  expect(openLink).toHaveBeenCalledWith(next)
})

it('pede o instante ao Spotify sem presumir reprodução e mantém a alternativa externa', async () => {
  const source = 'https://open.spotify.com/episode/' + episode
  await render(source, 510)
  expect(host.querySelector<WebviewTag>('webview')?.src).toBe('https://open.spotify.com/embed/episode/' + episode + '?t=510')
  expect(host.textContent).toContain('pode ignorar o instante')
  await type('Instante', '00:00')
  await click('Ir')
  expect(host.querySelector<WebviewTag>('webview')?.src).toContain('?t=0')
  await click('Abrir no navegador')
  expect(openLink).toHaveBeenCalledWith(source + '?t=0')
  await click('Abrir como site')
  expect(host.querySelector<WebviewTag>('webview')?.src).toBe(source)
  expect(mark).not.toHaveBeenCalled()
  expect(replaceURL).not.toHaveBeenCalled()
})

it('volta ao instante do link de episódio sem alterar a marca da propriedade', async () => {
  const source = 'https://open.spotify.com/episode/' + episode + '?si=abc&t=191'
  const embed = 'https://open.spotify.com/embed/episode/' + episode + '?t='
  await render(source)
  expect(host.querySelector<WebviewTag>('webview')?.src).toBe(embed + '191')
  await render(source, 510)
  await click('Ir à marca')
  expect(host.querySelector<WebviewTag>('webview')?.src).toBe(embed + '510')
  await click('Voltar a 03:11')
  expect(host.querySelector<WebviewTag>('webview')?.src).toBe(embed + '191')
  expect(mark).not.toHaveBeenCalled()
})
