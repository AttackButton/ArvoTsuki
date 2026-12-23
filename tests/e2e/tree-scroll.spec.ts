import type { Locator, Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'
import { childNames, treeRow } from './tree'

async function seedBranches(page: Page, { scrollRoot = false, count = 20 } = {}) {
  await page.evaluate(async ({ scrollRoot, count }) => {
    const api = window.desktop
    const archive = await api.create('notebook', null, 'Arquivo longo')
    await api.move(archive.id, null, 0)
    const section = await api.create('notebook', archive.id, 'Seção única')
    const cards = await api.create('notebook', section.id, 'Fichas')
    for (let i = 1; i <= count; i++) {
      await api.create('page', cards.id, 'Ficha ' + i, 'Texto da ficha ' + i)
    }
    for (let i = 1; i <= 8; i++) {
      await api.create('page', archive.id, 'Apêndice ' + i)
    }
    if (scrollRoot) {
      // Leave room above and below the nested group at both scroll levels.
      await api.move(section.id, archive.id, 4)
      for (let i = 1; i <= 28; i++) await api.create('notebook', null, 'Volume ' + i)
      await api.move(archive.id, null, 12)
    }
    await api.setPreferences({ expanded: [archive.id, section.id] })
  }, { scrollRoot, count })
  await page.reload()
  await treeRow(page, 'Ficha 1').waitFor()
  return {
    outer: page.getByRole('group', { name: 'Itens de Arquivo longo', exact: true }),
    middle: page.getByRole('group', { name: 'Itens de Seção única', exact: true }),
    inner: page.getByRole('group', { name: 'Itens de Fichas', exact: true }),
  }
}

const scrollTop = (locator: Locator) => locator.evaluate((el) => el.scrollTop)
// Continue the same wheel gesture as soon as each smooth movement settles.
const waitForScroll = (port: Locator, top: number) => expect.poll(() => scrollTop(port), { intervals: [16] }).toBe(top)
const dimensions = (locator: Locator) => locator.evaluate((el) => ({
  height: el.clientHeight,
  content: el.scrollHeight,
}))

test('sem ramos longos abertos, o primeiro giro da árvore continua nativo', async ({ page }) => {
  await page.evaluate(async () => {
    for (let i = 1; i <= 28; i++) await window.desktop.create('notebook', null, 'Volume ' + i)
  })
  await page.reload()
  const tree = page.getByRole('tree')
  await treeRow(page, 'Estudos').hover()
  await expect(tree.locator('.tree-branch-scroll')).toHaveCount(0)
  await tree.evaluate(root => {
    document.addEventListener('wheel', event => {
      root.setAttribute('data-native-wheel', String(event.isTrusted && !event.defaultPrevented))
    }, { once: true, passive: true })
  })
  await page.mouse.wheel(0, 90)
  await expect(tree).toHaveAttribute('data-native-wheel', 'true')
  await waitForScroll(tree, 90)
})

test('o ramo longo rola com a roda sem deslocar o caderno pai ou criar rolagem em um ramo curto', async ({ page }) => {
  const { outer, middle, inner } = await seedBranches(page)
  const first = treeRow(page, 'Ficha 1')
  const row = await first.boundingBox()
  const local = await dimensions(inner)
  expect(local.height).toBe(8 * row!.height)
  expect(local.content).toBeGreaterThan(local.height)
  const parent = await dimensions(outer)
  expect(parent.height).toBe(local.height)
  expect(parent.content).toBeGreaterThan(parent.height)
  const intermediate = await dimensions(middle)
  expect(intermediate.height).toBe(intermediate.content)

  const nextRoot = treeRow(page, 'Estudos')
  const nextRootY = (await nextRoot.boundingBox())!.y
  await first.hover()
  await page.mouse.wheel(0, 90)
  await waitForScroll(inner, 90)
  expect(await scrollTop(outer)).toBe(0)
  expect((await nextRoot.boundingBox())!.y).toBe(nextRootY)

  await page.evaluate(async () => {
    const items = await window.desktop.list()
    const appendix = items.find((item) => item.name === 'Apêndice 8')!
    const projects = items.find((item) => item.name === 'Projetos')!
    await window.desktop.move(appendix.id, projects.id, 0)
  })
  await page.reload()
  const eightSiblings = await dimensions(outer)
  expect(eightSiblings.height).toBe(eightSiblings.content)
  expect(eightSiblings.height).toBeGreaterThan(8 * row!.height)
})

test('com o ponteiro parado, o giro seguinte passa do ramo ao pai e à raiz nos dois sentidos', async ({ page }) => {
  const { outer, inner } = await seedBranches(page, { scrollRoot: true })
  const tree = page.getByRole('tree')
  const step = 24
  for (const direction of [1, -1]) {
    const start = await inner.evaluate((branch, direction) => {
      const parent = branch.parentElement!.closest<HTMLElement>('.tree-branch-scroll')!
      const root = parent.closest<HTMLElement>('.tree-scroll')!
      root.scrollTop += parent.getBoundingClientRect().top - root.getBoundingClientRect().top - 80
      const edge = (el: Element) => direction > 0 ? el.scrollHeight - el.clientHeight : 0
      branch.scrollTop = edge(branch) - direction * 8
      parent.scrollTop = edge(parent) - direction * 8
      const a = branch.getBoundingClientRect(), b = parent.getBoundingClientRect()
      const x = a.left + 100, y = (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2
      return { x, y, top: root.scrollTop, inner: edge(branch), outer: edge(parent) }
    }, direction)
    await page.mouse.move(start.x, start.y)
    const turn = direction * step
    await page.mouse.wheel(0, turn)
    await waitForScroll(inner, start.inner)
    expect(await scrollTop(outer)).toBe(start.outer - direction * 8)
    expect(await scrollTop(tree)).toBe(start.top)
    await page.mouse.wheel(0, turn)
    await waitForScroll(outer, start.outer)
    expect(await scrollTop(tree)).toBe(start.top)
    await page.mouse.wheel(0, turn)
    await waitForScroll(tree, start.top + turn)
    await page.mouse.wheel(0, -turn)
    await waitForScroll(inner, start.inner - turn)
    expect(await scrollTop(outer)).toBe(start.outer)
    expect(await scrollTop(tree)).toBe(start.top + turn)
  }
})

async function seedScrollBook(page: Page, position: 'first' | 'middle' | 'last') {
  await page.evaluate(async position => {
    const api = window.desktop
    for (let i = 1; i <= 28; i++) await api.create('notebook', null, 'Volume ' + i)
    const book = await api.create('notebook', null, 'Arquivo longo')
    if (position !== 'last') await api.move(book.id, null, position === 'first' ? 0 : 14)
    for (let i = 1; i <= 20; i++) await api.create('page', book.id, 'Ficha ' + i)
    await api.setPreferences({ expanded: [book.id] })
  }, position)
  await page.reload()
  return {
    tree: page.getByRole('tree'),
    group: page.getByRole('group', { name: 'Itens de Arquivo longo', exact: true }),
  }
}

for (const direction of [1, -1]) test('a roda passa da raiz ao caderno sob o ponteiro parado só no ' +
  (direction > 0 ? 'fim da árvore' : 'início da árvore'), async ({ page }) => {
  const { tree, group } = await seedScrollBook(page, direction > 0 ? 'last' : 'first')
  const turn = direction * 96
  const start = await group.evaluate((branch, turn) => {
    const root = branch.closest('.tree-scroll')!
    root.scrollTop = turn > 0 ? root.scrollHeight : 0
    branch.scrollTop = turn > 0 ? 0 : branch.scrollHeight
    const edge = root.scrollTop
    const rect = branch.getBoundingClientRect()
    const x = rect.left + 100, y = (rect.top + rect.bottom) / 2
    root.scrollTop = edge - 2 * turn
    return { x, y, edge, branch: branch.scrollTop }
  }, turn)
  const underPointer = () => group.evaluate((branch, { x, y }) =>
    branch.contains(document.elementFromPoint(x, y)), start)
  await page.mouse.move(start.x, start.y)
  expect(await scrollTop(tree)).toBe(start.edge - 2 * turn)
  expect(await underPointer()).toBe(false)
  await page.mouse.wheel(0, turn)
  await waitForScroll(tree, start.edge - turn)
  expect(await underPointer()).toBe(true)
  expect(await scrollTop(group)).toBe(start.branch)
  await page.mouse.wheel(0, turn)
  await waitForScroll(tree, start.edge)
  expect(await underPointer()).toBe(true)
  expect(await scrollTop(group)).toBe(start.branch)
  await page.mouse.wheel(0, turn)
  await waitForScroll(group, start.branch + turn)
  expect(await scrollTop(tree)).toBe(start.edge)
})

for (const enter of [true, false]) test('com o ponteiro parado, inverter a roda move só ' +
  (enter ? 'o caderno que chegou ao ponteiro' : 'a raiz depois que o caderno passou'), async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const { tree, group } = await seedScrollBook(page, 'middle')
  const movement = await group.evaluateHandle((branch, enter) => {
    const root = branch.closest('.tree-scroll')!
    root.scrollTop += branch.getBoundingClientRect().top - root.getBoundingClientRect().top - 128
    branch.scrollTop = branch.scrollHeight
    const rect = branch.getBoundingClientRect()
    const x = rect.left + 100, y = (enter ? rect.top : rect.bottom) - 16
    const state = { x, y, start: branch.scrollTop, reverse: -1 }
    // Capture the actual position at reversal, even halfway through a smooth step.
    document.addEventListener('wheel', event => {
      if (event.deltaY < 0) state.reverse = root.scrollTop
    }, true)
    return state
  }, enter)
  const { x, y, start } = await movement.jsonValue()
  const inside = () => group.evaluate((el, point) => el.contains(document.elementFromPoint(point.x, point.y)), { x, y })
  await page.mouse.move(x, y)
  expect(await inside()).toBe(!enter)
  await page.mouse.wheel(0, 96)
  await expect.poll(inside, { intervals: [16] }).toBe(enter)
  await page.mouse.wheel(0, -64)
  await expect.poll(() => movement.evaluate(state => state.reverse), { intervals: [16] }).toBeGreaterThan(0)
  const { reverse } = await movement.jsonValue()
  await waitForScroll(enter ? group : tree, (enter ? start : reverse) - 64)
  expect(await scrollTop(enter ? tree : group)).toBe(enter ? reverse : start)
})

test('a árvore preserva os outros gestos e respeita frações, linhas e páginas da roda', async ({ page }) => {
  const { inner, outer } = await seedBranches(page)
  const taken = (options: Omit<WheelEventInit, 'view' | 'relatedTarget'>) => inner.evaluate((el, init) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
    el.querySelector('.tree-name')!.dispatchEvent(event)
    return event.defaultPrevented
  }, options)
  for (const options of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true },
    { deltaX: 60 }, { deltaY: 0 }, { cancelable: false }]) {
    expect(await taken({ deltaY: 20, ...options })).toBe(false)
  }
  expect(await scrollTop(inner)).toBe(0)
  for (let i = 0; i < 16; i++) await taken({ deltaY: 0.25 })
  await expect.poll(async () => Math.abs(await scrollTop(inner) - 4)).toBeLessThan(0.51)
  await taken({ deltaY: -4.75 })
  await waitForScroll(inner, 0)
  await taken({ deltaY: 1 })
  await expect.poll(() => scrollTop(inner)).toBeGreaterThan(0)
  await taken({ deltaY: -2 })
  await waitForScroll(inner, 0)
  await taken({ deltaY: 1, deltaMode: 1 })
  await waitForScroll(inner, (await treeRow(page, 'Ficha 1').boundingBox())!.height)
  await inner.evaluate(el => { el.scrollTop = el.scrollHeight })
  await taken({ deltaY: 1, deltaMode: 2 })
  await waitForScroll(outer, (await dimensions(outer)).height)
})

