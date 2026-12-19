import { expect, test } from './electronFixture'

test('confirma fórmulas e preserva diagramas como anexos sem alterar a imagem original', async ({ page }) => {
  const initial = await page.evaluate(async () => {
    const api = window.desktop, id = (await api.preferences()).lastPageId!
    await api.setPreferences({enableImageOCR: true, enableMath: true, ocrBulletPerParagraph: false})
    const canvas = new OffscreenCanvas(700, 480)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0,0,700,480)
    ctx.fillStyle = '#121212'
    ctx.font = '26px sans-serif'
    ctx.fillText('Primeiras anotações da aula de ciências.', 36,52)
    ctx.font = '36px serif'
    ctx.fillText('A + B = C', 210,135)
    ctx.font = '26px sans-serif'
    ctx.fillText('Exemplo de um diagrama simples.', 36,211)
    ctx.fillStyle = '#163f7d'
    ctx.fillRect(195,240,70,115)
    ctx.fillRect(285,280,70,75)
    ctx.fillRect(375,253,70,102)
    ctx.fillStyle = '#121212'
    ctx.fillText('Conclusão da atividade prática.', 36,418)
    const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())
    const { src } = await api.importImage({kind:'bytes',bytes})
    await api.savePage(id, '![Anotações](' + src + ')\n', (await api.readPage(id)).revision)
    return { id, src }
  })
  const dialog = page.getByRole('dialog', { name: 'Extrair texto da imagem' })
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const button = (name: string) => dialog.getByRole('button', { name, exact: true })
  async function open() {
    await page.reload()
    await editor.getByRole('img',{name:'Anotações'}).click({button:'right'})
    await page.getByRole('button',{name:'Extrair texto da imagem…'}).click()
    await expect(button('Salvar revisão')).toBeVisible({timeout:15000})
  }
  async function draw(x:number,y:number,endX:number,endY:number) {
    const surface = dialog.locator('.ocr-photo')
    await surface.scrollIntoViewIfNeeded()
    const box = (await surface.boundingBox())!
    await page.mouse.move(box.x + x * box.width/700, box.y + y * box.height/480)
    await page.mouse.down()
    await page.mouse.move(box.x + endX * box.width/700, box.y + endY * box.height/480, {steps:8})
    await page.mouse.up()
  }
  await open()
  await button('Áreas').click()
  await button('Manter recorte').click()
  await draw(180,85,430,155)
  await button('Sugerir TeX').click()
  const code = dialog.getByLabel('Código TeX')
  await expect(code).toHaveValue(/A\s*\+\s*B\s*=\s*C/)
  await expect(button('Ler áreas')).toBeDisabled()
  await expect(button('Inserir abaixo da imagem')).toBeDisabled()
  await code.fill('H_{2}O')
  await button('Química').click()
  await expect(code).toHaveValue('\\ce{H2O}')
  await button('Química').click()
  await expect(code).toHaveValue('H_{2}O')
  await code.fill('2H2 + O2 -> 2H2O')
  await expect(dialog.getByText(/Confira a letra O/)).toBeVisible()
  await button('Química').click()
  await expect(code).toHaveValue('\\ce{2H2 + O2 -> 2H2O}')
  await expect(dialog.locator('.math-preview .katex')).toBeVisible()
  await button('Usar fórmula').click()
  await expect(button('Editar fórmula')).toBeVisible()
  await draw(145,222,500,375)
  await button('Ler áreas').click()
  await expect(dialog.getByText('A imagem foi lida novamente.', {exact:true})).toBeVisible()
  await expect(dialog.locator('.ocr-clip')).toHaveCount(2)
  await button('Editar fórmula').click()
  await code.fill('\\ce{2H2 + O2 -> 2H2O}')
  await button('Usar fórmula').click()
  await button('Salvar revisão').click()
  await expect(dialog.getByText('Revisão salva nesta biblioteca.')).toBeVisible()
  await button('Cancelar').click()
  await open()
  await expect(dialog.locator('.ocr-clip')).toHaveCount(2)
  await button('Inserir abaixo da imagem').click()
  await expect(dialog).toHaveCount(0)
  await expect(editor.locator('.math-block .katex')).toBeVisible()
  await expect(editor.getByRole('img', {name:/^(Anotações|Recorte)$/})).toHaveCount(2)
  await expect.poll(async () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown,initial.id))
    .toContain('\\ce{2H2 + O2 -> 2H2O}')
  const body = await page.evaluate(async id => (await window.desktop.readPage(id)).markdown,initial.id)
  expect(body).toContain(initial.src)
  expect(body).toMatch(/Primeiras[\s\S]*\\ce\{[\s\S]*Exemplo[\s\S]*!\[Recorte\][\s\S]*Conclusão/)
  await page.reload()
  await expect(editor.locator('.math-block .katex')).toBeVisible()
  await expect(editor.getByRole('img', {name:/^(Anotações|Recorte)$/})).toHaveCount(2)
})
