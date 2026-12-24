import { t } from '../i18n'
import { editorBindings, shortcutLabel } from '../editor/shortcut-map'
import { useEffect, useMemo, useState, type RefObject } from 'react'
import { ChevronRight, ClipboardPaste, ClipboardPenLine, Copy, IndentDecrease, IndentIncrease, Scissors, SquareDashed, Table2, TextAlignStart } from 'lucide-react'
import { AllSelection, NodeSelection, type SelectionBookmark } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import type { DesktopAPI } from '../shared/api'
import { cellCopyTarget, emptyCellArea } from '../editor/copy-cell'
import { copySelectedImage } from '../editor/copy-image'
import { alternateLineIndent } from '../editor/clipboard-indent'
import { canCutNoteSelection, cutNoteSelection } from '../editor/cut-note-selection'
import { contextClipboardContent } from '../editor/outline-clipboard'
import { tableArea, tablePick } from '../editor/table-ranges'
import { tableReference } from '../editor/table-structure'
import { copyTableRange } from '../editor/table-batch'
import { tableContentClipboard } from '../editor/table-content-clipboard'
import { pending } from '../editor/pending-list'
import { runClipboardCopy, writeEditorClipboard } from '../editor/write-editor-clipboard'
import { capturePaste, requestPaste } from '../editor/paste-request'
import { pastePreview, type PastePreview } from '../editor/paste-preview'
import { MenuItem, type Anchor } from './Controls'
import { focusSelection } from '../editor/selection-focus'

type ClipboardProps = {
  api: DesktopAPI; view?: EditorView; at: Anchor
  close: () => void; notify: (error: unknown) => void
}

function NotePasteActions({ api, view, at, close, notify, options }: ClipboardProps & {
  options?: (preview: PastePreview) => void
}) {
  const [canPaste, setCanPaste] = useState(false)
  // The popup takes keyboard focus. Its blur dismisses the provisional list
  // marker before the user can choose Paste at that visible column.
  const pasteTarget = useMemo(() => {
    if (!view) return
    const { doc, selection } = view.state
    const suggestion = pending.getState(view.state)
    return suggestion && { doc, selection, suggestion }
  }, [view, at])
  useEffect(() => {
    let active = true
    const refresh = () => {
      void api.canPasteInNote().then(value => { if (active) setCanPaste(value) })
        .catch(() => { if (active) setCanPaste(false) })
    }
    setCanPaste(false)
    refresh()
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh) }
  }, [api, at])

  function paste(inspect = false) {
    if (!view?.editable || view.isDestroyed) return
    if (!inspect) close()
    view.focus()
    if (pasteTarget && pasteTarget.doc === view.state.doc && pasteTarget.selection.eq(view.state.selection) &&
        !pending.getState(view.state))
      view.dispatch(view.state.tr.setMeta(pending, pasteTarget.suggestion))
    if (inspect && options) {
      capturePaste(view, () => api.pasteInNote(), notify, data => options(pastePreview(view, data)))
    } else requestPaste(view, undefined, () => api.pasteInNote(), notify)
  }
  const disabled = !canPaste || !view?.editable
  return <>
    <MenuItem label={t('Colar')} shortcut={shortcutLabel('paste', view && editorBindings(view.state)) || undefined}
      icon={<ClipboardPaste />} disabled={disabled} onClick={() => paste()} />
    {options && <button type="button" className="menu-item" aria-haspopup="true"
      disabled={disabled || !!view?.state.selection.$from.parent.type.spec.code || view?.state.selection instanceof CellSelection}
      onKeyDown={event => { if (event.key === 'ArrowRight') { event.preventDefault(); paste(true) } }}
      onClick={() => paste(true)}>
      <ClipboardPenLine aria-hidden="true" />{t('Opções de colagem')}<ChevronRight aria-hidden="true" className="favorite-menu-arrow" />
    </button>}
  </>
}