test('o arredondamento da altura em escala fracionária não prende a roda no fim do caderno', async ({ dataDir }) => {
  const app = await launch(dataDir, ['--force-device-scale-factor=1.1'])
  try {
    const page = await app.firstWindow()
    await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toBeVisible()
    const { inner, outer } = await seedBranches(page, { count: 13 })
    const end = await inner.evaluate(el => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop
    })
    expect(end).toBeGreaterThan(0)
    expect(await scrollTop(outer)).toBe(0)
    await inner.evaluate(el => {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 24, bubbles: true, cancelable: true }))
    })
    expect(await scrollTop(inner)).toBe(end)
    await expect.poll(() => scrollTop(outer)).toBeGreaterThan(0)
  } finally {
    await app.close()
  }
})

test('soltar sobre a barra de rolagem do caderno não transfere a nota para a raiz', async ({ page }) => {
  const { inner } = await seedBranches(page)
  const source = treeRow(page, 'Ficha 1')
  const start = (await source.boundingBox())!
  await page.mouse.move(start.x + 90, start.y + 12)
  await page.mouse.down()
  await page.mouse.move(start.x + 90, start.y + 68, { steps: 6 })
  await expect(page.locator('.drop-hint')).toContainText('Antes de Ficha 3')
  const edge = await inner.evaluate(el => el.getBoundingClientRect().right)
  await page.mouse.move(edge - 2, start.y + 68, { steps: 3 })
  await expect(page.locator('.drop-hint')).toHaveCount(0)
  await page.mouse.up()
  await expect(page.locator('.tree-drag-preview')).toHaveCount(0)
  expect((await childNames(page, 'Fichas'))[0]).toBe('Ficha 1')
})

