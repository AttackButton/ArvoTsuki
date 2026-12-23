import { expect, test, vi } from 'vitest'
import type { DesktopAPI } from '../src/shared/api'
import { loadSession } from '../src/ui/PageSession'
import { serializeMarkdown } from '../src/editor/codec'
import { noteLinkAtSelection, noteLinkFromTarget } from '../src/editor/note-links'
import { readHeadingFoldEnds, readHeadingFolds, restoreHeadingFolds } from '../src/editor/heading-fold'

async function protectedNote(markdown: string) {
  const protectPage = vi.fn<DesktopAPI['protectPage']>().mockResolvedValue()
  const checkpointPage = vi.fn<DesktopAPI['checkpointPage']>().mockResolvedValue()
  const savePage = vi.fn<DesktopAPI['savePage']>().mockResolvedValue('r1')
  const session = await loadSession({
    readPage: vi.fn().mockResolvedValue({ markdown, revision: 'r0' }),
    protectPage, checkpointPage, savePage, saveYoutubePositions: vi.fn(), openLink: vi.fn(),
    importImage: vi.fn(), importClipboardImages: vi.fn(),
  }, 'nota-protegida', {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  return { session, editor: session.editor, writer: session.writer, protectPage, checkpointPage, savePage }
}

test('a sessão adianta a cópia da digitação pendente e protege até os caracteres inseridos depois dela', async () => {
  const { editor, writer, checkpointPage, protectPage, savePage } = await protectedNote('Início')
  vi.useFakeTimers()
  try {
    editor.commands.insertContentAt(7, ' A')
    await vi.advanceTimersByTimeAsync(0)
    editor.commands.insertContentAt(9, 'B')
    await vi.advanceTimersByTimeAsync(120)
    expect(checkpointPage.mock.calls).toEqual([['nota-protegida', 'Início AB\n', 'r1']])
    editor.commands.insertContentAt(10, 'C')
    editor.chain().selectAll().deleteSelection().run()
    expect(protectPage.mock.calls).toEqual([['nota-protegida', 'Início ABC\n', 'r1']])
    await writer.flush()
    expect(savePage).toHaveBeenLastCalledWith('nota-protegida', '<p></p>\n', 'r1')
  } finally {
    editor.destroy()
    vi.useRealTimers()
  }
})

test('recortar tudo preserva exatamente a nota anterior, inclusive o texto ainda não salvo e os anexos', async () => {
  const image = '../assets/00000000-0000-0000-0000-000000000001.png'
  const movie = '../assets/00000000-0000-0000-0000-000000000002.mp4'
  const source = 'Texto\n\n![Figura](' + image + ')\n\n' +
    '<figure data-notarium="media"><a href="' + movie + '">Aula.mp4</a></figure>'
  const { editor, writer, protectPage, savePage } = await protectedNote(source)
  try {
    editor.commands.insertContentAt(6, ' novo')
    const before = editor.state.doc
    editor.commands.selectAll()
    expect(protectPage).not.toHaveBeenCalled()
    editor.view.dispatch(editor.state.tr.deleteSelection().setMeta('uiEvent', 'cut'))
    expect(editor.isEmpty).toBe(true)
    expect(savePage).not.toHaveBeenCalled()
    expect(protectPage.mock.calls).toEqual([['nota-protegida', serializeMarkdown(before), 'r0']])
    expect(protectPage.mock.calls[0][1]).toContain('Texto novo')
    expect(protectPage.mock.calls[0][1]).toContain(image)
    expect(protectPage.mock.calls[0][1]).toContain(movie)
    await writer.flush()
    expect(savePage.mock.calls).toEqual([['nota-protegida', '<p></p>\n', 'r0']])
  } finally { editor.destroy() }
})

test('uma tabela sem texto também é protegida ao apagar e o desfazer restaura a seleção original', async () => {
  const { editor, writer, protectPage, savePage } = await protectedNote('<table><tr><td></td></tr></table>')
  try {
    const before = editor.state.doc
    editor.commands.selectAll()
    const selection = editor.state.selection
    editor.commands.deleteSelection()
    expect(protectPage.mock.calls).toEqual([['nota-protegida', serializeMarkdown(before), 'r0']])
    editor.commands.undo()
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
    await writer.flush()
    expect(savePage.mock.calls).toEqual([['nota-protegida', serializeMarkdown(before), 'r0']])
    expect(protectPage).toHaveBeenCalledTimes(1)
  } finally { editor.destroy() }
})

test.each(['digitar', 'colar'])('%s sobre uma nota inteira preserva a versão anterior até a confirmação da gravação', async mode => {
  const { editor, writer, session, protectPage, savePage } = await protectedNote('Original')
  try {
    const before = editor.state.doc
    editor.commands.selectAll()
    if (mode === 'colar') editor.view.pasteText('Substituição', new Event('paste') as ClipboardEvent)
    else editor.view.dispatch(editor.state.tr.insertText('X'))
    expect(session.beforeChange).toBe(before)
    expect(protectPage.mock.calls).toEqual([['nota-protegida', 'Original\n', 'r0', 'changed']])
    expect(savePage).not.toHaveBeenCalled()
    await writer.flush()
    expect(session.beforeChange).toBeUndefined()
    expect(savePage.mock.calls).toEqual([['nota-protegida', mode === 'colar' ? 'Substituição\n' : 'X\n', 'r0']])
    editor.commands.undo()
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(protectPage).toHaveBeenCalledTimes(1)
  } finally { editor.destroy() }
})

test('a remoção de quase toda a nota protege também a edição que ainda estava na fila de gravação', async () => {
  const { editor, writer, protectPage, savePage } = await protectedNote('A'.repeat(100) + '\n\nFim')
  try {
    editor.commands.insertContentAt(1, 'Recente ')
    const before = editor.state.doc
    editor.view.dispatch(editor.state.tr.delete(0, before.firstChild!.nodeSize))
    expect(protectPage.mock.calls).toEqual([['nota-protegida', serializeMarkdown(before), 'r0', 'changed']])
    expect(protectPage.mock.calls[0][1]).toContain('Recente')
    await writer.flush()
    expect(savePage.mock.calls).toEqual([['nota-protegida', 'Fim\n', 'r0']])
  } finally { editor.destroy() }
})

test('remover um ramo com imagem preserva a hierarquia e a referência ao anexo', async () => {
  const image = '../assets/00000000-0000-0000-0000-000000000001.png'
  const { editor, writer, protectPage, savePage } = await protectedNote('- Ramo\n  - ![Figura](' + image + ')\n\n' + 'Outro trecho. '.repeat(30).trim())
  try {
    const before = editor.state.doc
    expect(before.firstChild!.type.name).toBe('bulletList')
    editor.view.dispatch(editor.state.tr.delete(0, before.firstChild!.nodeSize))
    expect(protectPage.mock.calls).toEqual([['nota-protegida', serializeMarkdown(before), 'r0', 'changed']])
    expect(protectPage.mock.calls[0][1]).toContain(image)
    await writer.flush()
    expect(savePage.mock.calls[0][1]).not.toContain(image)
  } finally { editor.destroy() }
})

test('remover uma tabela grande no meio do texto é protegido mesmo com as células vazias', async () => {
  const table = '<table>' + ('<tr>' + '<td></td>'.repeat(3) + '</tr>').repeat(2) + '</table>'
  const { editor, protectPage } = await protectedNote('Antes\n\n' + table + '\n\nDepois')
  try {
    const before = editor.state.doc
    const pos = before.firstChild!.nodeSize
    editor.view.dispatch(editor.state.tr.delete(pos, pos + before.child(1).nodeSize))
    expect(protectPage.mock.calls).toEqual([['nota-protegida', serializeMarkdown(before), 'r0', 'changed']])
  } finally { editor.destroy() }
})

test('trocar um trecho longo por texto de mesmo tamanho protege a nota sem depender do tamanho final', async () => {
  const { editor, protectPage } = await protectedNote('A'.repeat(2048))
  try {
    const before = editor.state.doc
    editor.view.dispatch(editor.state.tr.insertText('B'.repeat(256), 111, 367))
    expect(protectPage.mock.calls).toEqual([['nota-protegida', serializeMarkdown(before), 'r0', 'changed']])
  } finally { editor.destroy() }
})

test('a exclusão de quatro itens curtos de uma lista preserva o ramo retirado', async () => {
  const { editor, protectPage } = await protectedNote('- A\n- B\n- C\n- D\n\nTexto que continua no restante da nota.')
  try {
    const before = editor.state.doc
    editor.view.dispatch(editor.state.tr.delete(0, before.firstChild!.nodeSize))
    expect(protectPage.mock.calls).toEqual([['nota-protegida', serializeMarkdown(before), 'r0', 'changed']])
  } finally { editor.destroy() }
})

test('duas imagens removidas são contadas mesmo com o mesmo arquivo de origem', async () => {
  const image = '![Figura](../assets/00000000-0000-0000-0000-000000000001.png)'
  const { editor, protectPage } = await protectedNote(image + image + ' Texto mantido')
  try {
    const before = editor.state.doc
    editor.view.dispatch(editor.state.tr.delete(1, 3))
    expect(protectPage.mock.calls).toEqual([['nota-protegida', serializeMarkdown(before), 'r0', 'changed']])
  } finally { editor.destroy() }
})

test('digitar, formatar, reordenar ou mudar recuos não substitui a cópia de recuperação', async () => {
  const { editor, protectPage } = await protectedNote(['A'.repeat(300), 'Dois', 'Três', 'Quatro', 'Cinco'].join('\n\n'))
  try {
    editor.view.dispatch(editor.state.tr.insertText('X', 4, 5))
    const insert = editor.state.tr.insertText('X', 1)
    editor.view.dispatch(insert.insertText('Y', insert.doc.content.size - 1))
    editor.commands.selectAll()
    editor.commands.toggleBold()
    const { doc, tr } = editor.state
    editor.view.dispatch(tr.replaceWith(0, doc.content.size, doc.content.content.toReversed()))
    editor.commands.selectAll()
    editor.commands.toggleBulletList()
    expect(editor.state.doc.firstChild!.type.name).toBe('bulletList')
    expect(protectPage).not.toHaveBeenCalled()
  } finally { editor.destroy() }
})

test('salva a dobra remapeada somente com a revisão do texto já gravado', async () => {
  const saveHeadingFolds = vi.fn<DesktopAPI['saveHeadingFolds']>().mockResolvedValue()
  let finish!: (revision: string) => void
  const savePage = vi.fn<DesktopAPI['savePage']>().mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const session = await loadSession({
    readPage: vi.fn().mockResolvedValue({ markdown: '# Pai\n\n## Filho\n\nCorpo', headingFolds: [5], revision: 'r0' }),
    savePage, saveHeadingFolds, saveYoutubePositions: vi.fn(), openLink: vi.fn(),
    importImage: vi.fn(), importClipboardImages: vi.fn(),
  }, 'nota-com-dobras', {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  const { editor, writer } = session
  try {
    expect(readHeadingFolds(editor.state)).toEqual([5])
    expect(writer.savedRevision).toBe('r0')
    editor.commands.insertContentAt(2, 'abc')
    expect(readHeadingFolds(editor.state)).toEqual([8])
    const writing = writer.flush()
    restoreHeadingFolds(editor.view, [0, 8])
    await session.flushHeadingFolds()
    expect(saveHeadingFolds).not.toHaveBeenCalled()
    finish('r1')
    await writing
    await session.flushHeadingFolds()
    expect(saveHeadingFolds.mock.calls).toEqual([['nota-com-dobras', 'r1', [0, 8]]])
    restoreHeadingFolds(editor.view, [])
    await session.flushHeadingFolds()
    expect(saveHeadingFolds.mock.lastCall).toEqual(['nota-com-dobras', 'r1', []])
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(writer.savedRevision).toBe('r1')
  } finally {
    editor.destroy()
  }
})

test('reabre o texto externo à dobra e descarta o limite ao expandir e recolher a seção de novo', async () => {
  const saveHeadingFolds = vi.fn<DesktopAPI['saveHeadingFolds']>().mockResolvedValue()
  const savePage = vi.fn<DesktopAPI['savePage']>().mockResolvedValue('r1')
  const session = await loadSession({
    readPage: vi.fn().mockResolvedValue({
      markdown: '# Pai\n\nCorpo\n\nFora\n', revision: 'r0', headingFolds: [0], headingFoldEnds: { 0: 12 },
    }),
    savePage, saveHeadingFolds, saveYoutubePositions: vi.fn(), openLink: vi.fn(),
    importImage: vi.fn(), importClipboardImages: vi.fn(),
  }, 'nota-com-limite', {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  const { editor } = session
  const hidden = () => [...editor.view.dom.querySelectorAll('.heading-fold-hidden')].map(node => node.textContent)
  try {
    expect(hidden()).toEqual(['Corpo'])
    editor.commands.setTextSelection(14)
    await session.flushHeadingFolds()
    expect(saveHeadingFolds).not.toHaveBeenCalled()
    editor.commands.insertContentAt(2, 'Ab')
    await session.writer.flush()
    await session.flushHeadingFolds()
    expect(hidden()).toEqual(['Corpo'])
    expect(saveHeadingFolds.mock.calls).toEqual([['nota-com-limite', 'r1', [0], { 0: 14 }]])
    restoreHeadingFolds(editor.view, [])
    restoreHeadingFolds(editor.view, [0])
    await session.flushHeadingFolds()
    expect(hidden()).toEqual(['Corpo', 'Fora'])
    expect(readHeadingFoldEnds(editor.state)).toBeUndefined()
    expect(saveHeadingFolds.mock.lastCall).toEqual(['nota-com-limite', 'r1', [0]])
    expect(savePage).toHaveBeenCalledTimes(1)
  } finally { editor.destroy() }
})

test('protege o documento e o histórico entre o salvamento e o fechamento da aba', async () => {
  let confirmWrite!: (revision: string) => void
  const savePage = vi.fn<DesktopAPI['savePage']>()
    .mockImplementationOnce(() => new Promise(resolve => { confirmWrite = resolve }))
    .mockResolvedValue('r2')
  const api = {
    readPage: vi.fn().mockResolvedValue({ markdown: 'Original', revision: 'r0', createdAt: '2026-01-01' }),
    savePage,
    saveYoutubePositions: vi.fn(),
    openLink: vi.fn(),
    importImage: vi.fn(),
    importClipboardImages: vi.fn(),
  }
  const { editor, writer } = await loadSession(api, 'nota', {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  try {
    editor.chain().selectAll().insertContent('Editado').run()
    const edited = editor.state.doc
    editor.setEditable(false, false)
    const saving = writer.flush()
    expect(savePage.mock.calls).toEqual([['nota', 'Editado\n', 'r0']])

    editor.commands.selectAll()
    expect(editor.state.selection.empty).toBe(false)
    const selection = editor.state.selection
    editor.commands.toggleBold()
    expect(editor.state.doc.eq(edited)).toBe(true)
    editor.commands.undo()
    expect(editor.state.doc.eq(edited)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
    confirmWrite('r1')
    await saving

    // Workspace preferences may still be saving after the Markdown write completes.
    editor.commands.setHeading({ level: 2 })
    expect(editor.state.doc.eq(edited)).toBe(true)
    expect(writer.savedRevision).toBe('r1')

    editor.setEditable(true, false)
    editor.commands.undo()
    expect(editor.getText()).toBe('Original')
    await writer.flush()
    expect(savePage.mock.calls[1]).toEqual(['nota', 'Original\n', 'r1'])
  } finally {
    editor.destroy()
  }
})

test('colar um endereço sobre uma seleção salva o vínculo sem esperar pela pausa da digitação', async () => {
  const savePage = vi.fn<DesktopAPI['savePage']>().mockResolvedValueOnce('r1').mockResolvedValueOnce('r2')
  const { editor, writer } = await loadSession({
    readPage: vi.fn().mockResolvedValue({ markdown: 'Manual', revision: 'r0' }),
    savePage, saveYoutubePositions: vi.fn(), openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(),
  }, 'nota-colar-link', {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  vi.useFakeTimers()
  try {
    editor.commands.insertContentAt(7, '.')
    await vi.advanceTimersByTimeAsync(0)
    expect(writer.savedRevision).toBe('r1')
    editor.commands.setTextSelection({ from: 1, to: 7 })
    editor.view.pasteHTML('<p>https://example.org/manual</p>', new Event('paste') as ClipboardEvent)
    await vi.advanceTimersByTimeAsync(0)
    expect(savePage).toHaveBeenLastCalledWith('nota-colar-link', '[Manual](https://example.org/manual).\n', 'r1')
    expect(writer.savedRevision).toBe('r2')
  } finally {
    editor.destroy()
    vi.useRealTimers()
  }
})

test('o menu encontra o mesmo destino com o mouse e o teclado dentro de um rótulo formatado', async () => {
  const href = 'https://example.org/manual'
  const { editor } = await loadSession({
    readPage: vi.fn().mockResolvedValue({ markdown: '[Um **manual**](' + href + ') fora', revision: 'r0' }),
    savePage: vi.fn(), saveYoutubePositions: vi.fn(), openLink: vi.fn(),
    importImage: vi.fn(), importClipboardImages: vi.fn(),
  }, 'nota-link', {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  try {
    expect(noteLinkFromTarget(editor.view.dom.querySelector('strong'))).toBe(href)
    editor.commands.setTextSelection(1)
    expect(noteLinkAtSelection(editor.state)).toBe(href)
    editor.commands.setTextSelection({ from: 2, to: 8 })
    expect(noteLinkAtSelection(editor.state)).toBe(href)
    editor.commands.selectAll()
    expect(noteLinkAtSelection(editor.state)).toBeNull()
    editor.commands.setTextSelection({ from: 3, to: 12 })
    expect(noteLinkAtSelection(editor.state)).toBeNull()
  } finally {
    editor.destroy()
  }
})

test('a imagem vinculada oferece seu destino no menu com o mouse e quando selecionada pelo teclado', async () => {
  const href = 'https://example.org/artigo'
  const src = '../assets/00000000-0000-0000-0000-000000000001.png'
  const { editor } = await loadSession({
    readPage: vi.fn().mockResolvedValue({ markdown: '[![Figura](' + src + ')](' + href + ')', revision: 'r0' }),
    savePage: vi.fn(), saveYoutubePositions: vi.fn(), openLink: vi.fn(),
    importImage: vi.fn(), importClipboardImages: vi.fn(),
  }, 'nota-imagem-link', {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  try {
    const image = editor.view.dom.querySelector('img[data-page-image]')!
    expect(image).toBeTruthy()
    expect(noteLinkFromTarget(image)).toBe(href)
    editor.commands.setNodeSelection(1)
    expect(noteLinkAtSelection(editor.state)).toBe(href)
  } finally {
    editor.destroy()
  }
})

test('divisões mantêm cursores próprios e compartilham as alterações, o histórico e um único escritor', async () => {
  const { session, editor, savePage, writer } = await protectedNote('Linha 1\n\nLinha 2')
  const other = session.split()
  const nested = other.split()
  try {
    expect(other.writer).toBe(writer)
    expect(nested.writer).toBe(writer)
    editor.commands.setTextSelection(2)
    other.editor.commands.setTextSelection(17)
    other.editor.commands.insertContent('!')
    expect(editor.state.selection.head).toBe(2)
    expect(editor.getText()).toBe('Linha 1\n\nLinha 2!')
    expect(nested.editor.state.doc.eq(editor.state.doc)).toBe(true)
    nested.editor.commands.setTextSelection(1)
    nested.editor.commands.insertContent('A')
    expect(other.editor.state.selection.head).toBe(19)
    expect(editor.getText()).toBe('ALinha 1\n\nLinha 2!')
    nested.editor.destroy()
    expect(editor.commands.undo()).toBe(true)
    expect(other.editor.getText()).toBe('Linha 1\n\nLinha 2!')
    expect(other.editor.commands.undo()).toBe(true)
    expect(editor.getText()).toBe('Linha 1\n\nLinha 2')
    expect(editor.commands.redo()).toBe(true)
    other.editor.chain().setTextSelection({ from: 1, to: 6 }).toggleBold().run()
    await writer.flush()
    expect(serializeMarkdown(editor.state.doc)).toMatch(/\*\*Linha\*\*/)
    expect(savePage.mock.calls.at(-1)?.[1]).toBe(serializeMarkdown(other.editor.state.doc))
    other.setReadOnly(true)
    expect(editor.isEditable).toBe(false)
    other.editor.commands.insertContent('tentativa')
    expect(editor.state.doc.eq(other.editor.state.doc)).toBe(true)
    expect(editor.getText()).not.toContain('tentativa')
    session.setReadOnly(false)
    expect(other.editor.isEditable).toBe(true)
  } finally { editor.destroy() }
  expect(other.editor.isDestroyed).toBe(true)
})
