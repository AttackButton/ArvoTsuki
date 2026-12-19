import { displayName } from '../src/shared/branding'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { afterEach, expect, it, vi } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { refreshDocumentViews, type DocumentViewOptions } from '../src/editor/document-file'
import { runProjectAction } from '../src/editor/project-card'
import { editorExtensions, sanitizeClipboardHTML } from '../src/editor/schema'
import type { DesktopAPI } from '../src/shared/api'
import type { ProjectInfo } from '../src/shared/project-file'
import { loadSession } from '../src/ui/PageSession'

const id = '11111111-1111-1111-1111-111111111111'
const linked = 'arvotsuki://project/' + id + '.aseprite'
const local = '../assets/' + id + '.ldtk'
const linkedPsd = 'arvotsuki://project/' + id + '.psd'
const localPsd = '../assets/' + id + '.psd'
const sprite = 'data:image/png;base64,iVBORw0KGgo='
const figure = (src: string) => '<figure data-notarium="document"><a href="' + src + '">Mapa.' + src.split('.').at(-1) + '</a></figure>'
let editor: Editor

function mount(src: string, projectInfo: NonNullable<DocumentViewOptions['projectInfo']>) {
  const preferences = { previewAseprite: true }
  const openMediaInDefaultApp = vi.fn().mockResolvedValue(undefined)
  const showInFolder = vi.fn().mockResolvedValue(undefined)
  const options = {
    read: vi.fn(), openLink: vi.fn(), saveFile: vi.fn(), preferences: () => preferences,
    projectInfo, openMediaInDefaultApp, showInFolder,
  }
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions(undefined, undefined, undefined, undefined, undefined, options),
    content: parseMarkdown(figure(src)),
  })
  const card = editor.view.dom.querySelector<HTMLElement>('figure.project-card')!
  expect(card).toBeTruthy()
  const [open, folder] = card.querySelectorAll('button')
  return { card, open, folder, preferences, openMediaInDefaultApp, showInFolder }
}

afterEach(() => {
  editor?.destroy()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it.each([linked, local, '../assets/' + id + '.ase', linkedPsd, localPsd, linkedPsd.replace('.psd', '.pdf')])('mantém o projeto %s em Markdown e ao copiar o cartão', src => {
  const source = figure(src)
  editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(source) })
  expect(editor.state.doc.firstChild?.type.name).toBe('documentFile')
  editor.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
  expect(serializeMarkdown(editor.state.doc)).toBe(source + '\n')
  expect(parseMarkdown(serializeMarkdown(editor.state.doc))).toEqual(editor.getJSON())
})

it('o anexo genérico exibe tipo, tamanho e ícone do sistema mesmo sem prévia Aseprite e ⋯ aciona o menu da nota', async () => {
  const read = vi.fn().mockResolvedValue({ size: 2048, icon: sprite })
  const { card, preferences } = mount(linkedPsd, read)
  preferences.previewAseprite = false
  refreshDocumentViews(editor.view)
  await vi.waitFor(() => expect(card.textContent).toContain('PSD · 2 KB · Vínculo externo'))
  expect(card.querySelector('img')?.src).toBe(sprite)
  const contextmenu = vi.fn()
  editor.view.dom.addEventListener('contextmenu', contextmenu)
  card.querySelector<HTMLButtonElement>('.project-options')!.click()
  expect(contextmenu).toHaveBeenCalledOnce()
  expect(contextmenu.mock.calls[0][0].target.closest('.project-card')).toBe(card)
  read.mockRejectedValueOnce(Error('Ausente'))
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(card.hasAttribute('data-unavailable')).toBe(true))
  expect(card.textContent).toContain('Arquivo indisponível')
  expect(card.querySelector('img')).toBeNull()
  read.mockResolvedValue({ size: 0, icon: 'https://example.org/icon.png' })
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(card.textContent).toContain('PSD · 0 B'))
  expect(card.textContent).not.toContain('indisponível')
  expect(card.hasAttribute('data-unavailable')).toBe(false)
  expect(card.querySelector('img')).toBeNull()
})