test('voltar à origem durante o arraste não abre a nota e preserva o próximo clique', async ({ page }) => {
  await seedBranches(page)
  const source = treeRow(page, 'Ficha 2')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const before = await editor.innerText()
  const start = (await source.boundingBox())!
  const x = start.x + 90, y = start.y + start.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + start.height * 2, { steps: 4 })
  await expect(page.locator('.drop-hint')).toContainText('Ficha 4')
  await page.mouse.move(x, y, { steps: 4 })
  await page.mouse.up()
  await expect(page.locator('.tree-drag-preview')).toHaveCount(0)
  expect((await childNames(page, 'Fichas'))[1]).toBe('Ficha 2')
  expect(await editor.innerText()).toBe(before)
  await source.click()
  await expect(editor).toHaveText('Texto da ficha 2')
})

test('a roda durante o arraste atualiza a indicação e aceita a soltura sem mover o ponteiro', async ({ page }) => {
  const { outer, inner } = await seedBranches(page)
  const start = (await treeRow(page, 'Ficha 1').boundingBox())!
  const target = (await treeRow(page, 'Ficha 3').boundingBox())!
  const x = start.x + 90, y = target.y + 5
  await page.mouse.move(x, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps: 6 })
  await page.mouse.move(x + 1, y)
  const hint = page.locator('.drop-hint')
  await expect(hint).toContainText('Antes de Ficha 3')
  // Chromium handles the wheel during a drag, even in a nested list.
  await inner.evaluate(el => {
    document.addEventListener('wheel', event => {
      el.setAttribute('data-native-wheel', String(event.isTrusted && !event.defaultPrevented))
    }, { once: true, passive: true })
  })
  // No new pointer movement between scrolling and releasing the button.
  await page.mouse.wheel(0, target.height)
  await expect(inner).toHaveAttribute('data-native-wheel', 'true')
  await waitForScroll(inner, target.height)
  expect(await scrollTop(outer)).toBe(0)
  await expect(hint).toContainText('Antes de Ficha 4')
  await expect(treeRow(page, 'Ficha 4')).toHaveClass(/above/)
  await page.mouse.up()
  await expect.poll(async () => (await childNames(page, 'Fichas')).slice(0, 4))
    .toEqual(['Ficha 2', 'Ficha 3', 'Ficha 1', 'Ficha 4'])
})

