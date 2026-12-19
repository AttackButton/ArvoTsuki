import { beforeEach, describe, expect, it, vi } from 'vitest'
import { canPasteInNote } from '../electron/clipboard-images'

const system = vi.hoisted(() => ({ read: vi.fn(), readText: vi.fn() }))
vi.mock('electron', () => ({ clipboard: system }))

describe('disponibilidade de Colar na nota', () => {
  beforeEach(() => vi.resetAllMocks())

  it('desativa a colagem com o clipboard vazio ou com um formato desconhecido', async () => {
    system.read.mockResolvedValueOnce([]).mockResolvedValueOnce([{ types: ['application/x-example'] }])
    expect(await canPasteInNote()).toBe(false)
    expect(await canPasteInNote()).toBe(false)
  })

  it('distingue um texto vazio de espaços que podem ser colados', async () => {
    system.read.mockResolvedValue([{ types: ['text/plain'] }])
    system.readText.mockResolvedValueOnce('').mockResolvedValueOnce('   ')
    expect(await canPasteInNote()).toBe(false)
    expect(await canPasteInNote()).toBe(true)
  })

  it.each(['text/html', 'text/markdown', 'image/png', 'text/uri-list',
    'electron application/osclipboard;format="x-special/gnome-copied-files"',
    'electron application/osclipboard;format="image/gif"', 'electron application/osclipboard;format="FileNameW"'])(
    'habilita Colar para %s consultando apenas os formatos disponíveis', async type => {
      system.read.mockResolvedValue([{ types: [type] }])
      expect(await canPasteInNote()).toBe(true)
      expect(system.readText).not.toHaveBeenCalled()
    },
  )
})
