import { Editor } from '@tiptap/core'
import { act, createRef, type PropsWithChildren } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { MaterialReader } from '../src/plugins/properties/MaterialReader'
import { PropertyHeader, type HeaderHandle } from '../src/plugins/properties/PropertyHeader'
import type { DesktopAPI, TreeItem } from '../src/shared/api'
import { buildHeaderIndex, headerKey, type PropertyField } from '../src/shared/header-index'
import type { HeaderState } from '../src/shared/headers'
import { PageName } from '../src/ui/PageName'
import { PageTags } from '../src/ui/PageTags'

vi.mock('../src/ui/Controls', async original => ({
  ...await original<typeof import('../src/ui/Controls')>(),
  Dialog: ({ children }: PropsWithChildren) => <section role="dialog">{children}</section>,
}))

const items: TreeItem[] = ['Física', 'Anotações'].map((name, index) =>
  ({ kind: 'page', parentId: null, id: String(index), name, position: index }))
const video: PropertyField = {
  kind: 'url', name: 'Vídeo', value: 'https://youtu.be/M7lc1UVf-VE', mark: 30, referenceId: '1',
}
const state: HeaderState = {
  revision: 3, createdAt: {}, templates: [],
  pages: { '0': { fields: [
    { kind: 'name' }, { kind: 'text', name: 'Professor', value: 'José' },
    { kind: 'checkbox', name: 'Concluído', value: 'true' }, video, { kind: 'url', name: 'Link', value: '' },
  ] } },
}
const api = { copyDraft: vi.fn(async () => {}) } as unknown as DesktopAPI
let editor: Editor, root: Root, host: HTMLElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  editor = new Editor({ extensions: editorExtensions(), editable: false })
})
afterEach(async () => {
  await act(() => root.unmount())
  editor.destroy()
  host.remove()
  vi.unstubAllGlobals()
})

function click(label: string) {
  const button = Array.from(document.querySelectorAll('button')).find(el => (el.ariaLabel ?? el.textContent.trim()) === label)
  expect(button, label).toBeDefined()
  return act(() => button!.click())
}

test('o cabeçalho mantém o título, a busca, a cópia e a abertura do material sem controles de edição', async () => {
  const handle = createRef<HeaderHandle>()
  const search = vi.fn(), update = vi.fn(async () => {}), open = vi.fn()
  const render = (readOnly: boolean) => act(() => root.render(
    <PropertyHeader handle={handle} state={state} values={buildHeaderIndex(items, [], state).get('0')!}
      pageId="0" visible actions selectors readOnly={readOnly} editor={editor} api={api} items={items}
      search={search} update={update} open={open} notify={vi.fn()} toggleSelectors={vi.fn()}
      builtin={(_, grip) => <PageName ref={null} name="Física" grip={grip} readOnly={readOnly} rename={vi.fn()} focusBody={vi.fn()} />} />))
  await render(true)
  await act(() => handle.current!.open('add'))
  expect(host.querySelector('h1')?.textContent).toBe('Física')
  expect(host.textContent).toContain('José')
  expect(host.textContent).toContain('Sem valor')
  expect(document.querySelector('h1 button, [role=dialog], [draggable], [aria-label^=Editar], select, .property-actions')).toBeNull()
  const check = host.querySelector<HTMLInputElement>('input[type=checkbox]')!
  expect(check.disabled && check.checked).toBe(true)
  await act(() => check.click())
  await click('Opções da propriedade Professor')
  expect(document.querySelector('.property-menu')?.textContent).not.toMatch(/Editar|glifo|seletores/)
  await click('Copiar valor')
  expect(api.copyDraft).toHaveBeenCalledWith('José')
  await click('Opções da propriedade Professor')
  await click('Ver notas com este valor')
  expect(search).toHaveBeenCalledWith(expect.objectContaining({ value: 'José' }))
  await click('Opções da propriedade Vídeo')
  expect(document.querySelector('.property-menu')?.textContent).not.toContain('Miniatura')
  await click('Abrir no leitor lateral')
  expect(open).toHaveBeenCalledWith(video, true)
  expect(update).not.toHaveBeenCalled()
  await render(false)
  expect(host.querySelector('h1 button')).not.toBeNull()
  expect(check.disabled).toBe(false)
  await act(() => check.click())
  expect(update).toHaveBeenCalledOnce()
})

