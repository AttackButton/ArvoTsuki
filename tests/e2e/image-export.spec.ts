import { readFile, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from './electronFixture'

test('copiar o arquivo e salvar uma imagem vinculada conservam o JPEG original fora da biblioteca', async ({ page, app, dataDir }) => {
  const name = 'Figura de revisão'
  const src = await page.evaluate(async name => {
    const canvas = document.createElement('canvas')
    canvas.width = 72
    canvas.height = 31
    canvas.getContext('2d')!.fillRect(3, 2, 40, 13)
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!), 'image/jpeg'))
    const api = window.desktop
    const image = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
    const id = (await api.preferences()).lastPageId!
    const markdown = 'Antes\n\n[<img src="' + image.src + '" width="36" alt="' + name + '">](https://example.org/artigo)'
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return image.src
  }, name)
  const original = join(dataDir, 'assets', basename(src))
  const bytes = await readFile(original)
  await page.reload()
  const image = page.getByRole('img', { name, exact: true })
  await image.click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Abrir no navegador' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copiar imagem', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Copiar arquivo de imagem' }).click()
  const files = () => app.evaluate(async ({ clipboard }) => {
    const [item] = await clipboard.read()
    if (!item?.types.includes('text/uri-list')) return null
    const format = 'electron application/osclipboard;format="x-special/gnome-copied-files"'
    return {
      uri: (await (await item.getType('text/uri-list')).text()).trim(),
      gnome: item.types.includes(format) ? await (await item.getType(format)).text() : null,
    }
  })
  await expect.poll(files).not.toBeNull()
  const { uri, gnome } = (await files())!
  const copy = fileURLToPath(uri)
  expect(dirname(dirname(copy))).toBe(tmpdir())
  expect(basename(dirname(copy))).toMatch(/^folio-clipboard-/)
  expect(basename(copy)).toBe(name + '.jpg')
  try {
    if (process.platform === 'linux') expect(gnome).toBe('copy\n' + uri)
    expect(await readFile(copy)).toEqual(bytes)
    await writeFile(copy, 'Editada fora do ArcoVerde')
    expect(await readFile(original)).toEqual(bytes)
  } finally {
    await unlink(copy)
    await rmdir(dirname(copy))
  }

  const output = join(dataDir, 'exportada.jpg')
  const dialogState = await app.evaluateHandle(({ dialog }, path) => {
    const state = { suggestion: '' }
    const original = dialog.showSaveDialog
    dialog.showSaveDialog = async (first: Electron.BaseWindow | Electron.SaveDialogOptions, second?: Electron.SaveDialogOptions) => {
      state.suggestion = (second ?? first as Electron.SaveDialogOptions).defaultPath ?? ''
      dialog.showSaveDialog = original
      return { canceled: false, filePath: path }
    }
    return state
  }, output)
  await image.click()
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).press('Shift+F10')
  await page.getByRole('button', { name: 'Salvar imagem como…' }).click()
  await expect.poll(() => dialogState.jsonValue()).toEqual({ suggestion: name + '.jpg' })
  await expect(async () => expect(await readFile(output)).toEqual(bytes)).toPass()
})

test('uma cópia de texto mais recente prevalece sobre um arquivo de imagem ainda em download', async ({ page, app }) => {
  const started = await app.evaluateHandle(({ net }) => {
    const state = { started: false, finish: () => {} }
    const fetch = net.fetch.bind(net)
    net.fetch = (input, init) => {
      if (input !== 'https://example.org/demorada.gif') return fetch(input, init)
      state.started = true
      return new Promise(resolve => {
        state.finish = () => { net.fetch = fetch; resolve(new Response('GIF89a')) }
      })
    }
    return state
  })
  const exportFile = page.evaluate(() => window.desktop.exportNoteImage('https://example.org/demorada.gif', 'copyFile'))
  try {
    await expect.poll(() => started.evaluate(state => state.started)).toBe(true)
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await editor.fill('Texto posterior')
    await editor.press('Control+a')
    await editor.press('Control+c')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Texto posterior')
  } finally {
    await started.evaluate(state => state.finish())
    await exportFile
  }
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Texto posterior')
})
