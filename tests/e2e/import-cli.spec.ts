import { execFile } from 'node:child_process'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { ImportResult } from '../../electron/tree-manifest'
import { LibraryCatalog } from '../../electron/library-catalog'
import { Library } from '../../electron/storage'
import { expect, launch, test, testLaunchOptions } from './studyFixture'
import { childNames, treeRow } from './tree'

const executable: string = createRequire(import.meta.url)('electron')
const execute = promisify(execFile)

function runImport(dataDir: string, file: string, stdin?: string) {
  const { args, env } = testLaunchOptions(dataDir)
  const result = execute(executable, [...args, '--importar-arvore', file], {
    env,
    timeout: 12_000,
  })
  if (stdin !== undefined) result.child.stdin!.end(stdin)
  return result
}

test('importa uma hierarquia uma única vez e reabre suas páginas no desktop', async ({ dataDir }) => {
  const file = join(dataDir, 'árvore de estudos.json')
  const markdown = '# Óptica\n\n1. Reflexão\n   - Ângulos **iguais**\n2. Refração\n'
  const rootName = 'Estudos importados'
  await writeFile(
    file,
    JSON.stringify({
      items: [
        {
          kind: 'notebook',
          name: rootName,
          children: [
            { kind: 'page', name: 'Luz', markdown },
            { kind: 'notebook', name: 'Anexos', children: [{ kind: 'page', name: 'Fontes' }] },
            { kind: 'page', name: 'Revisão' },
          ],
        },
      ],
    }),
  )

  const first: ImportResult = JSON.parse((await runImport(dataDir, file)).stdout)
  expect(first).toMatchObject({ created: 5, reused: 0 })
  expect(first.items.map((item) => item.name)).toEqual([rootName, 'Luz', 'Anexos', 'Fontes', 'Revisão'])
  const [root, light, annex, sources, review] = first.items
  expect(root.parentId).toBeNull()
  expect([light.parentId, annex.parentId, review.parentId]).toEqual([root.id, root.id, root.id])
  expect(sources.parentId).toBe(annex.id)

  const again: ImportResult = JSON.parse((await runImport(dataDir, file)).stdout)
  expect(again).toEqual({ created: 0, reused: 5, items: first.items })

  const app = await launch(dataDir)
  try {
    const page = await app.firstWindow()
    await treeRow(page, rootName).click()
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await expect(editor.getByRole('heading', { name: 'Óptica' })).toBeVisible()
    await expect(editor.locator('strong')).toHaveText('iguais')
    expect(await childNames(page, rootName)).toEqual(['Luz', 'Anexos', 'Revisão'])
    expect(await childNames(page, 'Anexos')).toEqual(['Fontes'])
    expect(await readFile(join(dataDir, 'pages', light.id + '.md'), 'utf8')).toBe(markdown)
  } finally {
    await app.close()
  }
})

test('importa apenas na biblioteca selecionada e recusa redirecionar a importação se ela sumir', async ({ dataDir }) => {
  const catalog = await LibraryCatalog.open(dataDir)
  const target = await catalog.create('Coleção')
  await catalog.activate(target.id)
  const manifest = JSON.stringify({ items: [{ kind: 'page', name: 'Do terminal', markdown: 'Texto importado' }] })
  const result: ImportResult = JSON.parse((await runImport(dataDir, '-', manifest)).stdout)
  const name = result.items[0].id + '.md'
  expect(await readFile(join(target.path, 'pages', name), 'utf8')).toContain('Texto importado')
  await rename(target.path, target.path + '-offline')
  await expect(runImport(dataDir, '-', manifest)).rejects.toMatchObject({ code: 1, stdout: '' })
  const original = await Library.open(dataDir)
  try { expect((await original.list()).some(item => item.name === 'Do terminal')).toBe(false) }
  finally { await original.close() }
})

test('recusa importar no perfil aberto no desktop e conserva seus itens', async ({ dataDir, page }) => {
  const file = join(dataDir, 'concorrente.json')
  await writeFile(file, JSON.stringify({ items: [{ kind: 'notebook', name: 'Em uso' }] }))
  const before = await page.evaluate(() => window.desktop.list())
  await expect(runImport(dataDir, file)).rejects.toMatchObject({
    code: expect.any(Number),
    stderr: expect.stringMatching(/em uso|abert[oa]|feche|outra instância/i),
  })
  expect(await page.evaluate(() => window.desktop.list())).toEqual(before)
})

test('diagnostica JSON inválido no terminal e importa o manifesto corrigido pela entrada padrão', async ({
  dataDir,
}) => {
  const manifest = JSON.stringify({ items: [{ kind: 'notebook', name: 'Coleção do terminal' }] })
  await expect(runImport(dataDir, '-', manifest.slice(0, -1))).rejects.toMatchObject({
    code: expect.any(Number),
    stdout: '',
    stderr: expect.stringMatching(/JSON/i),
  })
  const result: ImportResult = JSON.parse((await runImport(dataDir, '-', manifest)).stdout)
  expect(result).toMatchObject({
    created: 1,
    reused: 0,
    items: [{ name: 'Coleção do terminal', parentId: null, kind: 'notebook' }],
  })
})

test('importa pelo menu Arquivo e mantém a edição da página atual', async ({ app, page, dataDir }) => {
  const file = join(dataDir, 'adicionar ao caderno.json')
  const name = 'Roteiro importado'
  const markdown = '# Roteiro\n\nConferir as fontes.\n'
  await writeFile(
    file,
    JSON.stringify({
      items: [{ kind: 'notebook', name: 'Projetos', children: [{ kind: 'page', name, markdown }] }],
    }),
  )
  await app.evaluate(({ dialog }, filePath) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [filePath] }
    }
  }, file)

  const current = treeRow(page, 'Artigo 5º')
  await expect(current).toHaveAttribute('aria-current', 'page')
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const edit = 'Revisão em andamento.'
  await editor.fill(edit)
  await expect(treeRow(page, name)).toHaveCount(0)
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
  const structure = page.getByRole('button', { name: 'Importar estrutura…', exact: true })
  const description = 'Cria cadernos e notas a partir de um arquivo JSON.'
  await expect(structure).toHaveAttribute('title', description)
  await expect(structure).toHaveAccessibleDescription(description)
  await structure.click()

  const notice = page.getByRole('status').filter({ hasText: 'Estrutura importada' })
  await expect(notice).toContainText('Itens criados: 1. Itens já existentes: 1.')
  await expect(treeRow(page, name)).toBeVisible()
  await expect(current).toHaveAttribute('aria-current', 'page')
  await expect(editor).toHaveText(edit)
  await expect.poll(() => readFile(join(dataDir, 'pages', id + '.md'), 'utf8')).toContain(edit)
  await treeRow(page, name).click()
  await expect(editor.getByRole('heading', { name: 'Roteiro' })).toBeVisible()
})
