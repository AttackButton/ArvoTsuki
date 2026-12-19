import { raster } from '../synthetic/images'
import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, launch, test } from './electronFixture'

const note = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const read = (page: Page, id: string) => page.evaluate(async id => (await window.desktop.readPage(id)).markdown.trim(), id)

test.beforeEach(async ({ app, dataDir }) => {
  expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(dataDir)
})

async function openNote(page: Page) {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Texto antigo', (await api.readPage(id)).revision)
    return id
  })
  await page.clock.install()
  await page.reload()
  await expect(note(page)).toHaveText('Texto antigo')
  return id
}

async function afterIdle(page: Page) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000))
}

async function interruptAndReopen(app: ElectronApplication, page: Page, dataDir: string, id: string,
  verify: (next: Page) => Promise<void>) {
  // Only the renderer clock is paused. A read queues behind writes already
  // sent to Main, without flushing pending edits or imposing a disk timeout.
  await read(page, id)
  const child = app.process()
  const exited = once(child, 'exit')
  expect(child.kill('SIGKILL')).toBe(true)
  await exited
  const restarted = await launch(dataDir)
  try {
    const next = await restarted.firstWindow()
    await expect(note(next)).toBeVisible()
    expect(await next.evaluate(async () => (await window.desktop.preferences()).lastPageId)).toBe(id)
    await verify(next)
  } finally { await restarted.close() }
}

for (const pause of [600, 5000]) {
  test(`a primeira edição ${pause} ms depois de apagar tudo resiste a uma interrupção brusca`, async ({ app, page, dataDir }) => {
    const id = await openNote(page)
    await note(page).press('Control+a')
    await afterIdle(page)
    await page.keyboard.press('Backspace')
    await page.clock.runFor(pause)
    await expect(note(page)).toHaveText('')
    expect(await read(page, id)).toBe('<p></p>')
    const text = 'Nova anotação'
    await page.keyboard.insertText(text)
    await page.clock.runFor(100)
    await expect(note(page)).toHaveText(text)
    await interruptAndReopen(app, page, dataDir, id, async next => {
      expect(await read(next, id)).toBe(text)
      await expect(note(next)).toHaveText(text)
    })
  })
}

async function cutMixedNote(page: Page) {
  const originals = [
    await readFile('build/icon.png'),
    raster('png'),
    await readFile(mediaPath('playback/video.mp4')),
  ]
  const { id, sources } = await page.evaluate(async ([icon, png, mp4]) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const bytes = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0))
    const first = await api.importImage({ kind: 'bytes', name: 'Ícone.png', bytes: bytes(icon) })
    const second = await api.importImage({ kind: 'bytes', name: 'Figura.png', bytes: bytes(png) })
    const clip = await api.importMedia(new File([bytes(mp4)], 'Aula.mp4'))
    const markdown = [
      'Antes do recorte',
      '<p><a href="https://example.org/arte"><img src="' + first.src + '" alt="Ícone" width="64"></a></p>',
      '<img src="' + second.src + '" alt="Figura">',
      '<figure data-notarium="media"><a href="' + clip.src + '">Aula.mp4</a></figure>',
      'Fim da nota',
    ].join('\n\n')
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return { id, sources: [first.src, second.src, clip.src] }
  }, originals.map(file => file.toString('base64')))
  const checkContent = async (target: Page) => {
    const editor = note(target)
    await expect(editor).toContainText('Antes do recorte')
    await expect(editor.getByRole('link', { name: 'Ícone' })).toHaveAttribute('href', 'https://example.org/arte')
    await expect(editor.getByAltText('Ícone')).toHaveAttribute('width', '64')
    await expect(editor.getByAltText('Figura')).toHaveCount(1)
    await expect(editor.locator('figure.media-file strong')).toHaveText('Aula.mp4')
    await expect(editor).toContainText('Fim da nota')
  }
  await page.clock.install()
  await page.reload()
  await checkContent(page)
  await note(page).press('Control+a')
  await afterIdle(page)
  await page.keyboard.press('Control+x')
  await page.clock.runFor(600)
  await expect(note(page)).toHaveText('')
  await expect(note(page).locator('img, figure')).toHaveCount(0)
  expect(await read(page, id)).toBe('<p></p>')
  return { id, sources, originals, checkContent }
}

