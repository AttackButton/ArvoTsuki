import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions, safeLink, sanitizeClipboardHTML } from '../src/editor/schema'
import { ListEditing } from '../src/editor/lists'
import { outlineHeadings } from '../src/editor/heading-anchors'
import { headingLink, libraryDestination, notebookLink, noteLink } from '../src/shared/note-link'
import { findTextLinks } from '../src/shared/web-links'
import { ensureHeadingLink, ensureHeadingLinks, listPageHeadings } from '../src/ui/heading-links'
import { loadSession } from '../src/ui/PageSession'
import type { DesktopAPI } from '../src/shared/api'

const pageId = '01999999-0000-4000-8000-000000000010'
const anchor = '01999999-0000-4000-8000-000000000011'
let editor: Editor | undefined
afterEach(() => { editor?.destroy(); editor = undefined })

describe('destinos de cadernos e títulos', () => {
  it('valida todo o endereço, inclusive na colagem e em URLs escritas por extenso', () => {
    const book = notebookLink(pageId), heading = headingLink(pageId, anchor)
    expect(libraryDestination(book)).toEqual({ kind: 'notebook', id: pageId })
    expect(libraryDestination(heading)).toEqual({ kind: 'heading', id: pageId, anchorId: anchor })
    for (const url of [book, heading]) {
      expect(safeLink(url)).toBe(true)
      expect(findTextLinks('Consultar ' + url + '.')).toMatchObject([{ href: url }])
      expect(sanitizeClipboardHTML('<a href="' + url + '">Destino</a>')).toContain(url)
    }
    for (const value of [book + '#heading-' + anchor, heading + '\n', noteLink(pageId) + '#heading-livre', book + '?id=1'])
      expect(safeLink(value)).toBe(false)
  })

  it('distingue seções homônimas, preserva IDs em Markdown rico e mantém um ID novo na cópia', () => {
    const rich = '<h2 data-heading-id="' + anchor + '">Metas</h2>'
    editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown('# A\n\n' + rich + '\n\n# B\n\n## Metas') })
    const [a, b, c, d] = outlineHeadings(editor.state.doc)
    expect([a.path, b.path, c.path, d.path]).toEqual(['A', 'A › Metas', 'B', 'B › Metas'])
    expect(b.anchorId).toBe(anchor)
    const original = editor.state.doc.nodeAt(b.pos)!
    editor.view.dispatch(editor.state.tr.insert(0, original).setMeta('paste', true))
    const [copy, , previous] = outlineHeadings(editor.state.doc)
    expect(copy.anchorId).toBeTruthy()
    expect(copy.anchorId).not.toBe(anchor)
    expect(previous.anchorId).toBe(anchor)
    expect(serializeMarkdown(editor.state.doc)).toContain('data-heading-id="' + anchor + '"')
    expect(parseMarkdown(serializeMarkdown(editor.state.doc))).toEqual(editor.state.doc.toJSON())
    const pos = previous.pos
    editor.view.dispatch(editor.state.tr.delete(pos, pos + original.nodeSize).insert(0, original))
    expect(outlineHeadings(editor.state.doc)[0].anchorId).toBe(anchor)
  })

  it('recortar uma seção preserva o endereço só na nota de origem, mesmo quando o navegador trata o recorte', () => {
    const content = parseMarkdown('Começo\n\n<h2 data-heading-id="' + anchor + '">Etapa</h2>\n\nFim')
    editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content })
    const other = new Editor({ extensions: [...editorExtensions(), ListEditing], content: '<p>Outra nota</p>' })
    try {
      const pos = outlineHeadings(editor.state.doc)[0].pos
      const section = editor.state.doc.nodeAt(pos)!
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos - 1, pos + section.nodeSize + 1)))
      // Browser or clipboard extensions may handle the native event before ProseMirror's bubble handler.
      editor.view.dom.addEventListener('cut', e => { e.preventDefault(); e.stopImmediatePropagation() }, { capture: true, once: true })
      editor.view.dom.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }))
      editor.view.dispatch(closeHistory(editor.state.tr).delete(pos, pos + section.nodeSize))
      other.view.dispatch(other.state.tr.insert(0, other.schema.nodeFromJSON(section.toJSON())).setMeta('paste', true))
      expect(outlineHeadings(other.state.doc)[0].anchorId).not.toBe(anchor)
      editor.view.dispatch(closeHistory(editor.state.tr).insert(editor.state.doc.content.size, section).setMeta('paste', true))
      expect(outlineHeadings(editor.state.doc)[0].anchorId).toBe(anchor)
      editor.commands.undo()
      expect(outlineHeadings(editor.state.doc)).toEqual([])
      editor.commands.undo()
      expect(outlineHeadings(editor.state.doc)[0]).toMatchObject({ pos, anchorId: anchor })
      editor.commands.redo()
      editor.commands.redo()
      expect(outlineHeadings(editor.state.doc)[0].anchorId).toBe(anchor)
      editor.view.dispatch(editor.state.tr.insert(0, section).setMeta('paste', true))
      expect(outlineHeadings(editor.state.doc).map(entry => entry.anchorId)).toEqual([expect.not.stringMatching(anchor), anchor])
    } finally { other.destroy() }
  })

  it('consulta títulos durante a digitação sem forçar uma gravação e verifica a revisão ao inserir o link', async () => {
    const page = { id: pageId, name: 'Nota' }
    const api = {
      readPage: vi.fn().mockResolvedValue({ markdown: '# Meta\n\nConsulta', revision: 'r0' }),
      savePage: vi.fn().mockResolvedValue('r1'),
      saveYoutubePositions: vi.fn(), openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(),
    }
    const session = await loadSession(api, pageId, {
      mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
    }, vi.fn(), vi.fn())
    editor = session.editor
    const context = { api, sessions: new Map([[pageId, session]]) }
    editor.commands.insertContentAt(1, 'Nova ')
    // Start the query during the next pending edit, after the leading save.
    await session.writer.flush()
    api.savePage.mockClear()
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' [[#')
    const suggestions = listPageHeadings(context, page)
    editor.commands.insertContent('Nov')
    const [target] = await suggestions
    expect(target).toMatchObject({ label: 'Nova Meta', revision: null })
    expect(api.readPage).toHaveBeenCalledTimes(1)
    expect(api.savePage).not.toHaveBeenCalled()
    await session.writer.flush()
    api.readPage.mockResolvedValue({ markdown: '# Outra edição', revision: 'externa' })
    await expect(ensureHeadingLink(context, page, target)).rejects.toThrow('A nota mudou')
    expect(api.savePage).toHaveBeenCalledTimes(1)
  })

  it('grava a âncora com revisão antes de entregar o link e recusa a seleção desatualizada', async () => {
    let markdown = '# Um\n\n## Meta\n\n## Meta'
    let revision = 'inicial'
    const savePage = vi.fn<DesktopAPI['savePage']>().mockImplementation(async (_id, text, expected) => {
      expect(expected).toBe(revision)
      if (text === null) throw Error('Esperava a gravação do conteúdo.')
      markdown = text
      revision += '+'
      return revision
    })
    const context = { api: { readPage: vi.fn<DesktopAPI['readPage']>().mockImplementation(async () =>
      ({ markdown, revision, createdAt: '', youtubePositions: {}, headingFolds: [] })), savePage }, sessions: new Map() }
    const page = { id: pageId, name: 'Nota' }
    const [first, second, third] = await listPageHeadings(context, page)
    const [href, other] = await ensureHeadingLinks(context, page, [second, third])
    expect(other).not.toBe(href)
    const parsed = libraryDestination(href)
    expect(parsed?.kind).toBe('heading')
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(await ensureHeadingLink(context, page, (await listPageHeadings(context, page))[1])).toBe(href)
    expect(savePage).toHaveBeenCalledTimes(1)
    await expect(ensureHeadingLink(context, page, first)).rejects.toThrow('mudou')
    expect(savePage).toHaveBeenCalledTimes(1)
  })
})
