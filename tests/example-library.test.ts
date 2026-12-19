// @vitest-environment node
import { displayName } from '../src/shared/branding'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Library } from '../electron/storage'

it('abre o guia de exemplos na ordem apresentada e respeita sua exclusão ao reiniciar', async () => {
  const root = await mkdtemp(join(tmpdir(), 'folio-exemplos-'))
  let library: Library | undefined
  try {
    library = await Library.open(root)
    const items = await library.list()
    const children = (parentId: string | null) => items.filter(item => item.parentId === parentId)
      .sort((a, b) => a.position - b.position)
    const roots = children(null)
    expect(roots.map(item => item.name)).toEqual(['Exemplos do ' + displayName])
    const [guide, models] = children(roots[0].id)
    expect(children(roots[0].id).map(item => item.name)).toEqual(['Comece por aqui', 'Modelos'])
    const examples = children(models.id)
    expect(examples.map(item => item.name)).toEqual(['Exemplo de lista'])
    expect(items).toHaveLength(4)
    expect(await library.preferences()).toMatchObject({
      lastPageId: guide.id,
      expanded: [roots[0].id, models.id],
    })
    expect((await library.readPage(guide.id)).markdown).toMatch(/exemplo/i)
    expect((await library.readPage(examples[0].id)).markdown).toMatch(/^1\. /m)

    expect(await library.removeMany([roots[0].id], true)).toBe(0)
    await library.close()
    library = undefined
    library = await Library.open(root)
    expect(await library.list()).toEqual([])
    expect((await library.listTrash()).map(item => item.id)).toEqual([roots[0].id])
  } finally {
    await library?.close()
    await rm(root, { recursive: true, force: true })
  }
})
