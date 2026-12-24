import { t } from '../i18n'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { CellSelection } from '@tiptap/pm/tables'
import { mathDraft } from '../editor/math-commands'
import {
  ArrowDownAZ,
  Bold,
  CaseSensitive,
  Check,
  ChevronDown,
  CircleMinus,
  Code,
  CodeXml,
  Eraser,
  FoldVertical,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link,
  List,
  ListOrdered,
  Sigma,
  ListChecks,
  ListChevronsUpDown,
  MoveHorizontal,
  Minus,
  PaintBucket,
  PanelTop,
  Pilcrow,
  Quote,
  Redo2,
  Scaling,
  SquareMinus,
  SquarePlay,
  Strikethrough,
  Table2,
  Type,
  Underline,
  Undo2,
  ZoomIn,
} from 'lucide-react'
import { DEFAULT_TEXT_COLOR, FONT_FAMILIES, FONT_SIZES, preferredHighlight } from '../editor/schema'
import { hasLineTask, listKindAtSelection, setLineTask, taskStateAtSelection } from '../editor/lists'
import { hasSelection } from '../editor/line-selection'
import { applyBlockLevel, blockLevels, selectedBlockLevel, type BlockLevel } from '../editor/headings'
import { headingFoldLevels, readHeadingFolds } from '../editor/heading-fold'
import { HeadingFoldMenu } from './HeadingFoldMenu'
import { formatLabels } from '../editor/format-defaults'
import { TEXT_CASE_LABELS, type TextCaseMode } from '../editor/text-case'
import '../editor/headings.css'
import { runEditorAction, type EditorAction } from '../editor/shortcuts'
import { actionLabels, shortcutHint, type ShortcutId } from '../editor/shortcut-map'
import { alignmentControls, AlignmentMenu } from './AlignmentControls'
import { indentControls } from './indent-controls'
import type { Preferences } from '../shared/api'
import { Dialog, Tool, Popup, MenuItem, anchorAt, type Anchor } from './Controls'
import { markdownAddressEvent, type MarkdownAddress, type MarkdownCommands } from '../editor/markdown-commands'
import { markdownAddress } from '../editor/markdown-visual'
import { applyHighlight, selectionColorTarget } from '../editor/text-color'
import { HighlightMenu, TextColorMenu } from './TextColorMenu'
import { ReadingSlider } from './ReadingLayout'
import { PageLayoutPanel, type LayoutControls } from './PageLayoutPanel'
import { MarkerTool } from './ListFormatting'
import { PageMediaSizeMenu } from './PageMediaSizeMenu'
import { taskActionLabels, taskShapes } from './TaskCheckboxAction'
import { allObjectKinds, type MediaKind } from '../editor/page-media-sizes'

const descendantsHint =
  t('Inclui os subitens ao mudar o recuo da linha do cursor ou dos marcadores selecionados. Ao selecionar uma faixa de texto, o recuo se aplica às linhas da faixa.')

const styleAction = (n: BlockLevel) => n ? `heading${n}` as const : 'paragraph' as const
const styleName = (n: BlockLevel) => formatLabels[styleAction(n)]
const styleLabels = [t('Estilo'), t('Misto'), ...blockLevels.map(styleName)].join('\n')

const panelLabels: Record<string, string> = {
  headingFolds: t('Títulos da nota'),
  task: t('Opções da caixa de tarefa'),
  color: t('Cor do texto'),
  highlight: t('Marca-texto'),
  pageWidth: t('Largura do texto'),
  header: t('Cabeçalho'),
  imageSizes: t('Tamanho das imagens'),
  videoSizes: t('Tamanho dos vídeos'),
  objectSizes: t('Tamanho dos objetos'),
}

// The note popup lives in document.body, which is inert while the file editor
// is modal. A native popover stays inside this dialog, above its scrolling bar.
function MarkdownMenu({ at, trigger, label, children, close, focusFirst }: ComponentProps<typeof Popup>) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const menu = ref.current!
    menu.showPopover()
    const box = menu.getBoundingClientRect()
    menu.style.left = Math.max(4, Math.min(at.x, innerWidth - box.width - 6)) + 'px'
    menu.style.top = Math.max(4, Math.min(at.y, innerHeight - box.height - 6)) + 'px'
    if (focusFirst) menu.querySelector<HTMLButtonElement>('button:enabled')?.focus()
  }, [at, focusFirst])
  return <div ref={ref} role="group" aria-label={label} className="popup" popover="auto"
    style={{ margin: 0, inset: 'auto', color: 'inherit' }}
    onToggle={e => { if (e.newState === 'closed') close() }}
    onKeyDown={e => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
        trigger?.focus()
      }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
      e.preventDefault()
      const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
      const i = buttons.findIndex(button => button === document.activeElement)
      buttons[(i + buttons.length + (e.key === 'ArrowUp' ? -1 : 1)) % buttons.length]?.focus()
    }}>{children}</div>
}

