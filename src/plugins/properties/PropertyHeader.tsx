import { t } from '../../i18n'
import { Fragment, useImperativeHandle, useRef, useState, type MouseEvent, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { Copy, Equal, ExternalLink, FolderOpen, Image, Link, List, PanelRightOpen, Pencil, Plus, Search, Shapes, SlidersHorizontal } from 'lucide-react'
import { defaultFields, headerKey, materialGlyph, materialSearch, propertyDisplay, type BuiltinKind, type HeaderSearch, type HeaderValue, type PropertyField } from '../../shared/header-index'
import { isMaterial, type HeaderAction, type HeaderField, type HeaderState } from '../../shared/headers'
import type { DesktopAPI, TreeItem } from '../../shared/api'
import type { ProjectAction } from '../../editor/project-card'
import { noteLink } from '../../shared/note-link'
import { canShowInFolder, projectSource } from '../../shared/project-file'
import { MaterialValue, presentation } from './MaterialValue'
import { StorageIndicator } from '../../ui/StorageIndicator'
import { AttachmentFileActions } from '../../ui/AttachmentFileActions'
import { anchorAt, MenuItem, Popup, type Anchor } from '../../ui/Controls'
import { useFieldDrag } from './FieldDrag'
import { moveField } from './fields'
import { HeaderDialogs, type DialogMode } from './HeaderDialogs'
import { glyphLabel, GlyphPicker, PropertyGlyph } from './PropertyGlyph'
import './properties.css'
import './materials.css'

export interface HeaderHandle { open(mode: DialogMode): void }
export interface HeaderProps {
  handle: Ref<HeaderHandle>
  pageId: string
  state: HeaderState
  api: DesktopAPI
  items: TreeItem[]
  selectors: boolean
  toggleSelectors(): void
  open(field: PropertyField, direct?: boolean): void
  editLinkedMarkdown?(src: string, name: string): void
  values: HeaderValue[]
  editor: Editor
  hidden?: boolean
  visible: boolean
  actions: boolean
  readOnly?: boolean
  builtin(kind: BuiltinKind, grip: ReactNode, headerOptions: ReactNode): ReactNode
  search(filter: HeaderSearch): void
  update(action: HeaderAction): Promise<void>
  notify(error: unknown): void
}

export function PropertyHeader({ handle, state, values, pageId, hidden, visible, actions, editor, builtin, update, notify, search,
  api, items, selectors, toggleSelectors, open: openReader, editLinkedMarkdown, readOnly = false }: HeaderProps) {
  const [mode, setMode] = useState<DialogMode>()
  const [menu, setMenu] = useState<{ key?: string; at: Anchor; trigger?: HTMLElement }>()
  const [picker, setPicker] = useState<string>()
  const replacing = useRef(false)
  const layout = state.pages[pageId] ?? { fields: defaultFields }
  const { fields } = layout
  useImperativeHandle(handle, () => ({ open(mode) { if (!readOnly) setMode(mode) } }), [readOnly])
  const save = (next: HeaderField[]) => {
    if (readOnly) return
    void update({ type: 'page', pageId, layout: { ...layout, fields: next } }).catch(notify)
  }
  const drag = useFieldDrag((from, to) => save(moveField(fields, from, to)))
  const menuKey = menu?.key
  const activeKey = menuKey ?? picker
  const selected = activeKey ? fields.findIndex(f => headerKey(f) === activeKey) : -1
  const target = fields[selected]
  const file = target?.kind === 'file' && canShowInFolder(target.value) ? target.value :
    target?.kind === 'note' && items.some(item => item.kind === 'page' && item.id === target.value) ? noteLink(target.value) : undefined
  const targetValue = values.find(row => row.key === activeKey)?.value ?? ''
  function open(field: PropertyField, direct = false) {
    if (field.kind === 'file' && projectSource(field.value)) void api.openMediaInDefaultApp(field.value).catch(notify)
    else openReader(field, direct)
  }
  async function fileAction(field: PropertyField, action: ProjectAction) {
    if (action === 'copy') return api.copyAttachmentPath(field.value)
    if (readOnly || replacing.current) return
    replacing.current = true
    try {
      const result = await api.changeAttachmentFile(field.value, action)
      if (!result || editor.isDestroyed || !editor.isEditable) return
      // update checks this revision, so a concurrent header edit is preserved.
      const next = fields.map(f => f === field ? { ...f, value: result.src, title: f.title || result.name } : f)
      await update({ type: 'page', pageId, layout: { ...layout, fields: next } })
    } finally { replacing.current = false }
  }
  function setDisplay(field: PropertyField, display: 'thumbnail' | 'link') {
    if (display !== presentation(field)) save(fields.map(f => f === field ? { ...field, display } : f))
  }
  function renderValue(field: PropertyField, index: number) {
    if (field.kind === 'checkbox') {
      return <input type="checkbox" aria-label={field.name} checked={field.value === 'true'} disabled={readOnly}
        onChange={e => save(fields.map((f, i) => i === index ? { ...field, value: String(e.target.checked) } : f))} />
    }
    if (isMaterial(field.kind) && (field.value || !readOnly)) {
      return <MaterialValue field={field} api={api} items={items} selectors={!readOnly && selectors}
        editLinkedMarkdown={!readOnly ? editLinkedMarkdown : undefined}
        showInFolder={() => void api.showInFolder(field.value).catch(notify)}
        setDisplay={display => setDisplay(field, display)} open={() => field.value ? open(field) : setMode(index)} />
    }
    const value = propertyDisplay(field) || <em>{t('Sem valor')}</em>
    if (readOnly) return <span>{value}</span>
    return <button type="button" onClick={() => setMode(index)} aria-label={t('Editar valor de {0}', field.name)}>{value}</button>
  }
  function contextMenu(e: MouseEvent<HTMLElement>, key?: string) {
    if (e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') return
    e.preventDefault()
    e.stopPropagation()
    const at = e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : anchorAt(e.target as HTMLElement)
    setMenu({ key, at })
  }
  const headerOptions = !readOnly && <div className="property-menu" onClick={() => setMenu(undefined)}>
    <MenuItem label={t('Mostrar seletores de miniatura ou link')} icon={<SlidersHorizontal />} pressed={selectors}
      title={t('Esta opção vale para todas as notas')} onClick={toggleSelectors} />
  </div>
  return <>
    {!hidden && <div className="property-header" {...(!readOnly && drag.container)} onContextMenu={readOnly ? undefined : contextMenu}>
      {fields.map((field, index) => {
        const grip = !readOnly && drag.grip(field, index)
        if (!('name' in field)) return <Fragment key={field.kind}>{builtin(field.kind, grip, headerOptions)}</Fragment>
        if (!visible || layout.hidden) return null
        const key = headerKey(field)
        const glyph = state.glyphs?.[key] ?? materialGlyph(field)
        return <div className="note-property" key={key} data-search-field={key}
          onContextMenu={e => contextMenu(e, key)}
          onKeyDown={e => {
            if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return
            e.preventDefault()
            e.stopPropagation()
            setMenu({ key, at: anchorAt(e.currentTarget) })
          }}>
          {grip}
          <button type="button" className="property-glyph" aria-label={t('Opções da propriedade {0}', field.name)}
            aria-expanded={menu?.key === key} aria-description={t('Glifo de {0}', glyphLabel(glyph))}
            title={readOnly ? t('Pesquisar por esta propriedade') : t('Pesquisar por esta propriedade ou escolher glifo')}
            onClick={e => setMenu(menu?.key === key ? undefined : { key, at: anchorAt(e.currentTarget), trigger: e.currentTarget })}>
            <PropertyGlyph glyph={glyph} />
          </button>
          {readOnly ? <span className="property-name">{field.name}</span> :
            <button type="button" className="property-name" aria-label={t('Editar propriedade') + ' ' + field.name} onClick={() => setMode(index)}>
              {field.name}
            </button>}
          {renderValue(field, index)}
        </div>
      })}
      {!readOnly && actions && <div className="property-actions">
        {visible && !layout.hidden && <button type="button" onClick={() => setMode('add')}>
          <Plus size={14} aria-hidden="true" /> {t('Adicionar propriedade')}
        </button>}
        <button type="button" aria-label={t('Editar cabeçalho e modelos')} title={t('Editar cabeçalho e modelos')}
          onClick={() => setMode('edit')}><SlidersHorizontal size={14} aria-hidden="true" />
          {(!visible || layout.hidden) && t('Editar cabeçalho')}</button>
      </div>}
    </div>}
    {headerOptions && menu && !menuKey && <Popup label={t('Opções do cabeçalho')} at={menu.at} close={() => setMenu(undefined)} focusFirst>
      {headerOptions}
    </Popup>}
    {menu && menuKey && target && 'name' in target && <Popup label={t('Opções da propriedade')} at={menu.at}
      close={() => setMenu(undefined)} trigger={menu.trigger} focusFirst>
      <div className="property-menu" onClick={() => setMenu(undefined)}>
        <h3>{target.name}</h3>
        {(target.kind === 'file' || target.kind === 'url') && <StorageIndicator src={target.value} name={target.title} summary />}
        {isMaterial(target.kind) && (!readOnly || !!target.value) && <>
          {!readOnly && <>
            <MenuItem label={t('Miniatura')} pressed={presentation(target) === 'thumbnail'} icon={<Image />}
              onClick={() => setDisplay(target, 'thumbnail')} />
            <MenuItem label={t('Link')} pressed={presentation(target) === 'link'} icon={<Link />}
              onClick={() => setDisplay(target, 'link')} />
          </>}
          {target.value && target.kind !== 'note' && (target.kind === 'file' && projectSource(target.value)
            ? <MenuItem label={t('Abrir no aplicativo padrão')} icon={<ExternalLink />} onClick={() => open(target)} />
            : <MenuItem label={t('Abrir no leitor lateral')} icon={<PanelRightOpen />} onClick={() => open(target, true)} />)}
          {file && <MenuItem label={t('Mostrar na pasta')} icon={<FolderOpen />}
            onClick={() => void api.showInFolder(file).catch(notify)} />}
          {target.kind === 'file' && projectSource(target.value) &&
            <AttachmentFileActions src={target.value} readOnly={readOnly}
              run={action => void fileAction(target, action).catch(notify)} />}
          {target.value && <MenuItem label={t('Ver notas com este material')} icon={<Search />}
            onClick={() => search(materialSearch(target, targetValue))} />}
          <hr />
        </>}
        <MenuItem label={t('Ver notas com esta propriedade')} icon={<List />} onClick={() => search({ key: menuKey })} />
        <MenuItem label={target.value ? t('Ver notas com este valor') : t('Ver notas com esta propriedade vazia')}
          icon={<Equal />} title={targetValue || t('Sem valor')}
          onClick={() => search({ key: menuKey, value: targetValue })} />
        {targetValue && <MenuItem label={t('Copiar valor')} icon={<Copy />} onClick={() => void api.copyDraft(targetValue).catch(notify)} />}
        {!readOnly && <>
          <hr />
          <MenuItem label={t('Escolher glifo…')} icon={<Shapes />} onClick={() => setPicker(menuKey)} />
          <MenuItem label={t('Editar propriedade…')} icon={<Pencil />} onClick={() => setMode(selected)} />
          <hr />
          {headerOptions}
        </>}
      </div>
    </Popup>}
    {!readOnly && picker && target && 'name' in target && createPortal(
      <GlyphPicker field={target} current={state.glyphs?.[picker]} close={() => setPicker(undefined)}
        save={glyph => update({ type: 'glyph', name: target.name, glyph })} />, document.body)}
    {!readOnly && mode !== undefined && createPortal(<HeaderDialogs mode={mode} state={state} layout={layout} values={values} pageId={pageId}
      editor={editor} api={api} items={items} update={update}
      close={() => { setMode(undefined); if (!editor.isDestroyed) editor.view.focus() }} />, document.body)}
  </>
}
