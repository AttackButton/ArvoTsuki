import { expect, it } from 'vitest'
import {
  applyTagAction, tagKey, tagMatches, tagParts, tagPath, validateTagState, type TagAction, type TagState,
} from '../src/shared/tags'

const empty: TagState = { revision: 0, tags: [] }
const first = crypto.randomUUID()
const second = crypto.randomUUID()
const archived = crypto.randomUUID()
const pages = new Set<string>([first, second])

function act(state: TagState, action: TagAction) {
  return applyTagAction(state, action, pages)
}
function create(state: TagState, path: string, pageId?: string) {
  return act(state, { type: 'create', path, pageId })
}
function lookup({ tags }: TagState, path: string) {
  return tags.find(tag => tagPath(tags, tag.id) === path)!
}

it('cria os níveis faltantes, normaliza caminhos e reutiliza a cor e os vínculos do destino', () => {
  const state = act(empty, { type: 'create', path: ' # Estudos / Revisão ', color: '#AbC123', pageId: first })
  const same = create(state, '#estudos/revisa\u0303o', first)
  expect(same).toBe(state)
  expect(tagKey(' # Estudos / REVISÃO ')).toBe('estudos/revisão')
  expect(tagParts(' # Estudos / Revisão ')).toEqual(['Estudos', 'Revisão'])
  const next = act(state, { type: 'create', path: 'ESTUDOS/Revisão', color: '#ff0000', pageId: second })
  expect(next).toMatchObject({ revision: 2, tags: [
    { name: 'Estudos', parentId: null, pageIds: [] },
    { name: 'Revisão', color: '#abc123', parentId: state.tags[0].id, pageIds: [first, second] },
  ] })
  const other = create(next, 'estudos/Revisao/Hoje')
  expect(lookup(other, 'Estudos/Revisao/Hoje')).toBeDefined()
  expect(other.tags).toHaveLength(4)
  expect(state.tags[1].pageIds).toEqual([first])
  expect(empty).toEqual({ revision: 0, tags: [] })
})

it('filtra por todas ou qualquer tag com inclusão opcional de descendentes', () => {
  const state = create(create(empty, 'Estudos/Prova', first), 'Revisão', second)
  const [parent, child, other] = state.tags
  const next = act(state, { type: 'assign', id: other.id, pageId: first, assigned: true })
  const ids = [parent.id, other.id]
  expect(tagMatches(state.tags, first, ids, 'any', false)).toBe(false)
  expect(tagMatches(next.tags, first, ids, 'all', false)).toBe(false)
  expect(tagMatches(next.tags, first, ids, 'all', true)).toBe(true)
  expect(tagMatches(next.tags, second, ids, 'all', true)).toBe(false)
  expect(tagMatches(next.tags, second, ids, 'any', true)).toBe(true)
  expect(tagMatches(next.tags, second, [], 'any', false)).toBe(true)
  const removed = act(next, { type: 'assign', id: other.id, pageId: first, assigned: false })
  expect(removed.tags).toEqual(state.tags)
  expect(tagMatches(removed.tags, first, [child.id], 'all', false)).toBe(true)
})

it('edita nome, pai e cor e acrescenta prefixo e sufixo a uma seleção heterogênea', () => {
  const state = create(create(empty, 'Curso/Aula', first), 'Leituras', second)
  const [course, lesson, reading] = state.tags
  const edited = act(state, { type: 'edit', id: course.id, name: 'Seminário', parentId: reading.id, color: '#123456' })
  const next = act(edited, { type: 'rename', ids: [reading.id, lesson.id], prefix: 'TI · ', suffix: ' (2026)' })
  expect(next.tags[0]).toMatchObject({ id: course.id, parentId: reading.id, color: '#123456' })
  expect(lookup(next, 'TI · Leituras (2026)/Seminário/TI · Aula (2026)')).toMatchObject({ id: lesson.id, pageIds: [first] })
  expect(lookup(state, 'Curso/Aula')).toBe(lesson)
})

it.each([
  ['original', 'análise crítica-ações_úteis'],
  ['upper', 'ANÁLISE CRÍTICA-AÇÕES_ÚTEIS'],
  ['lower', 'análise crítica-ações_úteis'],
  ['title', 'Análise Crítica-Ações_Úteis'],
  ['camel', 'análiseCríticaAçõesÚteis'],
  ['pascal', 'AnáliseCríticaAçõesÚteis'],
  ['snake', 'análise_crítica_ações_úteis'],
  ['kebab', 'análise-crítica-ações-úteis'],
  ['words', 'análise crítica ações úteis'],
] as const)('aplica o formato %s ao novo nome sem alterar o pai ou os vínculos', (format, expected) => {
  const state = create(empty, 'Curso/Leitura', first)
  const tag = state.tags[1]
  const next = act(state, {
    type: 'edit', id: tag.id, parentId: tag.parentId, color: tag.color, name: 'análise crítica-ações_úteis', format,
  })
  expect(lookup(next, 'Curso/' + expected)).toEqual({ ...tag, name: expected })
})

