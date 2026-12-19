import { t } from '../i18n'
import { useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, Merge, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { applyTagAction, MAX_TAG_DEPTH, TAG_COLORS, tagPath, type TagAction, type TagNameFormat, type TagState } from '../shared/tags'
import { Dialog } from './Controls'
import { TagGlyph } from './TagGlyph'
import { TagInput } from './TagInput'
import { similarTagGroups, tagFilter, tagRows, type TagOrder, type TagRow } from './tag-search'
import './tag-manager.css'

type Props = {
  state: TagState
  run: (action: TagAction) => Promise<void>
  openTag: (id: string) => void
  close: () => void
  initialId?: string
}
const modes = { all: t('Todas'), unused: t('Órfãs'), similar: t('Semelhantes') }
const formats: Record<TagNameFormat, string> = {
  original: t('Manter como digitado'),
  upper: t('Todas em MAIÚSCULAS'),
  lower: t('Todas em minúsculas'),
  title: t('Inicial de cada palavra em maiúscula'),
  camel: t('camelCase · minhaTag'),
  pascal: t('PascalCase · MinhaTag'),
  snake: t('snake_case · minha_tag'),
  kebab: t('kebab-case · minha-tag'),
  words: t('Separar por espaços · minha tag'),
}
function formatHelp(format: TagNameFormat) {
  switch (format) {
    case 'title': return t('Mantém espaços, hífens e sublinhados. As demais letras ficam em minúsculas.')
    case 'camel': case 'pascal': return t('Junta palavras separadas por espaços, hífens ou sublinhados.')
    case 'snake': case 'kebab': case 'words': return t('Separa também palavras em camelCase ou PascalCase e usa minúsculas.')
    default: return ''
  }
}
const operations = {
  create: [t('Criar tag'), t('Criar tag'), t('Tag criada.')],
  edit: [t('Editar tag'), t('Salvar'), t('Tag atualizada.')],
  rename: [t('Renomear em lote'), t('Renomear'), t('Nomes atualizados.')],
  merge: [t('Mesclar tags'), t('Mesclar tags'), t('Tags mescladas.')],
  delete: [t('Excluir tags?'), t('Excluir tags'), t('Exclusão concluída.')],
}
type Change = { kind: keyof typeof operations; rows: TagRow[]; revision: number; unusedOnly?: boolean }
const count = (n: number) => n === 1 ? t('1 tag') : t('{0} tags', n)
const noteCount = (n: number) => n === 1 ? t('1 nota') : t('{0} notas', n)
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)

