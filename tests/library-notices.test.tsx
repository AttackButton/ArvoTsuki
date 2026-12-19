import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { useLibraryNotices, type LibraryNotice } from '../src/ui/LibraryNotices'

test('Desfazer em avisos simultâneos respeita o lote, a validade e o diálogo da Lixeira', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const undo = vi.fn()
  let notify: (notice: LibraryNotice) => void
  function Notices({ tokens }: { tokens: string[] | null }) {
    const { notifyLibraryAction, libraryNotices } = useLibraryNotices(true, tokens, undo)
    notify = notifyLibraryAction
    return libraryNotices
  }
  const render = (tokens: string[] | null) => act(() => root.render(<Notices tokens={tokens} />))
  const buttons = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.library-notice-undo'))
  try {
    await render(['a', 'b'])
    await act(() => {
      notify({ message: 'Lote A', tone: 'trash', undoToken: 'a' })
      notify({ message: 'Lote B', tone: 'trash', undoToken: 'b' })
    })
    expect(buttons().map(button => button.getAttribute('aria-description'))).toEqual(['Lote A', 'Lote B'])
    await render(null)
    expect(buttons()).toHaveLength(0)
    expect(host.textContent).toBe('Lote ALote B')
    await render(['b'])
    expect(buttons()).toHaveLength(1)
    expect(buttons()[0].getAttribute('aria-description')).toBe('Lote B')
    await act(() => buttons()[0].click())
    expect(undo).toHaveBeenCalledExactlyOnceWith('b')
    expect(host.textContent).toBe('')
  } finally {
    await act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
