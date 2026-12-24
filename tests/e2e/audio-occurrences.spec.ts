import { mediaPath } from '../synthetic/paths'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'
import { openTreeNoteInNewTab } from './tree'

async function openRecording(page: Page, file: 'audio.mp3' | 'audio.m4a') {
  const ref = await page.evaluate(async path => {
    const api = window.desktop
    const audio = await api.importMedia(path)
    const card = '<figure data-notarium="media"><a href="' + audio.src + '">' + audio.name + '</a></figure>'
    const note = await api.create('page', null, 'Gravações', [card, card].join('\n\n'))
    await api.setPreferences({
      lastPageId: note.id, openPageIds: [note.id], localMediaMode: 'click', showLinkCounts: false,
      confirmSingleMediaDeletion: false,
    })
    return audio
  }, mediaPath('playback/' + file))
  await page.reload()
  const cards = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('figure.media-file')
  const badges = cards.locator('.audio-occurrence-count:visible')
  const menu = page.locator('.media-occurrences-menu')
  const current = menu.locator('.media-occurrence-go[aria-current="location"]')
  const go = (section: string) => menu.locator('.media-occurrence-go').filter({ hasText: section }).click()
  await expect(cards).toHaveCount(2)
  return { ref, cards, badges, menu, current, go }
}

