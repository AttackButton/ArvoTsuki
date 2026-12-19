import { getLanguage } from '../i18n'
import { searchable } from '../shared/search-text'
import { tagPath, type Tag } from '../shared/tags'

const collator = new Intl.Collator(getLanguage(), { numeric: true, sensitivity: 'base' })
const normalize = (text: string) => searchable(text.trim().replace(/^#/, '')).replace(/\s*[›/]\s*/gu, '/')
const compact = (name: string) => searchable(name).replace(/[\s._-]+/gu, '')

export type TagOrder = 'tree' | 'name' | 'most' | 'least'

export function tagRows(tags: Tag[], order: TagOrder) {
  const rows = tags.map(tag => {
    const path = tagPath(tags, tag.id)
    return { tag, path, text: normalize(path), levels: path.split('/') }
  })
  return rows.sort((a, b) => {
    const count = b.tag.pageIds.length - a.tag.pageIds.length
    if (order === 'most' && count) return count
    if (order === 'least' && count) return -count
    if (order === 'name') {
      const byName = collator.compare(a.tag.name, b.tag.name)
      if (byName) return byName
    }
    // Compare each level so that siblings with accent variants keep their own descendants.
    for (let i = 0; i < Math.min(a.levels.length, b.levels.length); ++i) {
      const delta = collator.compare(a.levels[i], b.levels[i]) || a.levels[i].localeCompare(b.levels[i])
      if (delta) return delta
    }
    return a.levels.length - b.levels.length
  })
}

export type TagRow = ReturnType<typeof tagRows>[number]

export function tagFilter(query: string) {
  const terms = normalize(query).split(/\s+/u)
  return (row: TagRow) => terms.every(term => row.text.includes(term))
}

// A bounded edit distance. Transposing two adjacent letters is a single typo.
// The maximum budget is two, so recursion has fixed depth and needs no matrix.
function near(a: string[], b: string[], i: number, j: number, budget: number): boolean {
  if (Math.abs((a.length - i) - (b.length - j)) > budget) return false
  while (i < a.length && a[i] === b[j]) { i++; j++ }
  if (i === a.length || j === b.length) return true
  if (!budget) return false
  return near(a, b, i + 1, j + 1, budget - 1) ||
    near(a, b, i + 1, j, budget - 1) || near(a, b, i, j + 1, budget - 1) ||
    (a[i] === b[j + 1] && a[i + 1] === b[j] && near(a, b, i + 2, j + 2, budget - 1))
}

// An insertion or deletion changes one parity bit, a replacement at most two,
// and a swap none. Reject impossible pairs cheaply before checking spelling.
function parity(name: string[]) {
  return name.reduce((bits, character) => bits ^ (1 << (character.codePointAt(0)! % 32)), 0)
}

function possible(difference: number, budget: number) {
  while (difference && budget-- > 0) difference &= difference - 1
  return !difference
}

export function similarTagGroups(rows: TagRow[]) {
  const parent = rows.map((_, i) => i)
  function root(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }

  // Compare the leaf name across all branches. Repeated labels only need one comparison.
  const exact = new Map<string, number>()
  const byLength = new Map<number, { index: number; name: string[]; bits: number }[]>()
  for (const [i, row] of rows.entries()) {
    const key = compact(row.tag.name) || row.tag.name
    const other = exact.get(key)
    if (other !== undefined) { parent[i] = other; continue }
    exact.set(key, i)
    const name = Array.from(key)
    if (name.length < 3) continue
    const bits = parity(name)
    for (let size = name.length - 2; size <= name.length + 2; size++) {
      const length = Math.max(name.length, size)
      const budget = length >= 8 ? 2 : length >= 4 ? 1 : 0
      const delta = Math.abs(size - name.length)
      if (!budget || delta > budget) continue
      for (const candidate of byLength.get(size) ?? []) {
        if (!possible(bits ^ candidate.bits, 2 * budget - delta)) continue
        if (near(name, candidate.name, 0, 0, budget)) parent[root(i)] = root(candidate.index)
      }
    }
    const bucket = byLength.get(name.length) ?? []
    bucket.push({ index: i, name, bits })
    byLength.set(name.length, bucket)
  }
  // Portuguese plurals such as revisão / revisões exceed two literal edits.
  for (const [name, index] of exact) {
    if (!/[oa]es$/.test(name)) continue
    const singular = exact.get(name.slice(0, -3) + 'ao')
    if (singular !== undefined) parent[root(index)] = root(singular)
  }
  const groups = new Map<number, TagRow[]>()
  for (const [i, row] of rows.entries()) {
    const id = root(i)
    const group = groups.get(id) ?? []
    group.push(row)
    groups.set(id, group)
  }
  return [...groups.values()].filter(group => group.length > 1)
}