async function openSession(markdown = figure(linkedPsd)) {
  const copyAttachmentPath = vi.fn<DesktopAPI['copyAttachmentPath']>().mockResolvedValue(undefined)
  const changeAttachmentFile = vi.fn<DesktopAPI['changeAttachmentFile']>()
  const session = await loadSession({
    readPage: vi.fn().mockResolvedValue({ markdown, revision: 'r0' }),
    savePage: vi.fn().mockResolvedValue('r1'), saveYoutubePositions: vi.fn(), openLink: vi.fn(),
    importImage: vi.fn(), importClipboardImages: vi.fn(), readDocument: vi.fn(),
    changeAttachmentFile, copyAttachmentPath,
  }, 'arquivos', {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  editor = session.editor
  return { session, copyAttachmentPath, changeAttachmentFile }
}

it('permite copiar o caminho em leitura e não deixa alterar o vínculo', async () => {
  const { session, copyAttachmentPath, changeAttachmentFile } = await openSession()
  session.setReadOnly(true)
  const item = { pos: 0, node: editor.state.doc.firstChild! }
  runProjectAction(editor.view, item, 'copy')
  runProjectAction(editor.view, item, 'embed')
  runProjectAction(editor.view, item, 'relink')
  runProjectAction(editor.view, item, 'associate')
  expect(changeAttachmentFile).not.toHaveBeenCalled()
  expect(copyAttachmentPath).toHaveBeenCalledWith(linkedPsd)
  await vi.waitFor(() => expect(editor.view.dom.textContent).toContain('Caminho copiado'))
})

it('ao incorporar só a segunda ocorrência, mantém o texto e o cursor, e desfaz apenas a troca', async () => {
  const { session, changeAttachmentFile } = await openSession('A\n\n' + figure(linkedPsd) + '\n\n' + figure(linkedPsd))
  const doc = editor.state.doc
  const pos = doc.firstChild!.nodeSize + 1
  let finish!: (file: { src: string; name: string }) => void
  changeAttachmentFile.mockReturnValue(new Promise(resolve => { finish = resolve }))
  runProjectAction(editor.view, { pos, node: doc.child(2) }, 'embed')
  expect(changeAttachmentFile).toHaveBeenCalledWith(linkedPsd, 'embed')
  editor.commands.insertContentAt(2, 'B')
  const before = editor.state
  const flush = session.flushMedia()
  finish({ src: localPsd, name: 'Mapa.psd' })
  await flush
  expect(editor.state.doc.child(1).attrs.src).toBe(linkedPsd)
  expect(editor.state.doc.child(2).attrs.src).toBe(localPsd)
  expect(editor.state.doc.textContent).toBe('AB')
  expect(editor.state.selection.eq(before.selection)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
})

it('descarta o resultado da troca se o cartão foi removido durante o seletor de arquivos', async () => {
  const { session, changeAttachmentFile } = await openSession(figure(linkedPsd) + '\n\n' + figure(linkedPsd))
  changeAttachmentFile.mockResolvedValue({ src: linked, name: 'Novo.aseprite' })
  runProjectAction(editor.view, { pos: 0, node: editor.state.doc.firstChild! }, 'relink')
  editor.view.dispatch(editor.state.tr.delete(0, 1))
  await session.flushMedia()
  expect(serializeMarkdown(editor.state.doc)).toBe(figure(linkedPsd) + '\n')
})

it('cancelar ou falhar ao alterar o arquivo preserva o vínculo e permite tentar novamente', async () => {
  const { session, changeAttachmentFile } = await openSession()
  const original = editor.state.doc
  const item = { pos: 0, node: original.firstChild! }
  changeAttachmentFile.mockResolvedValueOnce(null).mockRejectedValueOnce(Error('Sem espaço'))
    .mockResolvedValueOnce({ src: localPsd, name: 'Mapa.psd' })
  runProjectAction(editor.view, item, 'relink')
  await session.flushMedia()
  expect(editor.state.doc).toBe(original)
  runProjectAction(editor.view, item, 'embed')
  await session.flushMedia()
  expect(editor.view.dom.textContent).toContain('Sem espaço')
  expect(editor.state.doc).toBe(original)
  runProjectAction(editor.view, item, 'embed')
  await session.flushMedia()
  expect(editor.state.doc.firstChild?.attrs.src).toBe(localPsd)
})

it.each([['png', 'image'], ['mp4', 'mediaFile'], ['pdf', 'documentFile'], ['psd', 'documentFile']])(
  'incorporar .%s recupera o leitor correto e mantém o item selecionado', async (extension, type) => {
    const src = linkedPsd.replace('.psd', '.' + extension)
    const { session, changeAttachmentFile } = await openSession(figure(src))
    const file = { src: localPsd.replace('.psd', '.' + extension), name: 'Mapa.' + extension }
    changeAttachmentFile.mockResolvedValue(file)
    editor.commands.setNodeSelection(0)
    runProjectAction(editor.view, { pos: 0, node: editor.state.doc.firstChild! }, 'associate')
    await session.flushMedia()
    expect(changeAttachmentFile).toHaveBeenCalledWith(src, 'associate')
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    const selected = (editor.state.selection as NodeSelection).node
    expect(selected.type.name).toBe(type)
    expect(selected.attrs.src).toBe(file.src)
    expect(parseMarkdown(serializeMarkdown(editor.state.doc))).toEqual(editor.getJSON())
  })

it('preserva como origem os cartões de projeto com caminho arbitrário ou atributos de outros tipos', () => {
  for (const invalid of [figure('file:///home/mapa.ase'), figure('../assets/../mapa.ase'), figure('https://example.org/mapa.ldtk'),
    figure(linked).replace('href=', 'onclick="void 0" href='), figure(local).replace('<figure ', '<figure data-document-id="' + id + '" '),
    figure(linked).replace('<figure ', '<figure data-source-url="https://example.org/" ')]) {
    const doc = parseMarkdown(invalid)
    expect(doc.content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source: invalid } })
    expect(serializeMarkdown(doc)).toBe(invalid + '\n')
  }
})

it('mostra a prévia e as dimensões do sprite, atualiza ao voltar do editor e respeita a preferência', async () => {
  const projectInfo = vi.fn().mockResolvedValueOnce({ width: 32, height: 64, src: sprite })
    .mockResolvedValue({ width: 48, height: 64, src: sprite })
  const { card, open, folder, preferences, openMediaInDefaultApp, showInFolder } = mount(linked, projectInfo)
  await vi.waitFor(() => expect(card.querySelector('img')?.src).toBe(sprite))
  expect(card.textContent).toContain('Aseprite · 32 × 64 px · Vínculo externo')
  open.click()
  folder.click()
  expect(openMediaInDefaultApp).toHaveBeenCalledWith(linked)
  expect(showInFolder).toHaveBeenCalledWith(linked)
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(card.textContent).toContain('48 × 64 px'))
  preferences.previewAseprite = false
  refreshDocumentViews(editor.view)
  window.dispatchEvent(new Event('focus'))
  expect(card.querySelector('img')).toBeNull()
  expect(projectInfo).toHaveBeenCalledTimes(2)
  preferences.previewAseprite = true
  refreshDocumentViews(editor.view)
  await vi.waitFor(() => expect(card.querySelector('img')?.src).toBe(sprite))
  expect(serializeMarkdown(editor.state.doc)).toBe(figure(linked) + '\n')
})

