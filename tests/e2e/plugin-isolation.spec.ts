import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './electronFixture'

test('um script local sem permissões só recebe seus parâmetros e uma falha não bloqueia os próximos comandos', async ({ page, app, dataDir }) => {
  const file = join(dataDir, 'manifest.json')
  await writeFile(file, JSON.stringify({
    id: 'teste', apiVersion: 1, name: 'Teste local', version: '1.0.0',
    description: 'Teste de isolamento.', main: 'main.js', permissions: [],
    commands: [
      { id: 'write', name: 'Tentar inserir' },
      { id: 'loop', name: 'Exceder o limite' },
      { id: 'input', name: 'Listar campos' },
    ],
  }))
  await writeFile(join(dataDir, 'main.js'), `
    function run(input) {
      if (input.command === 'write') return {type: 'insertText', text: 'rejeitado'}
      if (input.command === 'loop') while (true) {}
      return {type: 'message', text: Object.keys(input).sort().join(', ')}
    }
  `)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, file)
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const before = await note.textContent()
  await note.press('Control+Shift+p')
  const commands = page.getByRole('dialog', { name: 'Comandos de plugins' })
  await commands.getByRole('button', { name: 'Gerenciar plugins' }).click()
  const settings = page.getByRole('dialog', { name: 'Preferências' })
  await settings.getByRole('button', { name: 'Instalar plugin…' }).click()
  await settings.getByRole('switch', { name: 'Teste local' }).check()
  await settings.getByRole('button', { name: 'Salvar' }).click()
  await expect(settings).toBeHidden()
  await note.press('Control+Home')
  await note.press('Shift+End')
  await note.press('Control+Shift+p')
  await commands.getByRole('button', { name: /Tentar inserir/ }).click()
  await expect(commands.getByRole('alert')).toContainText('permissão')
  await commands.getByRole('button', { name: 'Voltar' }).click()
  await commands.getByRole('button', { name: /Exceder o limite/ }).click()
  await expect(commands.getByRole('alert')).toContainText('tempo limite')
  await commands.getByRole('button', { name: 'Voltar' }).click()
  await commands.getByRole('button', { name: /Listar campos/ }).click()
  await expect(commands.locator('pre')).toHaveText('command, now, settings')
  await page.keyboard.press('Escape')
  await expect(note).toBeFocused()
  expect(await note.textContent()).toBe(before)
})
