import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'

const note = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Recuperar notas', exact: true })
const preview = (page: Page) => dialog(page).getByRole('region', { name: 'Prévia da cópia' })
const entries = (page: Page) => page.evaluate(() => window.desktop.listRecoveries())
const activePage = (page: Page) => page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
const content = (page: Page, id: string) => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)

async function reopen(app: ElectronApplication, dataDir: string, crash: boolean, check: (page: Page) => Promise<void>) {
  expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(dataDir)
  if (crash) {
    const child = app.process()
    const exited = once(child, 'exit')
    expect(child.kill('SIGKILL')).toBe(true)
    await exited
  } else {
    const closed = app.waitForEvent('close')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await closed
  }
  const restarted = await launch(dataDir)
  try {
    expect(await restarted.evaluate(({ app }) => app.getPath('userData'))).toBe(dataDir)
    await check(await restarted.firstWindow())
  } finally { await restarted.close() }
}

async function openRecovery(page: Page) {
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
  await page.getByRole('group', { name: 'Arquivo', exact: true }).getByRole('button', { name: 'Recuperar notas…' }).click()
  await expect(dialog(page)).toBeVisible()
}

test('recorte total interrompido oferece a prévia e recupera os anexos em outra nota', async ({ app, page, dataDir }) => {
  const files = [await readFile('build/icon.png'), await readFile(mediaPath('playback/video.mp4'))]
  const { id, sources } = await page.evaluate(async ([png, mp4]) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const bytes = (data: string) => Uint8Array.from(atob(data), ch => ch.charCodeAt(0))
    const image = await api.importImage({ kind: 'bytes', name: 'Diagrama.png', bytes: bytes(png) })
    const video = await api.importMedia(new File([bytes(mp4)], 'Aula.mp4'))
    const markdown = [
      'Plano de **estudo**',
      '<p><img src="' + image.src + '" alt="Diagrama" width="64"></p>',
      '<figure data-notarium="media"><a href="' + video.src + '">Aula.mp4</a></figure>',
      'Fim da anotação',
    ].join('\n\n')
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return { id, sources: [image.src, video.src] }
  }, files.map(file => file.toString('base64')))
  await page.reload()
  await expect(note(page).getByAltText('Diagrama')).toBeVisible()
  await note(page).press('Control+a')
  await page.keyboard.press('Control+x')
  // Wait for the point at which the canonical file alone cannot recover the cut.
  await expect.poll(async () => (await content(page, id)).trim()).toBe('<p></p>')
  await reopen(app, dataDir, true, async next => {
    await expect(dialog(next)).toBeVisible()
    expect(await entries(next)).toMatchObject([{ pageId: id, reason: 'cleared', prompt: true }])
    await expect(dialog(next).getByRole('list', { name: 'Cópias disponíveis' })).toContainText('Artigo 5º')
    await expect(preview(next)).toContainText('Plano de estudo')
    await expect(preview(next)).toContainText('Fim da anotação')
    await expect(preview(next).locator('img, video, audio, iframe')).toHaveCount(0)
    await dialog(next).getByRole('button', { name: 'Ver Markdown' }).click()
    const markdown = await dialog(next).getByLabel('Markdown da cópia').inputValue()
    expect(markdown).toContain('**estudo**')
    for (const src of sources) expect(markdown).toContain(src)
    const before = await next.evaluate(() => window.desktop.list())
    const original = before.find(item => item.id === id)!
    await dialog(next).getByRole('button', { name: 'Recuperar em nova nota' }).click()
    await expect(dialog(next)).toBeHidden()
    const after = await next.evaluate(() => window.desktop.list())
    const created = after.filter(item => !before.some(old => old.id === item.id))
    expect(created).toMatchObject([{ kind: 'page', parentId: original.parentId }])
    await expect.poll(() => activePage(next)).toBe(created[0].id)
    expect((await content(next, id)).trim()).toBe('<p></p>')
    expect((await content(next, created[0].id)).trim()).toBe(markdown.trim())
    await expect(note(next).getByAltText('Diagrama')).toHaveAttribute('width', '64')
    await expect(note(next).locator('figure.media-file strong')).toHaveText('Aula.mp4')
    for (const [index, src] of sources.entries())
      expect(await readFile(join(dataDir, 'assets', basename(src)))).toEqual(files[index])
    expect(await entries(next)).toEqual([])
  })
})

test('uma limpeza preserva a última digitação pendente e permite conferir ou descartar depois', async ({ app, page, dataDir }) => {
  const id = await activePage(page)
  await page.clock.install()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000))
  await note(page).fill('Trecho')
  await expect.poll(async () => (await content(page, id)).trim()).toBe('# Trecho')
  await note(page).press('Control+End')
  await page.keyboard.insertText(' em edição')
  expect(await content(page, id)).not.toContain('em edição')
  await note(page).press('Control+a')
  await page.keyboard.press('Backspace')
  await page.clock.runFor(600)
  await expect.poll(async () => (await content(page, id)).trim()).toBe('<p></p>')
  await reopen(app, dataDir, false, async next => {
    await expect(note(next)).toBeVisible()
    await expect(dialog(next)).toBeHidden()
    await openRecovery(next)
    await expect(preview(next)).toContainText('Trecho em edição')
    const copies = await entries(next)
    expect(copies).toMatchObject([{ pageId: id, reason: 'cleared', prompt: false }])
    await dialog(next).getByRole('button', { name: 'Depois' }).click()
    await openRecovery(next)
    const discard = dialog(next).getByRole('button', { name: 'Descartar cópia…' })
    const confirm = next.getByRole('dialog', { name: 'Descartar cópia?', exact: true })
    await discard.click()
    await confirm.getByRole('button', { name: 'Cancelar' }).click()
    expect(await entries(next)).toEqual(copies)
    await discard.click()
    await confirm.getByRole('button', { name: 'Descartar cópia', exact: true }).click()
    await expect.poll(() => entries(next)).toEqual([])
    expect((await content(next, id)).trim()).toBe('<p></p>')
  })
})

