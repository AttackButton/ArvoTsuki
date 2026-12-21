import { t } from '../i18n'
import { getMarkRange, type Editor } from '@tiptap/core'
import { NodeSelection, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { EditorProps, EditorView } from '@tiptap/pm/view'
import { plainLinkAt } from './plain-web-links'
import { pickedLinePositions } from './line-selection'
import { bookmarkPageCursor, restorePageCursor, type PageCursor } from './selection-history'
import { safeLink } from './schema'
import { libraryDestination } from '../shared/note-link'
import { pdfDestination } from '../shared/pdf-link'
import { editorLinkFeedback, linkModifier } from './link-availability'
import type { TextLink } from '../shared/web-links'

export function noteLinkFromTarget(target: EventTarget | null): string | null {
  if (!(target instanceof Element) || target.closest('.youtube-card, button')) return null
  const widget = target.closest('[contenteditable="false"]:not(.ProseMirror)')
  // Images and inline formulas are non-editable, but their links are part
  // of the paragraph. Other widgets manage their own input. The editor
  // root can also be non-editable, without changing how note links work.
  if (widget && !widget.matches('.note-math.math-inline') &&
      !(target.matches('img[data-page-image]') && (target === widget || widget.matches('.animation-card')))) return null
  return target.closest('a[href]')?.getAttribute('href') || null
}

function linkRangeAtSelection(state: EditorState): TextLink | undefined {
  const selection = state.selection
  const mark = state.schema.marks.link
  if (selection instanceof NodeSelection && selection.node.type.name === 'image') {
    const href = mark.isInSet(selection.node.marks)?.attrs.href
    if (href) return { from: selection.from, to: selection.to, href }
  }
  if (!(selection instanceof TextSelection) || !selection.$from.sameParent(selection.$to)) return
  const range = getMarkRange(selection.$from, mark)
  if (range && selection.to <= range.to) {
    const href = mark.isInSet(state.doc.nodeAt(range.from)!.marks)?.attrs.href
    if (href) return { ...range, href }
  }
  return plainLinkAt(state, selection.from, selection.to)
}

export function noteLinkAtSelection(state: EditorState): string | null {
  return linkRangeAtSelection(state)?.href ?? null
}

export function applyNoteLink(editor: Editor, href: string, label = href) {
  if (!safeLink(href)) return false
  const { selection } = editor.state
  const chain = editor.chain().focus()
  if (selection.empty) {
    const link = linkRangeAtSelection(editor.state)
    if (!link) return chain.insertContent({ type: 'text', text: label, marks: [{ type: 'link', attrs: { href } }] }).run()
    chain.setTextSelection(link)
  } else if (selection instanceof TextSelection) {
    chain.extendMarkRange('link')
  }
  return chain.setLink({ href }).run()
}

export function noteLinkProps(open: (href: string, pos: number) => void, singleClick: () => boolean): EditorProps {
  // Opening an existing target can be a one-click preference. Creating a
  // document always needs the modifier on the text or the dedicated button.
  const follows = (state: EditorState, href: string, event: MouseEvent | KeyboardEvent) =>
    !!pdfDestination(href) || event.ctrlKey || event.metaKey || (singleClick() && editorLinkFeedback(state, href)?.state !== 'pending')
  let hovered: string | null = null
  let pressed: { href: string; x: number; y: number; doc: EditorState['doc']; cursor?: PageCursor } | undefined
  const showCursor = (view: EditorView, event: MouseEvent | KeyboardEvent) => {
    if (hovered) view.dom.classList.toggle('follow-note-link',
      !event.altKey && !event.shiftKey && follows(view.state, hovered, event))
    return false
  }
  return {
    handleDOMEvents: {
      mousedown({ state }, event) {
        const href = noteLinkFromTarget(event.target)
        pressed = undefined
        if (href && event.button === 0) {
          pressed = { href, x: event.clientX, y: event.clientY, doc: state.doc }
          // A plain click may move the caret before we know whether the
          // gesture will follow an internal link or select text by dragging.
          if (libraryDestination(href) && follows(state, href, event) &&
            (!state.selection.empty || pickedLinePositions(state).length))
            pressed.cursor = bookmarkPageCursor(state)
        }
        return false
      },
      click(view, event) {
        if (view.editable || !(event.target instanceof Element)) return false
        const href = noteLinkFromTarget(event.target)
        if (!href) return false
        // The mouse gesture is handled on mouseup. In a non-editable note,
        // anchors also receive native activation from Enter or assistive tech.
        event.preventDefault()
        if (!event.detail && !event.altKey && !event.shiftKey && follows(view.state, href, event))
          open(href, view.posAtDOM(event.target, 0))
        return true
      },
      mouseover(view, event) {
        const href = noteLinkFromTarget(event.target)
        hovered = href
        if (href) {
          const gesture = singleClick() ? t('Clique') : linkModifier + t('+clique')
          const kind = libraryDestination(href)?.kind
          const action = kind === 'notebook' ? t('{0} para mostrar o caderno', gesture) : kind === 'heading' ? t('{0} para ir ao título', gesture)
            : kind === 'table' ? t('{0} para ir à tabela', gesture) : kind === 'note' ? t('{0} para abrir a nota', gesture) : t('{0} para abrir o link', gesture) + '\n' + href
          view.dom.title = editorLinkFeedback(view.state, href)?.title ?? action
        }
        return showCursor(view, event)
      },
      mouseout(view) {
        hovered = null
        view.dom.removeAttribute('title')
        view.dom.classList.remove('follow-note-link')
        return false
      },
      keydown: showCursor,
      keyup: showCursor,
    },
    handleClick(view, pos, event) {
      const start = pressed
      pressed = undefined
      if (event.button !== 0 || event.shiftKey || event.altKey) return false
      const href = noteLinkFromTarget(event.target)
      // A stationary click may land inside an existing selection. Judge the
      // gesture itself so that the selection can also be extended by dragging.
      if (href && start?.href === href && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 3 &&
          follows(view.state, href, event)) {
        event.preventDefault()
        if (start.cursor && view.state.doc === start.doc && view.state.selection.empty && !pickedLinePositions(view.state).length)
          view.dispatch(restorePageCursor(view.state.tr, start.cursor).setMeta('preserveReadingPosition', true))
        open(href, pos)
        return true
      }
      return false
    },
  }
}
