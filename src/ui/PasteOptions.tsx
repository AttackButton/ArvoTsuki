import { t } from '../i18n'
import { useMemo, useState, type ReactNode } from 'react'
import type { Node as PMNode, ResolvedPos, Slice } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import {
  AlignLeft, BookmarkPlus, ChevronLeft, ClipboardPaste, Highlighter, Images, IndentIncrease,
  Link2, ListFilter, ListMinus, ListX, Paintbrush, Palette, RemoveFormatting,
  RotateCcw, Rows2, Settings2, Square, TextCursorInput, Trash2, Type,
} from 'lucide-react'
import { editorBindings, shortcutLabel } from '../editor/shortcut-map'
import { firstBlankOutlineLine, isMovableHead, lineDepth } from '../editor/list-depth'
import { effectiveMarker } from '../editor/lists'
import { numberMarker } from '../editor/number-marker'
import { transformPaste } from '../editor/paste-options'
import { defaultPasteOptions, type PasteOptions } from '../editor/paste-settings'
import { findInlineLinks } from '../editor/plain-web-links'
import { BULLET_STYLES, decodeListFormat, STANDARD_LIST_FORMAT, type ListFormat } from '../shared/list-format'
import { avKind } from '../shared/av-media'
import { Dialog, MenuItem, Tool } from './Controls'
import './paste-options.css'

// Tables in a mixed selection are a single object. Cell marks and lists
// shouldn't offer commands that won't affect anything outside the table.
function pasteFeatures(slice: Slice) {
  let markers = false, indent = false, checked = false, blanks = false, objects = false
  let highlight = false, color = false, styled = false, text = false
  let links = !!slice.content.firstChild?.isInline && findInlineLinks(slice.content).length > 0
  let lines = 0
  slice.content.descendants((node, _pos, parent, index) => {
    const name = node.type.name
    if (name === 'table') { objects = true; return false }
    if (['image', 'mediaFile', 'documentFile', 'youtubeCard', 'websiteCard'].includes(name)) objects = true
    if (name === 'youtubeCard' || name === 'websiteCard') links = true
    if (name === 'bulletList' || name === 'orderedList') markers = true
    if (name === 'taskList' || node.attrs.indent || node.attrs.itemIndent || node.attrs.lineIndent || node.attrs.markerGutter) indent = true
    if (node.attrs.taskChecked || (name === 'taskItem' && node.attrs.checked)) checked = true
    if (node.isTextblock) {
      lines++
      if (!blanks && !node.type.spec.code && firstBlankOutlineLine(node, parent ?? node, index) >= 0) blanks = true
      if (!links && !node.type.spec.code && findInlineLinks(node.content).length) links = true
    }
    if (node.isText) text = true
    for (const mark of node.marks) {
      if (mark.type.name === 'link') links = true
      else if (node.isText) {
        styled = true
        if (mark.type.name === 'highlight') highlight = true
        if (mark.attrs.color && mark.type.name === 'textStyle') color = true
      }
    }
  })
  return { markers, indent, checked, blanks, objects, highlight, color, styled, links, text, lines }
}