test('a borda inferior de um caderno aberto acompanha a visibilidade do primeiro filho sem sair do caderno', async ({ page }) => {
  const { outer, inner } = await seedBranches(page)
  const folder = treeRow(page, 'Fichas')
  const first = treeRow(page, 'Ficha 1')
  const hint = page.locator('.drop-hint')
  await page.getByRole('tree').evaluate(el => { el.scrollTop = 0 })
  await outer.evaluate(el => { el.scrollTop = 0 })

  async function dragToHeader(name: string) {
    await inner.evaluate(el => { el.scrollTop = 96 })
    const source = treeRow(page, name)
    await expect(first).not.toBeInViewport()
    await expect(folder).toBeInViewport({ ratio: 0.97 })
    await expect(source).toBeInViewport({ ratio: 0.97 })
    const start = (await source.boundingBox())!
    const header = (await folder.boundingBox())!
    await page.mouse.move(start.x + 90, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(header.x + 90, header.y + header.height - 3)
    await expect(folder).toHaveClass(/inside/)
    await expect(hint).toContainText('Dentro de Fichas')
    await expect(page.locator('.tree-insertion')).toHaveCount(0)
  }

  await dragToHeader('Ficha 5')
  await page.mouse.up()
  await expect(inner.getByRole('treeitem').last()).toHaveAccessibleName('Ficha 5')

  await dragToHeader('Ficha 6')
  // Only the child list scrolls. The pointer stays on the same header pixel.
  await inner.evaluate(el => { el.scrollTop = 0 })
  await expect(hint).toContainText('Antes de Ficha 1')
  await expect(first).toHaveClass(/above/)
  await page.mouse.up()
  await expect.poll(async () => (await childNames(page, 'Fichas')).slice(0, 2)).toEqual(['Ficha 6', 'Ficha 1'])
  expect(await childNames(page, 'Seção única')).toEqual(['Fichas'])
})

test('a indicação acompanha a linha sob o ponteiro em cada quadro antes de soltar', async ({ page }) => {
  const { inner } = await seedBranches(page)
  await inner.evaluate(el => el.scrollIntoView({ block: 'start' }))
  const box = (await inner.boundingBox())!
  const x = Math.floor(box.x + 90), y = Math.floor(box.y + box.height - 3)
  await page.mouse.move(x, box.y + 14)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps: 6 })
  await expect(page.locator('.drop-hint')).toBeVisible()
  const mismatch = await inner.evaluate(async (el, { x, y }) => {
    const start = el.scrollTop
    const deadline = performance.now() + 5000
    while (el.scrollTop - start < 100) {
      await new Promise(requestAnimationFrame)
      if (performance.now() > deadline) return 'A lista parou antes de percorrer três linhas'
      const row = document.elementFromPoint(x, y)!.closest('.tree-row')!
      const bounds = row.getBoundingClientRect()
      const before = y < bounds.top + bounds.height / 2
      const expected = (before ? 'Antes de ' : 'Depois de ') + row.querySelector('.tree-name')!.textContent
      const actual = document.querySelector('.drop-hint span')?.textContent
      if (actual !== expected || !row.classList.contains(before ? 'above' : 'below')) return { actual, expected }
    }
    return null
  }, { x, y })
  expect(mismatch).toBeNull()
  await page.mouse.up()
})

