import { t } from '../i18n'
import { useMemo, useState, type ReactNode } from 'react'
import { BookOpen, File, FilePlus2, FileText, ListPlus, NotebookPen, Pencil, Plus, Settings2, Star, Trash2, Users } from 'lucide-react'
import type { DesktopAPI, TreeItem } from '../shared/api'
import { searchable } from '../shared/search-text'
import type { Tag } from '../shared/tags'
import type { HeaderLayout } from '../shared/headers'
import { builtinNoteTemplates, defaultNoteTemplate, type NoteTemplate, type NoteTemplateAction,
  type NoteTemplateState } from '../shared/note-templates'
import { parseDocument, serializeMarkdown } from '../editor/codec'
import { templateContent } from '../editor/template-content'
import { Dialog } from './Controls'
import { TemplatePreview } from './TemplatePreview'
import './note-templates.css'

export type TemplateMode = 'create' | 'insert' | 'save'
type Screen = TemplateMode | 'new' | 'rename' | 'delete' | 'defaults'
export interface TemplateSource {
  name: string
  selected: boolean
  header?: HeaderLayout
  tagIds: string[]
  capture(selection: boolean): string
}
interface Props {
  api: DesktopAPI
  libraryName: string
  initial: NoteTemplateState
  mode: TemplateMode
  destination?: TreeItem
  path: string
  tags: Tag[]
  source?: TemplateSource
  create(template: NoteTemplate | undefined, revision: number): void
  insert(markdown: string): void
  close(): void
}

const includedIcons = new Map([
  ['builtin:reading', BookOpen], ['builtin:class', NotebookPen], ['builtin:meeting', Users], ['builtin:daily', FileText],
])

function suggestions() {
  return <p className="template-help">{t('Use')} <code>{'{{data}}'}</code>, <code>{'{{hora}}'}</code> {t('e')} <code>{'{{caderno}}'}</code> {t('para preencher esses dados no momento de usar o template.')}</p>
}

function capture(source: TemplateSource, selection: boolean) {
  try { return { markdown: source.capture(selection) } }
  catch (e) { return { error: String(e instanceof Error ? e.message : e) } }
}

