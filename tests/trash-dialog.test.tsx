import { act, type PropsWithChildren } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { TrashDialog } from '../src/ui/TrashDialog'
import type { TrashEntry } from '../src/shared/api'

// Native modal focus and keyboard interaction are exercised in Electron.
vi.mock('../src/ui/Controls', () => ({
  Dialog: ({ title, children }: PropsWithChildren<{ title: string }>) => (
    <section role="dialog" aria-label={title}>{children}</section>
  ),
}))

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

function archived(name: string): TrashEntry {
  return { id: name, name, kind: 'notebook', notebookCount: 1, pageCount: 2,
    parentId: null, parentPath: null, deletedAt: null }
}

const references = {
  changedLinkPages: vi.fn().mockResolvedValue([]),
  indexLinkPages: vi.fn(),
  readPage: vi.fn(),
  onLinkFilesChanged: vi.fn().mockReturnValue(() => {}),
  queryLinks: vi.fn().mockResolvedValue({ referenceCounts: {} }),
}

async function press(label: string) {
  const button = [...container.querySelectorAll('button')].find(el =>
    (el.getAttribute('aria-label') ?? el.textContent?.trim()) === label)
  expect(button, label).toBeDefined()
  await act(async () => button!.click())
}

test('explica exclusão física pendente quando o sistema ainda retém arquivos', async () => {
  const entry = archived('Caderno arquivado')
  const api = {
    ...references,
    listTrash: vi.fn().mockResolvedValueOnce([entry]).mockResolvedValue([]),
    restore: vi.fn(),
    purgeTrash: vi.fn().mockResolvedValue(2),
  }
  const onNotice = vi.fn()
  const onItemCountChange = vi.fn()
  await act(async () => root.render(<TrashDialog api={api} items={[]} sessions={new Map()} visit={vi.fn()}
    close={() => {}} onRestore={async () => {}} onNotice={onNotice} onItemCountChange={onItemCountChange} />))
  expect(onItemCountChange).toHaveBeenLastCalledWith(3)
  expect(container.querySelector('.trash-count')?.textContent).toBe('1 grupo · 3 itens')
  expect(container.querySelector('.trash-details')?.textContent).toContain('1 caderno e 2 notas')
  await press('Excluir permanentemente')
  expect(api.purgeTrash).not.toHaveBeenCalled()
  await press('Confirmar exclusão permanente')
  expect(api.purgeTrash).toHaveBeenCalledWith(entry.id)
  expect(onItemCountChange).toHaveBeenLastCalledWith(0)
  expect(container.querySelector('li')).toBeNull()
  expect(container.querySelector('[role="status"]')?.textContent).toMatch(/exclusão física de 2 arquivos está pendente/i)
  expect(container.querySelector('[role="status"]')?.textContent).toContain('próxima abertura')
  expect(onNotice).toHaveBeenCalledExactlyOnceWith({ tone: 'delete', message: '1 caderno e 2 notas removidos da lixeira.' })
})

test('uma falha parcial conserva o item pendente marcado e os itens fora da seleção', async () => {
  let entries = ['Concluído', 'Pendente', 'Intocado'].map(archived)
  const api = {
    ...references,
    listTrash: vi.fn(async () => entries),
    restore: vi.fn(),
    purgeTrash: vi.fn(async (id: string) => {
      if (id === 'Pendente') throw Error('Arquivo ocupado')
      entries = entries.filter(item => item.id !== id)
      return 0
    }),
  }
  const onNotice = vi.fn()
  const onItemCountChange = vi.fn()
  await act(async () => root.render(<TrashDialog api={api} items={[]} sessions={new Map()} visit={vi.fn()}
    close={() => {}} onRestore={async () => {}} onNotice={onNotice} onItemCountChange={onItemCountChange} />))
  const checkbox = (name: string) => container.querySelector<HTMLInputElement>(`input[aria-label="Selecionar ${name}"]`)
  await act(() => checkbox('Concluído')!.click())
  await act(() => checkbox('Pendente')!.click())
  expect(container.querySelector('.trash-controls .trash-count')?.textContent).toBe('3 grupos · 9 itens')
  expect(container.querySelector('.trash-selection-actions .trash-count')?.textContent).toBe('Seleção · 2 grupos · 6 itens')
  await press('Excluir selecionados')
  expect(container.querySelector('.trash-confirmation')?.textContent).toContain('Excluir 6 itens permanentemente?')
  expect(api.purgeTrash).not.toHaveBeenCalled()
  expect(onNotice).not.toHaveBeenCalled()
  await press('Confirmar exclusão permanente')
  expect(api.purgeTrash.mock.calls.map(([id]) => id).sort()).toEqual(['Concluído', 'Pendente'])
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Arquivo ocupado')
  expect(checkbox('Concluído')).toBeNull()
  expect(checkbox('Pendente')?.checked).toBe(true)
  expect(checkbox('Intocado')?.checked).toBe(false)
  expect(onItemCountChange).toHaveBeenLastCalledWith(6)
  expect(container.querySelector('.trash-controls .trash-count')?.textContent).toBe('2 grupos · 6 itens')
  expect(container.querySelector('.trash-selection-actions .trash-count')?.textContent).toBe('Seleção · 1 grupo · 3 itens')
  await press('Esvaziar lixeira')
  expect(container.querySelector('.trash-confirmation')?.textContent).toContain('todos os itens da Lixeira (6 itens)')
  expect(onNotice).toHaveBeenCalledExactlyOnceWith({ tone: 'delete', message: '1 caderno e 2 notas excluídos permanentemente.' })
})

