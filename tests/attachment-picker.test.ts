// @vitest-environment node
import { raster } from './synthetic/images'
import { mediaPath } from './synthetic/paths'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { attachmentDialog, selectedExtensions } from '../electron/attachment-picker'
import { importLocalFiles } from '../electron/project-file'
import { Library } from '../electron/storage'

it.each(['/home/ana', String.raw`C:\Users\Ana Maria`])('abre em %s com seleção múltipla e filtra as extensões de cada caixa marcada', home => {
  expect(attachmentDialog(home, selectedExtensions(['mp3', 'jpeg', 'jpeg']))).toEqual({
    title: 'Inserir arquivos', defaultPath: home, properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Formatos selecionados', extensions: ['jpg', 'jpeg', 'mp3'] }],
  })
  expect(() => selectedExtensions([])).toThrow('Selecione')
  expect(() => selectedExtensions(['*' as never])).toThrow('Selecione')
})

it('mantém a ordem do lote e limpa os anexos do lote se o conteúdo ou a extensão não passar pelo filtro', async () => {
  const root = await mkdtemp(join(tmpdir(), 'folio-picker-'))
  const library = await Library.open(root)
  try {
    const choose = vi.fn()
    const pick = (paths: string[], formats: Parameters<typeof selectedExtensions>[0]) =>
      importLocalFiles(library, paths, choose, undefined, new Set(selectedExtensions(formats)))
    const audio = mediaPath('playback/audio.mp3')
    const gif = raster('gif')
    const valid = join(root, 'Imagem.GIF')
    const mismatch = join(root, 'Outra.jpg')
    await Promise.all([writeFile(valid, gif), writeFile(mismatch, gif)])
    const added = await pick([valid, audio], ['gif', 'mp3'])
    expect(added).toMatchObject([{ alt: 'Imagem' }, { name: 'audio.mp3' }])
    const assets = () => readdir(join(root, 'assets'))
    const previous = (await assets()).sort()
    expect(previous).toEqual(added.map(item => basename(item.src)).sort())
    await expect(pick([audio, mismatch], ['jpeg', 'mp3'])).rejects.toThrow('conteúdo de “Outra.jpg”')
    await expect(pick([audio, valid], ['mp3'])).rejects.toThrow('formato de “Imagem.GIF”')
    expect(choose).not.toHaveBeenCalled()
    expect((await assets()).sort()).toEqual(previous)
  } finally {
    await library.close()
    await rm(root, { recursive: true, force: true })
  }
})