it.each([
  ['snake', 'área_ação_pública_útil', 'área_edição_local_útil'],
  ['kebab', 'área-ação-pública-útil', 'área-edição-local-útil'],
  ['words', 'área ação pública útil', 'área edição local útil'],
] as const)('formata o lote em %s depois dos afixos, separando palavras em camelCase', (format, nameA, nameB) => {
  const state = create(create(empty, 'Direito/açãoPública', first), 'EDIÇÃO LOCAL', second)
  const [parent, a, b] = state.tags
  const next = act(state, { type: 'rename', ids: [a.id, b.id], prefix: 'ÁREA ', suffix: ' Útil', format })
  expect(next.tags).toEqual([parent, { ...a, name: nameA }, { ...b, name: nameB }])
  expect(next.revision).toBe(state.revision + 1)
})

it('mantém os separadores nas iniciais e reconhece siglas, traços e espaços seguidos ao juntar', () => {
  const state = create(empty, 'PDFAnotado__AÇÃO -–  ÚTIL 2026')
  const ids = [state.tags[0].id]
  const rename = { type: 'rename', ids, prefix: '', suffix: '' } as const
  expect(act(state, { ...rename, format: 'title' }).tags[0].name).toBe('Pdfanotado__Ação -–  Útil 2026')
  const camel = { ...rename, format: 'camel' } as const
  const next = act(state, camel)
  expect(next.tags[0].name).toBe('pdfAnotadoAçãoÚtil2026')
  expect(act(next, camel)).toBe(next)
})

it('rejeita resultados vazios e nomes que excederiam o limite depois da conversão', () => {
  const state = create(create(empty, '---___'), 'ß'.repeat(101))
  const rename = { type: 'rename', prefix: '', suffix: '' } as const
  expect(() => act(state, { ...rename, ids: [state.tags[0].id], format: 'camel' })).toThrow(/200/)
  expect(() => act(state, { ...rename, ids: [state.tags[1].id], format: 'upper' })).toThrow(/200/)
})

it('permite formatar sem afixos e não cria uma revisão se todos os nomes já estão no formato escolhido', () => {
  const state = create(create(empty, 'Revisão', first), 'leitura', second)
  const ids = state.tags.map(tag => tag.id)
  const action = { type: 'rename', ids, prefix: '', suffix: '', format: 'lower' } as const
  const next = act(state, action)
  expect(next.tags.map(tag => tag.name)).toEqual(['revisão', 'leitura'])
  expect(act(next, action)).toBe(next)
  const { id, color, parentId } = next.tags[0]
  expect(act(next, { type: 'edit', id, color, parentId, name: 'REVISÃO', format: 'lower' })).toBe(next)
})

it('impede colisões causadas pela formatação sem alterar os demais nomes do lote', () => {
  const state = create(create(create(empty, 'Outra Tag'), 'Ação Direta', first), 'açãoDireta', second)
  const original = structuredClone(state)
  const ids = state.tags.map(tag => tag.id)
  expect(() => act(state, { type: 'rename', ids, prefix: '', suffix: '', format: 'snake' })).toThrow(/Já existe/)
  const { id, parentId, color, name } = state.tags[1]
  expect(() => act(state, { type: 'edit', id, parentId, color, name, format: 'camel' })).toThrow(/Já existe/)
  expect(state).toEqual(original)
})

it('rejeita formatos desconhecidos em edições individuais e em lote', () => {
  const state = create(empty, 'Estudo', first)
  const { id, parentId, color } = state.tags[0]
  for (const format of ['inválido', 'toString', 0, null]) {
    const edit = { type: 'edit', id, parentId, color, name: 'Outro', format }
    const rename = { type: 'rename', ids: [id], prefix: 'Novo ', suffix: '', format }
    expect(() => act(state, edit as TagAction)).toThrow()
    expect(() => act(state, rename as TagAction)).toThrow()
  }
  expect(state.tags[0].name).toBe('Estudo')
})

it('mescla em uma tag existente preservando filhos e contando cada nota uma vez, inclusive na Lixeira', () => {
  const state = create(create(create(empty, 'A/Revisar', first), 'A/Revisar/Hoje', first), 'B/Revisão', second)
  const extra = applyTagAction(state, { type: 'create', path: 'Rêver', pageId: archived }, new Set([archived]))
  const before = create(extra, 'Rêver', second)
  const [, review, today, , target, last] = before.tags
  const merged = act(before, { type: 'merge', ids: [review.id, target.id, last.id], target: { id: target.id } })
  expect(lookup(merged, 'B/Revisão')).toEqual({ ...target, pageIds: [second, first, archived], aliases: [review.id, last.id] })
  expect(lookup(merged, 'B/Revisão/Hoje')).toEqual({ ...today, parentId: target.id })
  expect(merged.tags).toHaveLength(4)
  expect(before.tags).toHaveLength(6)
  expect(target.pageIds).toEqual([second])
})

