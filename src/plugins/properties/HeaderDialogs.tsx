import { t } from '../../i18n'
import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import type { Editor } from '@tiptap/core'
import type { DesktopAPI, TreeItem } from '../../shared/api'
import { projectSource } from '../../shared/project-file'
import { attachmentReference } from '../../editor/attachment-reading'
import type { AttachmentReference } from '../../shared/attachment-state'
import { applyPluginText, pluginTextContext } from '../../editor/plugin-text'
import { builtinKinds, headerKey, headerLabel, type HeaderValue } from '../../shared/header-index'
import { headerFieldLabels, validateHeaderLayout, type HeaderAction, type HeaderField, type HeaderLayout, type HeaderState } from '../../shared/headers'
import { Dialog } from '../../ui/Controls'
import { fieldLines, moveField } from './fields'
import { useFieldDrag } from './FieldDrag'
import { emptyProperty, knownProperties, PropertyInputs } from './PropertyInputs'
import { materialFileKey } from './MaterialInput'
import { DraftPreview, parsePreview, SourceFields, TemplateEditor } from './TemplateEditor'

export type DialogMode = 'add' | 'edit' | 'models' | number
interface Props {
  mode: DialogMode
  layout: HeaderLayout
  pageId: string
  values: HeaderValue[]
  state: HeaderState
  api: DesktopAPI
  items: TreeItem[]
  editor: Editor
  update(action: HeaderAction): Promise<void>
  close(): void
}