test('a roda interrompe a rolagem da borda e soltar uma origem fora de vista preserva a posição', async ({ page }) => {
  const { inner } = await seedBranches(page)
  await inner.evaluate(el => el.scrollIntoView({ block: 'start' }))
  const box = (await inner.boundingBox())!
  const x = box.x + 90, y = box.y + box.height - 3
  await page.mouse.move(x, box.y + 14)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps: 6 })
  await expect.poll(() => scrollTop(inner), { intervals: [32] }).toBeGreaterThan(10)
  await page.mouse.wheel(0, 120)
  await expect.poll(() => scrollTop(inner)).toBeGreaterThan(130)
  await page.waitForTimeout(250)
  const stopped = await scrollTop(inner)
  await page.mouse.move(x + 1, y)
  await page.waitForTimeout(600)
  expect(await scrollTop(inner)).toBe(stopped)
  const hint = await page.locator('.drop-hint span').first().innerText()
  const match = /^(Antes|Depois) de Ficha (\d+)/.exec(hint)!
  const index = Number(match[2]) - 2 + Number(match[1] === 'Depois')
  await page.mouse.up()
  await expect(inner.locator(':scope > .tree-node > .tree-row .tree-name').nth(index)).toHaveText('Ficha 1')
  expect(await scrollTop(inner)).toBe(stopped)
})

