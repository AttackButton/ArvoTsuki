import { expect, test, vi } from 'vitest'
import { isGenericYoutubeTitle } from '../src/editor/youtube-title'
import { getLanguage, languages, setLanguage, t, type Language } from '../src/i18n'
import { lookupYoutubeTitles } from '../src/ui/youtube-title-lookup'

const ids = ['a_B-cdE0123', 'A_B-cdE0123', 'M7lc1UVf-VE', 'dQw4w9WgXcQ', 'abcdefghijk']

test('identifica a legenda padrão em todos os idiomas sem aceitar títulos apenas parecidos', () => {
  const previous = getLanguage()
  try {
    for (const lang of Object.keys(languages) as Language[]) {
      setLanguage(lang)
      const label = t('Vídeo do YouTube')
      setLanguage(previous)
      expect(isGenericYoutubeTitle(label)).toBe(true)
      expect(isGenericYoutubeTitle('  ' + label + '  ')).toBe(true)
      expect(isGenericYoutubeTitle(label + ' · Aula 1')).toBe(false)
    }
  } finally { setLanguage(previous) }
  expect(isGenericYoutubeTitle('')).toBe(true)
  expect(isGenericYoutubeTitle(' \t')).toBe(true)
  for (const title of ['YouTube', 'YouTube Video', 'Video do YouTube', 'Vídeo do youtube', 'Shorts', null])
    expect(isGenericYoutubeTitle(title)).toBe(false)
})

test('consulta cada ID uma vez e informa os indisponíveis sem interromper o lote', async () => {
  const fetchYoutubeTitle = vi.fn(async (id: string) => {
    if (id === ids[0]) throw Error('offline')
    if (id === ids[1]) return '  Aula de artes  '
    if (id === ids[2]) return 'YouTube video'
    if (id === ids[3]) return ' '
    return null
  })
  const invalid = ids[0] + '&t=45'
  const receive = vi.fn()
  await lookupYoutubeTitles({ fetchYoutubeTitle }, [invalid, ...ids, ...ids], new AbortController().signal, receive)
  expect(fetchYoutubeTitle.mock.calls.map(([id]) => id)).toEqual(ids)
  expect(receive).toHaveBeenCalledTimes(ids.length + 1)
  for (const id of [invalid, ...ids]) expect(receive).toHaveBeenCalledWith(id, id === ids[1] ? 'Aula de artes' : null)
})

function pausedProvider() {
  const pending = new Map<string, (value: string) => void>()
  const fetchYoutubeTitle = vi.fn((id: string) => new Promise<string>(resolve => { pending.set(id, resolve) }))
  return { fetchYoutubeTitle, pending }
}

test('mantém até três consultas em andamento e libera a próxima vaga sem esperar pela primeira', async () => {
  const api = pausedProvider()
  const receive = vi.fn()
  const done = lookupYoutubeTitles(api, ids, new AbortController().signal, receive)
  expect(api.fetchYoutubeTitle).toHaveBeenCalledTimes(3)
  api.pending.get(ids[2])!('Terceiro')
  await Promise.resolve()
  expect(receive).toHaveBeenCalledWith(ids[2], 'Terceiro')
  expect(api.fetchYoutubeTitle).toHaveBeenCalledTimes(4)
  api.pending.get(ids[3])!('Quarto')
  await Promise.resolve()
  expect(api.fetchYoutubeTitle).toHaveBeenCalledTimes(5)
  for (const id of [ids[1], ids[0], ids[4]]) api.pending.get(id)!('Título ' + id)
  await done
  expect(receive).toHaveBeenCalledTimes(5)
})

test('cancelar dispensa aguardar a rede e impede novas consultas e respostas atrasadas', async () => {
  const api = pausedProvider()
  const controller = new AbortController()
  const receive = vi.fn()
  const done = lookupYoutubeTitles(api, ids, controller.signal, receive)
  controller.abort()
  await done
  for (const resolve of api.pending.values()) resolve('Resposta tardia')
  await lookupYoutubeTitles(api, ids, controller.signal, receive)
  expect(api.fetchYoutubeTitle).toHaveBeenCalledTimes(3)
  expect(receive).not.toHaveBeenCalled()
})
