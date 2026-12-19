import { act, type PropsWithChildren } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { DesktopAPI, TreeItem } from '../src/shared/api'
import { LINK_PAGE_SIZE } from '../src/shared/link-occurrences'
import { OrphanNotes } from '../src/ui/OrphanNotes'

vi.mock('../src/ui/Controls', () => ({
  Dialog: ({ title, children }: PropsWithChildren<{ title: string }>) => (
    <section role="dialog" aria-label={title}>{children}</section>
  ),
}))

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function show(items: TreeItem[], unreadable = 0) {
  const open = vi.fn()
  const orphans = items.filter(item => item.kind === 'page').map(item => ({ id: item.id, isolated: item.position !== 0 }))
  const api = {
    onLinkFilesChanged: () => () => {},
    changedLinkPages: async () => [],
    queryLinks: vi.fn(async () => ({ orphans, unreadable })),
  } as unknown as DesktopAPI
  await act(async () => root.render(<OrphanNotes api={api} items={items} sessions={new Map()} open={open} close={() => {}} />))
  expect(api.queryLinks).toHaveBeenCalledExactlyOnceWith({ orphans: true, drafts: [] })
  return open
}

test('permite encontrar homônimos pelo caminho, filtrar notas isoladas e abrir sem uma aba', async () => {
  const folder: TreeItem = { id: 'f', parentId: null, name: 'Revisão', kind: 'notebook', position: 0 }
  const a: TreeItem = { id: 'a', parentId: 'f', name: 'Análise', kind: 'page', position: 0 }
  const b = { ...a, id: 'b', position: 1 }
  const rootPage = { ...b, id: 'c', parentId: null }
  const open = await show([folder, b, a, rootPage], 1)
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Resultado parcial')
  const search = host.querySelector<HTMLInputElement>('input[type=search]')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'revisao/analise')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(host.querySelectorAll('li')).toHaveLength(2)
  await act(() => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
  expect(host.querySelectorAll('li')).toHaveLength(1)
  expect(host.querySelector('li button')?.getAttribute('aria-label')).toBe('Abrir nota · Revisão › Análise (2/2)')
  await act(() => { search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  expect(open).toHaveBeenCalledExactlyOnceWith(b)
})

test('conta a biblioteca inteira, pagina e retorna ao início após filtrar', async () => {
  const pages = Array.from({ length: LINK_PAGE_SIZE + 1 }, (_, position): TreeItem => ({
    id: String(position), parentId: null, kind: 'page', position, name: 'Nota ' + position,
  }))
  await show(pages)
  expect(host.querySelector('[role=status]')?.textContent).toBe(pages.length + ' notas órfãs')
  expect(host.querySelectorAll('li')).toHaveLength(LINK_PAGE_SIZE)
  await act(() => host.querySelector<HTMLButtonElement>('footer button:last-child')!.click())
  expect(host.querySelectorAll('li')).toHaveLength(1)
  expect(host.querySelector('li button')?.getAttribute('aria-label')).toBe('Abrir nota · Nota ' + LINK_PAGE_SIZE)
  await act(() => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
  expect(host.querySelectorAll('li')).toHaveLength(LINK_PAGE_SIZE)
  expect(host.querySelector('footer')).toBeNull()
})