test('abre a referência do caderno na nota ativa e avisa antes da exclusão permanente', async () => {
  const entry = { ...archived('Caderno'), memberIds: ['Caderno', 'Nota'] }
  const row = { pageId: 'origem', from: 2, label: 'Minha referência', sourcePath: 'Outra nota' }
  const api = {
    ...references,
    listTrash: vi.fn().mockResolvedValue([entry]),
    restore: vi.fn(),
    purgeTrash: vi.fn(),
    queryLinks: vi.fn().mockResolvedValue({
      referenceCounts: { Caderno: { links: 1, notes: 1 } }, rows: [row], matches: 1,
    }),
  }
  const visit = vi.fn()
  const close = vi.fn()
  await act(async () => root.render(<TrashDialog api={api} items={[]} sessions={new Map()} visit={visit}
    close={close} onRestore={async () => {}} onNotice={vi.fn()} />))
  expect(api.queryLinks).toHaveBeenCalledExactlyOnceWith({ referenceGroups: { Caderno: ['Caderno', 'Nota'] }, drafts: [], offset: undefined })
  await press('Excluir permanentemente')
  expect(container.querySelector('.trash-confirmation')?.textContent).toContain('Um link em uma nota ativa')
  await press('Cancelar')
  await press('Ver referências · 1 link em 1 nota')
  expect(api.queryLinks).toHaveBeenLastCalledWith({ referenceGroups: { Caderno: ['Caderno', 'Nota'] }, drafts: [], offset: 0 })
  await press('Abrir citação · Outra nota · Minha referência')
  expect(close).toHaveBeenCalledOnce()
  expect(visit).toHaveBeenCalledExactlyOnceWith(row)
  expect(api.purgeTrash).not.toHaveBeenCalled()
})

test('centraliza e realça a entrada solicitada em uma Lixeira longa sem marcá-la para exclusão', async () => {
  const entries = Array.from({ length: 120 }, (_, index) => archived('Caderno ' + index))
  const target = entries[104]
  const scroll = vi.fn()
  const old = Object.getOwnPropertyDescriptor(HTMLLIElement.prototype, 'scrollIntoView')
  Object.defineProperty(HTMLLIElement.prototype, 'scrollIntoView', { value: scroll, configurable: true })
  try {
    const api = {
      ...references,
      listTrash: vi.fn().mockResolvedValue(entries),
      restore: vi.fn(),
      purgeTrash: vi.fn(),
      queryLinks: vi.fn().mockResolvedValue({
        referenceCounts: Object.fromEntries(entries.map(entry => [entry.id, { links: 2, notes: 1 }])),
      }),
    }
    await act(async () => root.render(<TrashDialog api={api} items={[]} sessions={new Map()} visit={vi.fn()}
      focusEntryId={target.id} close={vi.fn()} onRestore={async () => {}} onNotice={vi.fn()} />))
    const row = container.querySelector('.trash-focus')
    expect(row?.getAttribute('aria-label')).toBe(target.name)
    expect(row).toBe(document.activeElement)
    expect(scroll.mock.contexts).toEqual([row, row])
    expect(scroll).toHaveBeenNthCalledWith(1, { block: 'center' })
    expect(scroll).toHaveBeenNthCalledWith(2, { block: 'nearest' })
    expect(container.querySelector('input:checked')).toBeNull()
    expect(api.queryLinks).toHaveBeenCalledOnce()
  } finally {
    if (old) Object.defineProperty(HTMLLIElement.prototype, 'scrollIntoView', old)
    else Reflect.deleteProperty(HTMLLIElement.prototype, 'scrollIntoView')
  }
})