function MarkdownAddressDialog({ request, close }: { request: MarkdownAddress; close(): void }) {
  const [value, setValue] = useState(request.href)
  const href = value.trim()
  const valid = !!href && markdownAddress(href, request.image)
  return <Dialog title={request.image ? t('Imagem por endereço') : t('Inserir link')} close={close} keepMarkerSelection>
    <form onSubmit={event => {
      event.preventDefault()
      event.stopPropagation()
      if (!valid) return
      request.insert(href)
      close()
    }}>
      <label>{t('Endereço')}<input value={value} placeholder="https://…" onChange={e => setValue(e.target.value)} /></label>
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button className="primary" disabled={!valid}>{t('Inserir')}</button>
      </div>
    </form>
  </Dialog>
}

export function Toolbar({ markdown, ...props }: ComponentProps<typeof NoteToolbar> & { markdown?: MarkdownCommands }) {
  return markdown ? <MarkdownToolbar commands={markdown} prefs={props.prefs} /> : <NoteToolbar {...props} />
}

// The card and the file dialog share these controls. Only the Markdown target
// receives actions, even if a note editor remains mounted behind the file.
function MarkdownToolbar({ commands, prefs }: { commands: MarkdownCommands; prefs: Preferences }) {
  const { element } = commands
  const [menu, setMenu] = useState<{ at: Anchor; trigger: HTMLButtonElement; keyboard: boolean } | null>(null)
  const [address, setAddress] = useState<MarkdownAddress | null>(null)
  const [chosen, setChosen] = useState<BlockLevel | null>(null)
  useEffect(() => {
    setMenu(null)
    setAddress(null)
    const show = (event: Event) => setAddress((event as CustomEvent<MarkdownAddress>).detail)
    element.addEventListener(markdownAddressEvent, show)
    return () => element.removeEventListener(markdownAddressEvent, show)
  }, [element])

  const level = commands.level()
  const repeat = chosen ?? (typeof level === 'number' && level > 0 ? level : 1)
  const style = level === 'mixed' ? t('Misto') : typeof level === 'number' ? styleName(level) : t('Estilo')
  function apply(n: BlockLevel) {
    setMenu(null)
    setChosen(n)
    commands.run(styleAction(n))
  }
  function hint(action: ShortcutId, label: string) {
    const shortcut = shortcutHint(action, prefs.shortcuts)
    return shortcut ? label + ' (' + shortcut + ')' : label
  }
  function button(action: ShortcutId, icon: ReactNode, label: string = actionLabels[action]) {
    const toggle = action !== 'undo' && action !== 'redo' && action !== 'horizontalRule'
    return <Tool label={label} hint={hint(action, label)} disabled={!commands.can(action)}
      active={toggle ? commands.active(action) : undefined} onClick={() => commands.run(action)}>{icon}</Tool>
  }
  return <div className="toolbar markdown-toolbar" role="toolbar" aria-label={t('Formatação')}>
    <div className="tool-group" role="group" aria-label={t('Histórico')}>
      {button('undo', <Undo2 />)}
      {button('redo', <Redo2 />)}
    </div>
    <div className="tool-group heading-controls" role="group" aria-label={t('Estilo do parágrafo')}>
      <Tool label={t('Aplicar {0}', styleName(repeat))} className="apply-heading"
        hint={hint(styleAction(repeat), t('Aplicar {0}', styleName(repeat)))} disabled={level === null}
        onClick={() => apply(repeat)}>{repeat ? 'H' + repeat : <Pilcrow />}</Tool>
      <Tool label={t('Estilo do parágrafo')} hint={style} className="choose-heading"
        disabled={level === null} expanded={!!menu} onClick={event => {
          const trigger = event.currentTarget
          setMenu(menu ? null : { at: anchorAt(trigger), trigger, keyboard: event.detail === 0 })
        }}>
        <span className="stable-tool-label" data-labels={styleLabels}>{style}</span><ChevronDown />
      </Tool>
    </div>
    <div className="tool-group" role="group" aria-label={t('Formatação')}>
      {button('bold', <Bold />)}
      {button('italic', <Italic />)}
      {button('strike', <Strikethrough />)}
      {button('highlight', <Highlighter />)}
    </div>
    <div className="tool-group" role="group" aria-label={t('Listas e recuos')}>
      {button('bulletList', <List />)}
      {button('orderedList', <ListOrdered />)}
      {button('cycleTaskState', <ListChecks />, t('Lista de tarefas'))}
      {button('outdent', <IndentDecrease />)}
      {button('indent', <IndentIncrease />)}
    </div>
    <div className="tool-group" role="group" aria-label={t('Parágrafo')}>
      {button('blockquote', <Quote />)}
      {button('inlineCode', <Code />)}
      {button('codeBlock', <CodeXml />)}
      {button('horizontalRule', <Minus />)}
    </div>
    <div className="tool-group" role="group" aria-label={t('Inserção e formatação adicional')}>
      {button('link', <Link />)}
      <Tool label={t('Inserir imagem')} hint={t('Imagem por endereço')} disabled={!commands.can('image')}
        onClick={() => commands.run('image')}><ImagePlus /></Tool>
      <Tool label={t('Inserir tabela')} disabled={!commands.can('table')}
        onClick={() => commands.run('table')}><Table2 /></Tool>
    </div>
    {menu && <MarkdownMenu at={menu.at} trigger={menu.trigger} focusFirst={menu.keyboard}
      label={t('Estilo do parágrafo')} close={() => setMenu(null)}>
      {blockLevels.map(n => <button type="button" className="menu-item" key={n}
        title={hint(styleAction(n), styleName(n))} aria-pressed={level === n}
        onMouseDown={event => event.preventDefault()} onClick={() => apply(n)}>
        {styleName(n)}
        <kbd aria-hidden="true">{n ? '#'.repeat(n) : '¶'}</kbd>
        {level === n && <Check aria-hidden="true" />}
      </button>)}
    </MarkdownMenu>}
    {address && <MarkdownAddressDialog request={address} close={() => {
      setAddress(null)
      requestAnimationFrame(() => element.focus({ preventScroll: true }))
    }} />}
  </div>
}

