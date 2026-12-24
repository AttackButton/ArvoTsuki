// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { validatePrefs } from '../electron/preferences'
import { Library } from '../electron/storage'
import { embedPreferences } from '../src/shared/embed-preferences'
import { defaultPdfColors } from '../src/shared/pdf-preferences'
import type { Preferences } from '../src/shared/api'

it('cada nota herda os padrões de sites e PDFs de forma independente, inclusive após restauração', async () => {
  const root = await mkdtemp(join(tmpdir(), 'folio-embed-'))
  let library = await Library.open(root)
  try {
    const notebook = await library.create('notebook', null, 'Materiais')
    const first = await library.create('page', notebook.id, 'Sites')
    const second = await library.create('page', notebook.id, 'PDFs')
    const initial = await library.preferences()
    expect(embedPreferences(initial, first.id)).toEqual({ pasteWebsiteCards: false, pastePdfCards: true })
    const pageEmbedOverrides = { [first.id]: { pasteWebsiteCards: true }, [second.id]: { pastePdfCards: false } }
    await library.setPreferences({ pageEmbedOverrides: { ...pageEmbedOverrides, [notebook.id]: { pastePdfCards: true } } })
    const changed = await library.preferences()
    expect(embedPreferences(changed, first.id)).toEqual({ pasteWebsiteCards: true, pastePdfCards: true })
    expect(embedPreferences(changed, second.id)).toEqual({ pasteWebsiteCards: false, pastePdfCards: false })

    await library.setPreferences({ pastePdfCards: false })
    expect(JSON.parse(await readFile(join(root, 'embed-preferences.json'), 'utf8'))).toEqual({
      pastePdfCards: false, pasteWebsiteCards: false, pageEmbedOverrides,
    })
    await library.remove(first.id)
    await library.close()
    library = await Library.open(root)
    await library.restore(first.id, notebook.id)
    const restored = await library.preferences()
    expect(embedPreferences(restored, first.id)).toEqual({ pasteWebsiteCards: true, pastePdfCards: false })
    expect(restored.previewPdf).toBe(true)
    await library.remove(first.id)
    await library.purgeTrash(first.id)
    expect((await library.preferences()).pageEmbedOverrides).toEqual({ [second.id]: { pastePdfCards: false } })
  } finally {
    await library.close()
    await rm(root, { recursive: true, force: true })
  }
})

it('rejeita IDs inválidos, chaves desconhecidas e opções de incorporação sem valor booleano', () => {
  const id = 'ab118981-f78d-45a3-a699-d23c13773aa2'
  const invalid: unknown[] = [
    { pasteWebsiteCards: 'false' }, { pastePdfCards: 1 }, { showPdfOccurrences: 'true' },
    { pageEmbedOverrides: { nota: { pastePdfCards: false } } },
    { pageEmbedOverrides: { [id]: null } },
    { pageEmbedOverrides: { [id]: { previewPdf: false } } },
    { pageEmbedOverrides: { [id]: { pasteWebsiteCards: 'true' } } },
  ]
  for (const patch of invalid) expect(() => validatePrefs(patch as Partial<Preferences>)).toThrow('Preferência inválida')
})

it('valida a paleta e mantém as preferências do leitor em um arquivo compatível com instalações anteriores', async () => {
  const root = await mkdtemp(join(tmpdir(), 'folio-pdf-reader-'))
  let library = await Library.open(root)
  try {
    expect(await library.preferences()).toMatchObject({
      pdfColors: defaultPdfColors, pdfResume: true, pdfExpand: false, pdfConfirmDelete: false,
      pdfSelectionLinks: false, showPdfOccurrences: true,
    })
    for (const colors of [[], defaultPdfColors.slice(1), defaultPdfColors.with(0, 'red'), Array(4)])
      await expect(library.setPreferences({ pdfColors: colors })).rejects.toThrow('pdfColors')
    const options = { pdfColors: defaultPdfColors.with(0, '#12abCD'), pdfConfirmDelete: true, pdfResume: false, pdfExpand: true }
    await library.setPreferences({ ...options, pdfSelectionLinks: true, showPdfOccurrences: false })
    expect(JSON.parse(await readFile(join(root, 'pdf-reader.json'), 'utf8'))).toEqual(options)
    expect(JSON.parse(await readFile(join(root, 'pdf-selection-links.json'), 'utf8'))).toEqual({ pdfSelectionLinks: true })
    expect(JSON.parse(await readFile(join(root, 'pdf-occurrences.json'), 'utf8'))).toEqual({ showPdfOccurrences: false })
    await library.close()
    library = await Library.open(root)
    expect(await library.preferences()).toMatchObject({ ...options, pdfSelectionLinks: true, showPdfOccurrences: false })
  } finally {
    await library.close()
    await rm(root, { recursive: true, force: true })
  }
})
