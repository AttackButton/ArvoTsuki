// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { link, mkdtemp, readFile, readdir, rename, rm, unlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Library } from '../electron/storage'
import { readNoteImage } from '../electron/image-import'
import { ImageOCR } from '../electron/image-ocr'
import { MAX_IMAGE_BYTES, MAX_RECENT_ITEMS, MAX_RECENTLY_CLOSED_TABS } from '../src/shared/api'
import { hasOriginalTrashLocation } from '../src/shared/tree'
import { addFavoriteTargets, createFavoriteFolder, removeFavorites } from '../src/shared/favorites'
import { CHESS_BULLETS, CHESS_2_BULLETS, CHESS_SUIT_BULLETS, FILLED_CHESS_BULLETS, type ListFormat } from '../src/shared/list-format'

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, rename: vi.fn(fs.rename), unlink: vi.fn(fs.unlink), link: vi.fn(fs.link) }
})

describe('biblioteca local', () => {
  let root: string
  let lib: Library
  const restart = async (directory = root) => {
    await lib.close()
    lib = await Library.open(directory)
  }
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'folio-test-'))
    lib = await Library.open(root)
  })
  afterEach(async () => {
    await lib.close()
    await rm(root, { recursive: true, force: true })
  })

  it('guarda os lembretes de backup por biblioteca, separados do destino e das preferências gerais', async () => {
    const general = join(root, 'preferences.json')
    const location = join(root, 'backup-location.json')
    const reminders = join(root, 'backup-reminders.json')
    await writeFile(general, '{"theme":"light"}')
    await writeFile(location, 'null')
    await restart()
    const defaults = {
      backupSetupReminder: true, backupSetupMonths: 'auto', backupDriveReminder: true, backupDriveMonths: 12,
    }
    expect(await lib.preferences()).toMatchObject(defaults)
    await lib.setPreferences({ backupSetupReminder: false, backupSetupMonths: 6, backupDriveMonths: 6 })
    const settings = { ...defaults, backupSetupReminder: false, backupSetupMonths: 6, backupDriveMonths: 6 }
    expect(JSON.parse(await readFile(reminders, 'utf8'))).toEqual(settings)
    await restart()
    expect(await lib.preferences()).toMatchObject(settings)
    await lib.setPreferences({ backupSetupReminder: true, backupDriveReminder: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...settings, backupSetupReminder: true, backupDriveReminder: false })
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    expect(await readFile(location, 'utf8')).toBe('null')
    await restart(join(root, 'outra-biblioteca'))
    expect(await lib.preferences()).toMatchObject(defaults)
  })

  it('valida os intervalos e as opções de cada lembrete de backup', async () => {
    for (const backupSetupMonths of [2, 6, 12, 'auto'] as const) {
      await lib.setPreferences({ backupSetupMonths })
      expect((await lib.preferences()).backupSetupMonths).toBe(backupSetupMonths)
    }
    await expect(lib.setPreferences({ backupSetupMonths: 3 as never })).rejects.toThrow('backupSetupMonths')
    await expect(lib.setPreferences({ backupDriveMonths: 2 as never })).rejects.toThrow('backupDriveMonths')
    await expect(lib.setPreferences({ backupSetupReminder: 0 as never })).rejects.toThrow('backupSetupReminder')
    await expect(lib.setPreferences({ backupDriveReminder: 'false' as never })).rejects.toThrow('backupDriveReminder')
    await restart()
    expect(await lib.preferences()).toMatchObject({
      backupSetupReminder: true, backupSetupMonths: 'auto', backupDriveReminder: true, backupDriveMonths: 12,
    })
  })

  it('mantém a continuidade de cada tipo de mídia por padrão e salva as escolhas separadamente', async () => {
    await writeFile(join(root, 'preferences.json'), '{"theme":"light"}')
    await restart()
    const enabled = {
      keepPdfOpen: true, keepWebsiteOpen: true, keepVideoPlaying: true,
      keepYoutubePlaying: true, keepAnimationPlaying: true, playAnimationsOnOpen: false,
    }
    expect(await lib.preferences()).toMatchObject(enabled)
    await lib.setPreferences({ keepWebsiteOpen: false, keepVideoPlaying: false, keepAnimationPlaying: false })
    const settings = { ...enabled, keepWebsiteOpen: false, keepVideoPlaying: false, keepAnimationPlaying: false }
    expect(JSON.parse(await readFile(join(root, 'playback-continuity.json'), 'utf8'))).toEqual(settings)
    expect(JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))).toEqual({ theme: 'light' })
    await restart()
    expect(await lib.preferences()).toMatchObject(settings)
    await expect(lib.setPreferences({ keepYoutubePlaying: 1 as unknown as boolean })).rejects.toThrow('keepYoutubePlaying')
    expect((await lib.preferences()).keepYoutubePlaying).toBe(true)
  })

  it('mostra alças de movimento por padrão e preserva a escolha nas bibliotecas existentes', async () => {
    expect((await lib.preferences()).showMoveHandles).toBe(true)
    const general = join(root, 'preferences.json')
    await writeFile(general, '{"theme":"light"}')
    await restart()
    expect(await lib.preferences()).toMatchObject({ showMoveHandles: true, theme: 'light' })
    await lib.setPreferences({ showMoveHandles: false })
    await expect(lib.setPreferences({ showMoveHandles: 'false' as never })).rejects.toThrow('showMoveHandles')
    await restart()
    expect((await lib.preferences()).showMoveHandles).toBe(false)
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    await lib.setPreferences({ showMoveHandles: true })
    await restart()
    expect((await lib.preferences()).showMoveHandles).toBe(true)
  })

  it('confirma exclusões por padrão e conserva as escolhas de tabelas e mídias separadamente', async () => {
    expect(await lib.preferences()).toMatchObject({ confirmTableDeletion: true, confirmMediaDeletion: true })
    await lib.setPreferences({ confirmTableDeletion: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ confirmTableDeletion: false, confirmMediaDeletion: true })
    await lib.setPreferences({ confirmMediaDeletion: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ confirmTableDeletion: false, confirmMediaDeletion: false })
    await expect(lib.setPreferences({ confirmTableDeletion: 0 as unknown as boolean })).rejects.toThrow('confirmTableDeletion')
    await expect(lib.setPreferences({ confirmMediaDeletion: 'false' as unknown as boolean })).rejects.toThrow('confirmMediaDeletion')
    expect(JSON.parse(await readFile(join(root, 'table-editing.json'), 'utf8'))).toEqual({
      confirmTableDeletion: false, showTableExpandButtons: true,
    })
    expect(JSON.parse(await readFile(join(root, 'media-editing.json'), 'utf8'))).toEqual({ confirmMediaDeletion: false })
  })

  it('guarda a confirmação de uma única mídia por biblioteca sem alterar os arquivos de perfis antigos', async () => {
    const media = join(root, 'media-editing.json')
    const general = join(root, 'preferences.json')
    await writeFile(media, '{"confirmMediaDeletion":false}')
    await writeFile(general, '{"theme":"light"}')
    await restart()
    expect(await lib.preferences()).toMatchObject({ confirmMediaDeletion: false, confirmSingleMediaDeletion: true })
    await lib.setPreferences({ confirmSingleMediaDeletion: false })
    await expect(lib.setPreferences({ confirmSingleMediaDeletion: 'false' as never })).rejects.toThrow('confirmSingleMediaDeletion')
    await restart()
    expect(await lib.preferences()).toMatchObject({ confirmMediaDeletion: false, confirmSingleMediaDeletion: false })
    expect(JSON.parse(await readFile(join(root, 'single-media-removal.json'), 'utf8'))).toEqual({ confirmSingleMediaDeletion: false })
    expect(await readFile(media, 'utf8')).toBe('{"confirmMediaDeletion":false}')
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    await lib.setPreferences({ confirmMediaDeletion: true })
    await restart()
    expect(await lib.preferences()).toMatchObject({ confirmMediaDeletion: true, confirmSingleMediaDeletion: false })
    await restart(join(root, 'outra-biblioteca'))
    expect((await lib.preferences()).confirmSingleMediaDeletion).toBe(true)
  })

  it('mostra os botões de tabela em perfis antigos e preserva a opção de ocultá-los ao reabrir', async () => {
    const path = join(root, 'table-editing.json')
    await writeFile(path, '{"confirmTableDeletion":false}')
    await restart()
    expect(await lib.preferences()).toMatchObject({ confirmTableDeletion: false, showTableExpandButtons: true })
    await lib.setPreferences({ showTableExpandButtons: false })
    await expect(lib.setPreferences({ showTableExpandButtons: 'false' as never })).rejects.toThrow('showTableExpandButtons')
    await restart()
    expect(await lib.preferences()).toMatchObject({ confirmTableDeletion: false, showTableExpandButtons: false })
  })

  it('lembra a paleta de tabelas separadamente das preferências gerais de versões anteriores', async () => {
    const general = join(root, 'preferences.json')
    const previous = JSON.stringify({ theme: 'light' })
    await writeFile(general, previous)
    await restart()
    expect((await lib.preferences()).tableColorPalette).toEqual({ primary: '#315b78', secondary: '#dcebf3' })
    const tableColorPalette = { primary: '#902d48', secondary: '#f5dec3' }
    await lib.setPreferences({ tableColorPalette })
    await expect(lib.setPreferences({ tableColorPalette: { ...tableColorPalette, primary: 'xxxxxx' } })).rejects.toThrow('tableColorPalette')
    expect(await readFile(general, 'utf8')).toBe(previous)
    expect(JSON.parse(await readFile(join(root, 'table-colors.json'), 'utf8'))).toEqual({ tableColorPalette })
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', tableColorPalette })
  })

  it('guarda as cores de texto em minúsculas na ordem de uso e somente na biblioteca atual', async () => {
    await lib.setPreferences({ theme: 'light' })
    const general = join(root, 'preferences.json')
    const previous = await readFile(general, 'utf8')
    const path = join(root, 'text-colors.json')
    expect((await lib.preferences()).recentTextColors).toEqual([])
    const recentTextColors = ['#00aabb', '#cc9988', '#000000', '#ffffff', '#112233', '#334455']
    await lib.setPreferences({ recentTextColors: recentTextColors.map(color => color.toUpperCase()) })
    expect((await lib.preferences()).recentTextColors).toEqual(recentTextColors)
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ recentTextColors })
    expect(await readFile(general, 'utf8')).toBe(previous)
    await restart(join(root, 'outra-biblioteca'))
    expect((await lib.preferences()).recentTextColors).toEqual([])
    await restart()
    expect((await lib.preferences()).recentTextColors).toEqual(recentTextColors)
    await lib.setPreferences({ recentTextColors: [] })
    await restart()
    expect((await lib.preferences()).recentTextColors).toEqual([])
  })

  it('preserva as cores de texto anteriores diante de valores inválidos ou erro de gravação', async () => {
    const recentTextColors = ['#123456', '#ffccbb']
    await lib.setPreferences({ recentTextColors })
    const path = join(root, 'text-colors.json')
    const previous = await readFile(path, 'utf8')
    for (const invalid of [
      null, '#abcdef', [42], ['abc123'], ['#abc'], ['#gg0000'], ['#abcdef00'],
      ['#aa22bb', '#AA22BB'], Array.from({ length: 7 }, (_, i) => '#00000' + i),
    ]) {
      await expect(lib.setPreferences({ recentTextColors: invalid as string[] })).rejects.toThrow('recentTextColors')
    }
    vi.mocked(rename).mockRejectedValueOnce(new Error('disco cheio'))
    await expect(lib.setPreferences({ recentTextColors: ['#ffffff'] })).rejects.toThrow('disco cheio')
    expect((await lib.preferences()).recentTextColors).toEqual(recentTextColors)
    expect(await readFile(path, 'utf8')).toBe(previous)
  })

  it('mantém as três opções de espaços iniciais desligadas até a escolha em cada biblioteca', async () => {
    const general = join(root, 'preferences.json')
    const path = join(root, 'leading-spaces.json')
    const disabled = {
      preventHeadingLeadingSpaces: false, preventBulletLeadingSpaces: false, preventNumberLeadingSpaces: false,
    }
    await writeFile(general, '{"theme":"light"}')
    await restart()
    expect(await lib.preferences()).toMatchObject(disabled)
    await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
    await lib.setPreferences({ preventHeadingLeadingSpaces: true })
    await lib.setPreferences({ preventNumberLeadingSpaces: true })
    for (const key of Object.keys(disabled))
      await expect(lib.setPreferences({ [key]: 1 as unknown as boolean })).rejects.toThrow(key)
    const settings = { ...disabled, preventHeadingLeadingSpaces: true, preventNumberLeadingSpaces: true }
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(settings)
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    await restart(join(root, 'outra-biblioteca'))
    expect(await lib.preferences()).toMatchObject(disabled)
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...settings, theme: 'light' })
  })

  it('lembra a opção do diálogo de marcador independentemente da renumeração automática', async () => {
    const numberingPath = join(root, 'list-numbering.json')
    await writeFile(numberingPath, JSON.stringify({ autoRenumberFollowing: false }))
    await restart()
    expect(await lib.preferences()).toMatchObject({ applyNumericMarkerFormatToFollowing: false, autoRenumberFollowing: false })
    await lib.setPreferences({ applyNumericMarkerFormatToFollowing: true })
    await expect(lib.setPreferences({ applyNumericMarkerFormatToFollowing: 1 as unknown as boolean })).rejects.toThrow('applyNumericMarkerFormatToFollowing')
    await restart()
    expect(await lib.preferences()).toMatchObject({ applyNumericMarkerFormatToFollowing: true, autoRenumberFollowing: false })
    expect(JSON.parse(await readFile(numberingPath, 'utf8'))).toEqual({ autoRenumberFollowing: false })
  })

  it('amplia preferências de quatro ou seis bullets e reabre a personalização dos onze níveis', async () => {
    const newLevels = ['triangle-right', 'hollow-triangle-right', 'dash', 'triangle-up', 'hollow-triangle-up']
    const legacy: ListFormat = {
      numbers: ['upper-alpha', 'ordinal', 'decimal'], bullets: ['square', 'disc', 'circle', 'hollow-square'],
      align: 'left', gapCm: 0.35,
    }
    await writeFile(join(root, 'preferences.json'), JSON.stringify({ theme: 'light', listFormat: legacy }))
    await restart()
    expect(await lib.preferences()).toMatchObject({
      theme: 'light', listFormat: { ...legacy, bullets: [...legacy.bullets, 'diamond', 'hollow-diamond', ...newLevels] },
    })
    const six: ListFormat = {
      ...legacy, bullets: ['spade', 'hollow-spade', 'club', 'hollow-club', 'heart', 'hollow-heart'],
    }
    await writeFile(join(root, 'list-format.json'), JSON.stringify({ listFormat: six }))
    await restart()
    const { listFormat } = await lib.preferences()
    expect(listFormat).toEqual({ ...six, bullets: [...six.bullets, ...newLevels] })
    listFormat.bullets[10] = 'hollow-diamond'
    await lib.setPreferences({ listFormat })
    await restart()
    expect((await lib.preferences()).listFormat).toEqual(listFormat)
  })

  it('insere o traço no 9º nível das preferências de dez bullets e desloca as duas últimas escolhas', async () => {
    const ten: ListFormat = {
      numbers: ['ordinal', 'upper-alpha', 'lower-roman'], align: 'left', gapCm: 0.45,
      bullets: ['square', 'disc', 'spade', 'heart', 'circle', 'club', 'triangle-up', 'diamond', 'hollow-club', 'hollow-heart'],
    }
    await writeFile(join(root, 'list-format.json'), JSON.stringify({ listFormat: ten }))
    await restart()
    const { listFormat } = await lib.preferences()
    expect(listFormat).toEqual({ ...ten, bullets: [...ten.bullets.slice(0, 8), 'dash', 'hollow-club', 'hollow-heart'] })
    listFormat.bullets[8] = 'hollow-square'
    await lib.setPreferences({ listFormat })
    await restart()
    expect((await lib.preferences()).listFormat).toEqual(listFormat)
  })

  it('preserva os ciclos de xadrez de seis, dez e doze níveis nas preferências, inclusive personalizados', async () => {
    const cycles: ListFormat['bullets'][] = [
      FILLED_CHESS_BULLETS, CHESS_SUIT_BULLETS, CHESS_BULLETS, CHESS_2_BULLETS,
      ['circle', 'heart', 'diamond', 'club', 'dash', 'chess-pawn'],
      ['circle', 'heart', 'diamond', 'club', 'dash', 'chess-pawn-2'],
      ['circle', 'heart', 'diamond', 'club', 'dash', 'hollow-chess-pawn', 'spade', 'heart', 'club', 'diamond'],
      ['circle', 'heart', 'diamond', 'club', 'dash', 'hollow-chess-queen-2', 'spade', 'heart', 'club', 'diamond'],
      ['circle', 'heart', 'diamond', 'club', 'dash', 'square', 'spade', 'heart', 'club', 'diamond', 'disc', 'dash'],
    ]
    for (const bullets of cycles) {
      const listFormat: ListFormat = { numbers: ['ordinal', 'upper-alpha', 'lower-roman'], align: 'left', gapCm: 0.45, bullets }
      await lib.setPreferences({ listFormat })
      expect((await lib.preferences()).listFormat).toEqual(listFormat)
      await restart()
      expect((await lib.preferences()).listFormat).toEqual(listFormat)
    }
  })

  it('mantém as cores pelo UUID da página ou caderno após mover, renomear e restaurar', async () => {
    const folder = await lib.create('notebook', null, 'Caderno')
    const other = await lib.create('notebook', null, 'Outro')
    const page = await lib.create('page', folder.id, 'Página', 'Texto original')
    const before = await lib.readPage(page.id)
    const colors = { [folder.id]: '#af745b', [page.id]: '#667aee' }
    expect((await lib.preferences()).treeIconStyle).toBe('classic')
    await lib.setPreferences({ treeIconStyle: 'folders', treeIconColors: colors })
    await expect(lib.setPreferences({ treeIconColors: { [page.id]: 'inherit' } })).rejects.toThrow()
    await expect(lib.setPreferences({ treeIconColors: { zero: '#123456' } })).rejects.toThrow()
    await lib.move(folder.id, other.id, 0)
    await lib.rename(page.id, 'Renomeada')
    await lib.remove(folder.id)
    await restart()
    expect(await lib.preferences()).toMatchObject({ treeIconStyle: 'folders', treeIconColors: colors })
    await lib.restore(folder.id, other.id)
    expect((await lib.preferences()).treeIconColors).toEqual(colors)
    expect(await lib.readPage(page.id)).toEqual(before)
    await lib.remove(folder.id)
    await lib.purgeTrash(folder.id)
    expect((await lib.preferences()).treeIconColors).toEqual({})
  })

  it('mantém os nomes alternativos por destino e as preferências de links entre sessões', async () => {
    const notebook = await lib.create('notebook', null, 'Documentos')
    const page = await lib.create('page', notebook.id, 'Edital de 2026')
    const defaults = await lib.preferences()
    expect(defaults).toMatchObject({ linkSuggestionsExplicit: true, linkSuggestionsProse: false, showLinkCounts: true, confirmExternalLinks: false })
    const linkTargetAliases = { [notebook.id]: ['Arquivo'], [page.id]: ['Edital', 'Concurso'] }
    const linkColors = { ...defaults.linkColors, dark: { internal: '#bbbb00', external: '#dd99dd' } }
    await lib.setPreferences({ openLinksOnClick: true, confirmExternalLinks: true })
    await lib.setPreferences({ linkTargetAliases, linkColors, linkSuggestionsProse: true, showLinkCounts: false })
    expect(JSON.parse(await readFile(join(root, 'links.json'), 'utf8'))).toEqual({ openLinksOnClick: true })
    await expect(lib.setPreferences({ confirmExternalLinks: 'true' as never })).rejects.toThrow('confirmExternalLinks')
    await expect(lib.setPreferences({ linkColors: { ...linkColors, dark: { ...linkColors.dark, internal: 'inherit' } } }))
      .rejects.toThrow('linkColors')
    await expect(lib.setPreferences({ linkTargetAliases: { [page.id]: [' '] } })).rejects.toThrow('linkTargetAliases')
    await lib.rename(page.id, 'Edital atualizado')
    await lib.remove(notebook.id)
    await restart()
    expect(await lib.preferences()).toMatchObject({ linkColors, linkTargetAliases, linkSuggestionsProse: true, showLinkCounts: false, confirmExternalLinks: true })
    await lib.restore(notebook.id, null)
    expect((await lib.preferences()).linkTargetAliases).toEqual(linkTargetAliases)
    await lib.remove(notebook.id)
    await lib.purgeTrash(notebook.id)
    expect((await lib.preferences()).linkTargetAliases).toEqual({})
  })

  it('ativa links automáticos da web por padrão e salva a escolha separadamente dos links antigos', async () => {
    const path = join(root, 'links.json')
    const legacy = JSON.stringify({ openLinksOnClick: true })
    await writeFile(path, legacy)
    await restart()
    expect(await lib.preferences()).toMatchObject({ openLinksOnClick: true, autoLinkWebUrls: true })
    await expect(lib.setPreferences({ autoLinkWebUrls: 'false' as never })).rejects.toThrow('autoLinkWebUrls')
    await lib.setPreferences({ autoLinkWebUrls: false, theme: 'light' })
    expect(await readFile(path, 'utf8')).toBe(legacy)
    expect(JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))).not.toHaveProperty('autoLinkWebUrls')
    expect(JSON.parse(await readFile(join(root, 'web-url-linking.json'), 'utf8'))).toEqual({ autoLinkWebUrls: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ openLinksOnClick: true, autoLinkWebUrls: false })
  })

  it('oferece revisão ao renomear por padrão e lembra a escolha sem alterar os arquivos de links antigos', async () => {
    expect((await lib.preferences()).reviewLinksOnRename).toBe(true)
    const path = join(root, 'link-preferences.json')
    const legacy = JSON.stringify({ showLinkCounts: false })
    await writeFile(path, legacy)
    await restart()
    expect(await lib.preferences()).toMatchObject({ showLinkCounts: false, reviewLinksOnRename: true })
    await expect(lib.setPreferences({ reviewLinksOnRename: 'false' as never })).rejects.toThrow('reviewLinksOnRename')
    await lib.setPreferences({ reviewLinksOnRename: false, theme: 'light' })
    expect(await readFile(path, 'utf8')).toBe(legacy)
    expect(JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))).not.toHaveProperty('reviewLinksOnRename')
    expect(JSON.parse(await readFile(join(root, 'link-rename-review.json'), 'utf8'))).toEqual({ reviewLinksOnRename: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ showLinkCounts: false, reviewLinksOnRename: false })
  })

  it('conta citações do destino por padrão e lembra o total escolhido mesmo com os números ocultos', async () => {
    expect(await lib.preferences()).toMatchObject({ showLinkCounts: true, linkCountMode: 'destination' })
    const oldPath = join(root, 'link-preferences.json')
    const oldSettings = JSON.stringify({ showLinkCounts: false, linkSuggestionsProse: false })
    await writeFile(oldPath, oldSettings)
    await restart()
    expect(await lib.preferences()).toMatchObject({ showLinkCounts: false, linkCountMode: 'destination' })
    await lib.setPreferences({ linkCountMode: 'library' })
    expect(await readFile(oldPath, 'utf8')).toBe(oldSettings)
    await expect(lib.setPreferences({ linkCountMode: 'invalid' as never })).rejects.toThrow('linkCountMode')
    await restart()
    expect(await lib.preferences()).toMatchObject({ linkCountMode: 'library', showLinkCounts: false, linkSuggestionsProse: false })
    await lib.setPreferences({ showLinkCounts: true })
    expect((await lib.preferences()).linkCountMode).toBe('library')
  })

  it('isola a aparência quando uma versão anterior usa o mesmo perfil e grava as preferências gerais', async () => {
    const file = join(root, 'preferences.json')
    const iconsFile = join(root, 'library-icons.json')
    const id = (await lib.preferences()).lastPageId!
    const treeIconColors = { [id]: '#125abf' }
    await lib.setPreferences({ theme: 'light', treeIconColors, treeIconStyle: 'folders' })
    const legacy = JSON.parse(await readFile(file, 'utf8'))
    expect(legacy).not.toHaveProperty('treeIconStyle')
    expect(legacy).not.toHaveProperty('treeIconColors')
    const appearance = await readFile(iconsFile, 'utf8')
    // A previous release loads this file, updates a known key and rewrites it.
    await writeFile(file, JSON.stringify({ ...legacy, theme: 'dark' }))
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'dark', treeIconStyle: 'folders', treeIconColors })
    await lib.setPreferences({ showPageName: false })
    expect(await readFile(iconsFile, 'utf8')).toBe(appearance)
    // A corrupt sidecar has its own recovery, independent of the older profile.
    await writeFile(iconsFile, '{')
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'dark', showPageName: false, treeIconStyle: 'folders', treeIconColors })
    expect(await readFile(iconsFile, 'utf8')).toBe(appearance)
    expect((await readdir(root)).some(name => name.startsWith('library-icons.invalid-'))).toBe(true)
  })

  it('permite ocultar só o símbolo da nota aberta sem alterar o destaque nem os ícones antigos', async () => {
    const icons = JSON.stringify({ treeIconStyle: 'folders' })
    await writeFile(join(root, 'library-icons.json'), icons)
    await restart()
    expect(await lib.preferences()).toMatchObject({ highlightCurrentPage: true, showCurrentPageIcon: true })
    await lib.setPreferences({ showCurrentPageIcon: false })
    await expect(lib.setPreferences({ showCurrentPageIcon: 1 as never })).rejects.toThrow('showCurrentPageIcon')
    await restart()
    expect(await lib.preferences()).toMatchObject({ highlightCurrentPage: true, showCurrentPageIcon: false })
    expect(await readFile(join(root, 'library-icons.json'), 'utf8')).toBe(icons)
  })

  it('lembra a ocultação automática das barras do painel e das horizontais de forma independente', async () => {
    const general = join(root, 'preferences.json')
    const previous = JSON.stringify({ theme: 'light' })
    const defaults = { autoHideLibraryScrollbars: true, autoHideHorizontalScrollbars: true }
    expect(await lib.preferences()).toMatchObject(defaults)
    await writeFile(general, previous)
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...defaults, theme: 'light' })
    await lib.setPreferences({ autoHideLibraryScrollbars: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ autoHideLibraryScrollbars: false, autoHideHorizontalScrollbars: true })
    await lib.setPreferences({ autoHideHorizontalScrollbars: false })
    await expect(lib.setPreferences({ autoHideLibraryScrollbars: 1 as never })).rejects.toThrow('autoHideLibraryScrollbars')
    await expect(lib.setPreferences({ autoHideHorizontalScrollbars: 'false' as never })).rejects.toThrow('autoHideHorizontalScrollbars')
    const visible = { autoHideLibraryScrollbars: false, autoHideHorizontalScrollbars: false }
    expect(JSON.parse(await readFile(join(root, 'scrollbars.json'), 'utf8'))).toEqual(visible)
    expect(await readFile(general, 'utf8')).toBe(previous)
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...visible, theme: 'light' })
  })

  it('preserva as preferências anteriores se a gravação combinada de ícones, colagem e tema falhar', async () => {
    const id = (await lib.preferences()).lastPageId!
    const treeIconColors = { [id]: '#ee7777' }
    await lib.setPreferences({ theme: 'light', treeIconColors })
    const originalRename = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).rename
    vi.mocked(rename).mockImplementation(async (from, to) => {
      if (to === join(root, 'preferences.json')) throw Error('Ocupado')
      await originalRename(from, to)
    })
    try {
      await expect(lib.setPreferences({ theme: 'dark', pasteYoutubeCards: false, treeIconStyle: 'folders', treeIconColors: {} })).rejects.toThrow('Ocupado')
    } finally {
      vi.mocked(rename).mockImplementation(originalRename)
    }
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', treeIconColors, treeIconStyle: 'classic', pasteYoutubeCards: true })
  })

  it('guarda seções recolhidas por nota e revisão, inclusive ao restaurar da lixeira', async () => {
    const markdown = '# Primeiro\n\n## Segundo\n\nCorpo\n'
    const page = await lib.create('page', null, 'Seções', markdown)
    const other = await lib.create('page', null, 'Outra nota', markdown)
    const { revision } = await lib.readPage(page.id)
    await lib.saveHeadingFolds(page.id, revision, [0, 10])
    await expect(lib.saveHeadingFolds(page.id, revision, [-1])).rejects.toThrow()
    await lib.remove(page.id)
    await restart()
    await lib.restore(page.id, null)
    expect(await lib.readPage(page.id)).toMatchObject({ markdown, revision, headingFolds: [0, 10] })
    expect((await lib.readPage(other.id)).headingFolds).toBeUndefined()

    await writeFile(join(root, 'pages', page.id + '.md'), '# Novo\n\nTexto externo\n')
    const external = await lib.readPage(page.id)
    expect(external.headingFolds).toBeUndefined()
    await lib.saveHeadingFolds(page.id, external.revision, [0])
    await lib.saveHeadingFolds(page.id, revision, [])
    expect((await lib.readPage(page.id)).headingFolds).toEqual([0])
    await lib.saveHeadingFolds(page.id, external.revision, [])
    expect((await lib.readPage(page.id)).headingFolds).toBeUndefined()
  })

  it('abre dobras antigas e preserva os limites novos só na revisão correspondente', async () => {
    const markdown = '# Primeiro\n\n## Segundo\n\nCorpo\n\nFora\n'
    const page = await lib.create('page', null, 'Seções', markdown)
    const { revision } = await lib.readPage(page.id)
    await lib.saveHeadingFolds(page.id, revision, [0, 10])
    await lib.close()
    const legacy = new DatabaseSync(join(root, 'library.sqlite'))
    try { legacy.exec('ALTER TABLE heading_folds DROP COLUMN endPosition') }
    finally { legacy.close() }
    lib = await Library.open(root)
    const previous = await lib.readPage(page.id)
    expect(previous.headingFolds).toEqual([0, 10])
    expect(previous.headingFoldEnds).toBeUndefined()

    const boundaries = { 0: 26, 10: 26 }
    await lib.saveHeadingFolds(page.id, revision, [10, 0], boundaries)
    const invalidEnds: Record<number, number>[] = [{ 1: 26 }, { 10: 10 }, { 0: -1 }, { 10: 11.5 }]
    for (const ends of invalidEnds)
      await expect(lib.saveHeadingFolds(page.id, revision, [0, 10], ends)).rejects.toThrow()
    await restart()
    expect(await lib.readPage(page.id)).toMatchObject({
      markdown, revision, headingFolds: [0, 10], headingFoldEnds: boundaries,
    })
    await lib.saveHeadingFolds(page.id, revision, [0])
    expect((await lib.readPage(page.id)).headingFoldEnds).toBeUndefined()
    await lib.saveHeadingFolds(page.id, revision, [0, 10], boundaries)
    await writeFile(join(root, 'pages', page.id + '.md'), '# Novo\n\nOutro corpo\n')
    const external = await lib.readPage(page.id)
    expect(external.headingFolds).toBeUndefined()
    expect(external.headingFoldEnds).toBeUndefined()
  })

  it('preserva as preferências dos títulos ao retirar a antiga opção de listas', async () => {
    const general = join(root, 'preferences.json')
    const controls = join(root, 'fold-controls.json')
    const previous = JSON.stringify({ theme: 'light' })
    await writeFile(general, previous)
    await restart()
    expect(await lib.preferences()).toMatchObject({ showHeadingFoldControls: true, foldControlsOnHover: true })
    await lib.setPreferences({ showHeadingFoldControls: false })
    await writeFile(controls, JSON.stringify({ showListFoldControls: true, foldControlsOnHover: false }))
    await restart()
    expect(lib.preferenceWarning).toBeNull()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', showHeadingFoldControls: false, foldControlsOnHover: false })
    expect(await lib.preferences()).not.toHaveProperty('showListFoldControls')
    expect(await lib.portableSettings()).not.toContain('showListFoldControls')
    expect(JSON.parse(await readFile(controls, 'utf8'))).toEqual({ foldControlsOnHover: false })
    await lib.setPreferences({ foldControlsOnHover: true })
    for (const key of ['showHeadingFoldControls', 'foldControlsOnHover'])
      await expect(lib.setPreferences({ [key]: 1 })).rejects.toThrow(key)
    await expect(lib.setPreferences({ showListFoldControls: true } as never)).rejects.toThrow('showListFoldControls')
    expect(JSON.parse(await readFile(join(root, 'heading-folds.json'), 'utf8'))).toEqual({ showHeadingFoldControls: false })
    expect(JSON.parse(await readFile(controls, 'utf8'))).toEqual({ foldControlsOnHover: true })
    expect(await readFile(general, 'utf8')).toBe(previous)
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', showHeadingFoldControls: false, foldControlsOnHover: true })
  })

  it('migra a antiga opção de listas embutida nas preferências gerais sem restaurar padrões', async () => {
    const general = join(root, 'preferences.json')
    const settings = { theme: 'light', showHeadingFoldControls: false, foldControlsOnHover: false }
    await writeFile(general, JSON.stringify({ ...settings, showListFoldControls: false }))
    await restart()
    expect(lib.preferenceWarning).toBeNull()
    expect(await readFile(general, 'utf8')).not.toContain('showListFoldControls')
    await restart()
    expect(await lib.preferences()).toMatchObject(settings)
  })

  it('libera o antigo Ctrl+T do rodapé e mantém os atalhos personalizados ou removidos', async () => {
    await lib.setPreferences({ shortcuts: { insertFootnote: 'Ctrl+t', link: 'Alt+k' } })
    await restart()
    expect((await lib.preferences()).shortcuts).toEqual({ link: 'Alt+k' })
    for (const insertFootnote of ['Alt+r', '']) {
      await lib.setPreferences({ shortcuts: { insertFootnote } })
      await restart()
      expect((await lib.preferences()).shortcuts).toEqual({ insertFootnote })
    }
    const confirmed = { insertFootnote: 'Ctrl+t', expandSelection: '', tableExpandRow: '',
      'replaced.expandSelection': 'Ctrl+t', 'replaced.tableExpandRow': 'Ctrl+t' }
    await lib.setPreferences({ shortcuts: confirmed })
    await restart()
    expect((await lib.preferences()).shortcuts).toEqual(confirmed)
  })

  it('persiste o modo noturno e suas opções sem alterar o tema, a proteção da nota ou o Markdown', async () => {
    const general = join(root, 'preferences.json')
    const file = join(root, 'night-mode.json')
    await writeFile(general, '{"theme":"light"}')
    await restart()
    const initial = { nightMode: false, nightPreserveImages: true, nightMonochrome: false, nightScope: 'all' }
    expect(await lib.preferences()).toMatchObject(initial)
    const { id } = await lib.create('page', null, 'Exemplo', 'Texto com ==destaque==.')
    const before = await lib.readPage(id)
    await lib.setPreferences({ readOnlyPageIds: [id] })
    const flags = { nightMode: true, nightPreserveImages: false, nightMonochrome: true }
    const changed = { ...flags, nightScope: 'notes' } as const
    await lib.setPreferences(changed)
    for (const key of Object.keys(changed))
      await expect(lib.setPreferences({ [key]: 'true' })).rejects.toThrow(key)
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ ...flags, nightPdf: false })
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...changed, theme: 'light', readOnlyPageIds: [id] })
    await lib.setPreferences({ readOnlyPageIds: [], theme: 'dark' })
    expect(await lib.preferences()).toMatchObject(changed)
    await lib.setPreferences({ nightMode: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...changed, nightMode: false, theme: 'dark', readOnlyPageIds: [] })
    expect(await lib.readPage(id)).toEqual(before)
  })

  it('preserva a escolha anterior de PDFs e lembra o modo exclusivo mesmo quando desligado', async () => {
    const mode = join(root, 'night-mode.json')
    const scope = join(root, 'night-scope.json')
    const flags = { nightMode: false, nightPreserveImages: false, nightMonochrome: true }
    for (const nightPdf of [true, false]) {
      const saved = JSON.stringify({ ...flags, nightPdf })
      await writeFile(mode, saved)
      await restart()
      const prefs = await lib.preferences()
      expect(lib.preferenceWarning).toBeNull()
      expect(prefs).toMatchObject({ ...flags, nightScope: nightPdf ? 'all' : 'notes' })
      expect(prefs).not.toHaveProperty('nightPdf')
      expect(await readFile(mode, 'utf8')).toBe(saved)
    }
    await lib.setPreferences({ nightScope: 'pdf' })
    expect(JSON.parse(await readFile(mode, 'utf8'))).toEqual({ ...flags, nightPdf: true })
    expect(JSON.parse(await readFile(scope, 'utf8'))).toEqual({ nightScope: 'pdf' })
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...flags, nightScope: 'pdf' })
    await lib.setPreferences({ nightScope: 'all' })
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...flags, nightScope: 'all' })
  })

  it('recupera o escopo noturno inválido sem descartar a configuração das imagens', async () => {
    await lib.setPreferences({ nightScope: 'pdf', nightPreserveImages: false })
    await writeFile(join(root, 'night-scope.json'), '{"nightScope":"all-files"}')
    await restart()
    expect(lib.preferenceWarning).toContain('night-scope.json')
    expect(await lib.preferences()).toMatchObject({ nightScope: 'pdf', nightPreserveImages: false })
  })

  it('respeita a desativação de PDFs feita em uma versão anterior e limpa a exceção antiga', async () => {
    await lib.setPreferences({ nightScope: 'pdf' })
    const mode = join(root, 'night-mode.json')
    await writeFile(mode, '{"nightPdf":false}')
    await restart()
    expect((await lib.preferences()).nightScope).toBe('notes')
    await writeFile(mode, '{"nightPdf":true}')
    await restart()
    expect((await lib.preferences()).nightScope).toBe('all')
  })

  it('guarda o modo somente leitura por nota, inclusive ao restaurar da lixeira, sem mudar o Markdown', async () => {
    const general = join(root, 'preferences.json')
    const file = join(root, 'read-only-pages.json')
    await writeFile(general, '{"theme":"light"}')
    await restart()
    expect((await lib.preferences()).readOnlyPageIds).toEqual([])
    const folder = await lib.create('notebook', null, 'Arquivo')
    const a = await lib.create('page', folder.id, 'A', 'Texto')
    const b = await lib.create('page', null, 'B')
    const before = await lib.readPage(a.id)
    await lib.setPreferences({ readOnlyPageIds: [a.id, folder.id, randomUUID()] })
    for (const ids of [[a.id, a.id], ['inválido']])
      await expect(lib.setPreferences({ readOnlyPageIds: ids })).rejects.toThrow('readOnlyPageIds')
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ readOnlyPageIds: [a.id] })
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    await lib.remove(folder.id)
    await restart()
    expect((await lib.preferences()).readOnlyPageIds).toEqual([a.id])
    await lib.setPreferences({ readOnlyPageIds: [a.id, b.id] })
    await lib.restore(folder.id, null)
    expect((await lib.preferences()).readOnlyPageIds).toEqual([a.id, b.id])
    expect(await lib.readPage(a.id)).toEqual(before)
    await lib.remove(b.id)
    await lib.purgeTrash(b.id)
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ readOnlyPageIds: [a.id] })
    await lib.setPreferences({ readOnlyPageIds: [] })
    await restart()
    expect((await lib.preferences()).readOnlyPageIds).toEqual([])
  })

  it('verifica o modo na fila de gravação e impede mudanças de conteúdo, data no Markdown e nome', async () => {
    const { id } = await lib.create('page', null, 'Consulta', 'Texto para consultar')
    const other = await lib.create('page', null, 'Rascunho', 'Outra nota')
    const original = await lib.readPage(id)
    const file = join(root, 'pages', id + '.md')
    const bytes = await readFile(file)
    const lock = lib.setPreferences({ readOnlyPageIds: [id], includePageDateInMarkdown: true })
    const queued = lib.savePage(id, 'Gravação tardia', original.revision)
    await lock
    await expect(queued).rejects.toThrow('somente leitura')
    await restart()
    await expect(lib.savePage(id, null, original.revision)).rejects.toThrow('somente leitura')
    await expect(lib.savePage(id, '', original.revision, true)).rejects.toThrow('somente leitura')
    await expect(lib.rename(id, 'Nome novo')).rejects.toThrow('somente leitura')
    await lib.rename(other.id, 'Outra')
    await lib.savePage(other.id, 'Editada', (await lib.readPage(other.id)).revision)
    expect((await lib.readPage(other.id)).markdown).toBe('Editada')
    expect((await lib.list()).find(item => item.id === id)?.name).toBe('Consulta')
    expect(await readFile(file)).toEqual(bytes)
    expect(await lib.readPage(id)).toEqual(original)
    await lib.setPreferences({ readOnlyPageIds: [] })
    await lib.rename(id, 'Nome novo')
    await lib.savePage(id, 'Edição intencional', original.revision)
    expect((await lib.readPage(id)).markdown).toBe('Edição intencional')
    expect((await lib.list()).find(item => item.id === id)?.name).toBe('Nome novo')
  })

  it('inclui o modo somente leitura no backup e recupera a escolha após falha no arquivo local', async () => {
    const name = 'read-only-pages.json'
    const readOnlyPageIds = [(await lib.preferences()).lastPageId!]
    await lib.setPreferences({ readOnlyPageIds })
    const capture = await lib.captureBackup(new AbortController().signal)
    try {
      expect(JSON.parse(await readFile(join(capture.directory, name), 'utf8'))).toEqual({ readOnlyPageIds })
      const copy = await Library.open(capture.directory)
      try {
        expect((await copy.preferences()).readOnlyPageIds).toEqual(readOnlyPageIds)
        await expect(copy.rename(readOnlyPageIds[0], 'Teste')).rejects.toThrow('somente leitura')
      } finally { await copy.close() }
    } finally { await capture.dispose() }
    await writeFile(join(root, name), '{"readOnlyPageIds":false}')
    await restart()
    expect(lib.preferenceWarning).toContain(name)
    expect((await lib.preferences()).readOnlyPageIds).toEqual(readOnlyPageIds)
  })

  it('guarda as preferências dos rodapés e conserva apenas páginas disponíveis como destinos', async () => {
    const previous = JSON.stringify({ theme: 'light' })
    await writeFile(join(root, 'preferences.json'), previous)
    await restart()
    expect(await lib.preferences()).toMatchObject({ enableFootnotes: true, footnoteCopyPageIds: [] })
    const folder = await lib.create('notebook', null, 'Referências')
    const a = await lib.create('page', folder.id, 'A')
    const b = await lib.create('page', folder.id, 'B')
    await lib.setPreferences({ enableFootnotes: false, footnoteCopyPageIds: [b.id, folder.id, randomUUID(), a.id] })
    await expect(lib.setPreferences({ footnoteCopyPageIds: [a.id, a.id] })).rejects.toThrow('footnoteCopyPageIds')
    expect(await readFile(join(root, 'preferences.json'), 'utf8')).toBe(previous)
    await restart()
    expect(await lib.preferences()).toMatchObject({ enableFootnotes: false, footnoteCopyPageIds: [b.id, a.id] })
    await lib.remove(b.id)
    expect((await lib.preferences()).footnoteCopyPageIds).toEqual([a.id])
  })

  it('lembra por biblioteca a escolha entre nota e biblioteca sem gravar o termo ou os filtros', async () => {
    const general = join(root, 'preferences.json')
    await writeFile(general, '{"theme":"light"}')
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', searchScope: 'page' })
    await lib.setPreferences({ searchScope: 'library' })
    await expect(lib.setPreferences({ searchScope: 'tabs' as never })).rejects.toThrow('searchScope')
    expect(JSON.parse(await readFile(join(root, 'search-preferences.json'), 'utf8'))).toEqual({ searchScope: 'library' })
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    await restart(join(root, 'outra-biblioteca'))
    expect((await lib.preferences()).searchScope).toBe('page')
    await restart()
    expect((await lib.preferences()).searchScope).toBe('library')
    await lib.setPreferences({ searchScope: 'page' })
    await restart()
    expect((await lib.preferences()).searchScope).toBe('page')
  })

  it('persiste as opções de avanço por quadro com as preferências de velocidade', async () => {
    const general = join(root, 'preferences.json')
    await writeFile(general, '{"theme":"light"}')
    await restart()
    expect(await lib.preferences()).toMatchObject({ rememberMediaSpeed: false, mediaFrameKeys: 'brackets', mediaFrameWheel: 'off' })
    for (const mediaFrameKeys of ['off', 'brackets', 'auto', 'shift', 'punctuation'] as const)
      await lib.setPreferences({ mediaFrameKeys })
    for (const mediaFrameWheel of ['normal', 'off', 'inverted'] as const) await lib.setPreferences({ mediaFrameWheel })
    await lib.setPreferences({ rememberMediaSpeed: true })
    const expected = { rememberMediaSpeed: true, mediaFrameKeys: 'punctuation', mediaFrameWheel: 'inverted' }
    await expect(lib.setPreferences({ rememberMediaSpeed: 'true' as never })).rejects.toThrow('rememberMediaSpeed')
    await expect(lib.setPreferences({ mediaFrameKeys: 'normal' as never })).rejects.toThrow('mediaFrameKeys')
    await expect(lib.setPreferences({ mediaFrameWheel: true as never })).rejects.toThrow('mediaFrameWheel')
    expect(JSON.parse(await readFile(join(root, 'media-controls.json'), 'utf8'))).toEqual(expected)
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    await restart()
    expect(await lib.preferences()).toMatchObject(expected)
  })

  it('guarda a velocidade por mídia apenas quando a preferência está ativada', async () => {
    const address = 'https://example.org/video.mp4'
    const youtube = 'https://youtu.be/M7lc1UVf-VE?t=191'
    expect(await lib.mediaSpeed(address, 2)).toBeNull()
    await lib.setPreferences({ rememberMediaSpeed: true })
    expect(await lib.mediaSpeed(address)).toBeNull()
    const previous = await lib.backupMetadataDigest()
    expect(await lib.mediaSpeed(address + '#t=5', 0.1)).toBe(0.1)
    expect(await lib.backupMetadataDigest()).not.toEqual(previous)
    expect(await lib.mediaSpeed(youtube, 4)).toBe(4)
    expect(await lib.mediaSpeed('https://www.youtube.com/watch?v=M7lc1UVf-VE')).toBe(4)
    for (const bad of [0, 0.09, 4.01, Infinity, NaN, null, '2'])
      await expect(lib.mediaSpeed(address, bad as number)).rejects.toThrow()
    for (const bad of ['https://example.org/page', '../assets/not-an-asset.webp', 'file:///tmp/file.gif'])
      await expect(lib.mediaSpeed(bad, 1)).rejects.toThrow()
    await lib.setPreferences({ rememberMediaSpeed: false })
    expect(await lib.mediaSpeed(address)).toBeNull()
    expect(await lib.mediaSpeed(address, 1.5)).toBeNull()
    await restart()
    expect(await lib.mediaSpeed(address)).toBeNull()
    await lib.setPreferences({ rememberMediaSpeed: true })
    expect(await lib.mediaSpeed(address)).toBe(0.1)
    expect(await lib.mediaSpeed(youtube)).toBe(4)
    expect(await lib.mediaSpeed(address, 1)).toBe(1)
    await restart()
    expect(await lib.mediaSpeed(address)).toBe(1)
  })

  it('preserva marcadores da tabela anterior e aceita milésimos para arquivos', async () => {
    const filename = randomUUID() + '.webm'
    const src = '../assets/' + filename
    await writeFile(join(root, 'assets', filename), 'Gravação')
    const [first, second] = [randomUUID(), randomUUID()]
    const db = new DatabaseSync(join(root, 'library.sqlite'))
    try {
      db.exec(`
        DROP TABLE media_bookmarks;
        CREATE TABLE media_bookmarks (
          id TEXT PRIMARY KEY, source TEXT NOT NULL, seconds INTEGER NOT NULL CHECK(seconds >= 0),
          title TEXT NOT NULL CHECK(length(title) <= 200)
        ) STRICT;
        CREATE INDEX bookmarks_by_source ON media_bookmarks(source,seconds);
      `)
      const insert = db.prepare('INSERT INTO media_bookmarks(id,source,seconds,title) VALUES(?,?,?,?)')
      insert.run(first, src, 1, 'A')
      insert.run(second, src, 1, 'B')
    } finally { db.close() }
    await restart()
    expect(await lib.mediaBookmarks(src)).toEqual([
      { id: first, seconds: 1, title: 'A' }, { id: second, seconds: 1, title: 'B' },
    ])
    const saved = await lib.mediaBookmarks(src, { type: 'edit', id: first, seconds: 1.001, title: 'Quadro' })
    expect(saved[1]).toEqual({ id: first, seconds: 1.001, title: 'Quadro' })
    await restart()
    expect(await lib.mediaBookmarks(src)).toEqual(saved)
    const add = { type: 'add', seconds: 1.5, title: 'Trecho' } as const
    for (const value of ['https://youtu.be/M7lc1UVf-VE', 'https://open.spotify.com/episode/7makk4oTQel546B0PZlDM5'])
      await expect(lib.mediaBookmarks(value, add)).rejects.toThrow()
    await expect(lib.mediaBookmarks(src, { ...add, seconds: 1.0001 })).rejects.toThrow()
  })

  it('lembra marcadores e velocidade em animações e arquivos sem misturar as fontes', async () => {
    await lib.setPreferences({ rememberMediaSpeed: true })
    const sources = ['https://media.tumblr.com/x.gifv', 'https://example.org/imagem?format=webp',
      'https://example.org/clip.gif', 'https://example.org/aula.mp4', 'https://example.org/teste.mp3']
    for (const ext of ['gif', 'webp', 'mp4']) {
      const filename = randomUUID() + '.' + ext
      await writeFile(join(root, 'assets', filename), 'Arquivo')
      sources.push('../assets/' + filename)
    }
    for (const [i, src] of sources.entries()) {
      await lib.mediaSpeed(src, 1 + i / 10)
      await lib.mediaBookmarks(src, { type: 'add', seconds: i + 0.034, title: src })
    }
    await restart()
    for (const [i, src] of sources.entries()) {
      expect(await lib.mediaSpeed(src)).toEqual(1 + i / 10)
      expect(await lib.mediaBookmarks(src)).toMatchObject([{ title: src, seconds: i + 0.034 }])
    }
  })

  it('compartilha os marcadores do vídeo entre trechos sem alterar a nota nem as posições de retomada', async () => {
    const url = 'https://youtu.be/M7lc1UVf-VE?t=191'
    const sameVideo = 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=5m'
    const { id } = await lib.create('page', null, 'Aula', url)
    await lib.saveYoutubePositions(id, { 'M7lc1UVf-VE@191:0': 245 })
    await lib.setPreferences({ readOnlyPageIds: [id] })
    const before = await lib.readPage(id)
    const [[part], all] = await Promise.all([
      lib.mediaBookmarks(url, { type: 'add', seconds: 191, title: '  Exemplo  ' }),
      lib.mediaBookmarks(sameVideo, { type: 'add', seconds: 0, title: '' }),
    ])
    expect(part).toEqual({ id: expect.any(String), seconds: 191, title: 'Exemplo' })
    expect(all).toEqual([{ id: expect.any(String), seconds: 0, title: '' }, part])
    await restart()
    expect(await lib.mediaBookmarks('https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?start=15')).toEqual(all)
    const changed = await lib.mediaBookmarks(url, { type: 'edit', id: all[0].id, seconds: 420, title: 'Conclusão' })
    expect(changed).toEqual([part, { id: all[0].id, seconds: 420, title: 'Conclusão' }])
    expect(await lib.mediaBookmarks(sameVideo, { type: 'remove', id: part.id })).toEqual([changed[1]])
    await expect(lib.mediaBookmarks(url, { type: 'edit', id: part.id, seconds: 7, title: 'Atrasada' })).rejects.toThrow()
    expect(await lib.readPage(id)).toEqual(before)
    await lib.remove(id)
    await lib.purgeTrash(id)
    expect(await lib.mediaBookmarks(url)).toEqual([changed[1]])
  })

  it('vincula os marcadores ao episódio, arquivo local ou endereço direto da mídia', async () => {
    const id = '7makk4oTQel546B0PZlDM5'
    const filename = randomUUID() + '.mkv'
    const asset = '../assets/' + filename
    await writeFile(join(root, 'assets', filename), 'Gravação')
    const add = { type: 'add', seconds: 24, title: 'Teste' } as const
    const spotify = await lib.mediaBookmarks('https://open.spotify.com/intl-pt/episode/' + id + '?t=15', add)
    const local = await lib.mediaBookmarks(asset, add)
    const remote = await lib.mediaBookmarks('https://EXAMPLE.org/aula.mp3?v=1#t=30', add)
    await restart()
    expect(await lib.mediaBookmarks('https://open.spotify.com/embed/episode/' + id)).toEqual(spotify)
    expect(await lib.mediaBookmarks(asset + '#t=11')).toEqual(local)
    expect(await lib.mediaBookmarks('https://example.org/aula.mp3?v=1')).toEqual(remote)
    expect(await lib.mediaBookmarks('https://example.org/aula.mp3?v=2')).toEqual([])
    await expect(lib.mediaBookmarks(asset, { type: 'remove', id: remote[0].id })).rejects.toThrow()
    await expect(lib.mediaBookmarks(asset, { type: 'edit', id: spotify[0].id, seconds: 25, title: '' })).rejects.toThrow()
    expect(await lib.mediaBookmarks(asset)).toEqual(local)
    expect(await lib.mediaBookmarks('https://example.org/aula.mp3?v=1#t=11,29')).toEqual(remote)
  })

  it('rejeita origens e ações inválidas sem perder os marcadores anteriores', async () => {
    const src = 'https://youtu.be/M7lc1UVf-VE'
    const add = { type: 'add', seconds: 1, title: 'x'.repeat(200) } as const
    const saved = await lib.mediaBookmarks(src, add)
    for (const bad of [null, {}, 'file:///tmp/a.mp3', '../assets/../a.mp4', '../assets/' + randomUUID() + '.pdf',
      '../assets/' + randomUUID() + '.mp4', 'https://example.org/article', 'https://user@example.org/a.mp3',
      'https://www.youtube.com.evil.test/watch?v=M7lc1UVf-VE', 'https://open.spotify.com/track/7makk4oTQel546B0PZlDM5'])
      await expect(lib.mediaBookmarks(bad as string, add)).rejects.toThrow()
    for (const bad of [null, [], { type: 'clear' }, { type: 'remove' }, { type: 'edit', id: 'inválido', seconds: 1, title: '' },
      ...[-1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, '60'].map(seconds => ({ ...add, seconds })),
      ...['x'.repeat(201), 'abc\0def', '\ud800', 123, null].map(title => ({ ...add, title }))])
      await expect(lib.mediaBookmarks(src, bad as never)).rejects.toThrow()
    expect(await lib.mediaBookmarks(src)).toEqual(saved)
  })

  it('mantém os pontos dos vídeos por página e ocorrência ao reabrir e restaurar da lixeira', async () => {
    const id = (await lib.preferences()).lastPageId!
    const before = await lib.readPage(id)
    const other = (await lib.list()).find(item => item.kind === 'page' && item.id !== id)!
    const first = 'M7lc1UVf-VE:0'
    const second = 'M7lc1UVf-VE:1'
    await lib.saveYoutubePositions(id, { [first]: 72, [second]: 245 })
    await lib.saveYoutubePositions(other.id, { [first]: 33 })
    await expect(lib.saveYoutubePositions(id, { [first]: 9, [second]: -1 })).rejects.toThrow()
    await lib.remove(id)
    await restart()
    await lib.restore(id, other.parentId)
    const saved = await lib.readPage(id)
    expect(saved.youtubePositions).toEqual({ [first]: 72, [second]: 245 })
    expect(saved.markdown).toBe(before.markdown)
    expect(saved.revision).toBe(before.revision)
    expect((await lib.readPage(other.id)).youtubePositions).toEqual({ [first]: 33 })
    await lib.saveYoutubePositions(id, { [second]: 0 })
    expect((await lib.readPage(id)).youtubePositions).toEqual({ [first]: 72 })
    await lib.remove(id)
    await lib.purgeTrash(id)
    // Closing a player can send its last timestamp after deletion.
    await lib.saveYoutubePositions(id, { [first]: 88 })
    const db = new DatabaseSync(join(root, 'library.sqlite'))
    try {
      expect(db.prepare('SELECT card FROM youtube_positions WHERE pageId=?').all(id)).toEqual([])
    } finally { db.close() }
  })

  it('guarda o progresso de trechos separadamente e mantém o arquivo geral compatível com cartões antigos', async () => {
    const id = (await lib.preferences()).lastPageId!
    const other = (await lib.list()).find(node => node.kind === 'page' && node.id !== id)!.id
    const legacy = 'M7lc1UVf-VE:0'
    const timed = 'M7lc1UVf-VE@191:0'
    const later = 'M7lc1UVf-VE@420:0'
    const expandedYoutubeCards = { [id]: timed, [other]: legacy }
    await lib.saveYoutubePositions(id, { [legacy]: 51, [timed]: 505, [later]: 459 })
    await lib.setPreferences({ expandedYoutubeCards })
    await restart()
    expect((await lib.preferences()).expandedYoutubeCards).toEqual(expandedYoutubeCards)
    expect(JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8')).expandedYoutubeCards).toEqual({ [other]: legacy })
    await lib.saveYoutubePositions(id, { [timed]: 0 })
    await lib.setPreferences({ expandedYoutubeCards: { [id]: legacy } })
    await restart()
    expect((await lib.preferences()).expandedYoutubeCards).toEqual({ [id]: legacy })
    expect((await lib.readPage(id)).youtubePositions).toEqual({ [legacy]: 51, [later]: 459 })
    for (const bad of ['@0:0', '@-1:0', '@03:0', '@9007199254740992:0', '@1s:0', '@191:-1']) {
      const key = 'M7lc1UVf-VE' + bad
      await expect(lib.saveYoutubePositions(id, { [key]: 5 })).rejects.toThrow()
      await expect(lib.setPreferences({ expandedYoutubeCards: { [id]: key } })).rejects.toThrow()
    }
  })

  it('migra a preferência antiga de clique no YouTube sem perder as demais escolhas', async () => {
    await writeFile(join(root, 'preferences.json'), JSON.stringify({ theme: 'light', openYoutubeOnClick: true }))
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', resumeYoutubeOnReturn: false })
    await lib.setPreferences({ resumeYoutubeOnReturn: true })
    await restart()
    expect((await lib.preferences()).resumeYoutubeOnReturn).toBe(true)
  })

  it('ativa os avisos em perfis novos e anteriores e lembra a escolha separadamente', async () => {
    expect((await lib.preferences()).showActionNotices).toBe(true)
    const path = join(root, 'preferences.json')
    const legacy = JSON.stringify({ theme: 'light' })
    await writeFile(path, legacy)
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', showActionNotices: true })
    await lib.setPreferences({ showActionNotices: false })
    await expect(lib.setPreferences({ showActionNotices: 'false' as unknown as boolean })).rejects.toThrow('showActionNotices')
    expect(await readFile(path, 'utf8')).toBe(legacy)
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', showActionNotices: false })
  })

  it('lembra a posição das caixas de tarefa sem regravar as notas nem o perfil de versões anteriores', async () => {
    expect(await lib.preferences()).toMatchObject({ taskCheckboxPosition: 'after', taskMarkerReplacement: 'bullets' })
    const note = await lib.create('page', null, 'Tarefas', '- [x] Feita\n- [ ] Pendente\n')
    const original = await lib.readPage(note.id)
    const general = join(root, 'preferences.json')
    const legacy = JSON.stringify({ theme: 'light' })
    await writeFile(general, legacy)
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', taskCheckboxPosition: 'after' })
    await lib.setPreferences({ taskCheckboxPosition: 'before' })
    await expect(lib.setPreferences({ taskCheckboxPosition: 'no meio' as 'before' })).rejects.toThrow('taskCheckboxPosition')
    await writeFile(join(root, 'task-appearance.json'), JSON.stringify({ taskCheckboxPosition: 'before' }))
    await restart()
    expect(await lib.preferences()).toMatchObject({ taskCheckboxPosition: 'before', taskMarkerReplacement: 'bullets' })
    await lib.setPreferences({ taskMarkerReplacement: 'all' })
    await expect(lib.setPreferences({ taskMarkerReplacement: 'true' as 'all' })).rejects.toThrow('taskMarkerReplacement')
    expect(await readFile(general, 'utf8')).toBe(legacy)
    await writeFile(general, JSON.stringify({ theme: 'dark' }))
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'dark', taskCheckboxPosition: 'before', taskMarkerReplacement: 'all' })
    expect(await lib.readPage(note.id)).toEqual(original)
    await lib.setPreferences({ taskMarkerReplacement: 'none' })
    expect((await lib.preferences()).taskCheckboxPosition).toBe('before')
    await lib.setPreferences({ taskCheckboxPosition: 'after' })
    await restart()
    expect(await lib.preferences()).toMatchObject({ taskCheckboxPosition: 'after', taskMarkerReplacement: 'none' })
  })

  it('usa tarefas quadradas por padrão e lembra o formato sem regravar as notas ou a posição das caixas', async () => {
    expect((await lib.preferences()).taskCheckboxShape).toBe('square')
    const note = await lib.create('page', null, 'Tarefas', '- [ ] Pendente\n- [x] Feita\n')
    const original = await lib.readPage(note.id)
    const positionFile = join(root, 'task-appearance.json')
    const legacy = JSON.stringify({ taskCheckboxPosition: 'before' })
    await writeFile(positionFile, legacy)
    await restart()
    expect(await lib.preferences()).toMatchObject({ taskCheckboxShape: 'square', taskCheckboxPosition: 'before' })
    await lib.setPreferences({ taskCheckboxShape: 'circle' })
    await expect(lib.setPreferences({ taskCheckboxShape: 'radio' as 'circle' })).rejects.toThrow('taskCheckboxShape')
    expect(await readFile(positionFile, 'utf8')).toBe(legacy)
    expect(JSON.parse(await readFile(join(root, 'task-shape.json'), 'utf8'))).toEqual({ taskCheckboxShape: 'circle' })
    await restart()
    expect(await lib.preferences()).toMatchObject({ taskCheckboxShape: 'circle', taskCheckboxPosition: 'before' })
    expect(await lib.readPage(note.id)).toEqual(original)
    await lib.setPreferences({ taskCheckboxShape: 'square' })
    await restart()
    expect((await lib.preferences()).taskCheckboxShape).toBe('square')
  })

  it.each([[false, 'none'], [true, 'all']] as const)(
    'migra a substituição de marcadores antiga (%s) sem alterar as configurações gerais', async (flag, mode) => {
      const oldFile = join(root, 'task-appearance.json')
      const modeFile = join(root, 'task-markers.json')
      const old = JSON.stringify({ taskCheckboxReplacesMarker: flag, taskCheckboxPosition: 'before' })
      await writeFile(oldFile, old)
      await restart()
      expect(await lib.preferences()).toMatchObject({ taskCheckboxPosition: 'before', taskMarkerReplacement: mode })
      expect(await readFile(oldFile, 'utf8')).toBe(old)
      expect(JSON.parse(await readFile(modeFile, 'utf8'))).toEqual({ taskMarkerReplacement: mode })
      await lib.setPreferences({ taskMarkerReplacement: 'bullets' })
      await restart()
      expect((await lib.preferences()).taskMarkerReplacement).toBe('bullets')
    },
  )

  it('salva os modos de animação local e da web separadamente das preferências antigas', async () => {
    expect(await lib.preferences()).toMatchObject({ localAnimationMode: 'auto', webAnimationMode: 'click' })
    const patch = { localAnimationMode: 'file', webAnimationMode: 'auto' } as const
    await lib.setPreferences({ ...patch, theme: 'light' })
    const general = JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))
    expect(general).not.toHaveProperty('localAnimationMode')
    expect(general).not.toHaveProperty('webAnimationMode')
    await restart()
    expect(await lib.preferences()).toMatchObject(patch)
    await lib.setPreferences({ webAnimationMode: 'file' })
    await expect(lib.setPreferences({ localAnimationMode: 'invalid' as 'auto' })).rejects.toThrow('localAnimationMode')
    await restart()
    expect(await lib.preferences()).toMatchObject({ localAnimationMode: 'file', webAnimationMode: 'file', theme: 'light' })
  })

  it('guarda a reprodução de áudio e vídeo por origem e mantém os modos das imagens', async () => {
    expect(await lib.preferences()).toMatchObject({ localMediaMode: 'click', webMediaMode: 'click' })
    const settings = { localMediaMode: 'auto', webMediaMode: 'file' } as const
    await lib.setPreferences(settings)
    await expect(lib.setPreferences({ webMediaMode: 'invalido' as 'file' })).rejects.toThrow('webMediaMode')
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...settings, localAnimationMode: 'auto', webAnimationMode: 'click' })
    expect(JSON.parse(await readFile(join(root, 'media-playback.json'), 'utf8'))).toEqual(settings)
  })

  it('salva as contagens de mídias locais sem alterar a do PDF em bibliotecas anteriores', async () => {
    await lib.setPreferences({ showPdfOccurrences: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({
      showImageOccurrences: true, showVideoOccurrences: true, showAudioOccurrences: true, showPdfOccurrences: false,
    })
    await expect(lib.setPreferences({ showImageOccurrences: 0 as never })).rejects.toThrow('showImageOccurrences')
    await expect(lib.setPreferences({ showVideoOccurrences: 'true' as never })).rejects.toThrow('showVideoOccurrences')
    await expect(lib.setPreferences({ showAudioOccurrences: 'false' as never })).rejects.toThrow('showAudioOccurrences')
    await lib.setPreferences({ showVideoOccurrences: false })
    const media = { showImageOccurrences: true, showVideoOccurrences: false }
    expect(JSON.parse(await readFile(join(root, 'media-occurrences.json'), 'utf8'))).toEqual(media)
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...media, showPdfOccurrences: false, showAudioOccurrences: true })
  })

  it('ativa a contagem de áudios ao abrir preferências de mídia salvas somente com imagens e vídeos', async () => {
    const path = join(root, 'media-occurrences.json')
    const previous = { showImageOccurrences: false, showVideoOccurrences: true }
    await writeFile(path, JSON.stringify(previous))
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...previous, showAudioOccurrences: true })
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(previous)
    await lib.setPreferences({ showAudioOccurrences: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...previous, showAudioOccurrences: false })
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(previous)
    expect(JSON.parse(await readFile(join(root, 'audio-occurrences.json'), 'utf8'))).toEqual({ showAudioOccurrences: false })
  })

  it('lembra a escolha das miniaturas e preserva as preferências de reprodução de bibliotecas anteriores', async () => {
    await writeFile(join(root, 'media-playback.json'), '{"webMediaMode":"file","localMediaMode":"click"}')
    await restart()
    expect(await lib.preferences()).toMatchObject({ showLocalVideoThumbnails: true, showWebVideoThumbnails: false, webMediaMode: 'file' })
    const thumbnails = { showLocalVideoThumbnails: false, showWebVideoThumbnails: true }
    await lib.setPreferences(thumbnails)
    expect(JSON.parse(await readFile(join(root, 'video-thumbnails.json'), 'utf8'))).toEqual(thumbnails)
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...thumbnails, webMediaMode: 'file' })
  })

  it('oferece a abertura externa por padrão e lembra a escolha em perfis anteriores', async () => {
    const general = join(root, 'preferences.json')
    const previous = JSON.stringify({ theme: 'light' })
    await writeFile(general, previous)
    await restart()
    expect((await lib.preferences()).showOpenMediaInDefaultApp).toBe(true)
    await lib.setPreferences({ showOpenMediaInDefaultApp: false })
    await expect(lib.setPreferences({ showOpenMediaInDefaultApp: 'false' as unknown as boolean })).rejects.toThrow('showOpenMediaInDefaultApp')
    expect(await readFile(general, 'utf8')).toBe(previous)
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', showOpenMediaInDefaultApp: false })
  })

  it('guarda a opção de buscar títulos em arquivo próprio sem mudar as preferências anteriores', async () => {
    const general = join(root, 'preferences.json')
    const paste = join(root, 'media-paste.json')
    await writeFile(general, '{"theme":"light"}')
    await writeFile(paste, '{"pasteYoutubeCards":false}')
    await restart()
    expect(await lib.preferences()).toMatchObject({ fetchYoutubeTitleOnInsert: true, pasteYoutubeCards: false })
    await lib.setPreferences({ fetchYoutubeTitleOnInsert: false })
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    expect(await readFile(paste, 'utf8')).toBe('{"pasteYoutubeCards":false}')
    expect(JSON.parse(await readFile(join(root, 'youtube-title-lookup.json'), 'utf8'))).toEqual({ fetchYoutubeTitleOnInsert: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ fetchYoutubeTitleOnInsert: false, pasteYoutubeCards: false })
  })

  it('mantém a miniatura de colagem independente do endereço do vídeo e compatível com versões anteriores', async () => {
    const generalFile = join(root, 'preferences.json')
    expect(await lib.preferences()).toMatchObject({ pasteYoutubeCards: true, includeYoutubeSourceLink: false })
    await lib.setPreferences({ theme: 'light', includeYoutubeSourceLink: true })
    const general = await readFile(generalFile, 'utf8')
    expect(JSON.parse(general)).not.toHaveProperty('pasteYoutubeCards')
    await lib.setPreferences({ pasteYoutubeCards: false })
    expect(await readFile(generalFile, 'utf8')).toBe(general)
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', pasteYoutubeCards: false, includeYoutubeSourceLink: true })
    // An older version can update the general settings while ignoring the new file.
    await writeFile(generalFile, JSON.stringify({ ...JSON.parse(general), includeYoutubeSourceLink: false }))
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', pasteYoutubeCards: false, includeYoutubeSourceLink: false })
  })

  it('migra a miniatura salva no arquivo geral e recupera opções corrompidas de colagem isoladamente', async () => {
    const generalFile = join(root, 'preferences.json')
    const pasteFile = join(root, 'media-paste.json')
    await writeFile(generalFile, JSON.stringify({ theme: 'light', includeYoutubeSourceLink: true, pasteYoutubeCards: false }))
    await restart()
    const general = await readFile(generalFile, 'utf8')
    expect(JSON.parse(general)).not.toHaveProperty('pasteYoutubeCards')
    expect(JSON.parse(await readFile(pasteFile, 'utf8'))).toEqual({ pasteYoutubeCards: false })
    await writeFile(pasteFile, JSON.stringify({ pasteYoutubeCards: false, theme: 'dark' }))
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', pasteYoutubeCards: false, includeYoutubeSourceLink: true })
    expect(JSON.parse(await readFile(pasteFile, 'utf8'))).toEqual({ pasteYoutubeCards: false })
    expect(await readFile(generalFile, 'utf8')).toBe(general)
    expect((await readdir(root)).some(name => name.startsWith('media-paste.invalid-'))).toBe(true)
  })

  it('guarda no JSON a posição de leitura e o cartão expandido por nota', async () => {
    const prefs = await lib.preferences()
    expect(prefs.rememberReadingPosition).toBe(true)
    const id = prefs.lastPageId!
    const other = (await lib.list()).find(node => node.kind === 'page' && node.id !== id)!.id
    const { revision } = await lib.readPage(id)
    const position = { top: 724, left: 20, anchor: { pos: 30, offset: -6, revision } }
    await lib.setPreferences({ readingPositions: { [id]: position, [other]: { top: 34, left: 0 } },
      expandedYoutubeCards: { [id]: 'M7lc1UVf-VE:0' } })
    await restart()
    expect((await lib.preferences()).readingPositions).toEqual({ [id]: position, [other]: { top: 34, left: 0 } })
    await expect(lib.setPreferences({ readingPositions: { [id]: { top: -1, left: 0 } } })).rejects.toThrow()
    await lib.setPreferences({ rememberReadingPosition: false })
    const saved = JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))
    expect(saved.readingPositions).toEqual({})
    expect(saved.expandedYoutubeCards).toEqual({ [id]: 'M7lc1UVf-VE:0' })
  })

  it('usa arquivos Markdown canônicos e mantém o ID e a revisão ao mover e renomear', async () => {
    const a = await lib.create('notebook', null, 'Um')
    const b = await lib.create('notebook', null, 'Dois')
    const page = await lib.create('page', a.id, 'Primeira')
    const { revision, createdAt } = await lib.readPage(page.id)
    expect(new Date(createdAt).toISOString()).toBe(createdAt)
    const markdown = '# Olá\n\n1. Primeiro\n    - Subitem\n2. Segundo\n'
    const after = await lib.savePage(page.id, markdown, revision)
    await lib.move(page.id, b.id, 0)
    await lib.rename(page.id, 'Permanente')
    await restart(relative(process.cwd(), root))
    expect(await lib.list()).toContainEqual({ ...page, parentId: b.id, name: 'Permanente' })
    const filePath = join(root, 'pages', page.id + '.md')
    expect(await lib.readPage(page.id)).toEqual({ markdown, revision: after, createdAt })
    expect(await readFile(filePath, 'utf8')).toBe(markdown)
  })
  it('respeita os títulos e o Markdown de um perfil existente, inclusive o guia que o usuário editou', async () => {
    const guide = (await lib.list()).find(item => item.kind === 'page')!
    const original = await lib.readPage(guide.id)
    const personalGuide = 'O botão **Nova página** aparece na minha captura de tela.\n'
    await lib.savePage(guide.id, personalGuide, original.revision)
    const note = await lib.create('page', guide.parentId, 'Página de rosto', '# Página de rosto\n')
    const before = await lib.list()

    await restart()

    expect(await lib.list()).toEqual(before)
    expect((await lib.readPage(guide.id)).markdown).toBe(personalGuide)
    expect((await lib.readPage(note.id)).markdown).toBe('# Página de rosto\n')
  })
  it('registra a criação de exemplos e páginas importadas, inclusive após reimportação e restauração', async () => {
    const examples = (await lib.list()).filter((item) => item.kind === 'page')
    expect(examples.length).toBeGreaterThan(0)
    for (const example of examples) {
      const { createdAt } = await lib.readPage(example.id)
      expect(new Date(createdAt).toISOString()).toBe(createdAt)
    }
    const parent = await lib.create('notebook', null, 'Arquivo')
    const manifest = {
      parentId: parent.id,
      items: [{ kind: 'page' as const, name: 'Importada', markdown: '# Teste' }],
    }
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const created = '2024-07-30T19:28:00.000Z'
      vi.setSystemTime(new Date(created))
      const { items } = await lib.importTree(manifest)
      const [page] = items
      vi.setSystemTime(new Date('2025-05-18T09:00:00Z'))
      await lib.importTree(manifest)
      expect((await lib.readPage(page.id)).createdAt).toBe(created)
      await lib.remove(parent.id)
      await restart()
      await lib.restore(parent.id, null)
      expect(await lib.readPage(page.id)).toMatchObject({ markdown: '# Teste', createdAt: created })
    } finally {
      vi.useRealTimers()
    }
  })
  it('migra datas de páginas ativas e arquivadas uma só vez, mesmo sem o arquivo na migração', async () => {
    const book = await lib.create('notebook', null, 'Biblioteca antiga')
    const live = await lib.create('page', book.id, 'Ativa', 'conteúdo ativo')
    const archived = await lib.create('page', book.id, 'Arquivada', 'conteúdo arquivado')
    const unavailable = await lib.create('page', book.id, 'Recuperada de backup')
    await lib.remove(archived.id)
    const livePath = join(root, 'pages', live.id + '.md')
    const unavailablePath = join(root, 'pages', unavailable.id + '.md')
    const originalDate = new Date('2021-07-30T19:28:00.000Z')
    await utimes(livePath, originalDate, originalDate)
    await rename(unavailablePath, unavailablePath + '.backup')
    const db = new DatabaseSync(join(root, 'library.sqlite'))
    const deleted = '2020-04-08T11:00:00.000Z'
    try {
      db.exec('ALTER TABLE items DROP COLUMN createdAt; ALTER TABLE trash_items DROP COLUMN createdAt')
      db.prepare('UPDATE trash_items SET deletedAt=? WHERE id=?').run(deleted, archived.id)
    } finally {
      db.close()
    }
    const migrationStart = Date.now()
    await restart()
    const migrationEnd = Date.now()
    await rename(unavailablePath + '.backup', unavailablePath)
    const fallback = (await lib.readPage(unavailable.id)).createdAt
    expect(Date.parse(fallback)).toBeGreaterThanOrEqual(migrationStart)
    expect(Date.parse(fallback)).toBeLessThanOrEqual(migrationEnd)
    expect((await lib.readPage(live.id)).createdAt).toBe(originalDate.toISOString())
    await utimes(livePath, new Date(), new Date())
    await restart()
    expect((await lib.readPage(live.id)).createdAt).toBe(originalDate.toISOString())
    expect((await lib.readPage(unavailable.id)).createdAt).toBe(fallback)
    await lib.restore(archived.id, book.id)
    expect(await lib.readPage(archived.id)).toMatchObject({
      createdAt: deleted,
      markdown: 'conteúdo arquivado',
    })
  })
  it('cria uma cópia completa em um novo arquivo com uma única operação', async () => {
    const notebook = await lib.create('notebook', null, 'Cópias')
    const before = await lib.list()
    vi.mocked(rename).mockRejectedValueOnce(new Error('falha'))
    await expect(lib.create('page', notebook.id, 'Cópia', 'meu texto')).rejects.toThrow('falha')
    expect(await lib.list()).toEqual(before)
    const copy = await lib.create('page', notebook.id, 'Cópia', 'meu texto')
    expect((await lib.readPage(copy.id)).markdown).toBe('meu texto')
  })
  it('serializa salvamentos concorrentes e recusa revisões obsoletas', async () => {
    const id = (await lib.preferences()).lastPageId!
    const original = await lib.readPage(id)
    const [a, b] = await Promise.allSettled([
      lib.savePage(id, 'um', original.revision),
      lib.savePage(id, 'dois', original.revision),
    ])
    expect([a.status, b.status]).toEqual(['fulfilled', 'rejected'])
    const saved = await lib.readPage(id)
    await writeFile(join(root, 'pages', id + '.md'), 'editor externo')
    await expect(lib.savePage(id, 'três', saved.revision)).rejects.toThrow('mudou no disco')
    expect((await lib.readPage(id)).markdown).toBe('editor externo')
  })
  it('conserva o original durante falha de escrita e permite repetir o salvamento', async () => {
    const id = (await lib.preferences()).lastPageId!
    const before = await lib.readPage(id)
    vi.mocked(rename).mockRejectedValueOnce(new Error('disco cheio'))
    await expect(lib.savePage(id, 'Revisão nova', before.revision)).rejects.toThrow('disco cheio')
    expect(await lib.readPage(id)).toEqual(before)
    expect((await readdir(join(root, 'pages'))).some((name) => name.endsWith('.tmp'))).toBe(false)
    await lib.savePage(id, 'Revisão nova', before.revision)
    expect((await lib.readPage(id)).markdown).toBe('Revisão nova')
  })
  it('rejeita UTF-8 inválido e não transforma a leitura em salvamento', async () => {
    const id = (await lib.preferences()).lastPageId!
    const path = join(root, 'pages', id + '.md')
    const bytes = Buffer.from([0xff, 0xfe, 0x40])
    await writeFile(path, bytes)
    await expect(lib.readPage(id)).rejects.toThrow()
    expect(await readFile(path)).toEqual(bytes)
  })
  it('aceita notas dentro do décimo caderno e aplica o limite à subárvore inteira', async () => {
    let current = await lib.create('notebook', null, '1')
    const first = current
    for (let i = 2; i <= 10; i++) current = await lib.create('notebook', current.id, String(i))
    const leaf = current
    const other = await lib.create('notebook', null, 'Outro')
    await expect(lib.move(first.id, other.id, 0)).rejects.toThrow('10 níveis de cadernos')
    await expect(lib.create('notebook', leaf.id, '11')).rejects.toThrow('10 níveis de cadernos')
    const page = await lib.create('page', leaf.id, 'Página')
    expect(page.parentId).toBe(leaf.id)
    await expect(lib.move(other.id, page.id, 0)).rejects.toThrow('destino')
    await lib.move(page.id, null, 0)
    expect((await lib.list()).find(node => node.id === page.id)).toMatchObject({ parentId: null, position: 0 })
  })
  it('impede ciclos, preserva a ordem e faz rollback em movimentos inválidos', async () => {
    const n = await lib.create('notebook', null, 'N')
    const c = await lib.create('notebook', n.id, 'C')
    const a = await lib.create('page', n.id, 'A')
    const b = await lib.create('page', n.id, 'B')
    const before = await lib.list()
    await expect(lib.move(n.id, c.id, 0)).rejects.toThrow('circular')
    await expect(lib.move(n.id, n.id, 0)).rejects.toThrow('circular')
    await expect(lib.move(b.id, n.id, 20)).rejects.toThrow('Posição')
    expect(await lib.list()).toEqual(before)
    await lib.move(b.id, n.id, 0)
    await restart()
    const ordered = (await lib.list()).filter((node) => node.parentId === n.id)
    expect(ordered.map((node) => node.id)).toEqual([b.id, c.id, a.id])
    expect(ordered.map((node) => node.position)).toEqual([0, 1, 2])
  })
  it('move e reordena cadernos e páginas juntos mantendo os descendentes selecionados na subárvore', async () => {
    const origem = await lib.create('notebook', null, 'Origem')
    const outro = await lib.create('notebook', null, 'Outra origem')
    const destino = await lib.create('notebook', null, 'Destino')
    const a = await lib.create('notebook', origem.id, 'A')
    const b = await lib.create('notebook', origem.id, 'B')
    const interno = await lib.create('notebook', a.id, 'Interno')
    const pagina = await lib.create('page', interno.id, 'Nota', 'conteúdo')
    const c = await lib.create('page', outro.id, 'C', 'texto C')
    const original = await lib.readPage(c.id)
    const antes = await lib.create('page', destino.id, 'Antes')
    const depois = await lib.create('page', destino.id, 'Depois')
    const selecao = [c.id, pagina.id, interno.id, a.id, c.id]
    await lib.moveMany(selecao, null, 0)
    expect((await lib.list()).filter(item => item.parentId === null).slice(0, 2).map(item => item.id)).toEqual([a.id, c.id])
    await lib.moveMany(selecao, destino.id, 1)
    await restart()
    const items = await lib.list()
    expect(items.filter((item) => item.parentId === destino.id).map((item) => item.id)).toEqual([
      antes.id,
      a.id,
      c.id,
      depois.id,
    ])
    expect(items.find((item) => item.id === b.id)?.position).toBe(0)
    expect(items.find((item) => item.id === interno.id)?.parentId).toBe(a.id)
    expect(items.find((item) => item.id === pagina.id)?.parentId).toBe(interno.id)
    expect(await lib.readPage(c.id)).toEqual(original)
    expect((await lib.readPage(pagina.id)).markdown).toBe('conteúdo')
    await lib.moveMany([c.id, a.id], destino.id, 0)
    expect(
      (await lib.list()).filter((item) => item.parentId === destino.id).map((item) => item.id),
    ).toEqual([a.id, c.id, antes.id, depois.id])
  })

  it('rejeita o lote inteiro para ciclo, excesso de profundidade, índice ou ID inválidos', async () => {
    const a = await lib.create('notebook', null, 'A')
    const filho = await lib.create('notebook', a.id, 'Filho')
    const b = await lib.create('notebook', null, 'B')
    let destino = await lib.create('notebook', null, 'Destino')
    for (let level = 2; level <= 9; level++)
      destino = await lib.create('notebook', destino.id, String(level))
    const antes = await lib.list()
    await expect(lib.moveMany([b.id, a.id], filho.id, 0)).rejects.toThrow('circular')
    await expect(lib.moveMany([b.id, a.id], destino.id, 0)).rejects.toThrow('10 níveis de cadernos')
    await expect(lib.moveMany([b.id, a.id], destino.parentId, 1000)).rejects.toThrow('Posição')
    await expect(lib.moveMany([a.id, 'ausente'], null, 0)).rejects.toThrow('existe')
    await expect(lib.removeMany([b.id, 'ausente'], true)).rejects.toThrow('existe')
    await expect(lib.removeMany([], true)).rejects.toThrow('Selecione')
    expect(await lib.list()).toEqual(antes)
    expect(await readdir(join(root, 'trash'))).toEqual([])
    await lib.moveMany([b.id, a.id], destino.parentId, 0)
    const depois = await lib.list()
    expect(depois.find(item => item.id === a.id)?.parentId).toBe(destino.parentId)
    expect(depois.find(item => item.id === filho.id)?.parentId).toBe(a.id)
  })

  it('desfaz movimento, arquivamento e filas quando o SQLite falha no meio do lote', async () => {
    const destino = await lib.create('notebook', null, 'Destino')
    const a = await lib.create('notebook', null, 'Primeiro')
    const origem = await lib.create('notebook', null, 'Origem')
    const b = await lib.create('page', origem.id, 'Segundo', 'segundo original')
    const pagina = await lib.create('page', a.id, 'Nota', 'original')
    const original = await lib.list()
    const db = new DatabaseSync(join(root, 'library.sqlite'))
    try {
      db.exec(`
        CREATE TRIGGER fail_update BEFORE UPDATE ON items WHEN OLD.name='Segundo'
        BEGIN SELECT RAISE(ABORT,'movimento interrompido'); END;
        CREATE TRIGGER fail_delete BEFORE DELETE ON items WHEN OLD.name='Segundo'
        BEGIN SELECT RAISE(ABORT,'exclusão interrompida'); END;
      `)
      await expect(lib.moveMany([a.id, b.id], destino.id, 0)).rejects.toThrow('interrompido')
      await expect(lib.removeMany([a.id, b.id], true)).rejects.toThrow('interrompida')
      expect(db.prepare('SELECT count(*) AS total FROM trash_items').get()?.total).toBe(0)
      expect(db.prepare('SELECT count(*) AS total FROM pending_trash').get()?.total).toBe(0)
    } finally {
      db.close()
    }
    expect(await lib.list()).toEqual(original)
    expect((await lib.readPage(pagina.id)).markdown).toBe('original')
    expect((await lib.readPage(b.id)).markdown).toBe('segundo original')
  })

  it('arquiva todos os cadernos, inclusive vazios, as relações originais e os arquivos do lote', async () => {
    const origem = await lib.create('notebook', null, 'Origem')
    const vazio = await lib.create('notebook', origem.id, 'Vazio')
    const outro = await lib.create('notebook', null, 'Outro')
    const manter = await lib.create('page', outro.id, 'Manter', 'continua')
    const p1 = await lib.create('page', origem.id, 'A', 'texto A')
    const p2 = await lib.create('page', outro.id, 'B', 'texto B')
    await lib.removeMany([p2.id, vazio.id, origem.id, p1.id], true)
    await restart()
    const archived = new DatabaseSync(join(root, 'library.sqlite'), { readOnly: true })
    try {
      const rows = archived.prepare('SELECT id,parentId,kind,name,position FROM trash_items').all()
      expect(rows).toHaveLength(4)
      expect(rows).toEqual(expect.arrayContaining([origem, vazio, p1, p2]))
    } finally {
      archived.close()
    }
    expect((await lib.list()).filter((item) => item.parentId === outro.id)).toEqual([manter])
    expect(await readFile(join(root, 'trash', p1.id + '.md'), 'utf8')).toBe('texto A')
    expect(await readFile(join(root, 'trash', p2.id + '.md'), 'utf8')).toBe('texto B')
  })

  it('converte preferências anteriores e lembra somente páginas que ainda pertencem ao caderno', async () => {
    const a = await lib.create('notebook', null, 'A')
    const b = await lib.create('notebook', null, 'B')
    const p = await lib.create('page', a.id, 'Nota')
    await writeFile(join(root, 'preferences.json'), JSON.stringify({
      theme: 'light', lastPageId: p.id, showPageDate: false, showFullTabPath: true,
    }))
    await restart()
    const migrated = await lib.preferences()
    expect(migrated).toMatchObject({
      theme: 'light',
      lastPageId: p.id,
      lastPageByNotebook: {},
      showPageDate: false,
      hidePageHeader: false,
      showPageName: true,
      showPagePath: false,
      recentlyClosedPageIds: [],
    })
    expect(migrated).not.toHaveProperty('showFullTabPath')
    await lib.setPreferences({ lastPageByNotebook: { [a.id]: p.id } })
    await restart()
    expect((await lib.preferences()).lastPageByNotebook).toEqual({ [a.id]: p.id })
    await expect(lib.setPreferences({ lastPageByNotebook: { invalid: p.id } })).rejects.toThrow(
      'inválida',
    )
    await lib.moveMany([p.id], b.id, 0)
    expect((await lib.preferences()).lastPageByNotebook).toEqual({})
    await lib.setPreferences({ lastPageByNotebook: { [b.id]: p.id } })
    await lib.removeMany([b.id], true)
    await restart()
    expect((await lib.preferences()).lastPageByNotebook).toEqual({})
  })
  it.each([true, false])('preserva a expansão por caderno em perfis com leafPagesCollapsed=%s', async (leafPagesCollapsed) => {
    const a = await lib.create('notebook', null, 'Aberto')
    const b = await lib.create('notebook', null, 'Recolhido')
    const oldPrefs = { expanded: [a.id], leafPagesCollapsed }
    await writeFile(join(root, 'preferences.json'), JSON.stringify(oldPrefs))
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...oldPrefs, collapsedNotebooks: [] })
    await lib.setPreferences({ collapsedNotebooks: [b.id] })
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...oldPrefs, collapsedNotebooks: [b.id] })
  })
  it.each([
    'confirmMoveMultiple', 'includeListDescendants', 'highlightCurrentPage', 'showPageOutline',
    'showPageName', 'showPageDate',
  ] as const)(
    'ativa %s em perfis novos e antigos e persiste a escolha em JSON',
    async (key) => {
      const path = join(root, 'preferences.json')
      expect((await lib.preferences())[key]).toBe(true)
      await writeFile(path, JSON.stringify({ theme: 'light' }))
      await restart()
      expect(await lib.preferences()).toMatchObject({ theme: 'light', [key]: true })
      await lib.setPreferences({ [key]: false })
      await expect(lib.setPreferences({ [key]: 'false' as unknown as boolean })).rejects.toThrow(key)
      expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ theme: 'light', [key]: false })
      await restart()
      expect((await lib.preferences())[key]).toBe(false)
    },
  )
  it('ativa a atualização da numeração em perfis novos e antigos e lembra a escolha ao reabrir', async () => {
    expect((await lib.preferences()).autoRenumberFollowing).toBe(true)
    const general = join(root, 'preferences.json')
    const legacy = JSON.stringify({ theme: 'light' })
    await writeFile(general, legacy)
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', autoRenumberFollowing: true })
    await lib.setPreferences({ autoRenumberFollowing: false })
    await expect(lib.setPreferences({ autoRenumberFollowing: 'false' as unknown as boolean })).rejects.toThrow('autoRenumberFollowing')
    expect(await readFile(general, 'utf8')).toBe(legacy)
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', autoRenumberFollowing: false })
  })
  it('usa marcadores por nível por padrão e conserva o modelo personalizado ao desligar a opção', async () => {
    const defaults = await lib.preferences()
    expect(defaults.listMarkersByLevel).toBe(true)
    const listFormat: ListFormat = { ...defaults.listFormat, numbers: ['upper-alpha', 'lower-roman', 'ordinal'] }
    const path = join(root, 'list-format.json')
    const saved = JSON.stringify({ listFormat })
    await writeFile(path, saved)
    await restart()
    expect(await lib.preferences()).toMatchObject({ listMarkersByLevel: true, listFormat })
    await lib.setPreferences({ listMarkersByLevel: false })
    await expect(lib.setPreferences({ listMarkersByLevel: 'false' as unknown as boolean })).rejects.toThrow('listMarkersByLevel')
    await restart()
    expect(await lib.preferences()).toMatchObject({ listMarkersByLevel: false, listFormat })
    expect(await readFile(path, 'utf8')).toBe(saved)
    await lib.setPreferences({ listMarkersByLevel: true })
    await restart()
    expect(await lib.preferences()).toMatchObject({ listMarkersByLevel: true, listFormat })
  })
  it.each(['showPagePath', 'hidePageHeader'] as const)('inicia %s desativada e persiste a escolha entre sessões', async key => {
    expect((await lib.preferences())[key]).toBe(false)
    await lib.setPreferences({ [key]: true })
    await restart()
    expect((await lib.preferences())[key]).toBe(true)
    await expect(lib.setPreferences({ [key]: 'false' as unknown as boolean })).rejects.toThrow(key)
    await lib.setPreferences({ [key]: false })
    await restart()
    expect((await lib.preferences())[key]).toBe(false)
  })
  it('guarda as opções de importar conversas e baixar suas imagens em um arquivo independente', async () => {
    const generalPath = join(root, 'preferences.json')
    const importPath = join(root, 'conversation-import.json')
    const disabled = { enableConversationImport: false, downloadConversationImages: false }
    expect(await lib.preferences()).toMatchObject(disabled)
    const legacy = JSON.stringify({ theme: 'light', showPageName: false })
    await writeFile(generalPath, legacy)
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...disabled, theme: 'light', showPageName: false })
    await lib.setPreferences({ enableConversationImport: true })
    expect(JSON.parse(await readFile(importPath, 'utf8'))).toEqual({ ...disabled, enableConversationImport: true })
    for (const key of ['enableConversationImport', 'downloadConversationImages'] as const)
      await expect(lib.setPreferences({ [key]: 'true' as unknown as boolean })).rejects.toThrow(key)
    expect(await readFile(generalPath, 'utf8')).toBe(legacy)
    await lib.setPreferences({ downloadConversationImages: true })
    await restart()
    expect(await lib.preferences()).toMatchObject({ enableConversationImport: true, downloadConversationImages: true })
    await writeFile(importPath, JSON.stringify({ enableConversationImport: 'true' }))
    await restart()
    expect(await lib.preferences()).toMatchObject({
      enableConversationImport: true, downloadConversationImages: true, theme: 'light', showPageName: false,
    })
    expect(JSON.parse(await readFile(importPath, 'utf8'))).toEqual({ enableConversationImport: true, downloadConversationImages: true })
    expect(await readFile(generalPath, 'utf8')).toBe(legacy)
  })
  it('lembra a última escolha de destaque de títulos sem alterar a busca ou os idiomas do OCR', async () => {
    const options = join(root, 'ocr-options.json')
    const review = join(root, 'ocr-review.json')
    const legacy = { enablePdfOCR: true, autoImageOCR: false, ocrLanguages: ['eng', 'por'] }
    await writeFile(options, JSON.stringify(legacy))
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...legacy, enableImageOCR: false, highlightOcrTitles: false, highlightOcrParagraphs: true })
    await lib.setPreferences({ highlightOcrTitles: true, highlightOcrParagraphs: false })
    expect(JSON.parse(await readFile(review, 'utf8'))).toEqual({ highlightOcrTitles: true, highlightOcrParagraphs: false, ocrTableHighlight: 'cell' })
    await expect(lib.setPreferences({ ocrTableHighlight: 'invalid' as 'cell' })).rejects.toThrow('ocrTableHighlight')
    await lib.setPreferences({ ocrTableHighlight: 'both' })
    expect(await readFile(options, 'utf8')).toBe(JSON.stringify(legacy))
    await lib.setPreferences({ autoImageOCR: true })
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...legacy, autoImageOCR: true, enableImageOCR: false, highlightOcrTitles: true, highlightOcrParagraphs: false })
    await expect(lib.setPreferences({ highlightOcrTitles: 'false' as unknown as boolean })).rejects.toThrow('highlightOcrTitles')
    await lib.setPreferences({ highlightOcrTitles: false })
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...legacy, autoImageOCR: true, highlightOcrTitles: false, ocrTableHighlight: 'both' })
  })
  it('guarda a combinação da prévia por biblioteca e preserva os destaques de versões anteriores', async () => {
    const review = join(root, 'ocr-review.json')
    const layout = join(root, 'ocr-layout.json')
    const wrapping = join(root, 'ocr-lines.json')
    const highlights = { highlightOcrTitles: true, highlightOcrParagraphs: false, ocrTableHighlight: 'text' }
    const initial = {
      ocrReadingOrder: 'columns', ocrCompactTable: false, ocrBlankLine: true, ocrPreserveLines: false,
      ocrBulletPerParagraph: true, ocrListMode: 'literal',
    }
    await writeFile(review, JSON.stringify(highlights))
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...initial, ...highlights })
    const saved = {
      ocrReadingOrder: 'table', ocrCompactTable: true, ocrBlankLine: false,
      ocrBulletPerParagraph: false, ocrListMode: 'native',
    } as const
    await lib.setPreferences({ ...saved, ocrPreserveLines: true })
    await restart()
    expect(await lib.preferences()).toMatchObject({ ...saved, ...highlights, enableImageOCR: false, ocrPreserveLines: true })
    expect(JSON.parse(await readFile(wrapping, 'utf8'))).toEqual({ ocrPreserveLines: true })
    await expect(lib.setPreferences({ ocrPreserveLines: 1 as unknown as boolean })).rejects.toThrow('ocrPreserveLines')
    await lib.setPreferences({ ocrReadingOrder: 'rows', ocrListMode: 'remove' })
    for (const key of Object.keys(saved))
      await expect(lib.setPreferences({ [key]: 'invalid' })).rejects.toThrow(key)
    expect(JSON.parse(await readFile(layout, 'utf8'))).toEqual({ ...saved, ocrReadingOrder: 'rows', ocrListMode: 'remove' })
    expect(await readFile(review, 'utf8')).toBe(JSON.stringify(highlights))
    await restart(join(root, 'outra-biblioteca'))
    expect(await lib.preferences()).toMatchObject(initial)
  })
  it('a cópia rápida respeita as linhas da imagem sem alterar a busca nem o texto automático', async () => {
    const word = { x: .2, y: .3, width: .2, height: .1, confidence: .9 }
    const scan = { text: 'Texto longo', words: [{ ...word, from: 0, to: 5 },
      { ...word, from: 6, to: 11, y: .5, breakBefore: '\n' as const }] }
    const read = vi.spyOn(ImageOCR.prototype, 'read').mockResolvedValue(scan)
    try {
      const src = '../assets/' + randomUUID() + '.png'
      await lib.setPreferences({ enableImageOCR: true, ocrPreserveLines: true })
      expect(await lib.readImageText(src)).toBe('Texto\nlongo')
      expect((await lib.reviewImageText(src, new AbortController().signal)).text).toBe('Texto longo')
      await lib.setPreferences({ ocrPreserveLines: false })
      expect(await lib.readImageText(src)).toBe('Texto longo')
    } finally { read.mockRestore() }
  })
  it('ativa OCR por biblioteca e deixa de consultar anexos quando a preferência é desligada', async () => {
    const src = '../assets/' + randomUUID() + '.png'
    const page = await lib.create('page', null, 'Captura', '![](' + src + ')')
    const query = { text: 'Mapa', field: 'images', scope: { kind: 'page', id: page.id }, period: { kind: 'all' } } as const
    const recognize = vi.spyOn(ImageOCR.prototype, 'recognize').mockResolvedValue('Mapa do nível')
    try {
      expect((await lib.preferences()).enableImageOCR).toBe(false)
      expect((await lib.searchPages(query)).results).toEqual([])
      await expect(lib.readImageText(src)).rejects.toThrow(/preferências/)
      expect(recognize).not.toHaveBeenCalled()
      await lib.setPreferences({ enableImageOCR: true })
      await restart()
      expect((await lib.preferences()).enableImageOCR).toBe(true)
      expect((await lib.searchPages(query)).results).toMatchObject([{ id: page.id, imageSrc: src }])
      expect(await lib.readImageText(src)).toBe('Mapa do nível')
      expect(await lib.readPage(page.id)).toMatchObject({ markdown: '![](' + src + ')' })
      await lib.setPreferences({ enableImageOCR: false })
      recognize.mockClear()
      expect((await lib.searchPages(query)).results).toEqual([])
      await expect(lib.readImageText(src)).rejects.toThrow(/preferências/)
      expect(recognize).not.toHaveBeenCalled()
    } finally {
      recognize.mockRestore()
    }
  })
  it('preserva os padrões da época de criação mesmo sem JSON e respeita larguras já escolhidas', async () => {
    const current = { pageAlignment: 'center', pageWidth: 700, pageWidthMode: 'fixed', pageLayoutOverrides: {} }
    expect(await lib.preferences()).toMatchObject(current)
    await restart()
    expect(await lib.preferences()).toMatchObject(current)

    // Simulate the marker written by all releases before the new default.
    const db = new DatabaseSync(join(root, 'library.sqlite'))
    try { db.exec('UPDATE initialization SET version=1') } finally { db.close() }
    await restart()
    expect(await lib.preferences()).toMatchObject({ pageAlignment: 'left', pageWidth: 780, pageWidthMode: 'fixed' })
    const path = join(root, 'preferences.json')
    for (const saved of [{ theme: 'light' }, { pageAlignment: 'center', pageWidth: 813 }, { pageAlignment: 'left', pageWidth: 520 }]) {
      await writeFile(path, JSON.stringify(saved))
      await restart()
      expect(await lib.preferences()).toMatchObject({ pageAlignment: 'left', pageWidth: 780, ...saved })
      expect(await readFile(path, 'utf8')).toBe(JSON.stringify(saved))
    }
    expect(await readdir(root)).not.toContain('page-layout.json')
    await restart(join(root, 'nova'))
    expect(await lib.preferences()).toMatchObject(current)
  })
  it('migra regras de digitação parciais e persiste a posição da página e a ordem das abas', async () => {
    const path = join(root, 'preferences.json')
    await writeFile(path, JSON.stringify({ markdownTyping: { bold: false, underline: false, renumberPreviousItems: true }, lastPageId: null }))
    await restart()
    const prefs = await lib.preferences()
    expect(prefs).toMatchObject({
      pageAlignment: 'center', pageWidth: 700, lineHeight: 1.6, pageZoom: 100, pageZoomOverrides: {}, openPageIds: null,
      colorTabGroups: false, tabGroupBasis: 'parent',
      markdownTyping: { enabled: true, bold: false, italic: true, underline: false },
    })
    expect(prefs.markdownTyping).not.toHaveProperty('renumberPreviousItems')
    const ids = (await lib.list()).filter((node) => node.kind === 'page').map((node) => node.id).reverse()
    await lib.setPreferences({
      pageAlignment: 'center', pageZoom: 120, openPageIds: ids,
      markdownTyping: { ...prefs.markdownTyping, underline: true },
      colorTabGroups: true, tabGroupBasis: 'root',
    })
    await restart()
    expect(await lib.preferences()).toMatchObject({
      pageAlignment: 'center', pageZoom: 120, openPageIds: ids,
      markdownTyping: { bold: false, underline: true },
      colorTabGroups: true, tabGroupBasis: 'root',
    })
    for (const bad of [
      { openPageIds: [ids[0], ids[0]] }, { openPageIds: [42] }, { pageAlignment: 'top' },
      { colorTabGroups: 'false' }, { tabGroupBasis: 'name' },
      { lineHeight: 1.19 }, { lineHeight: 2.41 }, { lineHeight: NaN },
      { pageWidth: 319 }, { pageWidth: 1601 }, { pageWidth: 600.5 },
      { pageZoom: 40 }, { pageZoom: 210 }, { pageZoom: 85 }, { pageZoom: '100' },
      { pageZoomOverrides: [] }, { pageZoomOverrides: { invalid: 100 } }, { pageZoomOverrides: { [ids[0]]: 115 } },
      { markdownTyping: { italic: 'false' } }, { markdownTyping: { unknown: true } },
    ]) {
      await expect(lib.setPreferences(bad as Partial<typeof prefs>)).rejects.toThrow('inválida')
    }
    await lib.setPreferences({ openPageIds: [] })
    await restart()
    expect((await lib.preferences()).openPageIds).toEqual([])
  })
  it('lembra a largura personalizada no modo automático ou total e conserva o JSON antigo legível', async () => {
    await lib.setPreferences({ pageWidth: 947, pageAlignment: 'right', pageWidthMode: 'full' })
    const general = JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))
    expect(general).toMatchObject({ pageAlignment: 'center', pageWidth: 947 })
    expect(general).not.toHaveProperty('pageWidthMode')
    expect(general).not.toHaveProperty('pageLayoutOverrides')
    await restart()
    expect(await lib.preferences()).toMatchObject({ pageWidth: 947, pageAlignment: 'right', pageWidthMode: 'full' })
    await lib.setPreferences({ pageWidthMode: 'auto', pageAlignment: 'left' })
    await restart()
    expect(await lib.preferences()).toMatchObject({ pageWidth: 947, pageAlignment: 'left', pageWidthMode: 'auto' })
    await lib.setPreferences({ pageWidth: 947 })
    await restart()
    expect(await lib.preferences()).toMatchObject({ pageWidth: 947, pageAlignment: 'left', pageWidthMode: 'fixed' })
  })
  it('mantém exceções de posição e largura por nota na lixeira e ignora cadernos e notas removidas', async () => {
    const folder = await lib.create('notebook', null, 'Caderno')
    const one = await lib.create('page', folder.id, 'Um')
    const two = await lib.create('page', null, 'Dois')
    const wide = { pageWidth: 791, pageAlignment: 'right', pageWidthMode: 'full' } as const
    const auto = { pageWidth: 610, pageAlignment: 'left', pageWidthMode: 'auto' } as const
    const layouts = { [one.id]: wide, [two.id]: auto }
    await lib.setPreferences({ pageLayoutOverrides: { ...layouts, [folder.id]: wide, [randomUUID()]: auto } })
    await lib.setPreferences({ pageWidth: 900 })
    await lib.moveMany([two.id], folder.id, 0)
    await lib.remove(folder.id)
    await restart()
    expect((await lib.preferences()).pageLayoutOverrides).toEqual(layouts)
    await lib.restore(folder.id, null)
    expect((await lib.preferences()).pageLayoutOverrides).toEqual(layouts)
    await lib.remove(one.id)
    await lib.purgeTrash(one.id)
    await restart()
    expect((await lib.preferences()).pageLayoutOverrides).toEqual({ [two.id]: auto })
    await lib.setPreferences({ pageLayoutOverrides: {} })
    await restart()
    expect((await lib.preferences()).pageLayoutOverrides).toEqual({})
    expect(await lib.preferences()).toMatchObject({ pageWidth: 900, pageAlignment: 'center', pageWidthMode: 'fixed' })
  })
  it('rejeita modos desconhecidos, larguras inválidas e configurações por nota incompletas', async () => {
    const id = (await lib.preferences()).lastPageId!
    const layout = { pageAlignment: 'center', pageWidth: 700, pageWidthMode: 'auto' }
    const before = await lib.preferences()
    await expect(lib.setPreferences({ pageWidthMode: 'automatic' as never })).rejects.toThrow('pageWidthMode')
    const bad = [null, [], new Map(), { foo: layout }, ...[
      null, {}, { pageWidth: 500 }, { ...layout, pageWidth: 1601 }, { ...layout, pageWidth: '400' },
      { ...layout, pageAlignment: 'bottom' }, { ...layout, pageWidthMode: 'manual' }, { ...layout, other: false },
    ].map(value => ({ [id]: value }))]
    for (const invalid of bad)
      await expect(lib.setPreferences({ pageLayoutOverrides: invalid as never })).rejects.toThrow('pageLayoutOverrides')
    expect(await lib.preferences()).toEqual(before)
  })
  it('guarda os espaços dos estilos Markdown separadamente das conversões do perfil antigo', async () => {
    const general = join(root, 'preferences.json')
    const previous = JSON.stringify({ markdownTyping: { italic: false } })
    await writeFile(general, previous)
    await restart()
    const prefs = await lib.preferences()
    expect(prefs.markdownTyping).toMatchObject({ italic: false, underline: true })
    expect(prefs.markdownTrimSpaces).toEqual({
      bold: true, italic: true, underline: true, strike: true, highlight: false, code: true,
    })
    const markdownTrimSpaces = { ...prefs.markdownTrimSpaces, bold: false, highlight: true }
    await lib.setPreferences({ markdownTrimSpaces })
    await expect(lib.setPreferences({ markdownTrimSpaces: { ...markdownTrimSpaces, code: 1 } } as unknown as Partial<typeof prefs>))
      .rejects.toThrow('markdownTrimSpaces')
    expect(await readFile(general, 'utf8')).toBe(previous)
    await restart()
    expect(await lib.preferences()).toMatchObject({ markdownTyping: { italic: false }, markdownTrimSpaces })
  })
  it('distingue uma primeira execução de um perfil antigo que só registrava a página ativa', async () => {
    expect((await lib.preferences()).restoreTabsOnStartup).toBe(true)
    expect(await lib.beginTabSession()).toEqual({ pageIds: [], activePageId: null })
    const id = (await lib.preferences()).lastPageId!
    await writeFile(join(root, 'preferences.json'), JSON.stringify({ lastPageId: id }))
    await restart()
    expect(await lib.beginTabSession()).toEqual({ pageIds: [id], activePageId: id })
    expect(await lib.preferences()).toMatchObject({ openPageIds: null, lastPageId: id })
  })

  it('lembra o modo do contador de abas sem mudar os arquivos de preferências anteriores', async () => {
    await lib.setPreferences({ theme: 'light', restoreTabsOnStartup: false })
    const previous = await readFile(join(root, 'preferences.json'), 'utf8')
    const session = await readFile(join(root, 'tab-session.json'), 'utf8')
    await restart()
    expect(await lib.preferences()).toMatchObject({ showTabCount: true, tabCountMode: 'auto' })
    for (const tabCountMode of ['always', 'temporary', 'auto'] as const) {
      await lib.setPreferences({ tabCountMode })
      await lib.setPreferences({ showTabCount: false })
      await restart()
      expect(await lib.preferences()).toMatchObject({ showTabCount: false, tabCountMode })
      await lib.setPreferences({ showTabCount: true })
      await restart()
      expect(await lib.preferences()).toMatchObject({ showTabCount: true, tabCountMode })
    }
    await expect(lib.setPreferences({ tabCountMode: 'hidden' as never })).rejects.toThrow('tabCountMode')
    await expect(lib.setPreferences({ showTabCount: 'false' as never })).rejects.toThrow('showTabCount')
    expect(await readFile(join(root, 'preferences.json'), 'utf8')).toBe(previous)
    expect(await readFile(join(root, 'tab-session.json'), 'utf8')).toBe(session)
  })

  it('oculta as informações da imagem por padrão em perfis antigos e novos e lembra a escolha', async () => {
    expect((await lib.preferences()).showSelectedImageInfo).toBe(false)
    await lib.setPreferences({ theme: 'light', webAnimationMode: 'auto' })
    const general = await readFile(join(root, 'preferences.json'), 'utf8')
    const playback = await readFile(join(root, 'image-playback.json'), 'utf8')
    await restart()
    expect((await lib.preferences()).showSelectedImageInfo).toBe(false)
    await lib.setPreferences({ showSelectedImageInfo: true })
    await expect(lib.setPreferences({ showSelectedImageInfo: 'false' as never })).rejects.toThrow('showSelectedImageInfo')
    await restart()
    expect((await lib.preferences()).showSelectedImageInfo).toBe(true)
    await lib.setPreferences({ showSelectedImageInfo: false })
    await restart()
    expect((await lib.preferences()).showSelectedImageInfo).toBe(false)
    expect(await readFile(join(root, 'preferences.json'), 'utf8')).toBe(general)
    expect(await readFile(join(root, 'image-playback.json'), 'utf8')).toBe(playback)
  })

  it('ativa o indicador de seleção por padrão e lembra a escolha independentemente do contador de abas', async () => {
    expect((await lib.preferences()).showSelectionIndicator).toBe(true)
    await lib.setPreferences({ theme: 'light', showTabCount: false })
    const general = await readFile(join(root, 'preferences.json'), 'utf8')
    const tabs = await readFile(join(root, 'tab-count.json'), 'utf8')
    await restart()
    expect(await lib.preferences()).toMatchObject({ showTabCount: false, showSelectionIndicator: true })
    await lib.setPreferences({ showSelectionIndicator: false })
    await expect(lib.setPreferences({ showSelectionIndicator: 'false' as never })).rejects.toThrow('showSelectionIndicator')
    expect(await readFile(join(root, 'preferences.json'), 'utf8')).toBe(general)
    expect(await readFile(join(root, 'tab-count.json'), 'utf8')).toBe(tabs)
    await restart()
    expect(await lib.preferences()).toMatchObject({ showTabCount: false, showSelectionIndicator: false })
  })

  it('recupera as abas disponíveis na ordem salva antes de iniciar com abas vazias', async () => {
    const [first, second] = (await lib.list()).filter(item => item.kind === 'page')
    const deleted = randomUUID()
    const openPageIds = [second.id, deleted, first.id]
    await lib.setPreferences({ openPageIds, lastPageId: deleted, previousPageId: first.id })
    await expect(lib.setPreferences({ previousPageId: 'inválida' })).rejects.toThrow('previousPageId')
    const previous = await readFile(join(root, 'preferences.json'), 'utf8')
    await lib.setPreferences({ restoreTabsOnStartup: false })
    expect(await readFile(join(root, 'preferences.json'), 'utf8')).toBe(previous)
    await restart()
    expect(await lib.preferences()).toMatchObject({ restoreTabsOnStartup: false, previousPageId: first.id })
    vi.mocked(rename).mockRejectedValueOnce(new Error('disco cheio'))
    await expect(lib.beginTabSession()).rejects.toThrow('disco cheio')
    expect(await readFile(join(root, 'preferences.json'), 'utf8')).toBe(previous)
    expect(await lib.beginTabSession()).toEqual({ pageIds: [second.id, first.id], activePageId: second.id })
    await restart()
    expect(await lib.preferences()).toMatchObject({ openPageIds: [], lastPageId: null, previousPageId: null })
    expect(await lib.beginTabSession()).toEqual({ pageIds: [], activePageId: null })
  })

  it('persiste a ordem das abas fechadas com a biblioteca sem abas e filtra apenas páginas disponíveis', async () => {
    const book = await lib.create('notebook', null, 'Histórico')
    const first = await lib.create('page', book.id, 'Nota')
    const second = await lib.create('page', book.id, 'Nota')
    await lib.setPreferences({
      openPageIds: [], lastPageId: null, recentlyClosedPageIds: [second.id, book.id, first.id],
    })
    await restart()
    expect(await lib.preferences()).toMatchObject({
      openPageIds: [], lastPageId: null, recentlyClosedPageIds: [second.id, first.id],
    })
    for (const invalid of [[first.id, first.id], ['inválido'], Array.from({ length: MAX_RECENTLY_CLOSED_TABS + 1 }, () => randomUUID())]) {
      await expect(lib.setPreferences({ recentlyClosedPageIds: invalid })).rejects.toThrow('recentlyClosedPageIds')
    }
    await lib.rename(second.id, 'Renomeada')
    await lib.setPreferences({ openPageIds: [first.id], lastPageId: first.id })
    expect((await lib.preferences()).recentlyClosedPageIds).toEqual([second.id])
    await lib.remove(second.id)
    await restart()
    expect((await lib.preferences()).recentlyClosedPageIds).toEqual([])
  })
  it('guarda somente notas ativas nos recentes e acompanha seus UUIDs ao mover ou renomear cadernos', async () => {
    const general = join(root, 'preferences.json')
    await writeFile(general, JSON.stringify({ theme: 'light' }))
    await restart()
    expect(await lib.preferences()).toMatchObject({ recentItemIds: [], showRecentItemPaths: false })

    const book = await lib.create('notebook', null, 'Cursos')
    const archived = await lib.create('notebook', book.id, 'Antigo')
    const page = await lib.create('page', archived.id, 'Aula')
    const open = await lib.create('page', book.id, 'Introdução')
    await lib.setPreferences({ openPageIds: [open.id], recentlyClosedPageIds: [page.id] })
    await lib.setPreferences({ recentItemIds: [open.id, archived.id, page.id, book.id, randomUUID()], showRecentItemPaths: true })
    expect(JSON.parse(await readFile(join(root, 'recent-items.json'), 'utf8'))).toEqual({
      recentItemIds: [open.id, page.id], showRecentItemPaths: true,
    })
    await lib.rename(archived.id, 'Arquivo')
    await lib.move(archived.id, null, 0)
    await restart()
    expect(await lib.preferences()).toMatchObject({
      recentItemIds: [open.id, page.id], showRecentItemPaths: true,
      recentlyClosedPageIds: [page.id], openPageIds: [open.id],
    })
    expect(JSON.parse(await readFile(general, 'utf8'))).not.toHaveProperty('recentItemIds')
    await lib.remove(archived.id)
    await restart()
    expect((await lib.preferences()).recentItemIds).toEqual([open.id])
    for (const invalid of [[open.id, open.id], ['inválido'], Array.from({ length: MAX_RECENT_ITEMS + 1 }, () => randomUUID())]) {
      await expect(lib.setPreferences({ recentItemIds: invalid })).rejects.toThrow('recentItemIds')
    }
    expect((await lib.preferences()).recentItemIds).toEqual([open.id])
  })
  it.each(['recent-items', 'preferences'])('migra o histórico misto de %s.json mantendo a ordem e a exibição do caminho', async name => {
    const notebook = await lib.create('notebook', null, 'Caderno')
    const first = await lib.create('page', notebook.id, 'Primeira')
    const second = await lib.create('page', notebook.id, 'Segunda')
    const recent = { recentItemFilter: 'notebook', recentItemIds: [second.id, notebook.id, randomUUID(), first.id], showRecentItemPaths: true }
    const general = join(root, 'preferences.json')
    await writeFile(general, JSON.stringify({ theme: 'light', ...(name === 'preferences' ? recent : {}) }))
    if (name === 'recent-items') await writeFile(join(root, 'recent-items.json'), JSON.stringify(recent))
    await restart()
    const migrated = { recentItemIds: [second.id, first.id], showRecentItemPaths: true }
    expect(await lib.preferences()).toMatchObject({ ...migrated, theme: 'light' })
    expect(await lib.preferences()).not.toHaveProperty('recentItemFilter')
    expect(JSON.parse(await readFile(join(root, 'recent-items.json'), 'utf8'))).toEqual(migrated)
    expect(JSON.parse(await readFile(general, 'utf8'))).not.toHaveProperty('recentItemFilter')
    expect((await readdir(root)).some(file => file.includes('.invalid-'))).toBe(false)
  })
  it('persiste a organização dos favoritos sem modificar os itens originais e recupera vínculos ao restaurar da lixeira', async () => {
    const general = join(root, 'preferences.json')
    const previous = JSON.stringify({ theme: 'light' })
    await writeFile(general, previous)
    await restart()
    expect((await lib.preferences()).favorites).toEqual([])
    const a = await lib.create('notebook', null, 'Estudos')
    const b = await lib.create('notebook', null, 'Trabalho')
    const page = await lib.create('page', a.id, 'Pauta', 'Arquivo Markdown original')
    const original = await lib.readPage(page.id)
    const folders = createFavoriteFolder([], null, 'Revisão')
    const folderId = folders[0].id
    const favorites = addFavoriteTargets(addFavoriteTargets(folders, folderId, [a.id, page.id]), null, [page.id])
    await lib.setPreferences({ favorites: addFavoriteTargets(favorites, null, [randomUUID()]) })
    expect(await readFile(general, 'utf8')).toBe(previous)
    expect(JSON.parse(await readFile(join(root, 'favorites.json'), 'utf8'))).toEqual({ favorites })
    await expect(lib.setPreferences({ favorites: [...favorites, favorites[0]] })).rejects.toThrow('favorites')
    await lib.rename(page.id, 'Pauta renomeada')
    await lib.move(page.id, b.id, 0)
    await lib.remove(b.id)
    await restart()
    expect((await lib.preferences()).favorites).toEqual(favorites)
    await lib.restore(b.id, null)
    expect((await lib.preferences()).favorites).toEqual(favorites)
    await lib.setPreferences({ favorites: removeFavorites(favorites, [folderId]) })
    expect(await lib.readPage(page.id)).toEqual(original)
    expect((await lib.list()).find(item => item.id === page.id)).toMatchObject({ parentId: b.id, name: 'Pauta renomeada' })
    await lib.remove(b.id)
    await lib.purgeTrash(b.id)
    await restart()
    expect((await lib.preferences()).favorites).toEqual([])
  })
  it('guarda o zoom da página ao mover e restaurar e descarta o registro ao excluir definitivamente', async () => {
    const a = await lib.create('notebook', null, 'A')
    const b = await lib.create('notebook', null, 'B')
    const p = await lib.create('page', a.id, 'Página')
    await lib.setPreferences({ pageZoom: 200, pageZoomOverrides: { [p.id]: 50, [a.id]: 120 } })
    await lib.moveMany([p.id], b.id, 0)
    await lib.removeMany([p.id], true)
    await restart()
    const archived = await lib.preferences()
    expect(archived.pageZoom).toBe(200)
    expect(archived.pageZoomOverrides).toEqual({ [p.id]: 50 })
    await lib.restore(p.id, b.id)
    expect((await lib.preferences()).pageZoomOverrides).toEqual({ [p.id]: 50 })
    await lib.removeMany([p.id], true)
    await lib.purgeTrash(p.id)
    expect((await lib.preferences()).pageZoomOverrides).toEqual({})
  })
  it('as numerações romana e alfabética herdam a preferência antiga e depois podem ser ligadas separadamente', async () => {
    const path = join(root, 'preferences.json')
    await writeFile(path, JSON.stringify({ markdownTyping: { orderedList: false } }))
    await restart()
    const { markdownTyping } = await lib.preferences()
    expect(markdownTyping).toMatchObject({ orderedList: false, romanOrderedList: false, alphaOrderedList: false })
    await lib.setPreferences({ markdownTyping: { ...markdownTyping, romanOrderedList: true } })
    await restart()
    const saved = (await lib.preferences()).markdownTyping
    expect(saved).toMatchObject({ orderedList: false, romanOrderedList: true, alphaOrderedList: false })
    await lib.setPreferences({ markdownTyping: { ...saved, alphaOrderedList: true } })
    await restart()
    expect((await lib.preferences()).markdownTyping).toMatchObject({ orderedList: false, romanOrderedList: true, alphaOrderedList: true })
  })
  it('remove subárvores confirmadas e mantém os arquivos recuperáveis na lixeira', async () => {
    const node = await lib.create('notebook', null, 'Caderno')
    const branch = await lib.create('notebook', node.id, 'Subcaderno')
    const page = await lib.create('page', branch.id, 'Página', 'Conteúdo que deve ser recuperável.')
    const { markdown } = await lib.readPage(page.id)
    await lib.remove(node.id)
    expect(await readFile(join(root, 'trash', page.id + '.md'), 'utf8')).toBe(markdown)
    await expect(lib.readPage(page.id)).rejects.toThrow('inexistente')
    for (const item of await lib.list()) if (item.parentId === null) await lib.remove(item.id)
    await restart()
    expect(await lib.list()).toEqual([])
  })
  it('retoma a fila da lixeira após um arquivo bloqueado pelo sistema', async () => {
    const id = (await lib.preferences()).lastPageId!
    const path = join(root, 'pages', id + '.md')
    const original = await readFile(path)
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error('ocupado'), { code: 'EBUSY' }))
      await lib.remove(id)
      expect((await lib.list()).some((node) => node.id === id)).toBe(false)
      expect(await readFile(path)).toEqual(original)
      expect(warning).toHaveBeenCalledOnce()
    } finally {
      warning.mockRestore()
    }
    await restart()
    expect(await readFile(join(root, 'trash', id + '.md'))).toEqual(original)
    await expect(readFile(path)).rejects.toThrow()
  })
  it('mescla preferências concorrentes e recupera configurações após reabrir', async () => {
    expect((await lib.preferences()).theme).toBe('dark')
    await Promise.all([
      lib.setPreferences({ theme: 'light' }),
      lib.setPreferences({ lastHighlight: '#aabbcc' }),
    ])
    await expect(lib.setPreferences({ theme: 'purple' as 'light' })).rejects.toThrow('inválida')
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', lastHighlight: '#aabbcc' })
    await writeFile(join(root, 'preferences.json'), '{')
    await restart()
    expect(await lib.preferences()).toMatchObject({ theme: 'light', lastHighlight: '#aabbcc' })
    expect((await readdir(root)).some((name) => name.startsWith('preferences.invalid-'))).toBe(true)
  })
  it('lista a pasta original e restaura só os descendentes do mesmo envio, mantendo ordem, IDs e bytes', async () => {
    const origem = await lib.create('notebook', null, 'Origem')
    const antes = await lib.create('notebook', origem.id, 'Antes')
    const pasta = await lib.create('notebook', origem.id, 'Pasta')
    const depois = await lib.create('notebook', origem.id, 'Depois')
    const sub = await lib.create('notebook', pasta.id, 'Sub')
    const guardada = await lib.create('page', sub.id, 'Apagada antes', '# Anterior')
    const atual = await lib.create('page', sub.id, 'Atual', '# Guardada')
    await lib.removeMany([guardada.id], true)
    await lib.removeMany([pasta.id, sub.id], true)
    await restart()
    const entries = await lib.listTrash()
    expect(entries).toHaveLength(2)
    expect(entries).toContainEqual(
      expect.objectContaining({ id: guardada.id, parentPath: 'Origem / Pasta / Sub', parentEntryId: pasta.id,
        notebookCount: 0, pageCount: 1 }),
    )
    expect(entries).toContainEqual(
      expect.objectContaining({ id: pasta.id, parentPath: 'Origem', deletedAt: expect.any(String),
        notebookCount: 2, pageCount: 1 }),
    )
    const restored = await lib.restore(pasta.id, origem.id)
    expect(restored).toEqual(pasta)
    expect((await lib.list()).filter((i) => i.parentId === origem.id).map((i) => i.id)).toEqual([
      antes.id,
      pasta.id,
      depois.id,
    ])
    expect(await lib.readPage(atual.id)).toMatchObject({ markdown: '# Guardada' })
    expect(await lib.listTrash()).toHaveLength(1)
    await expect(lib.readPage(guardada.id)).rejects.toThrow('inexistente')
    await lib.restore(guardada.id, sub.id)
    expect(await lib.readPage(guardada.id)).toMatchObject({ markdown: '# Anterior' })
    expect(await lib.listTrash()).toEqual([])
    await expect(lib.restore(pasta.id, origem.id)).rejects.toThrow('lixeira')
  })

  it('restaura no destino escolhido, valida profundidade e cria Recuperados somente após sucesso', async () => {
    const origem = await lib.create('notebook', null, 'Antigo caderno')
    const page = await lib.create('page', origem.id, 'Página', 'original')
    await lib.remove(page.id)
    await lib.remove(origem.id)
    await expect(lib.restore(page.id, origem.id)).rejects.toThrow('destino')
    expect((await lib.list()).find((i) => i.name === 'Recuperados')).toBeUndefined()
    const restored = await lib.restore(page.id, 'recovered')
    const recovered = (await lib.list()).find((i) => i.name === 'Recuperados')!
    expect(restored.parentId).toBe(recovered.id)
    const folder = await lib.restore(origem.id, 'recovered')
    expect(folder.parentId).toBe(recovered.id)
    let deep = await lib.create('notebook', null, 'Nível 1')
    for (let level = 2; level <= 9; level++)
      deep = await lib.create('notebook', deep.id, 'Nível ' + level)
    const ultimo = await lib.create('notebook', origem.id, 'Último caderno')
    await lib.move(page.id, ultimo.id, 0)
    await lib.remove(origem.id)
    await expect(lib.restore(origem.id, deep.id)).rejects.toThrow('10 níveis de cadernos')
    expect((await lib.listTrash()).map((i) => i.id)).toEqual([origem.id])
    expect((await lib.restore(origem.id, deep.parentId)).parentId).toBe(deep.parentId)
    await restart()
    expect((await lib.list()).find(item => item.id === page.id)?.parentId).toBe(ultimo.id)
    expect((await lib.readPage(page.id)).markdown).toBe('original')
  })

  it('reverte uma restauração interrompida e permite repetir depois de reabrir', async () => {
    const folder = await lib.create('notebook', null, 'Curso')
    const a = await lib.create('page', folder.id, 'Primeira', 'A')
    const b = await lib.create('page', folder.id, 'Segunda', 'B')
    await lib.remove(folder.id)
    const renameFile = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises'))
      .rename
    const linkFile = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).link
    vi.mocked(link).mockImplementation(async (from, to) => {
      if (String(from) === join(root, 'trash', b.id + '.md')) throw Error('arquivo bloqueado')
      return linkFile(from, to)
    })
    vi.mocked(rename).mockImplementation(async (from, to) => {
      if (String(from) === join(root, 'pages', a.id + '.md')) throw Error('reversão bloqueada')
      return renameFile(from, to)
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await expect(lib.restore(folder.id, null)).rejects.toThrow('arquivo bloqueado')
      expect((await lib.list()).some((i) => i.id === folder.id)).toBe(false)
      expect(await readFile(join(root, 'pages', a.id + '.md'), 'utf8')).toBe('A')
      expect((await lib.listTrash()).some((i) => i.id === folder.id)).toBe(true)
    } finally {
      vi.mocked(link).mockImplementation(linkFile)
      vi.mocked(rename).mockImplementation(renameFile)
      warn.mockRestore()
    }
    await restart()
    expect(await readFile(join(root, 'trash', a.id + '.md'), 'utf8')).toBe('A')
    await expect(readFile(join(root, 'pages', a.id + '.md'))).rejects.toThrow()
    await lib.restore(folder.id, null)
    expect((await lib.readPage(a.id)).markdown).toBe('A')
    expect((await lib.readPage(b.id)).markdown).toBe('B')
  })

  it('preserva conflito no destino e recusa restaurar se o Markdown do grupo faltar', async () => {
    const folder = await lib.create('notebook', null, 'Pasta')
    const page = await lib.create('page', folder.id, 'Nota', 'arquivado')
    await lib.remove(folder.id)
    const original = join(root, 'pages', page.id + '.md')
    await writeFile(original, 'externo')
    await expect(lib.restore(folder.id, null)).rejects.toThrow('Já existe')
    expect(await readFile(original, 'utf8')).toBe('externo')
    await unlink(original)
    await unlink(join(root, 'trash', page.id + '.md'))
    await expect(lib.restore(folder.id, null)).rejects.toThrow('não encontrado')
    expect((await lib.listTrash()).map((i) => i.id)).toEqual([folder.id])
    expect((await lib.list()).some((i) => i.id === folder.id)).toBe(false)
  })

  it('confere o modo confirmado antes de apagar e conclui remoções físicas pendentes no reinício', async () => {
    const defaults = await lib.preferences()
    expect(defaults).toMatchObject({
      useTrash: true,
      confirmTrashNotebooks: true,
      confirmTrashMultiplePages: true,
      confirmTrashSinglePage: false,
    })
    const notebook = await lib.create('notebook', null, 'Limpeza')
    const a = await lib.create('page', notebook.id, 'Separada', 'preservada')
    const b = await lib.create('page', notebook.id, 'Permanente', 'removida')
    await lib.remove(a.id)
    await lib.setPreferences({ useTrash: false, confirmTrashSinglePage: true })
    await expect(lib.removeMany([notebook.id], true)).rejects.toThrow('preferência')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      vi.mocked(unlink).mockRejectedValueOnce(Object.assign(Error('arquivo ocupado'), { code: 'EBUSY' }))
      expect(await lib.removeMany([notebook.id], false)).toBe(1)
      expect(await readFile(join(root, 'pages', b.id + '.md'), 'utf8')).toBe('removida')
    } finally {
      warn.mockRestore()
    }
    await restart()
    expect(await lib.preferences()).toMatchObject({ useTrash: false, confirmTrashSinglePage: true })
    await expect(readFile(join(root, 'pages', b.id + '.md'))).rejects.toThrow()
    expect((await lib.listTrash()).map((i) => i.id)).toEqual([a.id])
    expect(await readFile(join(root, 'trash', a.id + '.md'), 'utf8')).toBe('preservada')
    await lib.setPreferences({ useTrash: true })
    await expect(lib.removeMany([(await lib.list())[0].id], false)).rejects.toThrow('preferência')
  })

  it('exclui da lixeira somente o grupo escolhido e retoma a limpeza sem reimportar o arquivo', async () => {
    const n = await lib.create('notebook', null, 'Para remover')
    const separada = await lib.create('page', n.id, 'Separada', 'independente')
    const dependente = await lib.create('page', n.id, 'Outra', 'removida')
    await lib.remove(separada.id)
    await lib.remove(n.id)
    await expect(lib.purgeTrash(dependente.id)).rejects.toThrow('lixeira')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      vi.mocked(unlink).mockRejectedValueOnce(Object.assign(Error('bloqueado'), { code: 'EBUSY' }))
      expect(await lib.purgeTrash(n.id)).toBe(1)
    } finally {
      warn.mockRestore()
    }
    await restart()
    expect((await lib.listTrash()).map((i) => i.id)).toEqual([separada.id])
    expect(await readdir(join(root, 'trash'))).toEqual([separada.id + '.md'])
    await lib.restore(separada.id, 'recovered')
    expect((await lib.readPage(separada.id)).markdown).toBe('independente')
  })

  it('serializa restaurações concorrentes e funciona em volumes sem hard links', async () => {
    const folder = await lib.create('notebook', null, 'Imagens')
    const page = await lib.create('page', folder.id, 'Rascunho', 'arquivo independente')
    await lib.remove(page.id)
    vi.mocked(link).mockRejectedValueOnce(Object.assign(Error('volume diferente'), { code: 'EXDEV' }))
    const results = await Promise.allSettled([
      lib.restore(page.id, folder.id),
      lib.restore(page.id, folder.id),
    ])
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected'])
    expect((await lib.readPage(page.id)).markdown).toBe('arquivo independente')
    expect(await lib.listTrash()).toEqual([])
  })

  it('preserva o arquivo se um editor externo ocupa o destino entre a validação e a restauração', async () => {
    const folder = await lib.create('notebook', null, 'Destino')
    const page = await lib.create('page', folder.id, 'Nota', 'arquivado')
    await lib.remove(page.id)
    vi.mocked(link).mockImplementationOnce(async (_from, to) => {
      await writeFile(to, 'externo concorrente')
      throw Object.assign(Error('ocupado'), { code: 'EEXIST' })
    })
    await expect(lib.restore(page.id, folder.id)).rejects.toThrow()
    await restart()
    expect(await readFile(join(root, 'pages', page.id + '.md'), 'utf8')).toBe('externo concorrente')
    expect(await readFile(join(root, 'trash', page.id + '.md'), 'utf8')).toBe('arquivado')
    expect((await lib.listTrash()).map((i) => i.id)).toEqual([page.id])
  })

  it('perfis antigos disponibilizam UUIDs da lixeira anterior para recuperar o Markdown', async () => {
    const id = '78b88291-930d-40c9-9dbc-f40467c6bfa2'
    const path = join(root, 'trash', id + '.md')
    const originalDate = new Date('2013-03-15T12:01:00.000Z')
    await writeFile(path, 'anotação antiga')
    await utimes(path, originalDate, originalDate)
    await restart()
    const entries = await lib.listTrash()
    expect(entries).toEqual([
      { id, parentId: null, parentEntryId: null, parentPath: null, deletedAt: null, name: 'Nota ' + id,
        kind: 'page', notebookCount: 0, pageCount: 1, memberIds: [id] },
    ])
    expect(hasOriginalTrashLocation(entries[0])).toBe(false)
    const top = (await lib.list()).filter(node => node.parentId === null)
    expect(await lib.restore(id, null)).toMatchObject({ parentId: null, position: top.length })
    expect(await lib.readPage(id)).toMatchObject({
      markdown: 'anotação antiga',
      createdAt: originalDate.toISOString(),
    })
  })

  it('reabre uma nota criada na raiz e recupera sua posição original após passar pela lixeira', async () => {
    const note = await lib.create('page', null, 'Nota avulsa', '# Texto pessoal\n')
    const initial = await lib.readPage(note.id)
    await lib.create('notebook', null, 'Caderno seguinte')
    const tree = await lib.list()
    await restart()
    expect(await lib.list()).toEqual(tree)
    await lib.remove(note.id)
    await restart()
    const [entry] = await lib.listTrash()
    expect(entry).toMatchObject({ id: note.id, parentId: null })
    expect(hasOriginalTrashLocation(entry)).toBe(true)
    expect(await lib.restore(note.id, null)).toEqual(note)
    expect(await lib.list()).toEqual(tree)
    expect(await lib.readPage(note.id)).toEqual(initial)
  })

  it('preserva imagens locais com nomes estáveis e valida os bytes', async () => {
    const path = join(root, 'figura.jpg')
    await writeFile(path, '<svg></svg>')
    await expect(lib.importImage({ kind: 'file', path })).rejects.toThrow('imagem')
    const bytes = Buffer.from('89504e470d0a1a0a', 'hex')
    await writeFile(path, bytes)
    const image = await lib.importImage({ kind: 'file', path })
    expect(image.alt).toBe('figura')
    expect(image.src).toMatch(/^\.\.\/assets\/[\da-f-]{36}\.png$/)
    expect(await readFile(join(root, 'pages', image.src))).toEqual(bytes)
    expect((await readNoteImage(root, image.src)).bytes).toEqual(bytes)
    for (const source of [path, pathToFileURL(path).href, '../assets/../../figura.jpg', '../preferences.json'])
      await expect(readNoteImage(root, source)).rejects.toThrow('Anexo')
    await expect(lib.readPage('../preferences.json')).rejects.toThrow('inválido')
  })
  it('reutiliza os mesmos bytes de imagem do disco e da área de transferência com descrições independentes', async () => {
    const path = join(root, 'captura única.png')
    const gif = Buffer.from('GIF89aclipboard')
    await writeFile(path, gif)
    const file = await lib.importImage({ kind: 'file', path: pathToFileURL(path).href })
    const pixels = await lib.importImage({ kind: 'bytes', bytes: new Uint8Array(gif), name: 'Recorte.png' })
    await unlink(path)
    await restart()
    for (const image of [file, pixels]) {
      expect(image.src).toMatch(/^\.\.\/assets\/[\da-f-]{36}\.gif$/)
      expect(await readFile(join(root, 'pages', image.src))).toEqual(gif)
    }
    expect(file.alt).toBe('captura única')
    expect(pixels.alt).toBe('Recorte')
    expect(file.src).toBe(pixels.src)
    expect(await readdir(join(root, 'assets'))).toEqual([file.src.split('/').at(-1)])
  })
  it('guarda o vetor SVG original de arquivo, clipboard e web e o lê de volta para exportação', async () => {
    const xml = '<?xml version="1.0"?>\n<!-- diagrama -->\n' +
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><text x="2" y="8">A &amp; B</text></svg>'
    const utf8 = Buffer.from(xml)
    const utf16 = Buffer.from('\uFEFF' + xml, 'utf16le')
    const path = join(root, 'diagrama.svg')
    await writeFile(path, utf16)
    const file = await lib.importImage({ kind: 'file', path })
    const paste = await lib.importImage({ kind: 'bytes', bytes: utf8 })
    const web = await lib.importImage({ kind: 'url', url: 'https://example.org/desenho' }, async (_url, init) => {
      expect(new Headers(init.headers).get('Accept')).toContain('image/svg+xml')
      return new Response(utf8.toString(), { headers: { 'Content-Type': 'image/svg+xml' } })
    })
    await unlink(path)
    await restart()
    expect(file.alt).toBe('diagrama')
    for (const [attachment, bytes] of [[file, utf16], [paste, utf8], [web, utf8]] as const) {
      expect(attachment.src).toMatch(/^\.\.\/assets\/[\da-f-]{36}\.svg$/)
      expect(await readFile(join(root, 'pages', attachment.src))).toEqual(bytes)
      expect(await readNoteImage(root, attachment.src)).toMatchObject({ bytes, viewBoxSize: { width: 24, height: 12 } })
    }
  })
  it('descarta XML inválido, HTML com um SVG e declarações de entidades antes de criar um anexo', async () => {
    const rootTag = '<svg xmlns="http://www.w3.org/2000/svg">'
    for (const xml of [
      '<html>' + rootTag + '</svg></html>',
      '<svg xmlns="urn:other"></svg>',
      rootTag + '<circle></svg>',
      '<!DOCTYPE svg [<!ENTITY nome "um">]>' + rootTag + '</svg>',
      rootTag + '</svg>' + rootTag + '</svg>',
    ]) {
      await expect(lib.importImage({ kind: 'bytes', bytes: Buffer.from(xml), name: 'figura.svg' }))
        .rejects.toThrow('imagem')
    }
    expect(await readdir(join(root, 'assets'))).toEqual([])
  })
  it('baixa os bytes de uma imagem da web e só publica anexos dentro do limite e com assinatura suportada', async () => {
    const url = 'https://example.org/a%20figura?width=20'
    const image = await lib.importImage({ kind: 'url', url }, async () => new Response('GIF89aweb'))
    expect(image.alt).toBe('a figura')
    expect(await readFile(join(root, 'pages', image.src), 'utf8')).toBe('GIF89aweb')
    await expect(lib.importImage({ kind: 'url', url }, async () => new Response('<html>imagem</html>')))
      .rejects.toThrow('imagem')
    await expect(lib.importImage({ kind: 'url', url }, async () => new Response('GIF89a', {
      headers: { 'Content-Length': String(MAX_IMAGE_BYTES + 1) },
    }))).rejects.toThrow('32 MB')
    await expect(lib.importImage({ kind: 'url', url }, async () => new Response(new Uint8Array(MAX_IMAGE_BYTES + 1))))
      .rejects.toThrow('32 MB')
    const request = vi.fn()
    await expect(lib.importImage({ kind: 'url', url: 'file:///tmp/local' }, request)).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
    expect(await readdir(join(root, 'assets'))).toEqual([image.src.split('/').at(-1)])
  })
})
