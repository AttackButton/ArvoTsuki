import { AllSelection } from '@tiptap/pm/state'
import { expect, test, vi } from 'vitest'
import { parseDocument } from '../src/editor/codec'
import type { DesktopAPI, TreeItem } from '../src/shared/api'
import { loadSession } from '../src/ui/PageSession'
import { DestinationSavedError, transferSelection } from '../src/ui/selection-transfer'

const source: TreeItem = { id: 'a', kind: 'page', name: 'Origem', parentId: null, position: 0 }
const target: TreeItem = { ...source, id: 'b', name: 'Destino', position: 1 }
const original = [
  '![Imagem](../assets/11111111-1111-1111-1111-111111111111.png)',
  '**Entre os objetos**',
  '<figure data-notarium="media"><a href="https://example.org/a.webm">Trecho</a></figure>',
].join('\n\n')

async function setup() {
  const disk = new Map([[source.id, original], [target.id, 'Texto no destino']])
  const api = {
    readPage: vi.fn<DesktopAPI['readPage']>(async id => ({
      markdown: disk.get(id)!, revision: 'r0', createdAt: '2026-01-01',
    })),
    savePage: vi.fn<DesktopAPI['savePage']>(async (id, markdown) => {
      if (markdown !== null) disk.set(id, markdown)
      return 'r1'
    }),
    saveYoutubePositions: vi.fn(), openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(),
  }
  const session = await loadSession(api, source.id, {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  const { editor } = session
  editor.view.dispatch(editor.state.tr.setSelection(new AllSelection(editor.state.doc)))
  const snapshot = editor.state
  const context = { api, sessions: new Map([[source.id, session]]) }
  const move = () => transferSelection(context, source, target, snapshot, 'move', true)
  return { api, disk, editor, snapshot, move }
}

test('uma seleção alterada depois de abrir o diálogo impede a gravação nas duas notas', async () => {
  const { api, editor, move } = await setup()
  try {
    editor.commands.setTextSelection(1)
    await expect(move()).rejects.toThrow('seleção ou a nota mudou')
    expect(api.savePage).not.toHaveBeenCalled()
  } finally { editor.destroy() }
})

test.each([source, target])('falha ao salvar $name mantém os originais e identifica se a cópia já foi salva', async failing => {
  const { api, disk, editor, snapshot, move } = await setup()
  try {
    const write = api.savePage.getMockImplementation()!
    api.savePage.mockImplementation(async (id, markdown, revision) => {
      if (id === failing.id) throw Error('Conflito de revisão.')
      return write(id, markdown, revision)
    })
    if (failing === target) {
      await expect(move()).rejects.toThrow(/^Conflito de revisão\.$/)
      expect(api.savePage.mock.calls.map(([id]) => id)).toEqual([target.id])
      expect(disk.get(target.id)).toBe('Texto no destino')
    } else {
      await expect(move()).rejects.toBeInstanceOf(DestinationSavedError)
      expect(api.savePage.mock.calls.map(([id]) => id)).toEqual([target.id, source.id])
      const copy = parseDocument(disk.get(target.id)!)
      expect(copy.firstChild?.textContent).toBe('Texto no destino')
      expect(copy.content.cut(copy.firstChild!.nodeSize).toJSON()).toEqual(parseDocument(original).content.toJSON())
    }
    expect(disk.get(source.id)).toBe(original)
    expect(editor.state.doc).toBe(snapshot.doc)
    expect(editor.state.selection.eq(snapshot.selection)).toBe(true)
    expect(editor.isEditable).toBe(true)
  } finally { editor.destroy() }
})
