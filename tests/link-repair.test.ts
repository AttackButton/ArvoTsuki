import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Library } from '../electron/storage'
import { parseDocument } from '../src/editor/codec'
import { documentLinks } from '../src/editor/link-occurrences'
import { headingLink, noteLink } from '../src/shared/note-link'
import { LINK_PAGE_SIZE } from '../src/shared/link-occurrences'
import { applyLabelUpdates, applyLinkRepair, prepareLinkRepair, updateLinkLabel, validateRepairSource } from '../src/ui/link-repair'
import { loadSession, type PageSession } from '../src/ui/PageSession'
import { refreshLinkIndex } from '../src/ui/use-link-index'

let root: string, api: Library
const sessions = new Map<string, PageSession>()
const context = () => ({ api, sessions })
const missing = randomUUID(), href = noteLink(missing)
const ref = (label: string, url = href) => '[' + label + '](' + url + ')'
const doc = async (id: string) => parseDocument((await api.readPage(id)).markdown)

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-link-repair-'))
  api = await Library.open(root)
})
afterEach(async () => {
  for (const { editor } of sessions.values()) editor.destroy()
  sessions.clear()
  await api?.close()
  await rm(root, { recursive: true, force: true })
})

async function open(id: string) {
  const tab = await loadSession({
    readPage: api.readPage.bind(api), savePage: api.savePage.bind(api), saveYoutubePositions: vi.fn(),
    openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(),
  }, id, { mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }) }, vi.fn(), vi.fn())
  sessions.set(id, tab)
  return tab
}

it('repara só a ocorrência escolhida, mantém marcas e título do link e preserva o desfazer na aba aberta', async () => {
  const source = await api.create('page', null, 'Origem', ref('Uma aula') + ' e [Uma **aula**](' + href + ' "Contexto")')
  const other = await api.create('page', null, 'Outra', ref('Alias'))
  const target = await api.create('page', null, 'Destino')
  const { editor, writer } = await open(source.id)
  const before = editor.state.doc
  const clicked = documentLinks(before)[1]
  const plan = await prepareLinkRepair(context(), await api.list(), {
    pageId: source.id, href, pos: clicked.to - 1, label: clicked.label,
  })
  expect(plan.count).toBe(3)
  const replacement = noteLink(target.id)
  expect(await applyLinkRepair(context(), plan, replacement, false)).toEqual({ changed: 1, errors: [] })
  const saved = await doc(source.id)
  expect(saved.toJSON()).toEqual(editor.state.doc.toJSON())
  expect(documentLinks(saved).map(link => link.href)).toEqual([href, replacement])
  expect(editor.view.dom.querySelector('strong')?.textContent).toBe('aula')
  expect(editor.view.dom.querySelector('a[title="Contexto"]')?.getAttribute('href')).toBe(replacement)
  expect(documentLinks(await doc(other.id))[0].href).toBe(href)
  editor.commands.undo()
  await writer.flush()
  expect((await doc(source.id)).toJSON()).toEqual(before.toJSON())
})

it('atualiza além da primeira página sem mudar imagens, aliases, trechos de código ou destinos com âncora', async () => {
  const anchor = headingLink(missing, randomUUID())
  const source = await api.create('page', null, 'Origem', ref('Aula') + ' ' + ref('Título', anchor) + ' `' + ref('Código') + '`')
  const image = 'https://example.org/exemplo.png'
  const other = await api.create('page', null, 'Outra',
    ref('![Foto](' + image + ')') + (' ' + ref('Exemplo', href.toUpperCase())).repeat(LINK_PAGE_SIZE))
  const replacement = noteLink((await api.create('page', null, 'Destino')).id)
  const plan = await prepareLinkRepair(context(), await api.list(), { pageId: source.id, href, pos: 1, label: 'Aula' })
  expect(plan.count).toBe(LINK_PAGE_SIZE + 2)
  expect(await applyLinkRepair(context(), plan, replacement, true)).toEqual({ changed: plan.count, errors: [] })
  expect(documentLinks(await doc(source.id)).map(link => link.href)).toEqual([replacement, anchor])
  expect((await doc(source.id)).textContent).toContain(ref('Código'))
  const saved = await doc(other.id)
  expect(saved.firstChild?.firstChild?.attrs.src).toBe(image)
  expect(documentLinks(saved).every(link => link.href === replacement)).toBe(true)
  expect(documentLinks(saved).map(link => link.label)).toEqual(['Foto', ...Array(LINK_PAGE_SIZE).fill('Exemplo')])
})