export function NoteClipboardActions({ api, view, at, copyTarget, copyTable, editMenu, pasteOptions, close, notify }: ClipboardProps & {
  copyTarget?: RefObject<SelectionBookmark | null>; copyTable?: () => void; editMenu?: boolean
  pasteOptions?: (preview: PastePreview) => void
}) {
  function copySelection() {
    return view && (copyTarget?.current?.resolve(view.state.doc) ?? view.state.selection)
  }
  const selection = copySelection()
  const cell = selection && cellCopyTarget(selection)
  const cells = selection instanceof CellSelection
  const object = cells && view && tablePick.getState(view.state)?.axis === 'table'
  const ref = selection && (cells || cell) && tableReference({ selection })
  const area = view && ref ? tableArea(view.state, ref) : undefined
  const empty = area && emptyCellArea(area)
  const copyLabel = !copyTable ? t('Copiar') : cell ? t('Copiar conteúdo da célula') :
    cells ? t('Copiar conteúdo das células') : t('Copiar seleção')
  const shortcut = shortcutLabel('copy', view && editorBindings(view.state)) || undefined
  const alternative = selection && !cell && alternateLineIndent(selection)
  function copy(mode: 'default' | 'grid' | 'unmarked' | 'indent' | 'content' = 'default') {
    if (!view) return
    try {
      const target = copySelection()!
      const alt = mode === 'indent' ? alternateLineIndent(target) : undefined
      const doc = view.dom.ownerDocument
      let copied: boolean
      if (area && mode === 'grid') {
        copied = runClipboardCopy(doc, event => copyTableRange(view, area, event.clipboardData!))
      } else if (area && (!object || mode !== 'default')) {
        const content = tableContentClipboard(view, area, mode !== 'unmarked')
        copied = !!content && writeEditorClipboard(doc, content.html, content.text)
      } else if (target instanceof NodeSelection && target.node.type.name === 'image') {
        copied = runClipboardCopy(doc, event => {
          void copySelectedImage(view, api.copyNoteImage, target, event).catch(notify)
        })
      } else {
        const content = contextClipboardContent(view, alt?.range ?? target, alt?.choice)
        copied = writeEditorClipboard(doc, content.html, content.text)
      }
      if (!copied) throw Error(t('Não foi possível copiar para a área de transferência.'))
      focusSelection(view)
    } catch (error) { notify(error) }
    close()
  }
  const indentAction = alternative && <MenuItem label={alternative.label}
    icon={alternative.choice.include ? <IndentIncrease /> : <IndentDecrease />} onClick={() => copy('indent')} />
  const paste = (pasteOptions || (editMenu && view?.editable !== false)) &&
    <NotePasteActions api={api} view={view} at={at} close={close} notify={notify} options={pasteOptions} />
  // Cell menus and Edit keep their specialized copy commands together.
  const pasteAfterCopy = pasteOptions && !copyTable
  return <>
    {editMenu && view?.editable !== false && <MenuItem label={t('Recortar')} shortcut={shortcutLabel('cut', view && editorBindings(view.state)) || undefined} icon={<Scissors />} disabled={!view || !canCutNoteSelection(view)}
      onClick={() => {
        if (view && !cutNoteSelection(view)) notify(Error(t('Não foi possível recortar a seleção.')))
        close()
      }} />}
    <MenuItem label={copyLabel} shortcut={object && copyTable ? undefined : shortcut}
      title={area && (!object || copyTable) ? t('Manter formatação, recuos e marcadores, sem a grade.') : undefined}
      icon={<Copy />} disabled={!view || (object && !copyTable ? false : empty)}
      onClick={() => copy(object && copyTable ? 'content' : 'default')} />
    {pasteAfterCopy && paste}
    {area && <MenuItem label={t('Copiar conteúdo sem marcadores')} icon={<TextAlignStart />} disabled={empty}
      title={t('Manter os recuos e retirar marcadores, números e caixas de tarefa.')} onClick={() => copy('unmarked')} />}
    {cells && !object && <MenuItem label={t('Copiar seleção como tabela')} icon={<Table2 />} onClick={() => copy('grid')} />}
    {copyTable && <MenuItem label={t('Copiar tabela inteira')} shortcut={object ? shortcut : undefined}
      icon={<Table2 />} onClick={() => { close(); copyTable() }} />}
    {indentAction}
    {!pasteAfterCopy && paste}
    {editMenu && <>
      <MenuItem label={t('Selecionar tudo')} shortcut={shortcutLabel('selectAll', view && editorBindings(view.state)) || undefined} icon={<SquareDashed />} disabled={!view}
        onClick={() => {
          if (view) {
            view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
            focusSelection(view)
          }
          close()
        }} />
    </>}
  </>
}