test('colar de volta o mesmo conteúdo não oferece uma cópia redundante após interrupção', async ({ app, page, dataDir }) => {
  const id = await activePage(page)
  const text = 'Conteúdo recolocado'
  await note(page).fill(text)
  await expect.poll(async () => (await content(page, id)).trim()).toBe('# ' + text)
  await note(page).press('Control+a')
  await page.keyboard.press('Control+x')
  await expect.poll(async () => (await content(page, id)).trim()).toBe('<p></p>')
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await content(page, id)).trim()).toBe('# ' + text)
  await reopen(app, dataDir, true, async next => {
    await expect(note(next)).toHaveText(text)
    expect(await entries(next)).toEqual([])
    await expect(dialog(next)).toBeHidden()
  })
})

test('o ponto de recuperação protege a digitação antes da próxima gravação da nota', async ({ app, page, dataDir }) => {
  const id = await activePage(page)
  await page.clock.install()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000))
  await note(page).fill('Base')
  await expect.poll(async () => (await content(page, id)).trim()).toBe('# Base')
  await expect(page.locator('.save-state')).toHaveText('Salvo')
  await note(page).press('Control+End')
  await page.keyboard.insertText(' em edição')
  await page.clock.runFor(120)
  // An IPC read runs behind the checkpoint, without advancing the renderer
  // clock or letting the normal save commit the last few characters.
  expect((await content(page, id)).trim()).toBe('# Base')
  const path = join(dataDir, 'pages', id + '.md')
  const before = await readFile(path)
  await reopen(app, dataDir, true, async next => {
    await expect(preview(next)).toContainText('Base em edição')
    // Replacing the whole sample article with "Base" also protected the
    // previous text. The interrupted edit has priority over that copy.
    expect(await entries(next)).toMatchObject([
      { pageId: id, reason: 'pending', prompt: true },
      { pageId: id, reason: 'changed', prompt: false },
    ])
    await dialog(next).getByRole('button', { name: 'Depois' }).click()
    await expect(note(next)).toHaveText('Base')
    expect(await readFile(path)).toEqual(before)
    await openRecovery(next)
    await expect(preview(next)).toContainText('Base em edição')
  })
})

test('um conflito de revisão recupera a edição local sem sobrescrever o arquivo externo', async ({ app, page, dataDir }) => {
  const id = await activePage(page)
  const path = join(dataDir, 'pages', id + '.md')
  const external = 'Texto alterado fora do ArcoVerde\n'
  const local = 'Minha versão ainda aberta'
  await writeFile(path, external)
  await note(page).fill(local)
  await expect(page.getByRole('button', { name: 'Salvar cópia' })).toBeVisible()
  await reopen(app, dataDir, true, async next => {
    await expect(preview(next)).toContainText(local)
    expect(await entries(next)).toMatchObject([
      { pageId: id, reason: 'pending', prompt: true },
      { pageId: id, reason: 'changed', prompt: false },
    ])
    await dialog(next).getByRole('button', { name: 'Recuperar em nova nota' }).click()
    await expect(note(next)).toHaveText(local)
    expect(await readFile(path, 'utf8')).toBe(external)
    const remaining = await entries(next)
    expect(remaining).toMatchObject([{ pageId: id, reason: 'changed' }])
    expect(await next.evaluate(id => window.desktop.readRecovery(id), remaining[0].id)).toContain('Direitos fundamentais')
  })
})

test('colar por cima de toda a nota oferece a versão anterior no menu, sem interromper a abertura', async ({ app, page, dataDir }) => {
  const id = await activePage(page)
  await app.evaluate(({ clipboard }) => clipboard.writeText('Texto novo'))
  await note(page).press('Control+a')
  await page.keyboard.press('Control+v')
  await expect.poll(() => content(page, id)).toContain('Texto novo')
  await reopen(app, dataDir, true, async next => {
    await expect(note(next)).toHaveText('Texto novo')
    await expect(dialog(next)).toBeHidden()
    await openRecovery(next)
    await expect(dialog(next)).toContainText('Antes da alteração')
    await expect(preview(next)).toContainText('Direitos fundamentais')
    await dialog(next).getByRole('button', { name: 'Recuperar em nova nota' }).click()
    await expect(note(next)).toContainText('Liberdade de expressão')
    expect(await content(next, id)).toContain('Texto novo')
    expect(await entries(next)).toEqual([])
  })
})