export function TagManager({ state, run, openTag, close, initialId }: Props) {
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<keyof typeof modes>('all')
  const [order, setOrder] = useState<TagOrder>('tree')
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const [selected, setSelected] = useState(new Set<string>())
  const [notice, setNotice] = useState('')
  const [limit, setLimit] = useState(100)
  const rows = useMemo(() => tagRows(state.tags, order), [state.tags, order])
  const [change, setChange] = useState<Change | null>(() => {
    const row = rows.find(row => row.tag.id === initialId)
    return row ? { kind: 'edit', rows: [row], revision: state.revision } : null
  })
  const invalid = mode !== 'unused' && !!max && Number(max) < Number(min)
  const available = useMemo(() => rows.filter(({ tag }) => mode === 'unused' ? !tag.pageIds.length :
    tag.pageIds.length >= Number(min) && (!max || tag.pageIds.length <= Number(max))), [rows, mode, min, max])
  const groups = useMemo(() => mode === 'similar' ? similarTagGroups(available) : null, [available, mode])
  const filter = tagFilter(query)
  const matches = groups ? groups.filter(group => group.some(filter)) : [available.filter(filter)]
  const results = matches.flat()
  const chosen = rows.filter(row => selected.has(row.tag.id))
  const selectedHere = results.filter(row => selected.has(row.tag.id)).length
  const all = results.length > 0 && selectedHere === results.length
  const browser = useRef<HTMLDivElement>(null)
  function resetResults() {
    setLimit(100)
    setNotice('')
    if (browser.current) browser.current.scrollTop = 0
  }
  function toggle(items: TagRow[], checked: boolean) {
    setNotice('')
    setSelected(previous => {
      const next = new Set(previous)
      for (const { tag } of items) checked ? next.add(tag.id) : next.delete(tag.id)
      return next
    })
  }
  function begin(kind: Change['kind'], targets = chosen, unusedOnly = false) {
    setNotice('')
    setChange({ kind, rows: targets, revision: state.revision, unusedOnly })
  }
  if (initialId && change?.kind === 'edit') return <TagChange state={state} rows={rows} change={change}
    close={close} run={async action => { await run(action); close() }} />

  let remaining = limit
  return <>
    <Dialog title={t('Gerenciar tags')} close={() => { if (!change) close() }} dismissOnBackdrop>
      <div className="tag-manager">
        <div className="tm-search">
          <div className="preference-search">
            <Search aria-hidden="true" />
            <input type="search" aria-label={t('Buscar por nome ou caminho')} placeholder={t('Buscar por nome ou caminho')}
              value={query} onChange={e => { setQuery(e.target.value); resetResults() }} />
            {!!query && <button type="button" aria-label={t('Limpar busca')} onClick={() => { setQuery(''); resetResults() }}><X /></button>}
          </div>
          <button type="button" className="primary" onClick={() => begin('create', [])}><Plus />{t('Criar tag…')}</button>
        </div>
        <div className="tm-filters">
          <nav aria-label={t('Filtrar tags')}>
            {(Object.keys(modes) as (keyof typeof modes)[]).map(key => <button key={key} type="button"
              aria-pressed={mode === key} onClick={() => { setMode(key); resetResults() }}>{modes[key]}</button>)}
          </nav>
          {mode !== 'unused' ? <div className="tm-range" role="group" aria-label={t('Quantidade de notas')}>
            {t('Notas')}<input aria-label={t('Mínimo de notas')} type="number" min="0" placeholder={t('Mín.')} value={min}
              onChange={e => { setMin(e.target.value); resetResults() }} />
            {t('até')}<input aria-label={t('Máximo de notas')} type="number" min="0" placeholder={t('Máx.')} value={max}
              onChange={e => { setMax(e.target.value); resetResults() }} />
          </div> : <button type="button" className="danger" disabled={!available.length}
            onClick={() => begin('delete', available, true)}><Trash2 />{t('Excluir todas as órfãs…')}</button>}
          <select aria-label={t('Ordenar tags')} value={order} onChange={e => { setOrder(e.target.value as TagOrder); resetResults() }}>
            <option value="tree">{t('Hierarquia')}</option><option value="name">{t('Nome (A–Z)')}</option>
            <option value="most">{t('Mais usadas')}</option><option value="least">{t('Menos usadas')}</option>
          </select>
        </div>
        <p className="tm-help">{mode === 'unused' ? t('Tags com 0 notas vinculadas diretamente. Uma tag órfã pode ter subtags em uso.') :
          mode === 'similar' ? t('Nomes iguais ou próximos, mesmo em ramos diferentes. A busca mostra o grupo inteiro.') :
          t('Clique no nome para ver as notas vinculadas diretamente. A contagem inclui a Lixeira.')}</p>
        <header>
          <input type="checkbox" aria-label={t('Selecionar resultados')} checked={all} disabled={!results.length}
            ref={input => { if (input) input.indeterminate = !all && selectedHere > 0 }}
            onChange={e => toggle(results, e.target.checked)} />
          <span role="status">{count(results.length)}</span><span>{t('Notas')}</span>
        </header>
        <div ref={browser} className="tm-results" role="region" aria-label={t('Resultados da busca de tags')}>
          {!results.length && <p className="tm-empty" role="status">{invalid ? t('O mínimo deve ser menor ou igual ao máximo.') :
            !rows.length ? t('Crie a primeira tag da biblioteca.') : mode === 'similar' ? t('Nenhum grupo de tags semelhantes encontrado.') :
            mode === 'unused' ? t('Nenhuma tag órfã encontrada.') : t('Nenhuma tag corresponde aos filtros.')}</p>}
          {matches.map((group, index) => {
            if (remaining <= 0 || !group.length) return null
            const slice = group.slice(0, remaining)
            remaining -= slice.length
            const picked = groups && group.every(row => selected.has(row.tag.id))
            return <section key={groups ? group[0].tag.id : 'matches'}>
              {groups && <div className="tm-group">
                <strong>{t('Grupo')} {index + 1} · {count(group.length)}</strong>
                <button type="button" onClick={() => toggle(group, !picked)}>{picked ? t('Desmarcar grupo') : t('Selecionar grupo')}</button>
              </div>}
              {slice.map(row => {
                const { tag, path, levels } = row
                return <div className="tm-row" key={tag.id} data-selected={selected.has(tag.id)}>
                  <input type="checkbox" aria-label={t('Selecionar {0}', path)} checked={selected.has(tag.id)}
                    onChange={e => toggle([row], e.target.checked)} />
                  <button type="button" className="tm-link" title={path + ' · ' + noteCount(tag.pageIds.length)}
                    aria-label={t('Ver notas de {0}', path)} onClick={() => openTag(tag.id)}>
                    <span className="tm-tag" style={{ paddingLeft: order === 'tree' && mode === 'all' ? (levels.length - 1) * 14 : 0 }}>
                      <TagGlyph style={{ color: tag.color }} aria-hidden="true" />
                      <span>{tag.name}{levels.length > 1 && <small>{levels.slice(0, -1).join(' › ')}</small>}</span>
                    </span>
                    <span className="tm-count">{tag.pageIds.length}</span>
                  </button>
                  <button type="button" className="tm-edit" aria-label={t('Editar {0}', path)} title={t('Editar nome, cor e hierarquia')}
                    onClick={() => begin('edit', [row])}><Pencil /></button>
                </div>
              })}
            </section>
          })}
          {remaining <= 0 && limit < results.length &&
            <button type="button" className="tm-more" onClick={() => setLimit(limit + 100)}>{t('Mostrar mais tags')}</button>}
        </div>
        <footer>
          {chosen.length ? <>
            <span>{chosen.length === 1 ? t('1 selecionada') : t('{0} selecionadas', chosen.length)}
              {chosen.length > selectedHere && (' ' + t('· {0} fora do filtro', (chosen.length - selectedHere)))}</span>
            <button type="button" aria-label={t('Limpar seleção')} title={t('Limpar seleção')} onClick={() => setSelected(new Set())}><X /></button>
            <div className="spacer" />
            <button type="button" onClick={() => begin('rename')}><Pencil />{t('Renomear em lote…')}</button>
            <button type="button" disabled={chosen.length < 2} onClick={() => begin('merge')}><Merge />{t('Mesclar…')}</button>
            <button type="button" className="danger" onClick={() => begin('delete')}><Trash2 />{t('Excluir…')}</button>
          </> : <span role="status">{notice || t('Selecione tags para renomear, mesclar ou excluir.')}</span>}
        </footer>
      </div>
    </Dialog>
    {change && <TagChange state={state} rows={rows} change={change} close={() => setChange(null)}
      run={async action => {
        await run(action)
        setChange(null)
        setSelected(new Set())
        setNotice(operations[change.kind][2])
      }} />}
  </>
}