test('as tags continuam navegáveis sem oferecer inclusão, remoção ou edição', async () => {
  const tag = { id: crypto.randomUUID(), name: 'Som', pageIds: ['0'], parentId: null, color: '#456789' }
  editor.view.dispatch(editor.state.tr.insert(1, editor.schema.nodes.inlineTag.create({ id: tag.id, path: tag.name })))
  const props = { editor, tags: [tag], pageId: '0', readOnly: true, counts: true, tagStyle: 'outlined' as const, assign: vi.fn(), show: vi.fn() }
  await act(() => root.render(<><PageTags {...props} /><PageTags {...props} launcher /></>))
  expect(host.querySelector('.page-tag')?.getAttribute('data-tag-style')).toBe('outlined')
  expect(host.querySelector('.page-tags-add, [aria-label="Adicionar tag"]')).toBeNull()
  await click('Som')
  expect(props.show).toHaveBeenCalledWith({ type: 'tagNotes', id: tag.id })
  await act(() => {
    editor.view.dom.querySelector('.inline-tag')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  })
  expect(Array.from(document.querySelectorAll('.tag-menu button'), el => el.textContent))
    .toEqual(['Ver notas com esta tag', 'Localizar no texto (1)'])
})

test('associar o arquivo de uma propriedade preserva a legenda, os demais campos e a proteção de leitura', async () => {
  const uuid = '11111111-1111-1111-1111-111111111111'
  const field: PropertyField = {
    kind: 'file', name: 'Arte', title: 'Capa nova', value: 'arvotsuki://project/' + uuid + '.psd', display: 'link',
  }
  const next = { src: '../assets/' + uuid + '.psd', name: 'Projeto.psd' }
  const fields = [...state.pages['0'].fields, field]
  const header = { ...state, pages: { '0': { fields } } }
  const update = vi.fn(async () => {})
  const copyAttachmentPath = vi.fn().mockResolvedValue(undefined)
  const changeAttachmentFile = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(next)
  const render = (readOnly: boolean) => act(() => {
    editor.setEditable(!readOnly, false)
    root.render(<PropertyHeader handle={null} state={header} values={buildHeaderIndex(items, [], header).get('0')!}
      pageId="0" visible actions selectors readOnly={readOnly} editor={editor} items={items}
      api={{ ...api, copyAttachmentPath, changeAttachmentFile }}
      search={vi.fn()} update={update} open={vi.fn()} notify={vi.fn()} toggleSelectors={vi.fn()} builtin={() => null} />)
  })
  await render(true)
  await click('Opções da propriedade Arte')
  expect(document.querySelector('.property-menu')?.textContent).not.toMatch(/Associar|Alterar vínculo|Copiar só este/)
  await click('Copiar caminho')
  expect(copyAttachmentPath).toHaveBeenCalledWith(field.value)
  await render(false)
  await click('Opções da propriedade Arte')
  await click('Alterar vínculo…')
  expect(changeAttachmentFile).toHaveBeenCalledWith(field.value, 'relink')
  expect(update).not.toHaveBeenCalled()
  await click('Opções da propriedade Arte')
  await click('Associar .psd e copiar para a biblioteca')
  expect(changeAttachmentFile).toHaveBeenCalledWith(field.value, 'associate')
  expect(update).toHaveBeenCalledExactlyOnceWith({ type: 'page', pageId: '0',
    layout: { fields: [...state.pages['0'].fields, { ...field, value: next.src }] } })
})

test('o leitor respeita a proteção da origem e do destino sem interromper a reprodução ao mudar de modo', async () => {
  const update = vi.fn(), open = vi.fn()
  const render = (page: string, ids: string[]) => act(() => root.render(
    <MaterialReader target={{ page, source: '0', key: headerKey(video) }} state={state} items={items} api={api}
      readOnlyPageIds={ids} update={update} open={open} edit={vi.fn()} close={vi.fn()} notify={vi.fn()} reload={vi.fn()} />))
  await render('0', [])
  const player = host.querySelector('iframe')
  expect(player?.src).toContain('start=30')
  expect(host.textContent).toContain('Marcar instante')
  await render('0', ['0'])
  expect(host.querySelector('iframe')).toBe(player)
  expect(host.querySelector('[aria-label="Editar propriedade no leitor"]')).toBeNull()
  expect(host.textContent).not.toMatch(/Trocar referência|Desvincular|Marcar instante|Remover marca/)
  await click('Abrir Anotações')
  expect(open).toHaveBeenCalledWith('1', expect.objectContaining({ source: '0', page: '1' }))
  for (const id of ['0', '1']) {
    await render('1', [id])
    expect(host.textContent).not.toMatch(/Marcar instante|Remover marca/)
    expect(host.textContent).toContain('Voltar a Física')
    expect(host.querySelector('input[aria-label=Instante]')).not.toBeNull()
  }
  await render('0', ['1'])
  await click('Trocar referência…')
  expect(host.querySelector<HTMLOptionElement>('option[value="1"]')?.disabled).toBe(true)
  expect(update).not.toHaveBeenCalled()
})