it('avisa quando a prévia do Aseprite é parcial e remove o aviso na próxima leitura completa ou sem imagem', async () => {
  const read = vi.fn<DesktopAPI['projectInfo']>()
    .mockResolvedValueOnce({ src: sprite, width: 32, height: 64, partial: true })
    .mockResolvedValueOnce({ src: sprite, width: 32, height: 64 })
    .mockResolvedValueOnce({ width: 32, height: 64, partial: true })
  const { card } = mount(linked, read)
  await vi.waitFor(() => expect(card.querySelector('[role=status]')?.textContent).toBe('Prévia parcial'))
  expect(card.querySelector('img')?.src).toBe(sprite)
  expect(card.textContent).toContain('32 × 64 px')
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(card.textContent).not.toContain('Prévia parcial'))
  expect(card.querySelector('img')?.src).toBe(sprite)
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(card.textContent).toContain('Prévia indisponível'))
  expect(card.querySelector('img')).toBeNull()
  expect(serializeMarkdown(editor.state.doc)).toBe(figure(linked) + '\n')
})

it('o LDtk exibe a contagem de níveis e a cópia local sem carregar uma imagem', async () => {
  const { card } = mount(local, async () => ({ levels: 4 }))
  await vi.waitFor(() => expect(card.textContent).toContain('LDtk · 4 níveis · Cópia no ' + displayName))
  expect(card.querySelector('img')).toBeNull()
  expect(card.querySelector('svg')).not.toBeNull()
})

it('carrega só os sprites visíveis e libera a miniatura ao sair da tela', async () => {
  let visible!: (value: boolean) => void
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe(target: Element) {
      if (target.matches('.project-card')) visible = value => this.callback([{ isIntersecting: value }])
    }
    disconnect() {}
  })
  const read = vi.fn().mockResolvedValue({ src: sprite })
  const { card } = mount(linked, read)
  expect(read).not.toHaveBeenCalled()
  visible(true)
  await vi.waitFor(() => expect(card.querySelector('img')).not.toBeNull())
  visible(false)
  expect(card.querySelector('img')).toBeNull()
  window.dispatchEvent(new Event('focus'))
  expect(read).toHaveBeenCalledTimes(1)
  visible(true)
  await vi.waitFor(() => expect(card.querySelector('img')).not.toBeNull())
  expect(read).toHaveBeenCalledTimes(2)
})

it('ignora uma prévia antiga ao desativar o recurso e mantém os comandos em caso de falha', async () => {
  let finish!: (info: ProjectInfo) => void
  const read = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockRejectedValueOnce(new Error('Ausente')).mockResolvedValue({ width: 32, height: 32 })
  const { card, open, preferences, openMediaInDefaultApp } = mount(linked, read)
  preferences.previewAseprite = false
  refreshDocumentViews(editor.view)
  finish({ src: sprite })
  await Promise.resolve()
  expect(card.querySelector('img')).toBeNull()
  preferences.previewAseprite = true
  refreshDocumentViews(editor.view)
  await vi.waitFor(() => expect(card.textContent).toContain('Arquivo indisponível'))
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(card.textContent).toContain('Prévia indisponível'))
  open.click()
  expect(openMediaInDefaultApp).toHaveBeenCalledWith(linked)
})