for (const [title, order] of [
  ['recortar tudo e colar na mesma nota conserva texto, imagens e vídeo após interrupção', 'mixed'],
  ['a interrupção preserva a seleção mista e o texto colado em seguida', 'mixed-first'],
  ['a interrupção preserva o texto e a seleção mista colada em seguida', 'text-first'],
] as const) {
  test(title, async ({ app, page, dataDir }) => {
    const { id, sources, originals, checkContent } = await cutMixedNote(page)
    const extra = 'Outra anotação'
    const setClipboard = (data: Record<string, string>) => app.evaluate(({ clipboard, ClipboardItem }, data) =>
      clipboard.write([new ClipboardItem(data)]), data)
    // Preserve the actual HTML produced by Ctrl+X while simulating the user
    // choosing a different clipboard item first.
    const mixed = order === 'text-first' ? await app.evaluate(async ({ clipboard }) => {
      const [item] = await clipboard.read()
      return { 'text/html': await (await item.getType('text/html')).text(), 'text/plain': await clipboard.readText() }
    }) : undefined
    if (mixed) await setClipboard({ 'text/plain': extra })
    await page.keyboard.press('Control+v')
    // Keep the renderer clock frozen from the first paste to the interruption.
    if (order !== 'mixed') {
      const path = join(dataDir, 'pages', id + '.md')
      await read(page, id)
      expect(await readFile(path, 'utf8')).toContain(mixed ? extra : sources[2])
      await setClipboard(mixed ?? { 'text/plain': extra })
      await page.keyboard.press('Control+End')
      await page.keyboard.press('Control+v')
    }
    await checkContent(page)
    const expected = order === 'text-first' ? /Outra anotação.*Antes do recorte/s : /Fim da nota.*Outra anotação/s
    if (order !== 'mixed') await expect(note(page)).toContainText(expected)
    await interruptAndReopen(app, page, dataDir, id, async next => {
      const saved = await read(next, id)
      if (order !== 'mixed') {
        expect(saved).toMatch(expected)
        await expect(note(next)).toContainText(expected)
      }
      await checkContent(next)
      for (const [index, src] of sources.entries()) {
        expect(saved).toContain(src)
        expect(await readFile(join(dataDir, 'assets', basename(src)))).toEqual(originals[index])
      }
      await expect.poll(() => note(next).locator('img[data-page-image]').evaluateAll(images =>
        images.map(el => (el as HTMLImageElement).naturalWidth > 0))).toEqual([true, true])
      const card = note(next).locator('figure.media-file')
      await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
      await expect.poll(() => card.locator('video').evaluate(el => (el as HTMLVideoElement).videoWidth)).toBe(64)
    })
  })
}

test('uma tabela inserida após uma pausa resiste à interrupção sem precisar digitar', async ({ app, page, dataDir }) => {
  const id = await openNote(page)
  await note(page).press('Control+End')
  await page.getByRole('button', { name: 'Inserir tabela', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Inserir tabela' })
  await dialog.getByLabel('Linhas', { exact: true }).fill('2')
  await dialog.getByLabel('Colunas', { exact: true }).fill('3')
  await dialog.getByRole('button', { name: 'Inserir', exact: true }).focus()
  await afterIdle(page)
  await page.keyboard.press('Enter')
  await page.clock.runFor(100)
  await expect(note(page).locator('td,th')).toHaveCount(6)
  await interruptAndReopen(app, page, dataDir, id, async next => {
    await expect(note(next)).toContainText('Texto antigo')
    await expect(note(next).locator('tr')).toHaveCount(2)
    await expect(note(next).locator('td,th')).toHaveCount(6)
  })
})

test('a digitação contínua não adia indefinidamente o salvamento', async ({ app, page, dataDir }) => {
  const id = await openNote(page)
  await note(page).press('Control+End')
  await afterIdle(page)
  const suffix = 'abcdefghijklmnopqrstuvwx'
  for (const letter of suffix) {
    await page.keyboard.insertText(letter)
    await page.clock.runFor(100)
    // Keep virtual typing time from racing past a real disk write on CI.
    await read(page, id)
  }
  const complete = 'Texto antigo' + suffix
  await expect(note(page)).toHaveText(complete)
  await interruptAndReopen(app, page, dataDir, id, async next => {
    const saved = await read(next, id)
    // Allow a full write interval of 800 ms plus one keystroke in flight.
    expect(saved.length).toBeGreaterThanOrEqual(complete.length - 9)
    expect(complete.startsWith(saved)).toBe(true)
    await expect(note(next)).toHaveText(saved)
  })
})
