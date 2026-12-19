import { t } from '../i18n'
import { Fragment } from 'react'
import type { Editor } from '@tiptap/core'
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { appearanceArea, commonCellValue, formatCells } from '../editor/cell-appearance'
import { formatLabels } from '../editor/format-defaults'
import { editorBindings, shortcutHint } from '../editor/shortcut-map'
import { runEditorAction } from '../editor/shortcuts'
import { resetTableAlignment, tableAlignment } from '../editor/table-alignment'
import { MenuItem, Tool } from './Controls'

const alignments = [
  { value: 'left', action: 'alignLeft', Icon: AlignLeft },
  { value: 'center', action: 'alignCenter', Icon: AlignCenter },
  { value: 'right', action: 'alignRight', Icon: AlignRight },
  { value: null, action: null, Icon: RotateCcw },
  { value: 'justify', action: 'alignJustify', Icon: AlignJustify },
] as const

const verticalOptions = [
  { value: 'top', label: t('Alinhar ao topo'), Icon: AlignVerticalJustifyStart },
  { value: 'middle', label: t('Centralizar verticalmente'), Icon: AlignVerticalJustifyCenter },
  { value: 'bottom', label: t('Alinhar à base'), Icon: AlignVerticalJustifyEnd },
] as const

const scopes = {
  cell: { caption: t('Célula'), label: t('Alinhamento da célula') },
  cells: { caption: t('Células'), label: t('Alinhamento das células') },
  list: { caption: t('Lista'), label: t('Alinhamento da lista') },
  text: { caption: t('Texto'), label: t('Alinhamento do texto') },
}

export function alignmentControls(editor: Editor | null) {
  const target = editor && tableAlignment(editor.state)
  const scope = target?.scope
  const value: string | null = target ? target.value :
    editor?.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph').textAlign || 'left'
  const label = scope ? scopes[scope].label : t('Alinhamento')
  const hint = value === 'mixed' ? label + ' (misto)' :
    scope === 'text' ? t('Alinhamento dos parágrafos selecionados') : label
  const Icon = value === 'mixed' ? SlidersHorizontal :
    alignments.find(option => option.value === (value ?? 'left'))?.Icon ?? AlignLeft
  return { scope, label, hint, value, Icon }
}

export function AlignmentMenu({ editor, alignment, close, compact }: {
  editor: Editor
  alignment: ReturnType<typeof alignmentControls>
  close: () => void
  compact?: boolean
}) {
  const { scope, label, hint, value } = alignment
  const { selection } = editor.state
  const bindings = editorBindings(editor.state)
  const buttons = alignments.map(({ value: id, action, Icon }) => {
    if (!action && !scope) return null
    const paragraph = id === 'justify' && scope === 'cell'
    if (id === 'justify' && scope === 'cells') return null
    if (paragraph && (!selection.empty || !['paragraph', 'heading'].includes(selection.$head.parent.type.name))) return null
    const pressed = value !== 'mixed' && (paragraph ? selection.$head.parent.attrs.textAlign === id : value === id)
    const name = !action ? t('Padrão') : id === 'justify' && scope ? t('Justificar parágrafo') : formatLabels[action]
    const key = action && shortcutHint(action, bindings)
    const title = !action ? (scope === 'text' || scope === 'list' ? t('Herdar o alinhamento da célula') : t('Restaurar o alinhamento padrão')) :
      key ? name + ' (' + key + ')' : name
    function apply() {
      close()
      if (action) runEditorAction(editor, action)
      else resetTableAlignment(editor)
      editor.view.focus()
    }
    if (compact) return <Tool key={id ?? 'default'} label={name} hint={title} active={pressed}
      className={paragraph ? 'paragraph-justify' : undefined} onClick={apply}><Icon /></Tool>
    return <Fragment key={id ?? 'default'}>
      {paragraph && <hr />}
      <MenuItem label={name} title={title} icon={<Icon />} pressed={pressed} hint={pressed ? '✓' : undefined} onClick={apply} />
    </Fragment>
  })
  const area = scope && appearanceArea(editor.state)
  const vertical = area && (commonCellValue(area, 'verticalAlign') ?? 'top')
  const position = area && verticalOptions.map(({ value, label, Icon }) => {
    function apply() {
      close()
      if (area) formatCells(editor.view, area, { vertical: value })
      editor.view.focus()
    }
    return compact ? <Tool key={value} label={label} active={vertical === value} onClick={apply}><Icon /></Tool> :
      <MenuItem key={value} label={label} icon={<Icon />} pressed={vertical === value}
        hint={vertical === value ? '✓' : undefined} onClick={apply} />
  })
  if (!compact || !scope) return <>{scope && <h3>{hint}</h3>}{buttons}
    {position && <><hr /><h3>{t('Posição vertical na célula')}</h3>{position}</>}</>
  function navigate(event: React.KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof HTMLButtonElement)) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    const next = event.key === 'ArrowLeft' ? event.target.previousElementSibling : event.target.nextElementSibling
    if (next instanceof HTMLButtonElement) {
      event.preventDefault()
      next.focus()
    }
  }
  return <>
    <div className="table-alignment" role="group" aria-label={label} title={hint} onKeyDown={navigate}>
      <span>{scopes[scope].caption}{value === 'mixed' && ' (misto)'}</span>
      {buttons}
    </div>
    {position && <div className="table-vertical" role="group" aria-label={t('Alinhamento vertical')} onKeyDown={navigate}>
      <span>{t('Vertical')}{vertical === 'mixed' && ' (misto)'}</span>
      {position}
    </div>}
  </>
}