export function PasteOptionsMenu({ view, slice, paste, customize, back, backLabel }: {
  view: EditorView; slice: Slice; paste: (options: PasteOptions) => void
  customize: () => void; back: () => void; backLabel: string
}) {
  const has = useMemo(() => pasteFeatures(slice), [slice])
  const bindings = editorBindings(view.state)
  const { $from, empty } = view.state.selection
  const canNest = empty && ['paragraph', 'heading'].includes($from.parent.type.name)
  const outline = has.indent || has.markers || has.lines > 1
  const apply = (changes: Partial<PasteOptions>) => () => paste({ ...defaultPasteOptions, ...changes })
  return <div data-menu-step="forward" onKeyDown={event => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); back() }
  }}>
    <MenuItem label={t('Colar como copiado')} icon={<ClipboardPaste />} shortcut={shortcutLabel('paste', bindings) || undefined}
      onClick={() => paste(defaultPasteOptions)} />
    {has.text && <>
      <hr />
      {has.highlight && <MenuItem label={t('Sem marca-texto')} icon={<Highlighter />} onClick={apply({ highlight: false })} />}
      {has.color && <MenuItem label={t('Sem cores')} icon={<Palette />} onClick={apply({ colors: false, highlight: false })} />}
      {has.styled && <MenuItem label={t('Sem formatação de texto')} icon={<RemoveFormatting />}
        onClick={apply({ emphasis: false, highlight: false, colors: false, typography: false })} />}
      <MenuItem label={t('Com a formatação do destino')} icon={<Paintbrush />} onClick={apply({ destinationStyle: true })} />
    </>}
    {(outline || has.checked || has.blanks || canNest) && <>
      <hr />
      {has.markers && <MenuItem label={t('Sem marcadores')} icon={<ListX />} onClick={apply({ bullets: false, numbers: false })} />}
      {(has.indent || has.markers) && <MenuItem label={t('Sem recuos')} icon={<AlignLeft />} onClick={apply({ indent: false })} />}
      {has.markers && <MenuItem label={t('Sem marcadores e recuos')} icon={<ListMinus />}
        onClick={apply({ bullets: false, numbers: false, indent: false })} />}
      {outline && <MenuItem label={t('Adaptar ao recuo do cursor')} icon={<TextCursorInput />} onClick={apply({ adapt: true })} />}
      {canNest && <MenuItem label={t('Como subtópico')} icon={<IndentIncrease />} onClick={apply({ subtopic: true })} />}
      {(has.markers || has.indent) && has.lines > 1 &&
        <MenuItem label={t('Somente linhas principais')} icon={<ListFilter />} onClick={apply({ topOnly: true })} />}
      {has.blanks && <MenuItem label={t('Sem linhas em branco')} icon={<Rows2 />} onClick={apply({ blankLines: false })} />}
      {has.checked && <MenuItem label={t('Com tarefas desmarcadas')} icon={<Square />} onClick={apply({ uncheck: true })} />}
    </>}
    {(has.text || has.objects || has.links) && <>
      <hr />
      {has.text && <MenuItem label={t('Somente texto')} icon={<Type />} onClick={apply({ textOnly: true })} />}
      {has.objects && <MenuItem label={t('Somente mídias e objetos')} icon={<Images />}
        title={t('Inclui tabelas inteiras, imagens, vídeos e anexos')} onClick={apply({ mediaOnly: true })} />}
      {has.links && <MenuItem label={t('Somente links')} icon={<Link2 />} onClick={apply({ linksOnly: true })} />}
    </>}
    <hr />
    <MenuItem label={t('Personalizar…')} icon={<Settings2 />} onClick={customize} />
    <MenuItem label={backLabel} icon={<ChevronLeft />} onClick={back} />
  </div>
}

const fields = [
  [t('Estrutura'), [['bullets', t('Marcadores')], ['numbers', t('Numeração')], ['tasks', t('Caixas de tarefas')],
    ['indent', t('Recuos')], ['blankLines', t('Linhas em branco')]]],
  [t('Formatação'), [['emphasis', t('Estilos de texto')], ['highlight', t('Marca-texto')], ['colors', t('Cores do texto')],
    ['typography', t('Fontes e tamanhos')], ['links', t('Hiperlinks')]]],
  [t('Conteúdo'), [['text', t('Texto')], ['images', t('Imagens e GIFs')], ['videos', t('Vídeos e áudios')],
    ['documents', t('Documentos e anexos')]]],
] as const

type Preset = { name: string; options: PasteOptions }
const storageKey = 'notarium.paste.presets'
const optionKeys = fields.flatMap(([, group]) => group.map(([key]) => key))

// Only the named preferences are saved. Do not persist any clipboard data.
function readPresets(): Preset[] {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    if (!Array.isArray(values)) return []
    const result: Preset[] = []
    for (const entry of values) {
      if (typeof entry?.name !== 'string' || !entry.name.trim() || entry.name.length > 60 ||
          result.some(item => item.name === entry.name)) continue
      const options = { ...defaultPasteOptions }
      for (const key of optionKeys) if (typeof entry.options?.[key] === 'boolean') options[key] = entry.options[key]
      result.push({ name: entry.name, options })
    }
    return result
  } catch { return [] }
}

