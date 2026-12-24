import { Selection, TextSelection } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { t } from '../i18n'
import { externalProjectPath } from '../shared/project-file'
import { webAddress } from '../shared/web-links'
import type { DocumentViewOptions } from './document-file'
import { markdownCardSearch } from './markdown-card-search'
import { markdownCommands, markdownSaveShortcut } from './markdown-commands'
import { visualSearch } from './markdown-search'
import { createMarkdownVisual, reloadMarkdownVisual, visualMarkdown } from './markdown-visual'
import { draftConflict, externalEditNotice, markdownChange, readers, readMarkdownSession, refreshMarkdown, saveLinkedMarkdown, visualEditors, watchMarkdown,
  type MarkdownReader, type MarkdownSnapshot } from './markdown-session'
import { pdfIcon } from './pdf-icon'
import './markdown-sync.css'

type Options = {
  view: EditorView
  preview: HTMLElement
  controls: HTMLElement
  name: string
  src: string
  base?: string
  api: NonNullable<DocumentViewOptions['markdown']>
  preferences: DocumentViewOptions['preferences']
  openLink(url: string): void
  occurrence(): PMNode
  commit(src: string): void
  current(): boolean
  notify(error: unknown): void
}

function markdownSyncStatus(view: EditorView, row: HTMLElement, preview: HTMLElement, body: HTMLElement) {
  const sync = row.appendChild(document.createElement('span'))
  const notice = document.createElement('span')
  const jump = document.createElement('button')
  sync.className = 'markdown-sync'
  sync.title = t('Sincronizado com o arquivo original')
  sync.setAttribute('role', 'group')
  sync.setAttribute('aria-label', sync.title)
  notice.className = 'markdown-external-update'
  notice.setAttribute('aria-live', 'polite')
  jump.type = 'button'
  jump.title = t('Ir para a alteração externa')
  jump.onmousedown = event => event.preventDefault()
  jump.onclick = revealChange
  sync.append(pdfIcon('CircleCheck'), notice)

  let changePos: number | null = null
  let clearLine: number | undefined
  const line = document.createElement('span')
  line.className = 'markdown-changed-line'
  line.setAttribute('aria-hidden', 'true')
  function clearChange() {
    window.clearTimeout(clearLine)
    line.remove()
    notice.replaceChildren()
    changePos = null
  }
  function revealChange() {
    if (changePos === null || view.isDestroyed) return
    // Measure on click so wrapping, zoom and the search bar can change
    // between the reload and the jump. Keep the marker outside the editor.
    const box = view.coordsAtPos(changePos)
    const zoom = preview.currentCSSZoom || 1
    const height = (box.bottom - box.top) / zoom || parseFloat(getComputedStyle(view.dom).lineHeight) || 20
    const end = box.top === box.bottom && !view.state.doc.resolve(changePos).nodeAfter
    const top = (box.top - body.getBoundingClientRect().top) / zoom - (end ? height : 0)
    line.style.top = top + 'px'
    line.style.height = height + 'px'
    body.append(line)
    const center = (row.getBoundingClientRect().bottom + preview.getBoundingClientRect().bottom) / 2
    preview.scrollTop += (line.getBoundingClientRect().top - center) / zoom + height / 2
    // The card itself may be partly below the visible portion of the note.
    line.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    window.clearTimeout(clearLine)
    clearLine = window.setTimeout(() => line.remove(), 1800)
  }
  return {
    clear: clearChange,
    show(visible: boolean) {
      sync.hidden = !visible
      if (!visible && notice.textContent) clearChange()
    },
    update(before: PMNode, label: string) {
      clearChange()
      if (!label) return
      // The visual diff includes checkbox and formatting changes. Source-only
      // changes (e.g. front matter) have no visible destination.
      changePos = before.content.findDiffStart(view.state.doc.content)
      if (changePos === null) notice.textContent = label
      else {
        jump.textContent = label
        notice.append(jump)
      }
    },
  }
}

// Split panes share the node for a particular occurrence. Two different
// occurrences, even of an identical managed asset, can be edited separately.
// Links to one external file share one recoverable draft.
const writers = new Map<string | PMNode, MarkdownReader>()