it('mescla em um novo caminho, mantendo apenas os ancestrais e filhos não selecionados', () => {
  const state = create(create(empty, 'A/B/C', first), 'D', second)
  const [a, b, c, d] = state.tags
  const merged = act(state, { type: 'merge', ids: [b.id, d.id], target: { path: 'A/Nova', color: '#123456' } })
  const target = lookup(merged, 'A/Nova')
  expect(target).toMatchObject({ color: '#123456', parentId: a.id, pageIds: [second] })
  expect(lookup(merged, 'A/Nova/C')).toEqual({ ...c, parentId: target.id })
  expect(merged.tags).toHaveLength(3)
})

it('exclui só as selecionadas, promovendo descendentes ao primeiro pai preservado', () => {
  const state = create(create(empty, 'A/B/C/D', first), 'E')
  const [a, b, c, d, e] = state.tags
  const clean = act(state, { type: 'delete', ids: [c.id, e.id, b.id], unusedOnly: true })
  expect(clean.tags).toEqual([a, { ...d, parentId: a.id }])
  expect(() => act(state, { type: 'delete', ids: [b.id, d.id], unusedOnly: true })).toThrow(/em uso/)
  const removed = act(state, { type: 'delete', ids: [d.id] })
  expect(removed.tags).toEqual([a, b, c, e])
})

it('rejeita ciclos, caminhos profundos e colisões na edição, mesclagem ou exclusão sem alterações parciais', () => {
  const state = create(create(create(empty, 'A/X', first), 'B/x', second), 'X')
  const [a, ax, b, , x] = state.tags
  const original = structuredClone(state)
  const invalid: TagAction[] = [
    { type: 'merge', ids: [a.id, b.id], target: { id: a.id } },
    { type: 'merge', ids: [a.id, b.id], target: { path: 'A/Nova' } },
    { type: 'merge', ids: [a.id, b.id], target: { path: 'X' } },
    { type: 'merge', ids: [a.id, ax.id], target: { id: ax.id } },
    { type: 'merge', ids: [a.id, x.id], target: { path: 'Um/Dois/Três/Quatro/Cinco/Seis' } },
    { type: 'edit', id: a.id, name: 'A', parentId: ax.id, color: a.color },
    { type: 'edit', id: x.id, name: 'x', parentId: a.id, color: a.color },
    { type: 'delete', ids: [a.id, b.id], unusedOnly: true },
  ]
  for (const action of invalid) expect(() => act(state, action)).toThrow()
  expect(state).toEqual(original)
  const names = create(state, 'A!')
  expect(() => act(names, { type: 'rename', ids: [x.id, a.id], prefix: '', suffix: '!' })).toThrow(/Já existe/)
  expect(lookup(names, 'X')).toBe(x)
})

it('valida comandos recebidos e restaurações antes de modificar os vínculos', () => {
  const state = create(empty, 'A/B/C/D/E/F', first)
  const { id } = state.tags[0]
  const invalid = [
    null, { type: 'unknown' }, { type: 'assign', id, assigned: 1, pageId: second },
    { type: 'create', path: 'X', pageId: archived }, { type: 'create', path: 'X', color: 'red' },
    ...['#', 'A//B', '/A', 'A/', 'A/#B', 'A\nB', 'A/B/C/D/E/F/G', 'x'.repeat(201)].map(path => ({ type: 'create', path })),
    { type: 'delete', ids: [id, id] }, { type: 'delete', ids: [id], unusedOnly: 0 },
    { type: 'rename', ids: [id], prefix: '/', suffix: '' }, { type: 'delete', ids: [crypto.randomUUID()] },
    { type: 'merge', ids: [id], target: { path: 'Nova', id } },
  ]
  for (const action of invalid) expect(() => act(state, action as TagAction)).toThrow()
  for (const data of [
    { ...state, revision: -1 }, { ...state, tags: state.tags.slice(1) },
    { ...state, tags: [{ ...state.tags[0], pageIds: [first, first] }] },
    { ...state, tags: [{ ...state.tags[0], parentId: id }] },
    { ...state, tags: [{ ...state.tags[0], aliases: [id] }] },
    { ...state, tags: [{ ...state.tags[0], aliases: [first, first] }] },
    { ...state, tags: [{ ...state.tags[0], aliases: [state.tags[1].id] }, state.tags[1]] },
    { ...state, tags: [{ ...state.tags[0], inlinePageIds: [first] }] },
    { ...state, tags: [{ ...state.tags[0], pageIds: [first], inlinePageIds: [second], manualPageIds: [] }] },
    { ...state, tags: [{ ...state.tags[0], pageIds: [first], inlinePageIds: [first, first], manualPageIds: [] }] },
  ]) expect(() => validateTagState(data)).toThrow()
})