async function addBookmark(card: Locator, time: string, title: string) {
  const page = card.page()
  await card.locator('figcaption strong').click({ button: 'right' })
  await page.getByText(/^Marcar este instante \(/).click()
  const form = page.getByRole('dialog', { name: 'Marcar este instante' })
  await form.getByLabel('Instante', { exact: true }).fill(time)
  await form.getByLabel('Título (opcional)').fill(title)
  await form.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(form).toBeHidden()
}

async function expectBookmark(card: Locator, title: string) {
  const page = card.page()
  await card.getByRole('button', { name: 'Marcadores de tempo' }).click()
  await page.getByText('Marcadores desta mídia', { exact: true }).click()
  const list = page.getByRole('dialog', { name: 'Marcadores desta mídia' })
  await expect(list.locator('.media-bookmark-seek span')).toHaveText([title])
  await list.getByRole('button', { name: 'Fechar', exact: true }).click()
}

test('o MP3 compartilha marcadores entre notas e separa a contagem e os marcadores da cópia', async ({ page }) => {
  const { ref, cards, badges, menu, current, go } = await openRecording(page, 'audio.mp3')
  await addBookmark(cards.first(), '0:01', 'Entrevista')
  const copyId = await page.evaluate(async ref => {
    const api = window.desktop
    const copy = await api.attachmentDocument(ref, { type: 'copy', name: 'Estudo.mp3', clean: true })
    const original = '<figure data-notarium="media"><a href="' + ref.src + '">' + ref.name + '</a></figure>'
    const independent = '<figure data-notarium="media" data-document-id="' + copy.id +
      '"><a href="' + ref.src + '">' + copy.name + '</a></figure>'
    await api.create('page', null, 'Análise', [
      '# Fonte', original, '# Perguntas', independent, '# Respostas', independent,
    ].join('\n\n'))
    return copy.id
  }, ref)
  const bookmarks = (id?: string) => page.evaluate(({ src, id }) =>
    window.desktop.mediaBookmarks(src, undefined, id), { src: ref.src, id })
  expect(await bookmarks(copyId)).toEqual([])
  await page.reload()
  await expect(badges.first()).toHaveAttribute('data-count', '3')
  await expect(badges.first()).toHaveAttribute('title', 'Outras notas com este áudio')
  await badges.first().click()
  await expect(menu).toContainText('3 ocorrências em 2 notas')
  await expect(menu).not.toContainText(/Perguntas|Respostas/)
  await expect(current).toContainText('Áudio 1')
  await go('Fonte')
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Análise')
  await expect(cards.first()).toHaveClass(/ProseMirror-selectednode/)
  await expect(cards.locator('audio')).toHaveCount(0)
  await expectBookmark(cards.first(), 'Entrevista')
  await addBookmark(cards.nth(1), '0:02', 'Nota pessoal')
  expect(await bookmarks()).toMatchObject([{ seconds: 1, title: 'Entrevista' }])
  expect(await bookmarks(copyId)).toMatchObject([{ seconds: 2, title: 'Nota pessoal' }])
  await expect.poll(() => badges.evaluateAll(buttons => buttons.map(button =>
    getComputedStyle(button, '::before').content))).toEqual(['"3"', '"2"', '"2"'])
  await expect(badges.nth(1)).toHaveAttribute('title', 'Outras ocorrências nesta nota')
  await badges.nth(1).click()
  await expect(menu).toContainText('2 ocorrências nesta nota')
  await expect(menu).not.toContainText(/Gravações|Fonte/)
  await expect(current).toContainText('Perguntas')
  await go('Respostas')
  await expect(cards.last()).toHaveClass(/ProseMirror-selectednode/)
  await expect(cards.last()).toBeInViewport()
  await expectBookmark(cards.last(), 'Nota pessoal')
  await expect(cards.locator('audio')).toHaveCount(0)
})

test('consultar as ocorrências mantém o áudio em reprodução no mesmo player', async ({ page }) => {
  const { cards, badges, current, menu } = await openRecording(page, 'audio.mp3')
  await expect(badges).toHaveCount(2)
  const card = cards.first()
  await card.getByRole('button', { name: /^Reproduzir áudio/ }).click()
  const audio = card.locator('audio')
  await expect(audio).toHaveJSProperty('paused', false)
  await audio.evaluate(el => { el.dataset.initial = 'sim' })
  await badges.first().click()
  await expect(current).toContainText('Áudio 1')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(audio).toHaveAttribute('data-initial', 'sim')
  await expect(audio).toHaveJSProperty('paused', false)
})

test('copiar com progresso preserva os instantes com novos identificadores e não soma a cópia ao original', async ({ page }) => {
  const { ref, cards, badges } = await openRecording(page, 'audio.m4a')
  await addBookmark(cards.first(), '0:01.250', 'Conclusão')
  await cards.first().locator('figcaption strong').click({ button: 'right' })
  await page.getByRole('button', { name: 'Criar cópia independente…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Criar cópia independente' })
  await expect(dialog.getByLabel('Copiar marcadores de tempo e progresso')).toBeChecked()
  await dialog.getByLabel('Nome da cópia').fill('Rascunho.m4a')
  await dialog.getByRole('button', { name: 'Criar cópia', exact: true }).click()
  await expect(cards).toHaveCount(3)
  await expect(cards.nth(1).locator('strong')).toHaveText('Rascunho.m4a')
  await expectBookmark(cards.nth(1), 'Conclusão')
  await expect(cards.nth(1).locator('.audio-occurrence-count')).toHaveCount(0)
  await expect(badges).toHaveCount(2)
  await expect(badges.first()).toHaveAttribute('data-count', '2')
  const { original, copy } = await page.evaluate(async ref => {
    const api = window.desktop
    const duplicate = (await api.attachmentDocument(ref)).related!.find(d => d.name === 'Rascunho.m4a')!
    return {
      original: await api.mediaBookmarks(ref.src),
      copy: await api.mediaBookmarks(ref.src, undefined, duplicate.id),
    }
  }, ref)
  expect(copy).toMatchObject([{ seconds: 1.25, title: 'Conclusão' }])
  expect(copy[0].id).not.toBe(original[0].id)
})

test('a preferência dos áudios começa ativa e vale para os cartões M4A já abertos', async ({ page }) => {
  const { badges, cards, go } = await openRecording(page, 'audio.m4a')
  const configure = async (enabled: boolean) => {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const prefs = page.getByRole('dialog', { name: 'Preferências' })
    await prefs.getByRole('searchbox').fill('áudios locais')
    const option = prefs.getByLabel('Mostrar o número de ocorrências nos áudios locais')
    await expect(option).toBeChecked({ checked: !enabled })
    await option.setChecked(enabled)
    await prefs.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(prefs).toBeHidden()
  }
  expect(await page.evaluate(() => window.desktop.preferences())).toMatchObject({ showAudioOccurrences: true })
  await expect(badges).toHaveCount(2)
  await configure(false)
  await expect(badges).toHaveCount(0)
  await page.reload()
  await expect(cards).toHaveCount(2)
  expect(await page.evaluate(() => window.desktop.preferences())).toMatchObject({
    showAudioOccurrences: false, showVideoOccurrences: true, showImageOccurrences: true, showPdfOccurrences: true,
  })
  await expect(badges).toHaveCount(0)
  await configure(true)
  await expect(badges.first()).toHaveAttribute('data-count', '2')
  await badges.first().press('Enter')
  await go('Áudio 2')
  await expect(cards.last()).toHaveClass(/ProseMirror-selectednode/)
  await expect(cards.locator('audio')).toHaveCount(0)
  await page.keyboard.press('Delete')
  await expect(cards).toHaveCount(1)
  await expect(badges).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(badges).toHaveCount(2)
})

test('Ctrl+C mantém a identidade e os marcadores de uma cópia entre cartões sem texto', async ({ page }) => {
  const { ref, cards, badges } = await openRecording(page, 'audio.mp3')
  await page.evaluate(async ref => {
    const api = window.desktop
    await api.create('page', null, 'Discussão', 'Minha análise')
    await api.mediaBookmarks(ref.src, { type: 'add', seconds: 1, title: 'Original' })
  }, ref)
  await page.reload()
  await cards.first().locator('figcaption strong').click({ button: 'right' })
  await page.getByRole('button', { name: 'Criar cópia independente…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Criar cópia independente' })
  await dialog.getByLabel('Nome da cópia').fill('Entrevista.mp3')
  await dialog.getByLabel('Começar em branco').check()
  await dialog.getByRole('button', { name: 'Criar cópia', exact: true }).click()
  await expect(cards).toHaveCount(3)
  await addBookmark(cards.nth(1), '0:01.125', 'Revisão')
  await cards.nth(1).locator('figcaption strong').click()
  await page.keyboard.press('Control+c')
  await openTreeNoteInNewTab(page, 'Discussão')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.press('Control+End')
  await editor.press('Enter')
  await editor.press('Control+v')
  await expect(cards.locator('figcaption strong')).toHaveText(['Entrevista.mp3'])
  await expect(badges).toHaveAttribute('data-count', '2')
  await expectBookmark(cards.first(), 'Revisão')
  expect(await page.evaluate(src => window.desktop.mediaBookmarks(src), ref.src)).toMatchObject([{ title: 'Original' }])
})

test('Ctrl+C copia o cartão alcançado pelo indicador em uma nota somente leitura', async ({ page, app }) => {
  const { ref, cards, badges, go } = await openRecording(page, 'audio.m4a')
  await page.evaluate(async () => {
    const api = window.desktop
    await api.setPreferences({ readOnlyPageIds: [(await api.preferences()).lastPageId!] })
  })
  await page.reload()
  await badges.first().click()
  await go('Áudio 2')
  await expect(cards.last()).toHaveClass(/ProseMirror-selectednode/)
  await page.keyboard.press('Control+c')
  const html = await app.evaluate(async ({ clipboard }) => (await (await clipboard.read())[0].getType('text/html')).text())
  expect(html).toContain(ref.src)
  await expect(cards).toHaveCount(2)
})