function Presets({ options, change }: { options: PasteOptions; change: (options: PasteOptions) => void }) {
  const [presets, setPresets] = useState(readPresets)
  const [name, setName] = useState('')
  const [action, setAction] = useState<'save' | 'remove'>()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const selected = presets.find(entry => entry.name === name)
  const modified = selected && optionKeys.some(key => selected.options[key] !== options[key])
  const replacing = presets.find(entry => entry.name === draft.trim())
  function finish() { setAction(undefined); setError('') }
  function commit() {
    const updated = action === 'remove' ? presets.filter(item => item !== selected)
      : [...presets.filter(item => item !== replacing), { name: draft.trim(), options }]
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated))
      setPresets(updated)
      setName(action === 'remove' ? '' : draft.trim())
      finish()
    } catch { setError(t('Não foi possível salvar as predefinições neste dispositivo.')) }
  }
  return <>
    <div className="paste-presets" onKeyDown={event => {
      if (action && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish() }
    }}>
      {action ? <>
        {action === 'save' ? <input autoFocus aria-label={t('Nome da predefinição')} value={draft} maxLength={60}
          placeholder={t('Nome da predefinição')} onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (draft.trim() && !replacing) commit()
            }
          }} />
          : <span>{t('Excluir a predefinição “{0}”?', name)}</span>}
        <button type="button" className="cancel" aria-label={t('Cancelar alteração de predefinição')} autoFocus={action === 'remove'} onClick={finish}>{t('Cancelar')}</button>
        <button type="button" onClick={commit} disabled={action === 'save' && !draft.trim()}
          className={action === 'remove' ? 'destructive' : 'primary'}>
          {action === 'remove' ? t('Excluir') : replacing ? t('Substituir') : t('Salvar')}
        </button>
      </> : <>
        <select aria-label={t('Predefinição de colagem')} value={name} onChange={event => {
          setName(event.target.value)
          change(presets.find(entry => entry.name === event.target.value)?.options ?? defaultPasteOptions)
        }}>
          <option value="">{t('Predefinições de colagem')}</option>
          {presets.map(item => <option key={item.name} value={item.name}>
            {item.name}{selected === item && modified ? (' ' + t('(alterada)')) : ''}
          </option>)}
        </select>
        <Tool label={t('Salvar predefinição')} onClick={() => { setDraft(name); setAction('save') }}><BookmarkPlus /></Tool>
        <Tool disabled={!selected} label={t('Excluir predefinição')} onClick={() => setAction('remove')}><Trash2 /></Tool>
        <button type="button" onClick={() => { change(defaultPasteOptions); setName('') }}><RotateCcw /> {t('Restaurar padrão')}</button>
      </>}
    </div>
    {error && <p role="alert">{error}</p>}
  </>
}

function listPrefix($line: ResolvedPos, level: number, format: ListFormat) {
  const item = $line.parent
  if (!$line.depth || ($line.index() && !isMovableHead(item, $line.index()))) return ''
  const list = $line.node(-1)
  const marker = effectiveMarker(list, item, Math.max(0, level - 1), format)
  const label = marker?.kind === 'number' ? numberMarker(marker.style, Number(list.attrs.start) + $line.index(-1))
    : marker?.kind === 'bullet' ? BULLET_STYLES[marker.style] : ''
  const task = item.type.name === 'taskItem' ? item.attrs.checked : item.attrs.taskChecked
  return [label, typeof task === 'boolean' && (task ? '☑' : '☐')].filter(Boolean).join(' ')
}

function objectLabel(node: PMNode) {
  switch (node.type.name) {
    case 'table': return t('Tabela')
    case 'image': return t('Imagem')
    case 'youtubeCard': return 'YouTube'
    case 'websiteCard': return t('Site')
    case 'mediaFile': return avKind(node.attrs.src) === 'audio' ? t('Áudio') : t('Vídeo')
    case 'documentFile': return t('Documento')
    case 'footnoteReference': return t('Nota de rodapé')
    case 'inlineTag': return '#' + node.attrs.path
    case 'rawMarkdown': return 'Markdown'
    default: return t('Objeto')
  }
}