it('recusa a origem alterada antes da criação e ignora revisões externas durante o reparo em lote', async () => {
  const a = await api.create('page', null, 'Origem', ref('Aula'))
  const b = await api.create('page', null, 'Segunda página', ref('Alias'))
  const replacement = noteLink((await api.create('page', null, 'Destino')).id)
  const preview = async () => prepareLinkRepair(context(), await api.list(), { pageId: a.id, href, pos: 1, label: 'Aula' })
  const first = await preview()
  await api.savePage(a.id, ref('Aula') + ' mudou', (await api.readPage(a.id)).revision)
  await expect(validateRepairSource(context(), first)).rejects.toThrow('mudou')
  expect((await applyLinkRepair(context(), first, replacement, true)).changed).toBe(0)
  expect(documentLinks(await doc(b.id))[0].href).toBe(href)
  const second = await preview()
  await api.savePage(b.id, ref('Alias') + ' ' + ref('Nova'), (await api.readPage(b.id)).revision)
  const result = await applyLinkRepair(context(), second, replacement, true)
  expect(result.changed).toBe(1)
  expect(result.errors).toEqual([expect.stringContaining('Segunda página')])
  expect(documentLinks(await doc(b.id)).map(link => link.href)).toEqual([href, href])
})

it('repara a mesma âncora em uma aba com edições recentes sem alterar o vínculo direto para a nota', async () => {
  const anchor = headingLink(missing, randomUUID())
  const source = await api.create('page', null, 'Fonte', ref('Resumo', anchor))
  const other = await api.create('page', null, 'Outra', ref('Nota') + ' e ' + ref('Detalhes', anchor) + '.')
  const target = noteLink((await api.create('page', null, 'Exercícios')).id)
  const { editor, writer } = await open(other.id)
  editor.commands.insertContentAt(1, 'Leia ')
  await writer.flush()
  editor.commands.insertContentAt(1, 'Hoje, ')
  const draft = editor.state.doc
  const plan = await prepareLinkRepair(context(), await api.list(), { pageId: source.id, href: anchor, pos: 1, label: 'Resumo' })
  expect(plan.count).toBe(2)
  await writer.flush()
  expect(await applyLinkRepair(context(), plan, target, true)).toEqual({ changed: 2, errors: [] })
  expect(documentLinks(editor.state.doc).map(link => link.href)).toEqual([href, target])
  expect((await doc(other.id)).textContent).toBe('Hoje, Leia Nota e Detalhes.')
  editor.commands.undo()
  await writer.flush()
  expect(editor.state.doc.eq(draft)).toBe(true)
})

it('atualiza somente nomes selecionados, preservando alias, imagens, estilo, emojis e títulos recolhidos', async () => {
  const name = 'Aula 😊 revisada'
  const target = noteLink((await api.create('page', null, name)).id)
  const text = ['**Aula** 😁', 'Alias', '![Aula](https://example.org/a.png)', 'Aula 2'].map(label => ref(label, target)).join(' ')
  const source = await api.create('page', null, 'Fonte', text + '\n\n# Título\n\nCorpo')
  const pos = (await doc(source.id)).firstChild!.nodeSize
  await api.saveHeadingFolds(source.id, (await api.readPage(source.id)).revision, [pos])
  await refreshLinkIndex(api)
  const { rows } = await api.queryLinks({ href: target, offset: 0 })
  const result = await applyLabelUpdates(context(), await api.list(), rows.filter(row => row.label !== 'Alias'))
  expect(result).toEqual({ changed: 2, errors: [] })
  const saved = await doc(source.id)
  expect(documentLinks(saved).map(link => link.label)).toEqual([name, 'Alias', 'Aula', name])
  expect(saved.firstChild!.firstChild!.text).toBe('Aula')
  expect(saved.firstChild!.firstChild!.marks.some(mark => mark.type.name === 'bold')).toBe(true)
  expect((await api.readPage(source.id)).headingFolds).toEqual([saved.firstChild!.nodeSize])
  expect((await applyLabelUpdates(context(), await api.list(), rows)).errors[0]).toContain('mudou')
})

it('atualiza o nome pelo menu em um passo de histórico e rejeita uma seleção antiga', async () => {
  const target = noteLink((await api.create('page', null, 'Aula 2')).id)
  const source = await api.create('page', null, 'Origem', ref('Aula', target) + ' e ' + ref('Aula', target))
  const { editor, writer } = await open(source.id)
  const entry = { pageId: source.id, href: target, pos: 1, label: 'Aula' }
  expect(updateLinkLabel(editor, entry, 'Aula 2')).toBe(true)
  expect(updateLinkLabel(editor, entry, 'Outro nome')).toBe(false)
  expect(documentLinks(editor.state.doc).map(link => link.label)).toEqual(['Aula 2', 'Aula'])
  editor.commands.undo()
  await writer.flush()
  expect(documentLinks(await doc(source.id)).map(link => link.label)).toEqual(['Aula', 'Aula'])
})
