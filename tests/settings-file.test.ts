// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { defaults } from '../electron/preferences'
import { parseSettings, readSettingsFile, serializeSettings, settingsDestination } from '../electron/settings-file'
import { settingsFileName, settingsGroups } from '../src/shared/settings-file'

it('cada preferência tem um grupo portátil ou fica explicitamente na biblioteca', () => {
  const local = [
    'calendarDates', 'collapsedNotebooks', 'expanded', 'expandedYoutubeCards', 'favorites', 'footnoteCopyPageIds',
    'lastPageByNotebook', 'lastPageId', 'linkTargetAliases', 'markdownAutoSaveLinked', 'openPageIds', 'pageEmbedOverrides', 'pageLayoutOverrides',
    'pageZoomOverrides', 'pendingNoteLinks', 'previousPageId', 'readOnlyPageIds', 'readingPositions', 'recentItemIds', 'recentTextColors',
    'recentlyClosedPageIds', 'treeIconColors',
  ]
  const keys = Object.values(settingsGroups).flat()
  expect([...keys, ...local].sort()).toEqual(Object.keys(defaults).sort())
  expect(Object.keys(JSON.parse(serializeSettings(defaults)).settings).sort()).toEqual(keys.sort())
})

it('importa a contagem de imagens, vídeos, áudios e PDFs de forma independente', () => {
  const options = { showImageOccurrences: false, showVideoOccurrences: true, showAudioOccurrences: false, showPdfOccurrences: false }
  expect(parseSettings(serializeSettings(options), []).settings).toEqual(options)
})

it('leva a abertura do Markdown para outra biblioteca sem autorizar a gravação automática dos originais', () => {
  const text = serializeSettings({ markdownAutoEdit: false, markdownAutoSaveLinked: true })
  expect(parseSettings(text, []).settings).toEqual({ markdownAutoEdit: false })
  const file = JSON.parse(text)
  file.settings.markdownAutoSaveLinked = true
  expect(() => parseSettings(JSON.stringify(file), [])).toThrow(/inválido ou incompatível/)
})

it('preserva as opções dos títulos ao importar configurações com a antiga opção de listas', () => {
  const folds = { showHeadingFoldControls: false, foldControlsOnHover: false }
  const json = serializeSettings({ ...defaults, ...folds })
  expect(json).not.toContain('showListFoldControls')
  const previous = JSON.parse(json)
  for (const showListFoldControls of [true, false]) {
    const old = { ...previous, settings: { ...previous.settings, showListFoldControls } }
    const { settings } = parseSettings(JSON.stringify(old), ['por', 'eng'])
    expect(settings).toMatchObject(folds)
    expect(settings).toEqual(previous.settings)
    expect(serializeSettings(settings)).toBe(json)
  }
  previous.settings = { showHeadingFoldControls: false }
  expect(parseSettings(JSON.stringify(previous), ['por']).settings).toEqual(previous.settings)
})

it('preserva parâmetros de escrita, atalhos e plugins integrados sem copiar dados da sessão ou plugins externos', () => {
  const id = randomUUID()
  const builtin = { enabled: true, fingerprint: 'builtin', values: { speed: 245 } }
  const external = { enabled: true, fingerprint: 'a'.repeat(64), values: { custom: 'dado privado' } }
  const shortcuts = { footnote: '', 'replaced.editor': 'Alt+R' }
  const text = serializeSettings({
    ...defaults, language: 'es', lineHeight: 1.45, theme: 'light', linkNoteFolder: id, confirmPendingNoteCreation: false,
    plugins: { 'notarium-reading': builtin, custom: external },
    lastPageId: id, previousPageId: randomUUID(), openPageIds: [id], pendingNoteLinks: { [id]: 'dado privado' }, shortcuts,
  })
  expect(text).not.toContain(id)
  expect(text).not.toContain('dado privado')
  const { settings } = parseSettings(text, ['por', 'eng'])
  expect(settings).toMatchObject({ language: 'es', lineHeight: 1.45, theme: 'light', shortcuts })
  expect(settings.plugins).toEqual({ 'notarium-reading': builtin })
  expect(settings).not.toHaveProperty('linkNoteFolder')
  expect(settings).not.toHaveProperty('previousPageId')
  expect(settings.confirmPendingNoteCreation).toBe(false)
  expect(serializeSettings(settings)).toBe(text)
})

it('mantém o idioma de OCR do destino se faltar modelo, mas importa os outros ajustes de OCR', () => {
  const file = serializeSettings({ ...defaults, ocrLanguages: ['por', 'spa'], ocrBlankLine: false })
  const preview = parseSettings(file, ['por', 'eng'])
  expect(preview.missingOcrLanguages).toBe(true)
  expect(preview.settings).not.toHaveProperty('ocrLanguages')
  expect(preview.settings.ocrBlankLine).toBe(false)
  expect(parseSettings(file, ['por', 'spa']).settings.ocrLanguages).toEqual(['por', 'spa'])
})

it('recusa formatos desconhecidos, valores inválidos e tentativas de importar dados locais ou permissões', () => {
  const file = JSON.parse(serializeSettings(defaults))
  for (const invalid of [
    null, [], {}, defaults, { ...file, version: 2 }, { ...file, format: 'outro' }, { ...file, settings: {} },
    ...[
      { theme: 'red' }, { showListFoldControls: 'true' }, { lastPageId: null }, { previousPageId: randomUUID() },
      { backupFolder: 'abc' }, { linkNoteFolder: randomUUID() },
      { confirmPendingNoteCreation: 'false' },
      { ocrLanguages: ['xyz'] }, { useTrash: 1 }, { fetchYoutubeTitleOnInsert: 'false' }, { shortcuts: { undo: 5 } },
      { plugins: { custom: { enabled: true, fingerprint: 'a'.repeat(64), values: {} } } },
    ].map(patch => ({ ...file, settings: { ...file.settings, ...patch } })),
  ]) expect(() => parseSettings(JSON.stringify(invalid), [])).toThrow(/inválido ou incompatível/)
})

it('limita a leitura, verifica o caminho real e protege os arquivos de bibliotecas e backups', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'folio-settings-file-'))
  try {
    const file = join(folder, settingsFileName)
    const library = join(folder, 'library')
    const assets = join(library, 'assets')
    await mkdir(assets, { recursive: true })
    await writeFile(join(library, 'library.sqlite'), '')
    const alias = join(folder, 'alias')
    await symlink(assets, alias, 'junction')
    for (const target of [join(folder, 'nota.md'), join(library, 'preferences.json'), join(alias, settingsFileName)])
      await expect(settingsDestination(target)).rejects.toThrow(/JSON/)
    expect(await settingsDestination(file)).toBe(join(await realpath(folder), settingsFileName))
    const source = serializeSettings(defaults)
    await writeFile(file, source)
    expect(await readSettingsFile(file)).toBe(source)
    await writeFile(file, Buffer.alloc(4 * 1024 * 1024 + 1))
    await expect(readSettingsFile(file)).rejects.toThrow()
    await expect(readSettingsFile(assets)).rejects.toThrow()
    await writeFile(file, Buffer.from([255, 255]))
    await expect(readSettingsFile(file)).rejects.toThrow()
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