test('o arraste lento passa pelos cadernos fechados e só expande ao parar sobre o destino', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const parent = await api.create('notebook', null, 'Pastas')
    await api.move(parent.id, null, 0)
    await api.create('page', parent.id, 'Origem')
    const folders = []
    for (let i = 1; i <= 14; i++) {
      const folder = await api.create('notebook', parent.id, 'Pasta ' + i)
      await api.create('page', folder.id, 'Página interna')
      folders.push(folder.id)
    }
    await api.setPreferences({ expanded: [parent.id], collapsedNotebooks: folders })
  })
  await page.reload()
  const branch = page.getByRole('group', { name: 'Itens de Pastas', exact: true })
  const box = (await branch.boundingBox())!
  const x = box.x + 90
  await page.mouse.move(x, box.y + 14)
  await page.mouse.down()
  await page.mouse.move(x, box.y + box.height - 11, { steps: 6 })
  await expect.poll(() => scrollTop(branch), { intervals: [32] }).toBeGreaterThan(42)
  await expect(branch.locator('[role=treeitem][aria-expanded=true]')).toHaveCount(0)
  const target = treeRow(page, 'Pasta 6')
  const row = (await target.boundingBox())!
  await page.mouse.move(x, row.y + row.height / 2)
  await expect(target).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect((await childNames(page, 'Pastas'))[0]).toBe('Origem')
})

test('arrastar a última nota para antes de um caderno expandido preserva o destino perto da borda inferior', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const height = document.querySelector('.tree-scroll')!.clientHeight
    const row = document.querySelector('.tree-row')!.getBoundingClientRect().height
    for (let i = 0; i < height / row; i++) await api.create('notebook', null, 'Volume ' + i)
    const book = await api.create('notebook', null, 'Livro')
    await api.create('page', book.id, 'Rascunho')
    await api.create('page', book.id, 'Revisão')
    const chapters = await api.create('notebook', book.id, 'Capítulos')
    await api.create('page', chapters.id, 'Introdução')
    for (let i = 0; i < 6; i++) await api.create('notebook', null, 'Anexo ' + i)
    await api.setPreferences({ expanded: [book.id, chapters.id] })
  })
  await page.reload()
  const tree = page.getByRole('tree')
  const source = treeRow(page, 'Rascunho')
  const folder = treeRow(page, 'Capítulos')
  await treeRow(page, 'Introdução').evaluate(el => el.scrollIntoView({ block: 'center' }))
  await source.dragTo(treeRow(page, 'Livro'))
  const book = page.getByRole('group', { name: 'Itens de Livro', exact: true })
  const rows = book.locator(':scope > .tree-node > .tree-row .tree-name')
  await expect(rows).toHaveText(['Revisão', 'Capítulos', 'Rascunho'])

  const height = (await dimensions(tree)).height
  const start = (await source.boundingBox())!
  const x = start.x + 90
  await page.mouse.move(x, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(x + 10, start.y + start.height / 2, { steps: 3 })
  await page.mouse.move(x, start.y - start.height, { steps: 4 })
  const hint = page.locator('.drop-hint')
  await expect(hint).toBeVisible()
  expect((await dimensions(tree)).height).toBe(height)
  const y = await folder.evaluate(el => {
    const tree = el.closest<HTMLElement>('.tree-scroll')!
    const target = tree.getBoundingClientRect().top + tree.clientTop + tree.clientHeight - 36
    tree.scrollTop += el.getBoundingClientRect().top + 5 - target
    return el.getBoundingClientRect().top + 5
  })
  await page.mouse.move(x, y)
  await page.mouse.move(x + 1, y)
  await expect(hint).toContainText('Antes de Capítulos')
  const top = await scrollTop(tree)
  // A pause over the insertion line must leave the destination in place.
  await page.waitForTimeout(420)
  await expect(hint).toContainText('Antes de Capítulos')
  await page.mouse.up()
  expect(await scrollTop(tree)).toBe(top)
  await expect.poll(() => childNames(page, 'Livro')).toEqual(['Revisão', 'Rascunho', 'Capítulos'])
  await page.reload()
  await expect(rows).toHaveText(['Revisão', 'Rascunho', 'Capítulos'])
})