// Never mount links, players or images from a document in a preview.
export function notePreviewSample(slice: Slice, maxChars: number, maxLines: number,
  defaults = STANDARD_LIST_FORMAT, byLevel = true) {
  const sample: ReactNode[] = []
  let remaining = maxChars
  function inline(node: PMNode, key: number) {
    if (node.type.name === 'hardBreak') { remaining--; return <br key={key} /> }
    if (!node.isText) {
      remaining -= 20
      const name = String(node.attrs.name || node.attrs.alt || node.attrs.title || '').slice(0, 60)
      return <span key={key} className="paste-object">{objectLabel(node)}{name && ' · ' + name}</span>
    }
    const text = node.text!.slice(0, remaining)
    remaining -= node.text!.length
    const style = node.marks.find(mark => mark.type.name === 'textStyle')?.attrs
    const highlight = node.marks.find(mark => mark.type.name === 'highlight')
    const size = parseFloat(style?.fontSize)
    return <span key={key} data-marks={node.marks.map(mark => mark.type.name).join(' ')}
      style={{ backgroundColor: highlight?.attrs.color, color: style?.color, fontFamily: style?.fontFamily,
        fontSize: size ? Math.min(28, Math.max(10, size)) : undefined }}>{text}</span>
  }
  const doc = slice.content.firstChild?.type.schema.topNodeType.create(null, slice.content)
  function walk(parent: PMNode, pos: number, inherited: ListFormat) {
    const format = decodeListFormat(parent.attrs.listFormat) ?? inherited
    let index = 0
    for (const node of parent.content.content) {
      if (remaining <= 0 || sample.length >= maxLines) { remaining = -1; return }
      if (node.type.name === 'table' || node.isAtom || node.isTextblock) {
        if (index || !['listItem', 'taskItem', 'unmarkedItem'].includes(parent.type.name) || !isMovableHead(parent, 1)) {
          const $line = doc!.resolve(pos)
          const depth = lineDepth($line, node) + Number(node.attrs.tableIndent ?? 0)
          const prefix = listPrefix($line, byLevel ? depth : 0, format)
          const content: ReactNode[] = []
          if (node.isTextblock) {
            for (const child of node.content.content) {
              if (remaining <= 0) { remaining = -1; break }
              content.push(inline(child, content.length))
            }
          } else content.push(inline(node, 0))
          sample.push(<div key={pos} style={{ paddingInlineStart: Math.max(0, depth - Number(!!prefix)) * 16 }}>
            {prefix && <span className="paste-prefix">{prefix} </span>}{content}
          </div>)
        }
      } else walk(node, pos + 1, format)
      pos += node.nodeSize
      index++
    }
  }
  if (doc) walk(doc, 0, defaults)
  return { sample, truncated: remaining < 0 }
}

export function NotePreview({ slice, label, maxChars = 2400, maxLines = 60 }: {
  slice: Slice; label: string; maxChars?: number; maxLines?: number
}) {
  const { sample, truncated } = notePreviewSample(slice, maxChars, maxLines)
  return <>
    <div className="paste-preview-label">{t('Prévia')}{truncated && (' ' + t('· Somente o início do conteúdo'))}</div>
    <div className="paste-preview" role="region" aria-label={label} tabIndex={0}>
      {sample.length ? sample : t('Não há conteúdo para colar com estas opções.')}
    </div>
  </>
}

export function PasteOptionsDialog({ view, slice, close, paste }: {
  view: EditorView; slice: Slice; close: () => void; paste: (options: PasteOptions) => void
}) {
  const [options, setOptions] = useState(defaultPasteOptions)
  const preview = useMemo(() => {
    try { return transformPaste(slice, options, view.state) }
    catch { return null }
  }, [slice, options, view.state])
  return <Dialog title={t('Personalizar colagem')} close={close} keepMarkerSelection>
    <div className="paste-options">
      <Presets options={options} change={setOptions} />
      <form onSubmit={event => {
        event.preventDefault()
        if (preview?.content.size) paste(options)
      }}>
        <div className="paste-fields">
          {fields.map(([group, entries]) => <fieldset key={group}>
            <legend>{group}</legend>
            {entries.map(([key, label]) => <label className="pref-check" key={key}
              title={key === 'emphasis' ? t('Negrito, itálico, sublinhado, tachado e código') : undefined}>
              <input type="checkbox" checked={options[key]}
                onChange={event => setOptions({ ...options, [key]: event.target.checked })} />
              {label}
            </label>)}
          </fieldset>)}
        </div>
        {preview ? <NotePreview slice={preview} label={t('Prévia da colagem')} /> : <p role="alert">{t('Não foi possível preparar a colagem com estas opções.')}</p>}
        <div className="dialog-actions">
          <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
          <button className="primary" type="submit" disabled={!preview?.content.size}>{t('Colar')}</button>
        </div>
      </form>
    </div>
  </Dialog>
}
