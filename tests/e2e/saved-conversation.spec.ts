import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { expect, test } from './electronFixture'

test('as preferências de importação mantêm a escolha sobre imagens externas ao reabrir o diálogo', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  const importing = dialog.getByLabel('Importar conversas salvas em HTML')
  const downloading = dialog.getByLabel('Baixar imagens externas ao importar HTML')
  async function openPreferences() {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  }
  await openPreferences()
  await expect(importing).not.toBeChecked()
  await expect(downloading).not.toBeChecked()
  await expect(downloading).toBeDisabled()
  await importing.check()
  await downloading.check()
  await downloading.uncheck()
  await importing.uncheck()
  await expect(downloading).toBeDisabled()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
  await page.reload()
  await openPreferences()
  await expect(importing).not.toBeChecked()
  await expect(downloading).toBeDisabled()
  await importing.check()
  await expect(downloading).toBeEnabled()
  await expect(downloading).not.toBeChecked()
  await downloading.check()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect.poll(() => page.evaluate(async () => {
    const { enableConversationImport, downloadConversationImages } = await window.desktop.preferences()
    return [enableConversationImport, downloadConversationImages]
  })).toEqual([true, true])
})

test('imagens externas da conversa só são baixadas quando a opção de download está ligada', async ({ app, page, dataDir }) => {
  let requests = 0
  const server = createServer((_req, res) => {
    requests++
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' })
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16"><circle r="8"/></svg>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/remota.svg'
    const path = join(dataDir, 'remotas.html')
    await writeFile(path, '<main><p>Estudo do terreno</p><img src="' + url + '" alt="Vista do terreno"></main>')
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, path)
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    for (const download of [false, true]) {
      await page.evaluate(download => window.desktop.setPreferences({
        enableConversationImport: true, downloadConversationImages: download,
      }), download)
      await page.reload()
      await editor.press('Control+End')
      await editor.press('Enter')
      await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
      await page.getByRole('button', { name: 'Inserir conversa de arquivo HTML…' }).click()
      if (download) {
        await expect(editor.getByRole('img', { name: 'Vista do terreno' })).toHaveAttribute('src', /^folio-asset:\/\/local\/[a-f\d-]+\.svg$/)
        expect(requests).toBe(1)
      } else {
        await expect(editor).toContainText('Vista do terreno')
        await expect(editor.getByRole('link', { name: 'Abrir imagem', exact: true })).toHaveAttribute('href', url)
        expect(requests).toBe(0)
      }
      await editor.press('Control+s')
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('Arquivo insere uma conversa salva, seus diagramas e tabelas na nota, em uma operação de desfazer', async ({ app, page, dataDir }) => {
  const file = join(dataDir, 'Tilesets.html')
  const assets = join(dataDir, 'Tilesets_files')
  await mkdir(assets)
  // The embedded vector and the file beside the conversation have identical
  // bytes, even if Chromium changes how it serializes inline SVG.
  const vector = await page.evaluate(text => new XMLSerializer().serializeToString(
    new DOMParser().parseFromString(text, 'text/html').querySelector('svg')!),
  '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Terreno" width="36" height="24"><rect width="36" height="24" fill="green"/></svg>')
  const diagram = join(assets, 'Grade de tiles.svg')
  await writeFile(diagram, vector)
  await writeFile(file, '<!doctype html><html><head><title>Tilesets</title></head><body><nav>Outras conversas</nav><main>' +
    '<article><div data-message-author-role="user"><p>Como dividir os tiles?</p></div></article>' +
    '<article><div data-message-author-role="assistant"><p>Desenhe a grade.</p><figure>' + vector + '<figcaption>Peça de terreno</figcaption></figure>' +
    '<p><a href="https://example.org/grade"><img alt="Grade de tiles" src="Tilesets_files/Grade%20de%20tiles.svg"></a></p>' +
    '<table><tr><th>Tile</th><th>Tamanho</th></tr><tr><td>Grama</td><td>16 px</td></tr></table></div><button>Copiar resposta</button></article>' +
    '</main></body></html>')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Minha nota', (await api.readPage(id)).revision)
  })
  await page.reload()
  await expect(editor).toHaveText('Minha nota')
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
  const importButton = page.getByRole('button', { name: 'Inserir conversa de arquivo HTML…' })
  await expect(importButton).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Preferências' })
  await settings.getByLabel('Importar conversas salvas em HTML').check()
  await expect(settings.getByLabel('Baixar imagens externas ao importar HTML')).not.toBeChecked()
  await settings.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(settings).toBeHidden()
  await editor.press('Control+End')
  await editor.press('Enter')
  await app.evaluate(({ dialog }, file) => {
    const previous = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = previous
      return { canceled: false, filePaths: [file] }
    }
  }, file)
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
  await importButton.click()
  const images = editor.locator('img[src$=".svg"]')
  await expect(images).toHaveCount(2)
  await expect(editor).toContainText(/Minha nota.*Como dividir os tiles\?.*Desenhe a grade.*Peça de terreno/s)
  await expect(editor).not.toContainText('Outras conversas')
  await expect(editor).not.toContainText('Copiar resposta')
  await expect(editor.getByRole('table')).toContainText('Grama')
  await expect(editor.getByRole('link', { name: 'Grade de tiles' })).toHaveAttribute('href', 'https://example.org/grade')
  await editor.press('Control+z')
  await expect(images).toHaveCount(0)
  await expect(editor).toHaveText('Minha nota')
  await editor.press('Control+y')
  await expect(images).toHaveCount(2)
  await editor.press('Control+s')
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  await expect.poll(() => readFile(join(dataDir, 'pages', id + '.md'), 'utf8')).toContain('../assets/')
  await unlink(file)
  await unlink(diagram)
  await page.reload()
  await expect.poll(() => images.evaluateAll(els => els.map(el => (el as HTMLImageElement).naturalWidth))).toEqual([36, 36])
  const assetsOnDisk = (await readdir(join(dataDir, 'assets'))).filter(f => f.endsWith('.svg'))
  expect(assetsOnDisk).toHaveLength(1)
  expect(await readFile(join(dataDir, 'assets', assetsOnDisk[0]), 'utf8')).toBe(vector)
})