export function HeaderDialogs({ mode, state, values, layout, pageId, editor, update, close, api, items }: Props) {
  const quick = mode === 'add' || typeof mode === 'number'
  const [view, setView] = useState<'fields' | 'source' | 'models'>(mode === 'models' ? 'models' : 'fields')
  const [fields, setFields] = useState(layout.fields)
  const [hidden, setHidden] = useState(!!layout.hidden)
  const [source, setSource] = useState(() => fieldLines(layout.fields))
  const [property, setProperty] = useState(() => {
    const initial = typeof mode === 'number' && layout.fields[mode]
    return initial && 'name' in initial ? initial : emptyProperty
  })
  const [busy, setBusy] = useState(false)
  const [keepModel, setKeepModel] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<{ fields: HeaderField[]; body: string }>()
  const original = useRef(layout)
  const choices = useMemo(() => knownProperties(state, fields), [state, fields])
  const sources = useMemo(() => {
    const found = new Map<string, AttachmentReference>()
    function add(ref?: AttachmentReference) {
      const key = ref && materialFileKey(ref)
      if (key && ref) found.set(key, ref)
    }
    editor.state.doc.descendants(node => {
      const { src, name } = node.attrs
      if (src) add(projectSource(src) ? { src, name } : attachmentReference(node))
    })
    for (const { fields } of [...Object.values(state.pages), ...state.templates])
      for (const f of fields) if (f.kind === 'file') add({ src: f.value, name: f.title || f.value, documentId: f.documentId })
    return { api, items, pageId, attachments: [...found.values()] }
  }, [api, editor, items, state, pageId])
  const drag = useFieldDrag((from, to) => setFields(moveField(fields, from, to)))
  const parsed = view === 'source' ? parsePreview(source) : { fields, error: '' }
  const title = quick ? mode === 'add' ? t('Adicionar propriedade') : t('Editar propriedade') : t('Editar cabeçalho')
  const cancel = () => { if (!busy) close() }

  function changeView(next: typeof view) {
    if (view === next) return
    if (parsed.error) { setError(parsed.error); return }
    if (view === 'source') setFields(parsed.fields)
    if (next === 'source') setSource(fieldLines(fields))
    setView(next)
    setError('')
  }

  async function run(action: HeaderAction) {
    setBusy(true)
    try { await update(action) }
    finally { setBusy(false) }
  }

  async function save(next: HeaderField[], body = '') {
    if (busy) return
    try {
      if (JSON.stringify(layout) !== JSON.stringify(original.current))
        throw Error(t('O cabeçalho mudou. Feche e abra o editor de cabeçalho novamente.'))
      const normalized = next.map(f => 'name' in f ? { ...f, name: f.name.trim() } : f)
      validateHeaderLayout({ fields: normalized })
      const keys = new Set(normalized.map(headerKey))
      const removed = original.current.fields.filter(f => 'name' in f && !keys.has(headerKey(f)))
      if (removed.length && !confirm) {
        setError('')
        setConfirm({ fields: normalized, body })
        return
      }
      const before = editor.state
      if (body && (!pluginTextContext(editor).canInsert || !body.trim() ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff]/u.test(body) ||
          (body.includes('\n') && before.selection.$from.marks().some(m => m.type.spec.code))))
        throw Error(t('Posicione o cursor em um parágrafo editável sem selecionar texto.'))
      const nextLayout = { fields: normalized, hidden: mode === 'add' ? false : hidden }
      await run({ type: 'page', pageId, layout: nextLayout })
      if (body && (editor.isDestroyed || !editor.state.doc.eq(before.doc) ||
          !editor.state.selection.eq(before.selection) || !applyPluginText(editor, 'insertText', body)))
        throw Error(t('O cabeçalho foi salvo. O cursor mudou e o texto do modelo não foi inserido.'))
      close()
    } catch (cause) {
      setConfirm(undefined)
      setError((cause as Error).message)
    }
  }

  const submit = () => {
    if (mode === 'add') return save([...fields, property])
    if (typeof mode === 'number') return save(fields.map((f, i) => i === mode ? property : f))
    if (!parsed.error) return save(parsed.fields)
  }

  const footer = <div className="dialog-actions">
    {typeof mode === 'number' && <button type="button" className="remove-property" disabled={busy}
      onClick={() => void save(fields.filter((_, i) => i !== mode))}>{t('Remover propriedade')}</button>}
    <button type="button" className="cancel" disabled={busy} onClick={cancel}>{t('Cancelar')}</button>
    <button type="submit" className="primary" disabled={busy || !!parsed.error}>{quick ? t('Salvar') : t('Salvar cabeçalho')}</button>
  </div>

  return <Dialog title={title} close={cancel}>
    <form className={quick ? 'property-form' : 'header-editor'} onSubmit={e => {
      e.preventDefault()
      if (view !== 'models' && !confirm) void submit()
    }}>
      {confirm ? <div className="remove-confirm">
        <p>{t('Retirar estas propriedades da nota ou substituir seus nomes?')}</p>
        <ul>{layout.fields.filter(f => 'name' in f && !confirm.fields.some(n => headerKey(f) === headerKey(n)))
          .map(f => <li key={headerKey(f)}>{headerLabel(f)}</li>)}</ul>
        <div className="dialog-actions">
          <button type="button" disabled={busy} onClick={() => setConfirm(undefined)}>{t('Voltar')}</button>
          <button type="button" className="primary" disabled={busy} onClick={() => void save(confirm.fields, confirm.body)}>{t('Confirmar alteração')}</button>
        </div>
      </div> : quick ? <>
        <fieldset className="property-draft" disabled={busy}>
          <PropertyInputs field={property} change={setProperty} suggestions={choices} sources={sources} loading={setBusy} />
        </fieldset>
        {footer}
      </> : <>
        <div className="header-editor-nav" role="group" aria-label={t('Editar por')}>
          {(['fields', 'source', 'models'] as const).map(key =>
            <button type="button" key={key} disabled={busy} aria-pressed={view === key} onClick={() => changeView(key)}>
              {{ fields: t('Campos'), source: t('Texto'), models: t('Modelos') }[key]}
            </button>)}
        </div>
        {(view === 'models' || keepModel) && <div hidden={view !== 'models'}>
          <TemplateEditor current={fields} state={state} values={values} busy={busy} keepDraft={setKeepModel}
            apply={(next, body) => void save(next, body)} run={run} />
        </div>}
        {view !== 'models' && <>
          {view === 'source' ? <div className="model-grid">
            <div><SourceFields text={source} change={s => { setSource(s); setError('') }} /></div>
            {parsed.error ? <p className="danger" role="alert">{parsed.error}</p> :
              <DraftPreview fields={parsed.fields} values={values} glyphs={state.glyphs} />}
          </div> : <>
            <p className="pref-note">{t('Arraste pela alça ou use as setas. Os campos da nota seguem a visibilidade escolhida em Cabeçalho.')}</p>
            <fieldset className="property-draft" disabled={busy}>
            <div className="header-field-list" {...drag.container}>
              {fields.map((f, i) => {
                const label = headerLabel(f)
                return <div className="header-field-item" key={i}>
                  {drag.grip(f, i)}
                  {'name' in f ? <PropertyInputs compact field={f} suggestions={choices} sources={sources} loading={setBusy}
                    change={field => setFields(fields.map((item, index) => index === i ? field : item))} /> :
                    <span>{label}</span>}
                  <button type="button" aria-label={t('Mover para cima ·') + ' ' + label} disabled={!i}
                    onClick={() => setFields(moveField(fields, i, i - 1))}><ArrowUp size={15} /></button>
                  <button type="button" aria-label={t('Mover para baixo ·') + ' ' + label} disabled={i === fields.length - 1}
                    onClick={() => setFields(moveField(fields, i, i + 1))}><ArrowDown size={15} /></button>
                  <button type="button" aria-label={t('Retirar do cabeçalho ·') + ' ' + label}
                    onClick={() => setFields(fields.filter((_, index) => index !== i))}><X size={15} /></button>
                </div>
              })}
            </div>
            <div className="header-add-fields">
              <button type="button" onClick={() => setFields([...fields, emptyProperty])}>
                <Plus size={15} /> {t('Propriedade')}</button>
              {builtinKinds.filter(kind => !fields.some(f => f.kind === kind)).map(kind =>
                <button type="button" key={kind} onClick={() => setFields([...fields, { kind }])}>
                  <Plus size={15} />{headerFieldLabels[kind]}</button>)}
            </div>
            </fieldset>
          </>}
          <label className="property-check"><input type="checkbox" checked={hidden}
            onChange={e => setHidden(e.target.checked)} />{t('Ocultar propriedades só nesta nota')}</label>
          {footer}
        </>}
      </>}
      {error && <p className="danger" role="alert">{error}</p>}
    </form>
  </Dialog>
}
