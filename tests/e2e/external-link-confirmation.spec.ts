import { expect, test } from './studyFixture'

test('o popup opcional confirma o endereço externo e permite cancelar sem perder a consulta', async ({ page, app }) => {
  const web = 'https://example.org/guia'
  const mail = 'mailto:equipe@example.org?subject=Guia'
  const observed = await app.evaluateHandle(({ dialog, shell }) => {
    const state = { opened: [] as string[], prompts: [] as Electron.MessageBoxOptions[], response: 0 }
    shell.openExternal = async url => { state.opened.push(url) }
    dialog.showMessageBox = async (...args: [Electron.MessageBoxOptions] | [Electron.BaseWindow, Electron.MessageBoxOptions]) => {
      state.prompts.push(args.length === 2 ? args[1] : args[0])
      return { response: state.response, checkboxChecked: false }
    }
    return state
  })

  await page.evaluate(async ({ web, mail }) => {
    const api = window.desktop
    const current = (await api.preferences()).lastPageId!
    const project = (await api.list()).find(item => item.name === 'ArcoVerde' && item.kind === 'page')!
    const markdown = '[Guia](' + web + ') · [Equipe](' + mail + ') · [Projeto](arvotsuki://note/' + project.id + ')'
    await api.savePage(current, markdown, (await api.readPage(current)).revision)
  }, { web, mail })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.getByRole('link', { name: 'Guia', exact: true }).click({ modifiers: ['Control'] })
  await expect.poll(() => observed.evaluate(state => state.opened)).toEqual([web])
  expect(await observed.evaluate(state => state.prompts)).toEqual([])

  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Preferências' })
  await settings.getByRole('searchbox').fill('navegador')
  const confirm = settings.getByLabel('Pedir confirmação antes de abrir links externos')
  await expect(confirm).not.toBeChecked()
  await confirm.check()
  await settings.getByRole('button', { name: 'Salvar', exact: true }).click()

  await editor.getByRole('button', { name: /, Guia$/ }).click()
  const panel = page.getByRole('dialog', { name: 'Guia', exact: true })
  const open = panel.getByRole('button', { name: 'Abrir link externo · Guia', exact: true })
  await open.click()
  await expect.poll(() => observed.evaluate(state => state.prompts)).toMatchObject([{
    detail: web, buttons: ['Cancelar', 'Abrir link'], cancelId: 0, defaultId: 0,
  }])
  expect(await observed.evaluate(state => state.opened)).toEqual([web])
  await expect(panel).toBeVisible()
  await observed.evaluate(state => { state.response = 1 })
  await open.click()
  await expect.poll(() => observed.evaluate(state => state.opened)).toEqual([web, web])
  await expect(panel).toBeHidden()

  await editor.getByRole('link', { name: 'Equipe', exact: true }).click({ button: 'right' })
  await page.getByRole('button', { name: 'Abrir no aplicativo de e-mail' }).click()
  await expect.poll(() => observed.evaluate(state => state.opened)).toEqual([web, web, mail])
  await editor.getByRole('link', { name: 'Projeto', exact: true }).click({ modifiers: ['Control'] })
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveAttribute('aria-selected', 'true')
  expect(await observed.evaluate(state => state.prompts.map(prompt => prompt.detail))).toEqual([web, web, mail])
})
