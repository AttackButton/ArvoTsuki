import type { Editor } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'
import type { DesktopAPI } from '../shared/api'
import { externalProjectPath } from '../shared/project-file'
import { getLanguage, t } from '../i18n'

export type MarkdownAPI = Pick<DesktopAPI, 'openMarkdownFile' | 'saveMarkdownFile' | 'readMarkdownDraft' | 'writeMarkdownDraft'>
  & Partial<Pick<DesktopAPI, 'onMarkdownFileChanged'>>
export type MarkdownSnapshot = Awaited<ReturnType<MarkdownAPI['openMarkdownFile']>>
export type MarkdownReader = {
  view: EditorView
  flush(): Promise<void>
  refresh(): void
  destroy(): void
}
export const markdownUpdate = 'markdownCardUpdate'
export const readers = new Set<MarkdownReader>()
export const visualEditors = new WeakMap<Element, Editor>()

export function focusMarkdownPreview(preview: HTMLElement) {
  const root = preview.querySelector<HTMLElement>('[data-markdown-visual]')
  const editor = root && visualEditors.get(root)
  if (editor?.isEditable) editor.view.focus()
  else (root ?? preview).focus({ preventScroll: true })
}

export async function flushMarkdown(view?: EditorView) {
  await Promise.all([...readers].filter(reader => !view || reader.view === view).map(reader => reader.flush()))
}

export async function readMarkdownSession(api: MarkdownAPI, src: string) {
  const draft = externalProjectPath.test(src) ? await api.readMarkdownDraft(src) : null
  const file = await api.openMarkdownFile(src).catch(error => {
    // A missing original must not make the local draft inaccessible.
    if (!draft) throw error
    return { text: draft.original, revision: '', fingerprint: '' }
  })
  // A new inode or timestamp alone doesn't change the text the user edited.
  // Writes still have to match the exact revision returned by the Main process.
  const conflict = !!draft && (!file.revision || markdownChange(draft.original, draft.text, file.text) === 'conflict')
  return { file, draft, conflict }
}

export function markdownChange(base: string, local: string, incoming: string) {
  if (incoming === local) return 'same'
  if (incoming === base) return 'keep'
  return local === base ? 'replace' : 'conflict'
}

// Two different links can point at the same original. Its fingerprint
// identifies the exact file version even when the links have different IDs.
const recentWrites = new Set<string>()
export async function saveLinkedMarkdown(api: MarkdownAPI, src: string, revision: string, text: string) {
  const result = await api.saveMarkdownFile(src, revision, text)
  recentWrites.add(result.fingerprint)
  if (recentWrites.size > 32) recentWrites.delete(recentWrites.values().next().value!)
  return result
}

export function externalEditNotice(file: MarkdownSnapshot) {
  if (recentWrites.has(file.fingerprint)) return ''
  return t('Edição externa recebida às {0}', new Date().toLocaleTimeString(getLanguage()))
}

// Subscribe before opening the file. During startup, composition or a write,
// remember invalidations and read the latest snapshot once the editor is ready.
export function watchMarkdown(api: MarkdownAPI, src: string, host: HTMLElement,
  update: (file: MarkdownSnapshot) => void, failed: (error: unknown) => void) {
  if (!externalProjectPath.test(src) || !api.onMarkdownFileChanged) return
  let paused = true, composing = false, pending = false, closed = false, reading = false
  let focusTimer: number | undefined
  async function read() {
    if (reading || closed || paused || composing || !pending) return
    pending = false
    reading = true
    const result = await api.openMarkdownFile(src).then(file => ({ file }), error => ({ error }))
    reading = false
    if (pending) return void read()
    if (closed) return
    if ('error' in result) return failed(result.error)
    try { update(result.file) } catch (error) { failed(error) }
  }
  function check() {
    window.clearTimeout(focusTimer)
    pending = true
    void read()
  }
  const unsubscribe = api.onMarkdownFileChanged(src, check)
  function focus() {
    window.clearTimeout(focusTimer)
    focusTimer = window.setTimeout(check, 500)
  }
  function start() {
    composing = true
    if (reading) pending = true
  }
  function end() { composing = false; void read() }
  window.addEventListener('focus', focus)
  host.addEventListener('compositionstart', start, true)
  host.addEventListener('compositionend', end, true)
  return {
    pause() {
      paused = true
      if (reading) pending = true
    },
    resume() { paused = false; void read() },
    close() {
      if (closed) return
      closed = true
      window.clearTimeout(focusTimer)
      window.removeEventListener('focus', focus)
      host.removeEventListener('compositionstart', start, true)
      host.removeEventListener('compositionend', end, true)
      unsubscribe()
    },
  }
}

export function draftConflict() {
  return t('O original mudou ou está indisponível. Mantivemos seu rascunho. Vamos verificar de novo quando o arquivo mudar ou você voltar ao aplicativo.')
}

export function refreshMarkdown(src: string, except?: MarkdownReader) {
  window.dispatchEvent(new CustomEvent('markdown-file-saved', { detail: { src, except } }))
}