function NoteToolbar({
  editor,
  switchingPage,
  reading,
  properties,
  prefs,
  prefer,
  zoom,
  ownZoom,
  layout,
  changeZoom,
  setOwnZoom,
  includeListDescendants,
  onIndentLimit,
  onTextCase,
  onTextColor,
  onOrganizeLines,
  link,
  math,
  openTableDialog,
  tableColors,
  tableMenuOpen,
  toggleTableMenu,
  image,
  mediaFile,
  webImage,
  otherMediaPages,
  video,
}: {
  editor: Editor | null
  switchingPage: boolean
  reading?: ReactNode
  properties?: { visible: boolean; selectors: boolean; toggle(key: 'visible' | 'selectors'): void; open(mode: 'edit' | 'models' | 'add'): void }
  prefs: Preferences
  prefer: (patch: Partial<Preferences>) => void
  zoom: number
  ownZoom: boolean
  layout: LayoutControls
  changeZoom: (value: number) => void
  setOwnZoom: (enabled: boolean) => void
  includeListDescendants: () => boolean
  onIndentLimit: () => void
  onTextCase: (mode: TextCaseMode) => void
  onTextColor: (color: string | null) => void
  onOrganizeLines: () => void
  link: () => void
  math: () => void
  openTableDialog: () => void
  tableColors: () => void
  tableMenuOpen: boolean
  toggleTableMenu: (trigger: HTMLButtonElement) => void
  image: () => void
  mediaFile: () => void
  webImage: () => void
  otherMediaPages: (kind: MediaKind) => void
  video: () => void
}) {
  const headerOptionsId = useId()
  const headingFoldsId = useId()
  const [menu, setMenu] = useState<{ kind: string; at: Anchor; trigger: HTMLElement; keyboard: boolean } | null>(null)
  const [chosenLevel, setChosenLevel] = useState<BlockLevel | null>(null)
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!editor) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => redraw((n) => n + 1))
    }
    editor.on('transaction', update)
    return () => {
      cancelAnimationFrame(frame)
      editor.off('transaction', update)
    }
  }, [editor])
  const open = (kind: string, e: React.MouseEvent<HTMLButtonElement>) => {
    const trigger = e.currentTarget
    const keyboard = e.detail === 0
    setMenu((current) => current?.kind === kind ? null : { kind, at: anchorAt(trigger), trigger, keyboard })
  }
  const close = () => setMenu(null)
  const levels = useMemo(() => editor && prefs.showHeadingFoldControls ? headingFoldLevels(editor.state) : [],
    [editor, editor?.state.doc, editor && readHeadingFolds(editor.state), prefs.showHeadingFoldControls])
  useEffect(() => {
    setMenu(current => current?.kind === 'headingFolds' ? null : current)
  }, [editor, !levels.length])
  const foldTool = prefs.showHeadingFoldControls && (
    <Tool label={t('Recolher ou expandir títulos')} disabled={!levels.length}
      expanded={menu?.kind === 'headingFolds'} controls={menu?.kind === 'headingFolds' ? headingFoldsId : undefined}
      onClick={e => open('headingFolds', e)}>
      <FoldVertical />
    </Tool>
  )
  const slider = menu?.kind === 'lineHeight' || menu?.kind === 'pageWidth' || menu?.kind === 'pageZoom' ? menu.kind : null
  const run = (action: EditorAction) => {
    if (editor) {
      runEditorAction(editor, action, { onLink: link, includeListDescendants, onIndentLimit, onOrganizeLines })
      editor.view.focus()
    }
  }
  const withKey = (label: string, action: ShortcutId) => {
    const key = shortcutHint(action, prefs.shortcuts)
    if (action === 'italic' && editor?.state.selection instanceof CellSelection &&
        key === shortcutHint('tableInvertSelection', prefs.shortcuts)) return label
    return key ? label + ' (' + key + ')' : label
  }
  const group = (label: string, ...items: ReactNode[]) => (
    <div className="tool-group" role="group" aria-label={label}>
      {items.map((node, i) => (
        <div className="control-slot" key={i}>
          {node}
        </div>
      ))}
    </div>
  )
  const tool = (label: string, icon: ReactNode, cmd: () => void, active?: boolean, blocked = false) => (
    <Tool label={label} active={active} disabled={!editor || blocked} onClick={cmd}>
      {icon}
    </Tool>
  )
  const selection = editor ? listKindAtSelection(editor.state, prefs.taskMarkerReplacement !== 'none') : null
  const inTable = editor?.isActive('table')
  const tableLabel = inTable ? t('Opções da tabela') : editor && hasSelection(editor.state) ? t('Converter em tabela') : t('Inserir tabela')
  const { indent, outdent, disabled: indentDisabled } = indentControls(editor?.state, prefs.shortcuts)
  const taskState = editor ? taskStateAtSelection(editor.state) : 'missing'
  const style = editor?.getAttributes('textStyle') || {}
  const currentLevel = editor ? selectedBlockLevel(editor.state) : null
  const repeatLevel = chosenLevel ?? (typeof currentLevel === 'number' && currentLevel > 0 ? currentLevel : 1)
  const currentStyle = currentLevel === 'mixed' ? t('Misto') : typeof currentLevel === 'number' ? styleName(currentLevel) : t('Estilo')
  const applyStyle = (n: BlockLevel) => {
    close()
    if (editor) {
      setChosenLevel(n)
      applyBlockLevel(editor, n)
      editor.view.focus()
    }
  }
  const last = preferredHighlight(prefs.lastHighlight)
  const lastColor = prefs.recentTextColors[0] ?? DEFAULT_TEXT_COLOR
  const canFormat = editor && !editor.isDestroyed && (editor.isEditable || (switchingPage && !reading))
  const colorTarget = canFormat ? selectionColorTarget(editor.state) : null
  const highlightTarget = canFormat ? selectionColorTarget(editor.state, false, 'highlight') : null
  const unavailablePalette = (menu?.kind === 'color' && !colorTarget) || (menu?.kind === 'highlight' && !highlightTarget)
  useLayoutEffect(() => {
    if (unavailablePalette) setMenu(null)
  }, [unavailablePalette])
  const alignment = alignmentControls(editor)
  function select(
    label: string,
    value: string | number,
    opts: { value: string | number; label: string }[],
    change: (v: string) => void,
    cls: string,
  ) {
    return (
      <label className={'compact-select ' + cls}>
        <select
          aria-label={label}
          title={label}
          value={value}
          disabled={!editor}
          onChange={(e) => change(e.target.value)}
        >
          {opts.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown />
      </label>
    )
  }
  const hl = (color: string | null) => {
    close()
    if (!editor || !applyHighlight(editor, color)) return
    if (color && prefs.lastHighlight !== color) prefer({ lastHighlight: color })
    editor.view.focus()
  }
  const item = (label: string, icon: ReactNode, cmd: () => void) => (
    <MenuItem
      label={label}
      icon={icon}
      onClick={() => {
        close()
        cmd()
      }}
    />
  )
  const formatItem = (action: keyof typeof formatLabels, icon: ReactNode, active = false) => (
    <MenuItem label={formatLabels[action]} title={withKey(formatLabels[action], action)}
      icon={icon} hint={active ? '✓' : undefined} onClick={() => { close(); run(action) }} />
  )
  function checkbox(
    key: 'includeListDescendants' | 'listMarkersByLevel' | 'hidePageHeader' | 'showPageName' | 'showPageDate' | 'showPagePath' | 'showPageTags',
    label: string, hint: string, name = label,
  ) {
    const shortLabel = key === 'listMarkersByLevel' ? t('Por nível') : key === 'includeListDescendants' ? t('Subitens') : null
    return (
      <label className="toolbar-checkbox" title={hint}
        onMouseDown={(event) => { if (editor?.isFocused) event.preventDefault() }}
        onClick={(event) => {
          // Preserve the editor selection when the label activates its input.
          if (event.target === event.currentTarget && editor?.isFocused) {
            event.preventDefault()
            event.currentTarget.control?.click()
          }
        }}>
        <input type="checkbox" aria-label={name} aria-description={hint} checked={prefs[key]}
          onChange={(event) => prefer({ [key]: event.target.checked })} />
        {shortLabel ? <><span className="full-label">{label}</span><span className="short-label">{shortLabel}</span></> : label}
      </label>
    )
  }
  return (
    <div className="toolbar" role="toolbar" aria-label={reading ? t('Leitura') : t('Formatação')}
      onClickCapture={event => {
        if (switchingPage && !editor?.isEditable) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}>
      {reading ?? <>
      {group(t('Histórico'),
        tool(withKey(t('Desfazer'), 'undo'), <Undo2 />, () => run('undo'), undefined, !editor?.can().undo()),
        tool(withKey(t('Refazer'), 'redo'), <Redo2 />, () => run('redo'), undefined, !editor?.can().redo()),
      )}
      {group(t('Estilo do parágrafo'),
        <div className="split-control heading-controls">
          <Tool
            label={t('Aplicar {0}', styleName(repeatLevel))}
            hint={withKey(t('Aplicar {0}', styleName(repeatLevel)), styleAction(repeatLevel))}
            className="apply-heading"
            disabled={!editor || currentLevel === null}
            onClick={() => applyStyle(repeatLevel)}
          >
            {repeatLevel ? 'H' + repeatLevel : <Pilcrow />}
          </Tool>
          <button
            type="button"
            className="tool choose-heading"
            title={currentStyle + ' · ' + t('Estilo do parágrafo. Use Ctrl+clique no texto para escolher linhas separadas.')}
            aria-label={t('Estilo do parágrafo')}
            aria-description={currentStyle}
            aria-expanded={menu?.kind === 'heading'}
            disabled={!editor || currentLevel === null}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => open('heading', e)}
          >
            <span className="stable-tool-label" data-labels={styleLabels}>{currentStyle}</span>
            <ChevronDown />
          </button>
        </div>,
        foldTool,
      )}
      {group(t('Fonte e cor'),
        select(
          t('Família tipográfica'),
          style.fontFamily || prefs.fontFamily,
          FONT_FAMILIES.map((v) => ({ value: v, label: v })),
          (v) => {
            editor?.chain().focus().setFontFamily(v).run()
          },
          'font-select',
        ),
        select(
          t('Tamanho da fonte'),
          style.fontSize || prefs.fontSize + 'pt',
          FONT_SIZES.map((n) => ({ value: n + 'pt', label: n + ' pt' })),
          (v) => {
            editor?.chain().focus().setFontSize(v).run()
          },
          'size-select',
        ),
        <div className="split-control">
          <Tool label={t('Aplicar cor do texto')} hint={t('Aplicar cor do texto · {0}', lastColor.toUpperCase())}
            disabled={!colorTarget} active={colorTarget?.color === lastColor} onClick={() => onTextColor(lastColor)}>
            <Type />
            <i style={{ background: colorTarget ? lastColor : 'currentColor' }} />
          </Tool>
          <Tool label={t('Cor do texto')} className="chevron-tool" disabled={!colorTarget}
            expanded={menu?.kind === 'color'} onClick={event => open('color', event)}>
            <ChevronDown />
          </Tool>
        </div>,
        <div className="split-control">
          <Tool
            label={t('Aplicar marca-texto')}
            hint={withKey(formatLabels.highlight, 'highlight')}
            active={highlightTarget?.color === last}
            disabled={!highlightTarget}
            onClick={() => hl(last)}
          >
            <Highlighter />
            <i style={{ background: highlightTarget ? last : 'currentColor' }} />
          </Tool>
          <Tool
            label={t('Cores do marca-texto')}
            expanded={menu?.kind === 'highlight'}
            className="chevron-tool"
            disabled={!highlightTarget}
            onClick={(e) => open('highlight', e)}
          >
            <ChevronDown />
          </Tool>
        </div>,
        tool(withKey(t('Negrito'), 'bold'), <Bold />, () => run('bold'), editor?.isActive('bold')),
        tool(withKey(t('Itálico'), 'italic'), <Italic />, () => run('italic'), editor?.isActive('italic')),
        tool(
          withKey(t('Sublinhado'), 'underline'),
          <Underline />,
          () => run('underline'),
          editor?.isActive('underline'),
        ),
        tool(
          withKey(t('Tachado'), 'strike'),
          <Strikethrough />,
          () => run('strike'),
          editor?.isActive('strike'),
        ),
        <Tool label={t('Maiúsculas e minúsculas')} disabled={!editor} expanded={menu?.kind === 'textCase'}
          onClick={(e) => open('textCase', e)}><CaseSensitive /></Tool>,
      )}
      {group(t('Parágrafo'),
        <Tool label={alignment.label} hint={alignment.hint} disabled={!canFormat} expanded={menu?.kind === 'align'}
          onClick={(e) => open('align', e)}>
          <alignment.Icon />
        </Tool>,
        <Tool label={t('Espaçamento entre linhas')} disabled={!editor} expanded={menu?.kind === 'lineHeight'}
          onClick={(e) => open('lineHeight', e)}>
          <ListChevronsUpDown aria-hidden="true"><path d="M18 5v14" /></ListChevronsUpDown>
        </Tool>,
      )}
      {group(t('Listas e recuos'),
        <MarkerTool kind="bulletList" label={withKey(t('Lista com bullets'), 'bulletList')}
          editor={editor} active={selection === 'bulletList'} apply={() => run('bulletList')} />,
        <MarkerTool kind="orderedList" label={withKey(t('Lista numerada'), 'orderedList')}
          editor={editor} active={selection === 'orderedList'} apply={() => run('orderedList')}
          ordinalPreference={{ applyToFollowing: prefs.applyNumericMarkerFormatToFollowing,
            remember: applyNumericMarkerFormatToFollowing => prefer({ applyNumericMarkerFormatToFollowing }) }} />,
        <div className="split-control">
          <Tool label={t('Lista de tarefas')} hint={withKey(taskActionLabels[taskState], 'cycleTaskState')} active={taskState !== 'missing'}
            disabled={!editor} onClick={() => run('cycleTaskState')}><ListChecks /></Tool>
          <Tool label={t('Opções da caixa de tarefa')} className="chevron-tool" expanded={menu?.kind === 'task'}
            disabled={!editor} onClick={e => open('task', e)}><ChevronDown /></Tool>
        </div>,
        checkbox('listMarkersByLevel', t('Marcadores por nível'), t('Usar o formato de número e de bullet de cada nível de recuo. Desmarque para repetir o formato do primeiro nível.')),
        tool(outdent.hint, <IndentDecrease />, () => run('outdent'), undefined, indentDisabled),
        tool(indent.hint, <IndentIncrease />, () => run('indent'), undefined, indentDisabled),
        checkbox('includeListDescendants', t('Incluir subitens'), descendantsHint),
        <Tool label={t('Organizar linhas…')} hint={withKey(t('Organizar linhas'), 'organizeLines')}
          disabled={!canFormat} onClick={() => run('organizeLines')}><ArrowDownAZ /></Tool>,
      )}
      {group(t('Inserção e formatação adicional'),
        tool(withKey(t('Inserir link'), 'link'), <Link />, () => run('link'), editor?.isActive('link')),
        prefs.enableMath && <Tool label={t('Inserir fórmula')} hint={withKey(t('Inserir fórmula'), 'insertMath')}
          disabled={!editor || !mathDraft(editor.state)} onClick={() => { close(); math() }}><Sigma /></Tool>,
        tool(t('Inserir imagem'), <ImagePlus />, image),
        <Tool label={tableLabel} disabled={!editor}
          expanded={inTable ? tableMenuOpen : undefined}
          onClick={event => {
            close()
            if (editor?.isActive('table')) toggleTableMenu(event.currentTarget)
            else openTableDialog()
          }}><Table2 /></Tool>,
        tool(t('Fundo da tabela'), <PaintBucket />, () => { close(); tableColors() }, undefined, !inTable),
        <Tool label={t('Mais formatação')} disabled={!editor} onClick={(e) => open('more', e)}>
          <Pilcrow />
          <ChevronDown size={10} />
        </Tool>,
      )}
      </>}
      {group(t('Exibição da nota'),
        reading && foldTool,
        <Tool label={t('Zoom da nota ({0}%)', zoom)} className="page-zoom" disabled={!editor}
          expanded={menu?.kind === 'pageZoom'} onClick={(e) => open('pageZoom', e)}>
          <ZoomIn aria-hidden="true" /><span className="stable-tool-label" data-labels="100%">{zoom}%</span>
        </Tool>,
        <Tool label={t('Largura do texto')} disabled={!editor} expanded={menu?.kind === 'pageWidth'}
          onClick={(e) => open('pageWidth', e)}><MoveHorizontal /></Tool>,
        <Tool label={t('Cabeçalho')} className="header-options-trigger" expanded={menu?.kind === 'header'}
          controls={menu?.kind === 'header' ? headerOptionsId : undefined} onClick={(e) => open('header', e)}>
          <span>{t('Cabeçalho')}</span><PanelTop className="header-options-icon" aria-hidden="true" />
          <ChevronDown aria-hidden="true" />
        </Tool>,
      )}
      {menu && !unavailablePalette && (
        <Popup label={menu.kind === 'align' ? alignment.label : panelLabels[menu.kind] ?? t('Opções de formatação')}
          id={menu.kind === 'header' ? headerOptionsId : menu.kind === 'headingFolds' ? headingFoldsId : undefined}
          at={menu.at} close={close} trigger={menu.trigger}
          focusFirst={['heading', 'headingFolds', 'align', 'textCase', 'color', 'highlight', 'imageSizes', 'videoSizes', 'objectSizes'].includes(menu.kind)
            || (['header', 'task'].includes(menu.kind) && menu.keyboard)}
          focusSlider={!!slider}>
          {menu.kind === 'headingFolds' && editor && <HeadingFoldMenu editor={editor} levels={levels} />}
          {menu.kind === 'task' && editor && <>
            <MenuItem label={t('Remover caixa de tarefa')} icon={prefs.taskCheckboxShape === 'circle' ? <CircleMinus /> : <SquareMinus />}
              disabled={!hasLineTask(editor)}
              onClick={() => { close(); setLineTask(editor, false); editor.view.focus() }} />
            <hr />
            <h3>{t('Formato em todas as notas')}</h3>
            {taskShapes.map(({ value, label, Icon }) => {
              const selected = prefs.taskCheckboxShape === value
              return <button type="button" key={value} className="menu-item task-shape-choice"
                aria-pressed={selected} onMouseDown={event => event.preventDefault()} onClick={() => {
                  close()
                  if (!selected) prefer({ taskCheckboxShape: value })
                }}>
                <Icon aria-hidden="true" />{label}{selected && <Check aria-hidden="true" />}
              </button>
            })}
          </>}
          {menu.kind === 'textCase' && (Object.keys(TEXT_CASE_LABELS) as TextCaseMode[]).map(mode => (
            <MenuItem key={mode} label={TEXT_CASE_LABELS[mode]} onClick={() => { close(); onTextCase(mode) }} />
          ))}
          {menu.kind === 'header' && (
            <div className="header-options">
              <fieldset className="header-options" disabled={prefs.hidePageHeader}>
                <div className="header-options" role="group" aria-label={t('Campos da nota')} onKeyDown={e => {
                  // Preserve the four-field arrow loop. Tab reaches the plugin commands below.
                  if (!properties || e.ctrlKey || e.altKey || e.metaKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
                  const fields = [...e.currentTarget.querySelectorAll('input')]
                  const index = fields.indexOf(e.target as HTMLInputElement)
                  if (index < 0) return
                  e.preventDefault()
                  fields[(index + (e.key === 'ArrowDown' ? 1 : -1) + fields.length) % fields.length].focus()
                }}>
                  {checkbox('showPageName', t('Nome da nota'),
                    t('Exibir o nome no topo da nota. Dê dois cliques no nome para renomear a nota.'),
                    t('Mostrar nome da nota'))}
                  {checkbox('showPageDate', t('Data de criação'),
                    t('Exibir a data de criação acima do texto. O formato e a gravação em Markdown ficam nas preferências.'),
                    t('Mostrar data de criação'))}
                  {checkbox('showPagePath', t('Caminho da nota'),
                    t('Exibir no cabeçalho os cadernos e o nome da nota, desde a raiz da biblioteca.'),
                    t('Mostrar caminho da nota'))}
                  {checkbox('showPageTags', t('Tags da nota'),
                    t('Exibir as tags acima do texto nas notas que tiverem tags. O botão ao lado das abas continua disponível.'),
                    t('Mostrar tags da nota'))}
                </div>
                {properties && <>
                  <label className="toolbar-checkbox"><input type="checkbox" checked={properties.visible}
                    onChange={() => properties.toggle('visible')} />{t('Mostrar propriedades')}</label>
                  {!reading && (
                    <label className="toolbar-checkbox" title={t('O botão direito na propriedade sempre permite escolher Miniatura ou Link.')}>
                      <input type="checkbox" checked={properties.selectors}
                        onChange={() => properties.toggle('selectors')} />{t('Mostrar seletores de miniatura ou link')}</label>
                  )}
                </>}
              </fieldset>
              <hr />
              {checkbox('hidePageHeader', t('Ocultar cabeçalho em todas as notas'),
                t('Esconde os campos e os botões acima do texto. Desmarque para voltar à exibição anterior.'))}
              {properties && !reading && <>
                <hr />
                <MenuItem label={t('Adicionar propriedade…')} onClick={() => { close(); properties.open('add') }} />
                <MenuItem label={t('Editar cabeçalho…')} onClick={() => { close(); properties.open('edit') }} />
                <MenuItem label={t('Modelos de cabeçalho…')} onClick={() => { close(); properties.open('models') }} />
              </>}
            </div>
          )}
          {slider === 'pageZoom' && (
            <>
              <ReadingSlider setting="pageZoom" value={zoom} change={changeZoom} />
              <label className="toolbar-checkbox zoom-scope">
                <input type="checkbox" checked={ownZoom} onChange={e => setOwnZoom(e.target.checked)} />
                {t('Zoom só nesta nota')}</label>
            </>
          )}
          {slider === 'pageWidth' && editor &&
            <PageLayoutPanel controls={layout} editor={editor} fontSize={prefs.fontSize} />}
          {slider === 'lineHeight' && (
            <ReadingSlider setting={slider} value={prefs.lineHeight} change={lineHeight => prefer({ lineHeight })} />
          )}
          {menu.kind === 'heading' && blockLevels.map(n => (
            <button
              type="button"
              className="menu-item"
              key={n}
              title={withKey(styleName(n), styleAction(n))}
              aria-pressed={currentLevel === n}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyStyle(n)}
            >
              {styleName(n)}
              <kbd aria-hidden="true">{n ? '#'.repeat(n) : '¶'}</kbd>
              {currentLevel === n && <Check aria-hidden="true" />}
            </button>
          ))}
          {menu.kind === 'highlight' && <HighlightMenu color={last} onChoose={hl} />}
          {menu.kind === 'color' && colorTarget &&
            <TextColorMenu recent={prefs.recentTextColors} target={colorTarget} close={close}
              onChoose={color => { close(); onTextColor(color) }} />}
          {menu.kind === 'align' && editor &&
            <AlignmentMenu editor={editor} alignment={alignment} close={close} />}
          {['imageSizes', 'videoSizes', 'objectSizes'].includes(menu.kind) && editor &&
            <PageMediaSizeMenu editor={editor} kind={menu.kind === 'imageSizes' ? 'image' : menu.kind === 'videoSizes' ? 'videos' : allObjectKinds}
              close={close} otherPages={otherMediaPages}
              back={() => setMenu({ ...menu, kind: 'more' })} />}
          {menu.kind === 'more' && (
            <>
              {formatItem('blockquote', <Quote />, editor?.isActive('blockquote'))}
              {formatItem('inlineCode', <Code />, editor?.isActive('code'))}
              {formatItem('codeBlock', <CodeXml />, editor?.isActive('codeBlock'))}
              {formatItem('horizontalRule', <Minus />)}
              <hr />
              {item(t('Imagem por endereço…'), <ImagePlus />, webImage)}
              {item(t('Inserir áudio ou vídeo…'), <SquarePlay />, mediaFile)}
              {item(t('Cartão do YouTube'), <SquarePlay />, video)}
              <hr />
              <MenuItem label={t('Tamanho dos objetos')} icon={<Scaling />} disabled={!editor}
                onClick={() => setMenu({ ...menu, kind: 'objectSizes' })} />
              <MenuItem label={t('Tamanho das imagens')} icon={<Scaling />}
                disabled={!editor}
                onClick={() => setMenu({ ...menu, kind: 'imageSizes' })} />
              <MenuItem label={t('Tamanho dos vídeos')} icon={<Scaling />} disabled={!editor}
                onClick={() => setMenu({ ...menu, kind: 'videoSizes' })} />
              <hr />
              {formatItem('clearFormatting', <Eraser />)}
            </>
          )}
        </Popup>
      )}
    </div>
  )
}