test('as setas revelam a linha, e F2 renomeia apenas o item com foco sem alterar o documento aberto', async ({ page }) => {
  const { inner } = await seedBranches(page)
  const row = (name: string) => treeRow(page, name)
  await row('Ficha 1').click()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toHaveText('Texto da ficha 1')
  await row('Ficha 2').click({ modifiers: ['Shift'] })
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(2)
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown')
  const focused = row('Ficha 11')
  await expect(focused).toBeFocused()
  expect(await scrollTop(inner)).toBeGreaterThan(0)
  await expect(focused).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('F2')
  const dialog = page.getByRole('dialog', { name: 'Renomear', exact: true })
  await expect(dialog.getByLabel('Nome')).toHaveValue('Ficha 11')
  await dialog.getByLabel('Nome').fill('Ficha revisada')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(row('Ficha revisada')).toBeFocused()
  await expect(row('Ficha 1')).toHaveAttribute('aria-selected', 'true')
  await expect(row('Ficha 2')).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toHaveText('Texto da ficha 1')
  await editor.press('F2')
  await expect(dialog).toHaveCount(0)
  const archive = row('Arquivo longo')
  await archive.press('F2')
  await expect(dialog.getByLabel('Nome')).toHaveValue('Arquivo longo')
  await dialog.getByLabel('Nome').fill('Caderno revisado')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(row('Caderno revisado')).toHaveAttribute('aria-expanded', 'true')
  await expect(editor).toHaveText('Texto da ficha 1')
  await row('Caderno revisado').click({ button: 'right' })
  const rename = page.getByRole('button', { name: 'Renomear', exact: true })
  await expect(rename).toHaveAttribute('aria-keyshortcuts', 'F2')
  await expect(rename.locator('kbd')).toHaveText('F2')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Ferramentas' }).click()
  await page.getByRole('button', { name: 'Atalhos de teclado' }).click()
  const help = page.getByRole('dialog', { name: 'Atalhos de teclado' })
  await expect(help.getByText('Renomear o item com foco na árvore de cadernos')).toBeVisible()
  await expect(help.getByText('F2', { exact: true })).toBeVisible()
})

test('a transferência começa com um passo suave, soma os giros e respeita a redução de movimento', async ({ page }) => {
  const { inner, outer } = await seedBranches(page)
  const transfer = () => inner.evaluate(branch => {
    const parent = branch.parentElement!.closest<HTMLElement>('.tree-branch-scroll')!
    branch.scrollTop = branch.scrollHeight
    parent.scrollTop = 0
    for (const deltaY of [120, 12]) {
      branch.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY }))
    }
    return parent.scrollTop
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const firstStep = await transfer()
  expect(firstStep).toBeGreaterThan(0)
  expect(firstStep).toBeLessThan(120)
  await waitForScroll(outer, 132)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await transfer()).toBe(132)
  await inner.evaluate(branch => {
    branch.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: false, deltaY: 24 }))
  })
  expect(await scrollTop(outer)).toBe(132)
})
