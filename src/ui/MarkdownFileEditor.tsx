import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { CircleCheck, Columns2, CodeXml, FilePenLine, FolderOpen, NotebookPen, Save, X } from 'lucide-react'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { t } from '../i18n'
import { serializeMarkdown } from '../editor/codec'
import { markdownCommands, markdownSaveShortcut, type MarkdownCommands } from '../editor/markdown-commands'
import { markdownSearch, sourceSearch, visualSearch, type MarkdownSearchTarget } from '../editor/markdown-search'
import { draftConflict, externalEditNotice, flushMarkdown, markdownChange, readMarkdownSession, refreshMarkdown, saveLinkedMarkdown, watchMarkdown,
  type MarkdownSnapshot } from '../editor/markdown-session'
import { renderMarkdownPreview } from '../editor/markdown-preview'
import { markdownAnchorMenu } from '../editor/markdown-anchors'
import { createMarkdownVisual, mapMarkdownOffset, reloadMarkdownVisual, visualMarkdown } from '../editor/markdown-visual'
import { externalProjectPath } from '../shared/project-file'
import type { DesktopAPI, Preferences, TreeItem } from '../shared/api'
import { Dialog, Tool } from './Controls'
import type { PageSession } from './PageSession'
import '../editor/markdown-sync.css'
import './markdown-file-editor.css'

export type MarkdownTarget = { pageId: string; convert: boolean } & (
  { pos: number; node: PMNode } | { pos: null; src: string; name: string }
)
export type MarkdownGuard = { allowClose(): boolean }
type Mode = 'source' | 'both' | 'visual'
type FileState = { src: string; text: string; revision: string; node?: PMNode }

function message(error: unknown) {
  return error instanceof Error ? error.message : t('Não foi possível abrir o documento.')
}

// A managed file can be referenced by unrelated notes or by another card in
// this note. Commit the new reference to this occurrence through the note's
// revision queue, so undo restores the previous file as well as its contents.
async function saveFile(api: DesktopAPI, page: PageSession, pos: number | null, file: FileState, text: string): Promise<FileState> {
  const { editor, writer } = page
  const current = () => !editor.isDestroyed && editor.isEditable && !page.readOnly &&
    (pos === null || pos < editor.state.doc.content.size && editor.state.doc.nodeAt(pos) === file.node)
  const changed = () => Error(t('A nota mudou durante a operação. Confira a versão atual antes de repetir.'))
  if (!current()) throw changed()
  if (externalProjectPath.test(file.src)) {
    const result = await saveLinkedMarkdown(api, file.src, file.revision, text)
    await api.writeMarkdownDraft(file.src, null)
    refreshMarkdown(file.src)
    return { ...file, ...result, text }
  }
  if (pos === null || !file.node) throw changed()
  await page.flushMedia()
  await writer.flush()
  const revision = writer.savedRevision
  if (!current() || !revision) throw changed()
  const card = editor.view.nodeDOM(pos)
  const expanded = card instanceof Element && card.querySelector('.document-preview:not([hidden])')
  const result = await api.saveMarkdownFile(file.src, file.revision, text)
  if (!current()) throw changed()
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...file.node.attrs, src: result.src, documentId: null })
  const node = tr.doc.nodeAt(pos)!
  await page.writeTransaction(tr, serializeMarkdown(tr.doc), revision, true)
  if (expanded && !editor.isDestroyed) editor.view.nodeDOM(pos)?.dispatchEvent(new Event('open-preview'))
  return { ...result, node, text }
}

