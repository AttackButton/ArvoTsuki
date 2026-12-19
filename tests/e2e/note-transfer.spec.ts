import { mediaPath } from '../synthetic/paths'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './studyFixture'
import { treeRow } from './tree'

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const choose = (app: ElectronApplication, ...paths: string[]) => app.evaluate(({ dialog }, filePaths) => {
  dialog.showOpenDialog = async () => ({ canceled: !filePaths.length, filePaths })
}, paths)
async function menu(page: Page, name: string) {
  await btn(page, 'Arquivo').click()
  await btn(page, name + '…').click()
  await expect(page.getByRole('dialog', { name })).toBeVisible()
}

test('a prévia não grava, a cópia abre sem a origem e a exportação usa links portáteis', async ({ app, page, dataDir }) => {
  const base = await mkdtemp(join(tmpdir(), 'folio-migrar-'))
  const folder = join(base, 'Curso')
  const before = await page.evaluate(() => window.desktop.list())
  const assets = await readdir(join(dataDir, 'assets'))
  const pdf = await readFile(mediaPath('duas-paginas.pdf'))
  try {
    await mkdir(join(folder, 'Aulas'), { recursive: true })
    await writeFile(join(folder, 'Livro.pdf'), pdf)
    await writeFile(join(folder, 'Índice.md'), [
      '---', 'title: Índice', 'tags: [Física/Óptica]', 'Autor: Ana', '---', '',
      '# Cronograma', '', '[[Aulas/Lição|Ver aula]]', '', '| Dia | Tema |', '|---|---|', '| 1 | Luz |', '',
      '![[Livro.pdf]]', '', '[Não encontrei](ausente.md)',
    ].join('\n'))
    await writeFile(join(folder, 'Aulas', 'Lição.md'), '[Voltar](../%C3%8Dndice.md)\n\n[Livro](../Livro.pdf)')
    await choose(app, folder)
    await menu(page, 'Importar notas')
    await btn(page, 'Escolher pasta').click()
    await expect(page.getByRole('dialog')).toContainText('ausente.md')
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => window.desktop.list())).toEqual(before)
    expect(await readdir(join(dataDir, 'assets'))).toEqual(assets)
    await menu(page, 'Importar notas')
    await btn(page, 'Escolher pasta').click()
    await btn(page, 'Importar notas').click()
    await expect(page.getByRole('dialog')).toContainText('Importação concluída')
    await rename(folder, join(base, 'Desconectada'))
    await btn(page, 'Abrir primeira nota').click()
    await treeRow(page, 'Índice').click()
    await expect(editor(page).locator('h1')).toHaveText('Cronograma')
    await expect(editor(page).locator('td').last()).toHaveText('Luz')
    await expect(btn(page, 'Editar valor de Autor')).toHaveText('Ana')
    await expect(editor(page).locator('figure.document-file')).toBeVisible()
    await editor(page).getByRole('link', { name: 'Ver aula' }).click({ modifiers: ['Control'] })
    await expect(editor(page).getByText('Voltar', { exact: true })).toBeVisible()
    await treeRow(page, 'Curso').click({ button: 'right' })
    await btn(page, 'Exportar caderno…').click()
    await btn(page, 'Conferir exportação').click()
    await choose(app)
    await btn(page, 'Escolher pasta e exportar').click()
    await expect(btn(page, 'Escolher pasta e exportar')).toBeEnabled()
    await choose(app, base)
    await btn(page, 'Escolher pasta e exportar').click()
    await expect(page.getByRole('dialog')).toContainText('Exportação concluída')
    await btn(page, 'Concluir').click()
    const names = await readdir(join(folder, '_resources'))
    expect(names).toHaveLength(1)
    expect(await readFile(join(folder, '_resources', names[0]))).toEqual(pdf)
    expect(await readFile(join(folder, 'Índice.md'), 'utf8')).toContain('Aulas/Li%C3%A7%C3%A3o.md')
    expect(await readFile(join(folder, 'Aulas', 'Lição.md'), 'utf8')).toContain('../%C3%8Dndice.md')
  } finally { await rm(base, { recursive: true, force: true }) }
})

test('importa HTML e TXT pela paleta e desfaz apenas o lote novo para a Lixeira', async ({ app, page }) => {
  const base = await mkdtemp(join(tmpdir(), 'folio-avulsas-'))
  try {
    const html = join(base, 'Curso.html'), txt = join(base, 'Lista.txt')
    await writeFile(html, '<title> Aula </title><h2>Exemplo</h2><ul><li>Um</li><li>Dois</li></ul>')
    await writeFile(txt, '# Texto puro')
    const before = await page.evaluate(() => window.desktop.list())
    await choose(app, html, txt)
    await editor(page).press('Control+p')
    const input = page.getByRole('dialog').getByRole('combobox')
    await input.fill('Importar notas')
    await input.press('Enter')
    await btn(page, 'Escolher arquivos').click()
    await btn(page, 'Importar notas').click()
    await expect(page.getByRole('dialog')).toContainText('Importação concluída')
    const tree = await page.evaluate(() => window.desktop.list())
    expect(tree.length).toBe(before.length + 3)
    const id = tree.find(item => item.name === 'Aula')!.id
    expect((await page.evaluate(id => window.desktop.readPage(id), id)).markdown).toContain('## Exemplo')
    await btn(page, 'Desfazer importação').click()
    await btn(page, 'Mover para a Lixeira').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await page.evaluate(() => window.desktop.list())).toEqual(before)
    expect((await page.evaluate(() => window.desktop.listTrash())).some(entry => entry.pageCount === 2)).toBe(true)
    expect(await readFile(txt, 'utf8')).toBe('# Texto puro')
  } finally { await rm(base, { recursive: true, force: true }) }
})