export function NoteTemplates({ api, libraryName, initial, mode, destination, path, tags, source, create, insert, close }: Props) {
  const [catalog, setCatalog] = useState(initial)
  const [screen, setScreen] = useState<Screen>(mode)
  const [query, setQuery] = useState('')
  const notebook = destination?.name ?? libraryName
  const parent = destination?.id ?? null
  const preferred = defaultNoteTemplate(catalog, parent)
  const [choice, setChoice] = useState(preferred?.id ?? initial.templates[0]?.id ?? builtinNoteTemplates[0].id)
  const [global, setGlobal] = useState(initial.defaults['*'] ?? '')
  const [local, setLocal] = useState(parent ? initial.defaults[parent] ?? 'inherit' : 'inherit')
  const [name, setName] = useState(source?.name.slice(0, 100) ?? '')
  const [text, setText] = useState('')
  const [selection, setSelection] = useState(false)
  const [properties, setProperties] = useState(true)
  const [includeTags, setIncludeTags] = useState(true)
  const [replace, setReplace] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const inserting = mode === 'insert'
  const catalogScreen = inserting ? 'insert' : 'create'
  const result = useMemo(() => screen === 'save' && source ? capture(source, selection) : undefined,
    [source, screen, selection])
  const draft: NoteTemplate = {
    name: name.trim(), id: replace, markdown: result?.markdown ?? text,
    header: screen === 'save' && !selection && properties ? source?.header : undefined,
    tagIds: screen === 'save' && !selection && includeTags ? source?.tagIds ?? [] : [],
  }
  const filter = searchable(query.trim())
  const matches = (t: NoteTemplate) => searchable(t.name).includes(filter)
  const personal = catalog.templates.filter(matches)
  const included = builtinNoteTemplates.filter(matches)
  const filtered = [...personal, ...included]
  const blank = !inserting && !filter
  const active = filtered.find(t => t.id === choice) ?? (blank && !choice ? undefined : filtered[0])
  const own = active && personal.includes(active)
  const failed = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  function show(next: Screen) {
    setScreen(next)
    setError('')
    setStatus('')
  }
  function cancel() {
    if (busy) return
    if (screen === catalogScreen || screen === 'save') close()
    else show(catalogScreen)
  }
  async function update(action: NoteTemplateAction, message: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const next = await api.updateNoteTemplates(catalog.revision, action)
      setCatalog(next)
      setQuery('')
      setChoice(action.type === 'save' ? action.template.id : defaultNoteTemplate(next, parent)?.id ?? '')
      show(catalogScreen)
      setStatus(message)
    } catch (e) { failed(e) }
    finally { setBusy(false) }
  }
  function save() {
    try {
      if (result?.error) throw Error(result.error)
      if (screen === 'new' && text.trim()) draft.markdown = serializeMarkdown(parseDocument(text))
      const template = screen === 'rename' && active ? { ...active, name: draft.name } :
        { ...draft, id: replace || crypto.randomUUID() }
      void update({ type: 'save', template }, t('Template salvo.'))
    } catch (e) { failed(e) }
  }
  function useChoice() {
    try {
      if (inserting) {
        if (active) insert(templateContent(active.markdown, notebook).markdown)
      } else create(active, catalog.revision)
    } catch (e) { failed(e) }
  }
  function row(template?: NoteTemplate) {
    const Icon = template ? includedIcons.get(template.id) ?? FileText : File
    const label = template?.name ?? t('Nota em branco')
    return <button type="button" key={template?.id ?? ''} aria-pressed={active === template} aria-label={label}
      onClick={() => { setChoice(template?.id ?? ''); setError(''); setStatus('') }}>
      <Icon aria-hidden="true" /><span>{label}</span>
      {template && preferred === template && <Star className="template-star" aria-label={t('Padrão')} />}
    </button>
  }
  function options() {
    return <>
      <option value="">{t('Nota em branco')}</option>
      {[...catalog.templates, ...builtinNoteTemplates].map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
    </>
  }
  const title = screen === 'save' ? t('Salvar como template') : screen === 'new' ? t('Novo template') : t('Templates de notas')
  let content: ReactNode
  let actions: ReactNode
  if (screen === 'defaults') {
    content = <>
      <h3>{t('Padrões de criação')}</h3>
      <p className="template-help">{t('O botão Nova nota usa o padrão automaticamente. Você ainda pode escolher outro template ou uma nota em branco na galeria.')}</p>
      <label>{t('Todas as notas')}<select value={global} onChange={e => setGlobal(e.target.value)}>{options()}</select></label>
      {destination ? <>
        <label>{t('Neste caderno')}<select value={local} onChange={e => setLocal(e.target.value)}>
          <option value="inherit">{t('Usar o padrão geral')}</option>{options()}
        </select></label>
        <p className="template-help">{t('A escolha em')} <strong>{path}</strong> {t('tem prioridade e vale apenas para as notas criadas diretamente nele.')}</p>
      </> : <p className="template-help">{t('Para configurar um caderno específico, selecione-o na biblioteca antes de abrir a galeria.')}</p>}
    </>
    actions = <button type="button" className="primary" onClick={() => void update({ type: 'defaults',
      globalId: global || null, notebookId: parent, localId: local === 'inherit' ? null : local }, t('Padrões salvos.'))}>{t('Salvar padrões')}</button>
  } else if (screen === 'delete' && active) {
    content = <>
      <h3>{t('Excluir “{0}”?', active.name)}</h3>
      <p>{t('As notas já criadas permanecem intactas. Os cadernos que usam este template voltarão a seguir o padrão geral.')}</p>
      {catalog.defaults['*'] === active.id && <p>{t('O padrão geral voltará a ser Nota em branco.')}</p>}
    </>
    actions = <button type="button" className="destructive" onClick={() =>
      void update({ type: 'delete', id: active.id }, t('Template excluído.'))}>{t('Excluir template')}</button>
  } else if (screen === 'save' || screen === 'new' || screen === 'rename') {
    content = <div className={screen === 'rename' ? '' : 'template-layout'}>
      <div className="template-fields">
        {screen === 'save' && !!catalog.templates.length && <label>{t('Salvar em')}<select value={replace} onChange={e => {
            setReplace(e.target.value)
            setName(catalog.templates.find(t => t.id === e.target.value)?.name ?? source?.name.slice(0, 100) ?? '')
          }}>
            <option value="">{t('Novo template')}</option>
            {catalog.templates.map(entry => <option value={entry.id} key={entry.id}>{t('Atualizar “{0}”', entry.name)}</option>)}
          </select>
        </label>}
        <label>{t('Nome do template')}<input value={name} maxLength={100} required placeholder={t('Ex. Revisão semanal')}
          onChange={e => setName(e.target.value)} /></label>
        {screen === 'save' && source && <>
          {source.selected && <div className="template-radios">
            <label><input type="radio" name="scope" checked={!selection} onChange={() => setSelection(false)} />{t('Nota inteira')}</label>
            <label><input type="radio" name="scope" checked={selection} onChange={() => setSelection(true)} />{t('Seleção')}</label>
          </div>}
          {!selection && source.header && <label className="template-check"><input type="checkbox" checked={properties}
            onChange={e => setProperties(e.target.checked)} />{t('Incluir cabeçalho e valores')}</label>}
          {!selection && !!source.tagIds.length && <label className="template-check"><input type="checkbox" checked={includeTags}
            onChange={e => setIncludeTags(e.target.checked)} />{t('Incluir tags do cabeçalho')}</label>}
          <p className="template-help">{t('As notas criadas são editáveis e independentes. Links e anexos continuam apontando para os mesmos destinos.')}</p>
          {replace && <p className="template-warning">{t('Ao confirmar, o conteúdo anterior do template será substituído. A mudança valerá para os próximos usos.')}</p>}
        </>}
        {screen === 'new' && <label>{t('Conteúdo')}<textarea rows={8} value={text} placeholder={t('## Resumo\n\n- Primeiro ponto')}
          onChange={e => setText(e.target.value)} /></label>}
        {screen !== 'rename' && suggestions()}
      </div>
      {screen !== 'rename' && <div className="template-page">
        <div className="template-caption">{t('Prévia')}</div>
        {result?.error ? <p role="alert">{result.error}</p> : <TemplatePreview template={draft} notebook={notebook} tags={tags} />}
      </div>}
    </div>
    actions = <button type="submit" className="primary" disabled={!name.trim() || !!result?.error || (screen === 'new' && !text.trim())}>
      {screen === 'rename' ? t('Renomear') : replace ? t('Substituir template') : t('Salvar template')}</button>
  } else {
    content = <>
      <div className="template-bar">
        <span title={path}>{inserting ? t('Inserir na nota atual') : t('Destino · {0}', path)}</span>
        {!inserting && <>
          <button type="button" onClick={() => { setName(''); setText(''); setReplace(''); show('new') }}><Plus />{t('Novo template')}</button>
          <button type="button" onClick={() => {
            setGlobal(catalog.defaults['*'] ?? '')
            setLocal(parent ? catalog.defaults[parent] ?? 'inherit' : 'inherit')
            show('defaults')
          }}><Settings2 />{t('Padrões')}</button>
        </>}
      </div>
      <div className="template-layout">
        <div className="template-options">
          <input type="search" aria-label={t('Buscar template')} placeholder={t('Buscar template')} value={query}
            onChange={e => { setQuery(e.target.value); setStatus(''); setError('') }} />
          <div className="template-rows">
            {blank && row()}
            {!!personal.length && <div className="template-caption">{t('Meus templates')}</div>}
            {personal.map(row)}
            {!!included.length && <div className="template-caption">{t('Incluídos')}</div>}
            {included.map(row)}
            {!filtered.length && <p className="template-help">{t('Nenhum template encontrado.')}</p>}
          </div>
        </div>
        <div className="template-page">
          {active ? <>
            <div className="template-head">
              <strong>{active.name}</strong>
              {own && !inserting && <>
                <button type="button" title={t('Renomear')} aria-label={t('Renomear')} onClick={() => { setName(active.name); show('rename') }}><Pencil /></button>
                <button type="button" title={t('Excluir')} aria-label={t('Excluir')} onClick={() => show('delete')}><Trash2 /></button>
              </>}
            </div>
            <TemplatePreview key={active.id} template={active} notebook={notebook} tags={tags} bodyOnly={inserting} />
          </> : blank && <div className="template-empty"><FilePlus2 /><strong>{t('Nota em branco')}</strong>
            <p>{t('Comece do zero. Para reutilizar a nota depois, escolha')} <b>{t('Arquivo → Salvar como template…')}</b>.</p></div>}
        </div>
      </div>
    </>
    actions = <>
      <span className="template-help" role="status">{status || (inserting ? t('Insere só o conteúdo, sem alterar o cabeçalho.') :
        preferred ? t('Padrão neste destino · {0}', preferred.name) : t('A escolha vale só para esta nota.'))}</span>
      <button type="button" className="primary" disabled={!active && !blank || inserting && !active?.markdown.trim()} onClick={useChoice}>
        {inserting ? <><ListPlus />{t('Inserir na nota')}</> : <><FilePlus2 />{t('Criar nota')}</>}
      </button>
    </>
  }
  return <Dialog key={screen} title={title} close={cancel} keepMarkerSelection>
    <form className="note-templates" onSubmit={e => {
      e.preventDefault()
      if (screen === 'new' || screen === 'save' || screen === 'rename') save()
      else if (screen === catalogScreen && active) useChoice()
    }}>
      <fieldset disabled={busy}>
        {content}
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          {screen !== catalogScreen && <button type="button" onClick={cancel}>{t('Cancelar')}</button>}
          {actions}
        </div>
      </fieldset>
    </form>
  </Dialog>
}