export function MarkdownFileEditor({ api, page, target, prefs, toolbar, guard, close, created }: {
  api: DesktopAPI
  page: PageSession
  target: MarkdownTarget
  prefs: Preferences
  toolbar(commands: MarkdownCommands): ReactNode
  guard: Ref<MarkdownGuard>
  close(): void
  created(note: TreeItem): void
}) {
  const node = target.pos === null ? undefined : target.node
  const { name, src } = target.pos === null ? target : target.node.attrs as { name: string; src: string }
  const external = externalProjectPath.test(src)
  const [file, setFile] = useState<FileState>()
  const [mode, setMode] = useState<Mode>('both')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [prompt, setPrompt] = useState<'close' | 'convert' | null>(target.convert ? 'convert' : null)
  const [title, setTitle] = useState(() => name.replace(/\.(?:md|markdown)$/i, '').trim().slice(0, 200))
  const dialog = useRef<HTMLDialogElement>(null)
  const source = useRef<HTMLTextAreaElement>(null)
  const mirror = useRef<HTMLDivElement>(null)
  const searchButton = useRef<HTMLDivElement>(null)
  const searchBar = useRef<HTMLDivElement>(null)
  const search = useRef<ReturnType<typeof markdownSearch> | null>(null)
  const searchTarget = useRef<MarkdownSearchTarget | null>(null)
  const preview = useRef<HTMLDivElement>(null)
  const visualRoot = useRef<HTMLDivElement>(null)
  const visual = useRef<Editor | null>(null)
  const watcher = useRef<ReturnType<typeof watchMarkdown>>(undefined)
  const restoreFocus = useRef(false)
  const [initial, setInitial] = useState<string>()
  const [, redraw] = useState(0)
  const [version, changed] = useState(0)
  const editor = mode === 'visual' ? visual.current : source.current
  const commands = editor && markdownCommands(editor, prefs)
  const original = useRef('')
  const text = () => visual.current ? visualMarkdown(visual.current) : source.current!.value
  const confirmClose = () => {
    if (busy) return
    if (dirty) setPrompt('close')
    else close()
  }
  useImperativeHandle(guard, () => ({
    allowClose() {
      if (busy) return false
      if (!dirty) return true
      setPrompt('close')
      return false
    },
  }))

  useLayoutEffect(() => {
    const dlg = dialog.current!
    dlg.showModal()
    return () => { dlg.close(); visual.current?.destroy(); visual.current = null }
  }, [])
  const synchronize = useEffectEvent((next: MarkdownSnapshot) => {
    const field = source.current
    if (!field || !file || !conflict && next.revision === file.revision) return
    const local = text()
    const change = markdownChange(file.text, local, next.text)
    if (change === 'conflict') {
      setNotice('')
      setConflict(true)
      setError(dirty ? t('O arquivo Markdown mudou no disco. Sua edição está preservada. Você pode aguardar a próxima verificação ou transformar o texto em nota.') : draftConflict())
      return
    }
    if (change === 'replace') {
      if (visual.current) {
        const host = visualRoot.current!
        const { scrollTop, scrollLeft } = host
        reloadMarkdownVisual(visual.current, next.text)
        host.scrollTop = scrollTop
        host.scrollLeft = scrollLeft
      }
      const { value, selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = field
      field.value = next.text
      field.setSelectionRange(mapMarkdownOffset(value, field.value, selectionStart),
        mapMarkdownOffset(value, field.value, selectionEnd), selectionDirection)
      field.scrollTop = scrollTop
      field.scrollLeft = scrollLeft
      changed(n => n + 1)
      setNotice(externalEditNotice(next))
    }
    if (change !== 'keep') {
      original.current = next.text
      setDirty(false)
    }
    setFile({ ...file, ...next })
    setError('')
    setConflict(false)
  })
  useEffect(() => {
    let alive = true
    setNotice('')
    const watch = watcher.current = watchMarkdown(api, src, dialog.current!, synchronize, error => {
      setNotice('')
      setConflict(true)
      setError(message(error))
    })
    flushMarkdown(page.editor.view).then(() => readMarkdownSession(api, src)).then(({ file, draft, conflict }) => {
      if (!alive) return
      original.current = draft?.text ?? file.text
      setInitial(original.current)
      setConflict(conflict)
      if (conflict) setError(draftConflict())
      setFile({ ...file, text: conflict && draft ? draft.original : file.text, node, src })
    }).catch(e => { if (alive) { watch?.close(); setError(message(e)) } })
    return () => { alive = false; watch?.close(); watcher.current = undefined }
  }, [api, page, node, src])
  useLayoutEffect(() => {
    if (visual.current?.isEditable === conflict) visual.current.setEditable(!conflict)
    if (busy || prompt || !file) watcher.current?.pause()
    else watcher.current?.resume()
  }, [busy, prompt, file, conflict])
  useLayoutEffect(() => {
    if (initial === undefined) return
    if (!target.convert) source.current?.focus()
    redraw(n => n + 1)
    const controls = search.current = markdownSearch(() => searchTarget.current!)
    searchButton.current!.append(controls.button)
    searchBar.current!.append(controls.panel)
    return () => { controls.destroy(); search.current = null }
  }, [initial, target.convert])
  useLayoutEffect(() => {
    if (initial === undefined) return
    const editor = visual.current
    const current = searchTarget.current = editor ? visualSearch(editor) : sourceSearch(source.current!, mirror.current!)
    const controls = search.current!
    editor?.on('update', controls.refresh)
    controls.refresh()
    return () => {
      editor?.off('update', controls.refresh)
      if (!controls.panel.hidden) current.clear()
    }
  }, [mode, initial])
  useLayoutEffect(() => {
    if (!visual.current) search.current?.refresh()
  }, [version])
  useLayoutEffect(() => {
    if (busy || !restoreFocus.current) return
    restoreFocus.current = false
    if (visual.current) visual.current.view.focus()
    else source.current?.focus({ preventScroll: true })
  }, [busy, file, error])

  const followSource = () => {
    const field = source.current, panel = preview.current
    if (field && mirror.current && !mirror.current.hidden) {
      mirror.current.scrollTop = field.scrollTop
      mirror.current.scrollLeft = field.scrollLeft
    }
    if (!field || !panel || mode !== 'both') return
    const overflow = field.scrollHeight - field.clientHeight
    panel.scrollTop = overflow > 0 ? field.scrollTop / overflow * (panel.scrollHeight - panel.clientHeight) : 0
  }
  useEffect(() => {
    if (mode !== 'both' || initial === undefined || prompt) return
    let worker: Worker | undefined
    const timer = window.setTimeout(() => {
      const area = preview.current, field = source.current
      if (!area || !field) return
      const value = field.value
      const render = (blocks?: Parameters<typeof renderMarkdownPreview>[4]) => {
        if (value !== field.value) return
        try {
          renderMarkdownPreview(area, value, node?.attrs.sourceUrl, url => {
            void api.openLink(url).catch(e => setError(message(e)))
          }, blocks)
          followSource()
        } catch (e) { area.textContent = message(e) }
      }
      if (value.length < 65536) return render()
      worker = new Worker(new URL('../editor/markdown-preview.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = event => { worker?.terminate(); render(event.data) }
      worker.onerror = event => { event.preventDefault(); worker?.terminate(); render() }
      worker.postMessage(value)
    }, version ? 180 : 0)
    return () => { clearTimeout(timer); worker?.terminate() }
  }, [api, initial, mode, version, node, prompt])

  function switchMode(next: Mode) {
    if (next === mode || busy || conflict && next === 'visual') return
    try {
      const field = source.current!
      if (next === 'visual') {
        const instance = createMarkdownVisual(visualRoot.current!, field.value, {
          base: node?.attrs.sourceUrl,
          openLink: url => { void api.openLink(url).catch(e => setError(message(e))) },
        })
        instance.view.dom.oncontextmenu = markdownAnchorMenu
        visual.current = instance
        instance.on('transaction', ({ transaction }) => {
          if (transaction.docChanged) {
            setNotice('')
            setDirty(true)
          }
          redraw(n => n + 1)
        })
      } else if (visual.current) {
        const value = text()
        if (value !== field.value) field.value = value
        setDirty(value !== original.current)
        visual.current.destroy()
        visual.current = null
      }
      setMode(next)
      setError('')
      requestAnimationFrame(() => {
        if (next === 'visual') visual.current?.view.focus()
        else field.focus()
      })
    } catch (e) { setError(message(e)) }
  }
  async function save(exit = false) {
    if (!file || busy || conflict) return
    watcher.current?.pause()
    setError('')
    setPrompt(null)
    setBusy(true)
    try {
      const value = text()
      if (value !== file.text || value !== original.current) {
        const next = await saveFile(api, page, target.pos, file, value)
        setFile(next)
        original.current = value
      }
      setDirty(false)
      if (exit) close()
    } catch (e) { setError(message(e)) }
    finally {
      restoreFocus.current = true
      setBusy(false)
    }
  }
  async function convert() {
    if (!file || busy || !title.trim()) return
    setBusy(true)
    setError('')
    try {
      const value = text()
      const note = await api.createMarkdownNote(page.id, title.trim(), value)
      close()
      created(note)
    } catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }
  function dismiss() {
    if (busy) return
    if (target.convert && prompt === 'convert') close()
    else setPrompt(null)
  }
  const options = [
    ['source', t('Código-fonte'), CodeXml],
    ['both', t('Lado a lado'), Columns2],
    ['visual', t('Visual'), FilePenLine],
  ] as const
  const synced = external && file?.src === src && !!file.revision && file.text === original.current &&
    !dirty && !busy && !conflict && !error
  const syncLabel = t('Sincronizado com o arquivo original')
  return <dialog className="markdown-file-editor" ref={dialog} aria-label={t('Editar Markdown') + ' · ' + name}
    onCancel={e => { e.preventDefault(); if (e.target === dialog.current) confirmClose() }}
    onKeyDownCapture={e => {
      if (prompt || e.nativeEvent.isComposing || !(e.target instanceof Element) ||
        e.target.closest('dialog') !== dialog.current || e.target.closest('[popover]')) return
      if (!busy && search.current?.keyDown(e.nativeEvent)) return
      if (markdownSaveShortcut(e.nativeEvent, prefs.shortcuts)) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat && (dirty || file?.text !== original.current)) void save()
      } else if (!busy && (e.target === source.current || visualRoot.current?.contains(e.target)) &&
          commands?.keyDown(e.nativeEvent)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }}>
    <header>
      <div className="markdown-name"><strong title={name}>{name}</strong>
        <span>{external ? t('Vínculo externo') : t('Cópia no {app}')}</span>
      </div>
      {external && file && <button className="md-action" onClick={() => void api.showInFolder(file.src).catch(e => setError(message(e)))}>
        <FolderOpen />{t('Mostrar na pasta')}
      </button>}
      <div className="md-modes" role="group" aria-label={t('Modo de edição')}>
        {options.map(([value, label, Icon]) =>
          <button key={value} className="md-action" disabled={busy || !file || conflict && value === 'visual'} onClick={() => switchMode(value)}
            aria-pressed={mode === value}><Icon />{label}</button>)}
      </div>
      <div className="md-search-button" ref={searchButton} inert={busy} />
      <button className="md-action md-convert" disabled={busy || !file} onClick={() => { if (!conflict) setError(''); setPrompt('convert') }}>
        <NotebookPen />{t('Transformar em nota')}
      </button>
      <button className="md-action primary" disabled={busy || conflict || !file || !dirty && file.text === original.current} onClick={() => void save()}><Save />{t('Salvar')}</button>
      <Tool label={t('Fechar')} disabled={busy} onClick={confirmClose}><X /></Tool>
    </header>
    <section className="md-work" inert={busy}>
      {commands && toolbar(commands)}
      <div className="md-search-bar" ref={searchBar} />
      <div className="md-panes" data-mode={mode}>
        <div className="md-search-source" ref={mirror} hidden aria-hidden="true" />
        {initial !== undefined && <textarea aria-label={t('Código-fonte Markdown')} ref={source} defaultValue={initial}
          spellCheck={false} readOnly={conflict} hidden={mode === 'visual'} onSelect={() => redraw(n => n + 1)} onScroll={followSource}
          onInput={e => {
            setNotice('')
            setDirty(e.currentTarget.value !== original.current)
            changed(n => n + 1)
          }} />}
        <div className="document-markdown" ref={preview} role="region" aria-label={t('Prévia do Markdown')}
          hidden={mode !== 'both'} tabIndex={0} />
        <div className="md-visual" ref={visualRoot} hidden={mode !== 'visual'} />
      </div>
    </section>
    <footer>
      <span role="status">{!file ? error ? '' : t('Carregando documento…') : busy ? t('Salvando…') :
        dirty ? t('Alterações não salvas') : file.text !== original.current ? t('Rascunho salvo neste dispositivo') :
          conflict ? t('Somente leitura') : t('Salvo')}</span>
      {synced && <span className="markdown-sync" role="group" title={syncLabel} aria-label={syncLabel}>
        <CircleCheck aria-hidden="true" />
        <span className="markdown-external-update" aria-live="polite">{notice}</span>
      </span>}
      {conflict || error ? <span role="alert">{error || draftConflict()}</span> : <span>{external
        ? t('Salvar altera o arquivo original.')
        : t('Salvar atualiza apenas este cartão.')}</span>}
    </footer>
    {prompt === 'close' && <Dialog title={t('Salvar alterações?')} close={dismiss}>
      <p>{name}</p>
      <div className="dialog-actions">
        <button className="cancel" onClick={dismiss}>{t('Cancelar')}</button>
        <button onClick={close}>{t('Descartar')}</button>
        <button className="primary" disabled={conflict} onClick={() => void save(true)}>{t('Salvar')}</button>
      </div>
    </Dialog>}
    {prompt === 'convert' && file && <Dialog title={t('Transformar em nota')} close={dismiss}>
      <form onSubmit={e => { e.preventDefault(); void convert() }}>
        <label>{t('Nome da nota')}<input required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <p className="pref-note">{t('A nova nota ficará logo abaixo da atual. O arquivo e o cartão serão preservados.')}</p>
        <p className="pref-note">{t('Arquivos relativos e imagens externas não serão importados.')}</p>
        {dirty && <p>{t('As alterações não salvas ficarão apenas na nova nota.')}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="cancel" disabled={busy} onClick={dismiss}>{t('Cancelar')}</button>
          <button type="submit" className="primary" disabled={busy || !title.trim()}>{t('Criar nota')}</button>
        </div>
      </form>
    </Dialog>}
  </dialog>
}