export async function openMarkdownReader(options: Options): Promise<MarkdownReader | undefined> {
  const { preview, controls, name, api, view, preferences } = options
  const linked = externalProjectPath.exec(options.src)?.[1]
  let src = options.src
  const watch = watchMarkdown(api, src, preview, synchronize, unavailable)
  const body = document.createElement('div')
  body.className = 'document-markdown markdown-inline'
  let session, editor: ReturnType<typeof createMarkdownVisual>
  try {
    session = await readMarkdownSession(api, src)
    if (!options.current()) { watch?.close(); return }
    editor = createMarkdownVisual(body, session.draft?.text ?? session.file.text)
  } catch (error) {
    watch?.close()
    throw error
  }
  let { file, draft, conflict } = session
  let offline = false
  const root = editor.view.dom
  root.setAttribute('role', 'textbox')
  root.setAttribute('aria-label', t('Markdown') + ' · ' + name)
  root.setAttribute('aria-multiline', 'true')
  visualEditors.set(root, editor)
  const reader: MarkdownReader = { view, refresh, flush: () => flush(false), destroy }
  readers.add(reader)
  let key = linked ?? options.occurrence()
  if (!writers.has(key)) writers.set(key, reader)

  const row = document.createElement('div')
  row.className = 'markdown-reading-bar'
  const status = row.appendChild(document.createElement('span'))
  status.setAttribute('role', 'status')
  const sync = linked ? markdownSyncStatus(editor.view, row, preview, body) : undefined
  const save = row.appendChild(document.createElement('button'))
  save.type = 'button'
  save.textContent = linked ? t('Salvar original') : t('Salvar')
  // Moving focus to the button would start the blur checkpoint between
  // mousedown and click. Keep the caret and let this click commit directly.
  save.onmousedown = event => event.preventDefault()
  save.onclick = () => { void flush(true).catch(() => {}) }
  const message = row.appendChild(document.createElement('span'))
  message.setAttribute('role', 'alert')
  const projectMenu = controls.querySelector<HTMLButtonElement>('.project-options')
  const search = markdownCardSearch(preview, controls, row, visualSearch(editor))
  editor.on('update', search.refresh)
  const more = controls.appendChild(document.createElement('button'))
  more.type = 'button'
  more.textContent = '⋯'
  more.title = t('Opções do Markdown')
  more.className = 'markdown-more'
  more.setAttribute('aria-label', more.title + ' · ' + name)
  more.setAttribute('aria-haspopup', 'menu')
  if (projectMenu) projectMenu.hidden = true
  const menu = row.appendChild(document.createElement('div'))
  menu.popover = 'auto'
  menu.className = 'markdown-options'
  menu.setAttribute('role', 'menu')
  preview.append(row, body)

  let autoEdit = preferences().markdownAutoEdit !== false
  let released = autoEdit
  let dirty = false
  let busy = false
  let disposed = false
  let timer: number | undefined
  let pendingSince: number | undefined
  let writing: Promise<void> | undefined
  let force = false
  let detached: string | undefined
  const owner = () => writers.get(key) === reader
  const autoSave = () => !linked || preferences().markdownAutoSaveLinked === true
  function refresh() {
    if (disposed) return
    if (!linked && !writers.has(key)) {
      writers.set(key, reader)
      message.textContent = ''
    }
    const auto = preferences().markdownAutoEdit !== false
    if (auto !== autoEdit) released = autoEdit = auto
    const editable = released && owner() && !conflict && !offline && view.editable
    if (editor.isEditable !== editable) editor.setEditable(editable)
    root.setAttribute('aria-readonly', String(!editable))
    root.tabIndex = 0
    status.textContent = busy ? t('Salvando…') : dirty ? t('Alterações não salvas') :
      draft ? t('Rascunho salvo neste dispositivo') : !editable ? t('Somente leitura') :
        linked ? autoSave() ? t('Salvamento automático no original') : t('Edição · rascunho local') : t('Salvo')
    sync?.show(!!file.revision && !dirty && !busy && !draft && !conflict && !offline)
    if (conflict) message.textContent = draftConflict()
    else if (!owner()) message.textContent = t('Este arquivo já está aberto para edição em outro cartão.')
    save.hidden = !view.editable || !owner() || conflict || (!dirty && !draft && !busy)
    // An explicit save can join a pending local draft checkpoint.
    save.disabled = busy && autoSave()
    more.hidden = !view.editable || !owner()
    if (projectMenu) projectMenu.hidden = !more.hidden
  }
  function report(error: unknown) {
    if (disposed) return options.notify(error)
    message.textContent = error instanceof Error ? error.message : t('Não foi possível abrir o documento.')
  }
  function unavailable(error: unknown) {
    offline = true
    conflict = !!draft || dirty
    report(error)
    refresh()
    if (dirty) void flush(false).catch(() => {})
  }
  function synchronize(next: MarkdownSnapshot) {
    if (!conflict && !offline && next.revision === file.revision) return
    const local = dirty ? visualMarkdown(editor) : draft?.text ?? file.text
    const change = markdownChange(draft?.original ?? file.text, local, next.text)
    if (change === 'replace') {
      const { scrollTop, scrollLeft } = preview
      const before = editor.state.doc
      reloadMarkdownVisual(editor, next.text)
      preview.scrollTop = scrollTop
      preview.scrollLeft = scrollLeft
      sync?.update(before, externalEditNotice(next))
    }
    offline = false
    conflict = change === 'conflict'
    if (!conflict) file = next
    message.textContent = ''
    refresh()
    // Even if a notification beats the debounce, checkpoint our text before
    // closing. A matching disk version can release a now redundant draft.
    if (owner() && (conflict && dirty || (change === 'same' || change === 'replace') && (dirty || draft))) {
      dirty = true
      void flush(false).catch(() => {})
    }
  }
  // The note also freezes temporarily during navigation, writes and exit.
  // Tiptap does not propagate that state to nested editing hosts.
  const editing = new MutationObserver(refresh)
  editing.observe(view.dom, { attributes: true, attributeFilter: ['contenteditable'] })
  function schedule() {
    window.clearTimeout(timer)
    const now = performance.now()
    pendingSince ??= now
    const wait = Math.min(750, pendingSince + 4000 - now)
    timer = window.setTimeout(() => {
      if (editor.view.composing) { pendingSince = undefined; schedule(); return }
      void flush(false).catch(() => {})
    }, wait)
  }
  editor.on('transaction', ({ transaction }) => {
    if (!transaction.docChanged) return
    dirty = true
    message.textContent = ''
    refresh()
    schedule()
  })
  editor.on('blur', () => { if (dirty) void flush(false).catch(() => {}) })

  // Re-check dirty after each await. Keystrokes during I/O belong to the
  // next snapshot, never to the revision just written.
  async function drain() {
    while (dirty || force) {
      const explicit = force
      force = false
      if (!owner() || conflict && !dirty) return
      const value = detached ?? visualMarkdown(editor)
      const changed = dirty
      dirty = false
      busy = true
      refresh()
      try {
        if (linked && changed) {
          const next = value === file.text ? null : { text: value, original: file.text, revision: file.fingerprint }
          await api.writeMarkdownDraft(src, next)
          draft = next
        }
        if (!conflict && !offline && value !== file.text && (explicit || autoSave())) {
          const result = linked ? await saveLinkedMarkdown(api, src, file.revision, value)
            : await api.saveMarkdownFile(src, file.revision, value)
          if (!linked) {
            options.commit(result.src)
            writers.delete(key)
            key = options.occurrence()
            writers.set(key, reader)
          }
          file = { ...result, text: value }
          src = result.src
          if (linked) {
            await api.writeMarkdownDraft(src, null)
            draft = null
          }
        }
        // A failed page write leaves the new reference in the note's
        // in-memory history. Retry that write even if the text is unchanged.
        if (linked) refreshMarkdown(src, reader)
        else await api.persist()
        message.textContent = ''
      } catch (error) {
        // A successfully checkpointed draft can be closed and reopened
        // even when the source changed or refuses the new encoding.
        if (!linked || draft?.text !== value) dirty = true
        else if (!explicit) { report(error); continue }
        throw error
      } finally { busy = false; refresh() }
    }
  }
  function flush(explicit: boolean) {
    window.clearTimeout(timer)
    pendingSince = undefined
    if (explicit && (draft || dirty || writing)) force = true
    if (!writing && (dirty || force)) {
      watch?.pause()
      writing = drain().catch(error => { report(error); throw error }).finally(() => {
        writing = undefined
        refresh()
        watch?.resume()
      })
    }
    return writing ?? Promise.resolve()
  }

  function item(label: string, run: () => void, enabled = true) {
    const button = menu.appendChild(document.createElement('button'))
    button.type = 'button'
    button.setAttribute('role', 'menuitem')
    button.textContent = label
    button.disabled = !enabled
    button.onmousedown = event => event.preventDefault()
    button.onclick = () => { menu.hidePopover(); run() }
  }
  function show(x: number, y: number, keyboard: boolean) {
    menu.showPopover()
    menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + 'px'
    menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + 'px'
    if (keyboard) menu.querySelector<HTMLButtonElement>('button:enabled')?.focus()
  }
  menu.onkeydown = event => {
    event.stopPropagation()
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button:enabled')]
    const i = buttons.findIndex(button => button === document.activeElement)
    const index = (i + buttons.length + (event.key === 'ArrowUp' ? -1 : 1)) % buttons.length
    buttons[index]?.focus()
  }
  more.onclick = event => {
    menu.replaceChildren()
    if (!conflict) item(released ? t('Bloquear edição') : t('Liberar edição'), () => {
      released = !released
      refresh()
      if (released) editor.view.focus()
    })
    if (linked && (draft || dirty)) item(t('Descartar rascunho…'), () => {
      menu.replaceChildren()
      item(t('Cancelar'), () => more.focus())
      item(t('Descartar rascunho'), () => {
        watch?.pause()
        editor.setEditable(false, false)
        window.clearTimeout(timer)
        void api.writeMarkdownDraft(src, null).then(() => {
          dirty = false
          draft = null
          refreshMarkdown(src)
        }).catch(error => { report(error); refresh(); watch?.resume() })
      })
      const rect = more.getBoundingClientRect()
      show(rect.left, rect.bottom, true)
    }, !busy)
    if (projectMenu) item(t('Opções do arquivo'), () => {
      projectMenu.hidden = false
      more.hidden = true
      projectMenu.click()
      refresh()
    })
    const rect = more.getBoundingClientRect()
    show(rect.left, rect.bottom, !event.detail)
  }
  const commands = () => markdownCommands(editor, { shortcuts: preferences().shortcuts ?? {} })
  root.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented) return
    if (markdownSaveShortcut(event, preferences().shortcuts)) {
      event.preventDefault()
      event.stopPropagation()
      if (editor.isEditable && !event.repeat) void flush(true).catch(() => {})
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === 'Home' || event.key === 'End')) {
      // Chromium can jump to the outer editing host at document boundaries.
      event.preventDefault()
      event.stopPropagation()
      const { state } = editor
      const edge = event.key === 'Home' ? Selection.atStart(state.doc) : Selection.atEnd(state.doc)
      const selection = event.shiftKey ? TextSelection.between(state.selection.$anchor, edge.$head) : edge
      editor.view.dispatch(state.tr.setSelection(selection).scrollIntoView())
    } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      event.stopPropagation()
      editor.commands.selectAll()
    } else if (editor.isEditable) commands().keyDown(event)
  }, true)
  root.addEventListener('contextmenu', event => {
    event.preventDefault()
    menu.replaceChildren()
    const selected = !editor.state.selection.empty
    item(t('Copiar'), () => { editor.view.focus(); document.execCommand('copy') }, selected)
    if (editor.isEditable) {
      item(t('Recortar'), () => { editor.view.focus(); document.execCommand('cut') }, selected)
      if (api.pasteInNote) item(t('Colar'), () => {
        editor.view.focus()
        void api.pasteInNote!(true).catch(report)
      })
      item(t('Aplicar marca-texto'), () => commands().run('highlight'), selected && commands().can('highlight'))
    }
    item(t('Selecionar tudo'), () => { editor.view.focus(); editor.commands.selectAll() })
    show(event.clientX, event.clientY, false)
  })
  root.addEventListener('click', event => {
    if (editor.isEditable && !event.ctrlKey && !event.metaKey) return
    const link = event.target instanceof Element && event.target.closest<HTMLElement>('.markdown-link')
    if (!link || !link.title) return
    try {
      const url = webAddress(new URL(link.title, options.base || undefined).href)
      if (url) options.openLink(url.href)
    } catch { /* Local paths are labels only. */ }
  })
  function destroy() {
    if (disposed) return
    disposed = true
    sync?.clear()
    watch?.close()
    editor.off('update', search.refresh)
    search.destroy()
    editing.disconnect()
    if (dirty) {
      try { detached = visualMarkdown(editor) } catch (error) { options.notify(error) }
    }
    window.clearTimeout(timer)
    visualEditors.delete(root)
    editor.destroy()
    more.remove()
    if (projectMenu) projectMenu.hidden = false
    const release = () => {
      readers.delete(reader)
      if (owner()) {
        writers.delete(key)
        if (linked) refreshMarkdown(src, reader)
        else for (const other of readers) other.refresh()
      }
    }
    if (writing || dirty && detached !== undefined) void flush(false).then(release, release)
    else release()
  }
  refresh()
  watch?.resume()
  if (owner() && draft && !conflict && draft.text === file.text) {
    // The original may have caught up while the card was closed.
    dirty = true
    void flush(false).catch(() => {})
  }
  return reader
}