function TagChange({ change, rows, state, run, close }: Pick<Props, 'run' | 'state' | 'close'> & {
  change: Change; rows: TagRow[]
}) {
  const { kind, rows: chosen } = change
  const [title, confirm] = operations[kind]
  const first = chosen[0]
  const [name, setName] = useState(first?.tag.name ?? '')
  const [parent, setParent] = useState(first?.tag.parentId ?? '')
  const [path, setPath] = useState('')
  const [target, setTarget] = useState(first?.tag.id ?? '')
  const [prefix, setPrefix] = useState('')
  const [suffix, setSuffix] = useState('')
  const [format, setFormat] = useState<TagNameFormat>('original')
  const [confirming, setConfirming] = useState(false)
  const [color, setColor] = useState(kind === 'edit' ? first.tag.color : TAG_COLORS[rows.length % TAG_COLORS.length])
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const ids = chosen.map(row => row.tag.id)
  const picked = new Set(ids)
  const newTag = kind === 'create' || (kind === 'merge' && !target)
  function command(): TagAction {
    switch (kind) {
      case 'create': return { type: kind, path, color }
      case 'edit': return { type: kind, id: first.tag.id, name, color, parentId: parent || null, format }
      case 'merge': return { type: kind, ids, target: target ? { id: target } : { path, color } }
      case 'rename': return { type: kind, ids, prefix, suffix, format }
      case 'delete': return { type: kind, ids, unusedOnly: change.unusedOnly }
    }
  }
  const action = command()
  // Use the same validation and descendant moves as the atomic Library command.
  // No generated IDs are handed to Main, which checks the revision again on commit.
  let preview: TagState | undefined
  let problem = ''
  try {
    if (change.revision !== state.revision) throw Error(t('As tags mudaram. Feche esta janela e confira a seleção.'))
    const emptyRename = kind === 'rename' && format === 'original' && !prefix && !suffix
    if (!(newTag && (!path.trim() || path.trim().endsWith('/'))) && !emptyRename) {
      preview = applyTagAction(state, action, new Set())
      if (preview === state && newTag) problem = t('Esse caminho já existe. Escolha outro nome.')
    }
  } catch (cause) { problem = message(cause) }

  const after = preview?.tags ?? state.tags
  const destination = target ? rows.find(row => row.tag.id === target)?.tag : after.at(-1)
  const parents = new Set(chosen.map(row => row.tag.parentId))
  if (kind === 'merge' && (target || preview) && destination) parents.add(destination.parentId)
  const changes = rows.flatMap(row => {
    const next = tagPath(after, row.tag.id)
    return next !== row.path || picked.has(row.tag.id) ? [{ ...row, next }] : []
  })
  const affected = new Set(chosen.flatMap(row => row.tag.pageIds))
  if (kind === 'merge' && destination && target) destination.pageIds.forEach(id => affected.add(id))
  const valid = !!preview && preview !== state && !problem
  const editingName = kind === 'edit' || kind === 'rename'
  const renamed = editingName && valid ? changes.filter(row => row.next.split('/').at(-1) !== row.tag.name).length : 0
  async function submit() {
    if (locked.current || !valid) return
    if (renamed && !confirming) {
      setConfirming(true)
      return
    }
    locked.current = true
    setBusy(true)
    setFailure('')
    try { await run(action) }
    catch (cause) { setFailure(message(cause)) }
    finally { locked.current = false; setBusy(false) }
  }
  const option = (row: TagRow) => <option key={row.tag.id} value={row.tag.id}>{row.path}</option>
  const additional = rows.filter(row => !picked.has(row.tag.id))
  return <Dialog title={title} close={() => { if (!locked.current) close() }}>
    <form className="tm-change" onChange={() => setFailure('')} onSubmit={event => {
      event.preventDefault()
      if (!confirming) void submit()
    }}>
      {confirming && <p className="tm-confirm" role="status">
        <strong>{t('Confirmar a renomeação de')} {count(renamed)}?</strong>
        {t('Confira os caminhos abaixo. As notas manterão seus vínculos.')}</p>}
      {!confirming && kind === 'edit' && <>
        <label>{t('Nome')}<input value={name} maxLength={200} onChange={e => setName(e.target.value)} /></label>
        <label>{t('Tag pai')}<select value={parent} onChange={e => setParent(e.target.value)}>
          <option value="">{t('Sem pai (raiz)')}</option>
          {additional.filter(row => row.levels.length < MAX_TAG_DEPTH && !row.path.startsWith(first.path + '/')).map(option)}
        </select></label>
      </>}
      {!confirming && kind === 'rename' && <div className="tm-affix">
        <label>{t('Prefixo')}<input value={prefix} placeholder={t('Antes do nome')} onChange={e => setPrefix(e.target.value)} /></label>
        <label>{t('Sufixo')}<input value={suffix} placeholder={t('Depois do nome')} onChange={e => setSuffix(e.target.value)} /></label>
      </div>}
      {!confirming && editingName && <>
        <label>{t('Formato do nome')}<select value={format} onChange={e => setFormat(e.target.value as TagNameFormat)}>
            {Object.entries(formats).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <p className="tm-help">
          {formatHelp(format)}
          {kind === 'rename' && (' ' + t('O formato vale para o nome completo, incluindo prefixo e sufixo.'))}
        </p>
      </>}
      {kind === 'merge' && <>
        <label>{t('Tag de destino')}<select value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">{t('Criar nova tag…')}</option>
          <optgroup label={t('Selecionadas')}>{chosen.map(option)}</optgroup>
          {!!additional.length && <optgroup label={t('Outras tags')}>{additional.map(option)}</optgroup>}
        </select></label>
        {parents.size > 1 && <p className="tm-warning" role="alert">{t('As tags têm pais diferentes. Confira os caminhos e o destino da mesclagem.')}</p>}
      </>}
      {newTag && <TagInput tags={state.tags} value={path} change={setPath} choose={setPath} label={t('Nome ou caminho')} allowExisting={false} />}
      {!confirming && (kind === 'edit' || newTag) && <div className="tm-colors" role="group" aria-label={t('Cores')}>
        {TAG_COLORS.map(value => <button type="button" key={value} aria-label={t('Usar {0}', value)} title={value}
          aria-pressed={color === value} style={{ backgroundColor: value }} onClick={() => setColor(value)}>
          {color === value && <Check />}
        </button>)}
        <label>{t('Cor da tag')}<input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>
      </div>}
      {kind === 'merge' && <p>{t('As tags selecionadas serão reunidas no destino, com suas subtags e os vínculos de')} {noteCount(affected.size)}{t('. Cada nota será contada uma vez.')}</p>}
      {kind === 'delete' && <p>{change.unusedOnly
        ? t('Excluir todas as tags com 0 notas, inclusive as que estão fora da busca?')
        : t('Excluir {0} e remover seus vínculos com {1}?', count(ids.length), noteCount(affected.size))} {t('As notas serão mantidas.')}</p>}
      {kind === 'delete' && changes.length > chosen.length && <p role="alert" className="tm-warning">
        {t('Há tags pai na seleção. As subtags preservadas sobem até o primeiro nível mantido ou até a raiz. Confira os novos caminhos abaixo.')}</p>}
      {kind !== 'create' && <>
        <div className="tm-summary">{count(chosen.length)} {chosen.length === 1 ? t('selecionada') : t('selecionadas')}
          {changes.length > chosen.length && (' ' + t('· {0} com mudança de caminho', count(changes.length - chosen.length)))}</div>
        <ul className="tm-preview" aria-label={t('Prévia das alterações')}>
          {changes.map(({ tag, path: before, next }) => <li key={tag.id}>
            <TagGlyph aria-hidden="true" style={{ color: kind === 'edit' && first.tag.id === tag.id ? color : tag.color }} />
            <span>{before}</span>
            {kind === 'merge' && target === tag.id && <small>{t('Destino')}</small>}
            {!!next && next !== before && <><ArrowRight aria-hidden="true" /><strong>{next}</strong></>}
            {editingName && next === before && preview && <small>{t('Mesmo nome')}</small>}
            {!next && (kind === 'merge' ? <small>{t('Mesclar')}</small> : <small className="danger">{t('Excluir')}</small>)}
          </li>)}
        </ul>
      </>}
      {(problem || failure) && <p role="alert" className="danger">{problem || failure}</p>}
      <div className="dialog-actions">
        {confirming && <button type="button" className="tm-back" autoFocus disabled={busy}
          onClick={() => { setFailure(''); setConfirming(false) }}>{t('Voltar')}</button>}
        <button type="button" className="cancel" disabled={busy} data-initial-focus onClick={close}>{t('Cancelar')}</button>
        {confirming
          ? <button key="confirm" type="button" className="primary" disabled={!valid || busy} onClick={() => void submit()}>{t('Confirmar renomeação')}</button>
          : <button key="submit" type="submit" className={kind === 'delete' ? 'destructive' : 'primary'} disabled={!valid || busy}>{confirm}</button>}
      </div>
    </form>
  </Dialog>
}
