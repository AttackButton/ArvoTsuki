import { describe, expect, it } from 'vitest'
import {
  addFavoriteTargets, createFavoriteFolder, favoriteFolderPaths, favoritesInTreeOrder, moveFavorites, removeFavorites,
  renameFavoriteFolder, validFavorites, type FavoriteEntry,
} from '../src/shared/favorites'

function folder(parentId: string | null = null, name = 'Trabalho'): FavoriteEntry {
  return { id: crypto.randomUUID(), parentId, kind: 'folder', name }
}
function shortcut(parentId: string | null = null, targetId: string = crypto.randomUUID()): FavoriteEntry {
  return { id: crypto.randomUUID(), parentId, kind: 'shortcut', targetId }
}

describe('organização dos favoritos', () => {
  it('oferece destinos na ordem do painel com o caminho completo e distingue pastas irmãs homônimas', () => {
    const first = folder(), second = folder(), nested = folder(first.id, 'Rascunhos'), other = folder(second.id, 'Rascunhos')
    const paths = favoriteFolderPaths([other, first, nested, shortcut(), second])
    expect([...paths]).toEqual([
      [null, 'Favoritos'], [first.id, 'Favoritos / Trabalho (1/2)'],
      [nested.id, 'Favoritos / Trabalho (1/2) / Rascunhos'], [second.id, 'Favoritos / Trabalho (2/2)'],
      [other.id, 'Favoritos / Trabalho (2/2) / Rascunhos'],
    ])
  })
  it('aceita atalhos ao mesmo item em grupos diferentes e preserva a ordem de inserção', () => {
    const entries = createFavoriteFolder([], null, '  Projetos ')
    const group = entries[0]
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()]
    const shortcuts = addFavoriteTargets(entries, group.id, [b, a, b])
    expect(shortcuts).toMatchObject([{ name: 'Projetos' }, { targetId: b }, { targetId: a }])
    expect(addFavoriteTargets(shortcuts, group.id, [a])).toEqual(shortcuts)
    const all = addFavoriteTargets(shortcuts, null, [a])
    expect(all.at(-1)).toMatchObject({ parentId: null, targetId: a })
    expect(validFavorites(all)).toBe(true)
    expect(renameFavoriteFolder(all, group.id, 'Em andamento')[0]).toMatchObject({ id: group.id, name: 'Em andamento' })
    expect(entries).toEqual([group])
    expect(() => createFavoriteFolder(entries, group.id, ' ')).toThrow()
    expect(() => addFavoriteTargets(all, all[1].id, [b])).toThrow()
    expect(() => addFavoriteTargets(all, null, ['caderno'])).toThrow()
    expect(() => renameFavoriteFolder(all, all[1].id, 'Inválido')).toThrow()
  })

  it('move na ordem visual e preserva a subárvore quando a seleção contém pai e filho', () => {
    const a = folder(), b = folder(), c = folder()
    const x = shortcut(a.id), nested = folder(a.id), y = shortcut(nested.id), z = shortcut(b.id), first = shortcut(c.id)
    const entries = [a, b, c, z, nested, y, x, first]
    const moved = moveFavorites(entries, [z.id, x.id, y.id, nested.id], c.id, first.id)
    expect([...favoritesInTreeOrder(moved)].map(item => item.id)).toEqual([a.id, b.id, c.id, nested.id, y.id, x.id, z.id, first.id])
    expect(moved.find(item => item.id === y.id)?.parentId).toBe(nested.id)
    expect(validFavorites(moved)).toBe(true)
    const reordered = moveFavorites(moved, [first.id], c.id, nested.id)
    expect(reordered.filter(item => item.parentId === c.id).map(item => item.id)).toEqual([first.id, nested.id, x.id, z.id])
    const toRoot = moveFavorites(reordered, [nested.id], null)
    expect(toRoot.filter(item => item.parentId === null).at(-1)?.id).toBe(nested.id)
    expect(removeFavorites(toRoot, [nested.id, y.id]).map(item => item.id)).toEqual(
      toRoot.filter(item => item.id !== nested.id && item.id !== y.id).map(item => item.id),
    )
    expect(nested.parentId).toBe(a.id)
  })

  it('rejeita ciclos, destinos inválidos e colisões sem perder nenhum dos atalhos', () => {
    const a = folder(), b = folder(a.id)
    const target = crypto.randomUUID()
    const x = shortcut(a.id, target), y = shortcut(b.id, target)
    const entries = [a, b, x, y]
    expect(() => moveFavorites(entries, [a.id], b.id)).toThrow()
    expect(() => moveFavorites(entries, [a.id], a.id)).toThrow()
    expect(() => moveFavorites(entries, [y.id], a.id, b.id)).toThrow('atalho')
    expect(() => moveFavorites(entries, [x.id, y.id], null)).toThrow('atalho')
    expect(() => moveFavorites(entries, [y.id], a.id, a.id)).toThrow('posição')
    expect(() => moveFavorites(entries, [a.id], crypto.randomUUID())).toThrow()
    expect(() => removeFavorites(entries, [crypto.randomUUID()])).toThrow()
    expect(moveFavorites(entries, [x.id], a.id, x.id)).toEqual(entries)
    expect(entries).toEqual([a, b, x, y])
  })

  it('valida a floresta inteira antes de aceitar dados externos', () => {
    const a = folder(), b = folder(a.id), x = shortcut(b.id)
    expect(validFavorites([x, b, a])).toBe(true)
    for (const invalid of [
      null, {}, [null], [{ ...a, name: '  ' }], [{ ...a, kind: 'page' }], [{ ...a, id: 'abc' }], [x],
      [a, a], [a, { ...b, parentId: b.id }], [{ ...a, parentId: b.id }, b], [a, b, x, folder(x.id)],
      [a, b, x, { ...x, id: crypto.randomUUID() }], [{ ...x, parentId: null, targetId: 'abc' }],
    ]) expect(validFavorites(invalid)).toBe(false)
  })
})
