import { t } from '../i18n'
import { pdfDestination } from '../shared/pdf-link'
import { pdfWorkspace } from '../editor/pdf-workspace'
import { PdfReturns, type PdfReturnPoint } from '../editor/pdf-return'
import { Editor, Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { mountSplit, reflectEdit, splitOrigin } from '../editor/split-editors'
import { parseMarkdown, serializeMarkdown } from '../editor/codec'
import { FootnoteNumbering } from '../editor/footnotes'
import { restoreHeadingFolds, setHeadingFoldingEnabled, type FoldPreferences } from '../editor/heading-fold'
import { editorExtensions, videoURL } from '../editor/schema'
import { ReadingColors } from '../editor/reading-colors'
import type { WebsiteViewOptions } from '../editor/website-card'
import { YoutubePlayback } from '../editor/youtube-playback'
import { takeYoutubeLinks } from '../editor/youtube-title'
import { titleInsertedCards } from './youtube-title-lookup'
import { refreshMediaFileViews, savePlaybackPositions } from '../editor/media-file-view'
import { flushMarkdown, markdownUpdate } from '../editor/markdown-session'
import type { DocumentViewOptions } from '../editor/document-file'
import { refreshAnimationPlayback } from '../editor/animated-image-view'
import type { CopyControls } from '../editor/keep-copy-control'
import { createMediaTransfer, isMediaTransferTransaction } from '../editor/media-transfer'
import { ImageResize } from '../editor/image-resize'
import { noteLinkProps } from '../editor/note-links'
import { ImageCountBadges } from '../editor/image-counts'
import { LinkCountBadges } from '../editor/link-occurrences'
import { LinkAvailability } from '../editor/link-availability'
import { PdfCitationDecoration } from '../editor/pdf-citation-decoration'
import { PlainWebLinks } from '../editor/plain-web-links'
import type { ListFormat } from '../shared/list-format'
import type { LeadingSpacePreferences } from '../editor/leading-spaces'
import type { TypingPreferences } from '../editor/markdown-typing'
import { ListEditing } from '../editor/lists'
import { SearchHighlights } from '../editor/search'
import { largeRemoval } from '../editor/large-removal'
import { EditorShortcuts, type ShortcutOptions } from '../editor/shortcuts'
import { bookmarkPageCursor, restorePageCursor, type PageCursor } from '../editor/selection-history'
import type { ImportedImage, DesktopAPI, PageSnapshot, Preferences } from '../shared/api'
import type { ImportedMedia } from '../shared/av-media'
import { libraryDestination, type LibraryDestination } from '../shared/note-link'
import { readOnlyMessage } from '../shared/read-only'
import { SaveQueue, type SaveState } from './SaveQueue'
import { readPageFolds, savePageFolds } from './page-folds'
import { VideoPositions } from './VideoPositions'
import { PreserveSelectionView, scrollWritingColumn } from './scroll-editor'

// Positions refer to one exact Markdown revision within this renderer session.
const cursors = new Map<string, {
  revision: string
  cursor: PageCursor
  hadEditorFocus: boolean
  pdfPages?: Map<number, PdfReturnPoint>
}>()
const alreadySaved = new PluginKey('folioSavedPageChange')

// An image or an empty table is real content even if it contains no text.
function blankDocument(doc: PMNode) {
  const block = doc.firstChild
  return doc.childCount === 1 && block?.content.size === 0 && block.hasMarkup(doc.type.schema.nodes.paragraph)
}

// Toolbar and asynchronous media commands can dispatch while a tab is saving
// for navigation or close. setEditable(false) only disables direct input.
const SessionEditing = Extension.create<{ readOnly: () => boolean; ownerFrozen: () => boolean }>({
  name: 'sessionEditing',
  addProseMirrorPlugins() {
    return [new Plugin({
      // The exceptions for draining a pending transfer or applying a batch
      // write are only for temporary freezes, never for a protected note.
      filterTransaction: tr => !tr.docChanged || !!tr.getMeta(splitOrigin) || (!this.options.readOnly() &&
        (tr.getMeta(markdownUpdate) === true || !this.options.ownerFrozen() &&
          (this.editor.options.editable || isMediaTransferTransaction(tr) || tr.getMeta(alreadySaved) === true))),
    })]
  },
})

export interface PageSession {
  id: string
  createdAt: string
  editor: Editor
  split(): PageSession
  readonly readOnly: boolean
  setReadOnly(value: boolean): void
  readonly hadEditorFocus: boolean
  writer: SaveQueue
  readonly beforeChange?: PMNode
  writeTransaction(tr: Transaction, markdown: string, revision: string, protectPrevious?: boolean): Promise<string>
  flushMedia: () => Promise<void>
  playback: YoutubePlayback
  setPlaybackActive(active: boolean, tabOpen?: boolean): void
  readonly keepMounted: boolean
  flushVideoPositions: (reason?: 'backup') => Promise<boolean>
  flushHeadingFolds: () => Promise<void>
  insertWebImage: (url: string) => Promise<void>
  insertFiles: (pick: () => Promise<(ImportedImage | ImportedMedia)[]>, pos?: number) => Promise<void>
  insertConversation: (html: string, importLocal: (reference: string) => Promise<ImportedImage>, downloadExternal: boolean) => Promise<void>
}
export async function loadSession(
  api: Pick<DesktopAPI, 'readPage' | 'savePage' | 'saveYoutubePositions' | 'openLink' | 'importImage' | 'importClipboardImages'>
    & Partial<Pick<DesktopAPI, 'fetchYoutubeTitle' | 'mediaSpeed' | 'videoFrameTimes' | 'saveHeadingFolds' | 'protectPage' | 'checkpointPage' | 'attachmentDocument'>>
    & Partial<Pick<DesktopAPI, 'importMedia' | 'importLocalFiles' | 'importClipboardFiles' | 'cacheMedia' | 'cancelMediaCache' | 'finishMediaCache'>>
    & Partial<Pick<DesktopAPI, 'projectInfo' | 'pasteInNote' | 'openMarkdownFile' | 'onMarkdownFileChanged' | 'saveMarkdownFile' | 'readMarkdownDraft' | 'writeMarkdownDraft' | 'openMediaInDefaultApp' | 'showInFolder' | 'copyAttachmentPath' | 'changeAttachmentFile'>>
    & Partial<Pick<DesktopAPI, 'copyNoteImage' | 'readAnimation' | 'readDocument' | 'cancelDocumentRead' | 'exportNoteImage' | 'saveMedia' | 'prepareCompatibleVideo' | 'releaseCompatibleVideo'>>,
  id: string,
  { markdownTyping, leadingSpacePreferences, listFormat, pageFont, listMarkersByLevel, autoRenumberFollowing, mediaPreferences, getHighlightColor, foldPreferences, openLinksOnClick, openDestination, editWebsiteLink, editMarkdown, expandedCard, setExpandedCard, showPage, ...shortcuts }: ShortcutOptions & {
    editMarkdown?: DocumentViewOptions['editMarkdown']
    markdownTyping?: TypingPreferences
    leadingSpacePreferences?: () => LeadingSpacePreferences | undefined
    getHighlightColor?: () => string | undefined
    foldPreferences?: () => FoldPreferences | undefined
    listFormat?: () => ListFormat
    pageFont?: () => string
    listMarkersByLevel?: () => boolean
    autoRenumberFollowing?: () => boolean
    mediaPreferences: () => Pick<Preferences, 'includeImageSourceLink' | 'resumeYoutubeOnReturn'> &
      Partial<Pick<Preferences, 'autoLinkWebUrls' | 'rememberMediaSpeed' | 'pasteWebsiteCards' | 'pastePdfCards' | 'pasteYoutubeCards' | 'fetchYoutubeTitleOnInsert' | 'localAnimationMode' | 'webAnimationMode' | 'localMediaMode' | 'webMediaMode'
        | 'showLocalVideoThumbnails' | 'showWebVideoThumbnails' | 'previewPdf' | 'previewMarkdown' | 'previewText' | 'previewAseprite'
        | 'markdownAutoEdit' | 'markdownAutoSaveLinked' | 'shortcuts' | 'keepPdfOpen' | 'pdfResume' | 'keepWebsiteOpen' | 'keepVideoPlaying' | 'keepYoutubePlaying' | 'keepAnimationPlaying' | 'playAnimationsOnOpen'>>
    openLinksOnClick?: () => boolean
    editWebsiteLink?: WebsiteViewOptions['editLink']
    openDestination?: (target: LibraryDestination, pos: number) => void
    expandedCard?: () => string | null
    setExpandedCard?: (key: string | null) => void
    showPage?: () => void
  },
  report: (state: SaveState, error?: unknown) => void,
  notify: (error: unknown) => void,
  snapshot?: PageSnapshot,
): Promise<PageSession> {
  const { markdown, revision, createdAt, youtubePositions, headingFolds = [], headingFoldEnds } = snapshot ?? await api.readPage(id)
  const content = parseMarkdown(markdown)
  const positions = new VideoPositions({ ...youtubePositions }, changes => api.saveYoutubePositions(id, changes), notify)
  const precisionApi = api.mediaSpeed && api.videoFrameTimes ? {
    videoFrameTimes: api.videoFrameTimes,
    mediaSpeed: (src: string, rate?: number) => mediaPreferences().rememberMediaSpeed
      ? api.mediaSpeed!(src, rate) : Promise.resolve(null),
  } : undefined
  let readOnly = false
  const views = new Map<Editor, () => Promise<void>>()
  let beforeChange: PMNode | undefined
  const checkpointPage = api.checkpointPage
  const writer = new SaveQueue(
    revision,
    () => serializeMarkdown(owner.editor.state.doc),
    (md, rev, protect) => protect ? api.savePage(id, md, rev, true) : api.savePage(id, md, rev),
    (status, error) => {
      report(status, error)
      if (status === 'saved') {
        beforeChange = undefined
        void flushHeadingFolds().catch(notify)
      }
    },
    checkpointPage && ((md, rev) => checkpointPage(id, md, rev)),
  )
  const owner = createView()
  let queuedFolds: { revision: string } & ReturnType<typeof readPageFolds> | undefined =
    { revision, ...readPageFolds(owner.editor.state) }
  let foldWrite = Promise.resolve()
  function flushHeadingFolds() {
    const saved = writer.savedRevision
    if (!saved || !api.saveHeadingFolds || owner.editor.isDestroyed) return foldWrite
    const folds = readPageFolds(owner.editor.state)
    if (queuedFolds && ((!folds.headingFolds.length && !queuedFolds.headingFolds.length) ||
        (queuedFolds.revision === saved && queuedFolds.headingFolds === folds.headingFolds &&
          queuedFolds.headingFoldEnds === folds.headingFoldEnds))) return foldWrite
    const next = { revision: saved, ...folds }
    queuedFolds = next
    foldWrite = foldWrite.catch(() => {}).then(() => savePageFolds(api, id, saved, folds)).catch(error => {
      if (queuedFolds === next) queuedFolds = undefined
      throw error
    })
    return foldWrite
  }
  async function flushMedia() {
    await Promise.all([...views.values()].map(flush => flush()))
  }
  async function flushVideoPositions(reason?: 'backup') {
    const saved = await Promise.all([positions.flush(), ...[...views.keys()].map(view => savePlaybackPositions(view.view, reason))])
    return !saved.includes(false)
  }
  async function writeTransaction(tr: Transaction, markdown: string, revision: string, protectPrevious?: boolean) {
    const editor = owner.editor
    if (readOnly) throw Error(readOnlyMessage)
    const editable = editor.isEditable
    if (editable) editor.setEditable(false, false)
    try {
      // Let already-started pastes finish, just as when switching tabs.
      // While the write is pending, the session rejects further edits.
      await flushMedia()
      if (editor.isDestroyed || editor.state.doc !== tr.before)
        throw Error(t('A nota mudou durante a operação. Confira a versão atual antes de repetir.'))
      closeHistory(tr).setMeta(alreadySaved, true)
      if (!editor.state.applyTransaction(tr).state.doc.eq(tr.doc))
        throw Error(t('O editor não pôde aplicar a alteração.'))
      const next = await writer.writePrepared(markdown, revision, () => {
        if (!editor.isDestroyed) editor.view.dispatch(tr)
      }, protectPrevious)
      void flushHeadingFolds().catch(notify)
      return next
    } finally {
      if (editable && !readOnly && !editor.isDestroyed) editor.setEditable(true, false)
    }
  }
  return owner

  function createView(source?: Pick<PageSession, 'editor'>): PageSession {
    const playback = new YoutubePlayback({
      precisionApi,
      showPage,
      expandedCard,
      setExpandedCard,
      position: key => positions.get(key),
      savePosition: (key, seconds) => positions.set(key, seconds),
      resumeOnReturn: () => mediaPreferences().resumeYoutubeOnReturn,
      openVideo: (videoId, seconds) => {
        void api.openLink(videoURL(videoId, Math.floor(seconds))).catch(notify)
      },
    })
    const media = createMediaTransfer({
      cacheMedia: api.cacheMedia,
      cancelMediaCache: api.cancelMediaCache,
      finishMediaCache: api.finishMediaCache,
      importMedia: api.importMedia,
      importLocalFiles: api.importLocalFiles,
      importClipboardFiles: api.importClipboardFiles,
      importImage: api.importImage,
      importClipboardImages: api.importClipboardImages,
      copyNoteImage: api.copyNoteImage,
      preferences: mediaPreferences,
      notify,
    })
    let playbackActive = false
    let playbackTabOpen = false
    let keepMounted = false
    const saveMediaFile = api.saveMedia
    const copy: CopyControls = api.cacheMedia && api.cancelMediaCache ? {
      keepCopy: (pos, node) => media.keepCopy(editor.view, pos, node),
      pendingCopy: (pos, node) => media.pendingCopy(editor.view, pos, node),
    } : {}
    const extra = !!source
    const pdfReturns = new PdfReturns(() => {
      const prefs = mediaPreferences()
      return prefs.keepPdfOpen !== false && prefs.previewPdf !== false && prefs.pdfResume !== false
    })
    const editor: Editor = new Editor({
      extensions: [
        ...editorExtensions(markdownTyping, playback, notify, api.readAnimation && {
          ...copy,
          precisionApi,
          read: api.readAnimation,
          preferences: mediaPreferences,
          inBackground: () => playbackTabOpen && !playbackActive,
          openLink: url => { void api.openLink(url).catch(notify) },
          openFile: (src, name) => { void api.exportNoteImage?.(src, 'saveAs', name).catch(notify) },
        }, saveMediaFile && {
          ...copy,
          notify,
          attachmentDocument: api.attachmentDocument,
          precisionApi,
          isActive: () => playbackActive,
          isTabOpen: () => playbackTabOpen,
          preferences: mediaPreferences,
          openLink: url => { void api.openLink(url).catch(notify) },
          saveFile: (src, name) => { void saveMediaFile(src, name).catch(notify) },
          prepareCompatibleVideo: api.prepareCompatibleVideo,
          releaseCompatibleVideo: api.releaseCompatibleVideo,
        }, api.readDocument && {
          ...copy,
          pdfReturns,
          editMarkdown,
          openMarkdownFile: api.openMarkdownFile,
          markdown: api.openMarkdownFile && api.saveMarkdownFile && api.readMarkdownDraft && api.writeMarkdownDraft && {
            onMarkdownFileChanged: api.onMarkdownFileChanged,
            openMarkdownFile: api.openMarkdownFile, saveMarkdownFile: api.saveMarkdownFile,
            readMarkdownDraft: api.readMarkdownDraft, writeMarkdownDraft: api.writeMarkdownDraft,
            persist: () => writer.flush(), notify, pasteInNote: api.pasteInNote,
          },
          projectInfo: api.projectInfo,
          copyAttachmentPath: api.copyAttachmentPath,
          changeAttachmentFile: api.changeAttachmentFile && ((pos, node, action) =>
            media.replaceAttachment(editor.view, pos, node, () => api.changeAttachmentFile!(node.attrs.src, action))),
          openMediaInDefaultApp: api.openMediaInDefaultApp,
          showInFolder: api.showInFolder,
          attachmentDocument: api.attachmentDocument,
          read: api.readDocument,
          cancelRead: api.cancelDocumentRead,
          preferences: mediaPreferences,
          openLink: url => { void api.openLink(url).catch(notify) },
          saveFile: (src, name) => { void saveMediaFile?.(src, name).catch(notify) },
        }, getHighlightColor, { openLink: url => { void api.openLink(url).catch(notify) }, editLink: editWebsiteLink }),
        PlainWebLinks.configure({ enabled: mediaPreferences().autoLinkWebUrls !== false }),
        ReadingColors,
        LinkCountBadges,
        ImageCountBadges,
        LinkAvailability.configure({ openDestination }),
        PdfCitationDecoration,
        FootnoteNumbering,
        media.extension,
        ImageResize,
        SessionEditing.configure({ readOnly: () => readOnly, ownerFrozen: () => extra && !owner.editor.options.editable }),
        PreserveSelectionView,
        ListEditing.configure({ leadingSpacePreferences, listFormat, pageFont, listMarkersByLevel, autoRenumberFollowing, includeListDescendants: shortcuts.includeListDescendants }),
        SearchHighlights,
        EditorShortcuts.configure(shortcuts),
      ],
      ...(source ? { element: null, editable: !readOnly } : { content }),
      enableContentCheck: true,
      editorProps: {
        ...noteLinkProps((href, pos) => {
          if (pdfDestination(href)) return pdfWorkspace()?.show(href, pos)
          const target = libraryDestination(href)
          if (target) openDestination?.(target, pos)
          else void api.openLink(href).catch(notify)
        }, () => readOnly || !!openLinksOnClick?.()),
        handleScrollToSelection: scrollWritingColumn,
        attributes: () => ({
          'aria-label': t('Conteúdo da nota'),
          role: 'textbox',
          'aria-multiline': 'true',
          spellcheck: String(!readOnly),
          'aria-readonly': String(readOnly),
          tabindex: '0',
        }),
      },
    })
    if (source) mountSplit(editor, source.editor)
    const savedCursor = source ? undefined : cursors.get(id)
    cursors.delete(id)
    const controls = foldPreferences?.()
    if (controls) setHeadingFoldingEnabled(editor.view, controls)
    // An untouched editor also has a caret at the start. Only resume editing
    // when the user has actually focused this note or we restored such a caret.
    let hadEditorFocus = false
    if (savedCursor?.revision === revision) {
      if (savedCursor.pdfPages && savedCursor.cursor.size === editor.state.doc.content.size)
        pdfReturns.restore(editor.state.doc, savedCursor.pdfPages)
      const tr = restorePageCursor(editor.state.tr, savedCursor.cursor)
      hadEditorFocus = tr.selectionSet && savedCursor.hadEditorFocus
      editor.view.dispatch(tr)
    }
    editor.on('focus', () => { hadEditorFocus = true })
    if (!source && headingFolds.length) restoreHeadingFolds(editor.view, headingFolds, headingFoldEnds)
    editor.on('transaction', ({ transaction, appendedTransactions }) => {
      if (transaction.getMeta(splitOrigin)) return
      if (views.size > 1 && (transaction.docChanged || appendedTransactions.some(tr => tr.docChanged))) {
        for (const peer of views.keys()) {
          if (peer !== editor) reflectEdit(peer, editor.state, [transaction, ...appendedTransactions])
        }
      }
      // During edits the positions belong to a new document whose disk revision
      // is not yet known. The writer checkpoints them once its save succeeds.
      if (!extra && !transaction.docChanged && !appendedTransactions.some(tr => tr.docChanged))
        void flushHeadingFolds().catch(notify)
    })
    const titleRequests = new AbortController()
    editor.on('update', ({ transaction }) => {
      if (transaction.getMeta(alreadySaved)) return
      const pasted = transaction.getMeta('paste') === true || transaction.getMeta('uiEvent') === 'paste'
      if (pasted || isMediaTransferTransaction(transaction) || transaction.getMeta('insertYoutubeLink')) {
        const cards = takeYoutubeLinks(transaction)
        if (cards.size && api.fetchYoutubeTitle && mediaPreferences().fetchYoutubeTitleOnInsert) {
          void titleInsertedCards(editor, cards, { fetchYoutubeTitle: api.fetchYoutubeTitle }, titleRequests.signal).catch(notify)
        }
      }
      const { before } = transaction
      const empty = blankDocument(editor.state.doc)
      const protect = api.protectPage
      if (protect && !blankDocument(before) && (empty || largeRemoval(transaction, pasted))) {
        // The previous immutable document includes edits not yet sent to Main.
        beforeChange = before
        writer.markChanged(empty ? 'empty' : 'immediate', async rev => empty
          ? protect(id, serializeMarkdown(before), rev)
          : protect(id, serializeMarkdown(before), rev, 'changed'))
      } else if (empty) writer.markChanged('empty')
      else if (pasted || isMediaTransferTransaction(transaction) || blankDocument(before))
        writer.markChanged('immediate')
      else writer.markChanged()
    })
    const checkpoint = () => {
      void Promise.all([positions.flush(), !editor.isDestroyed && savePlaybackPositions(editor.view)]).catch(notify)
    }
    window.addEventListener('pagehide', checkpoint)
    editor.on('destroy', () => {
      titleRequests.abort()
      views.delete(editor)
      window.removeEventListener('pagehide', checkpoint)
      playback.destroy()
      checkpoint()
      if (extra) return
      writer.cancelScheduled()
      for (const peer of views.keys()) peer.destroy()
      const saved = writer.savedRevision
      if (saved) {
        cursors.set(id, {
          revision: saved, cursor: bookmarkPageCursor(editor.state), hadEditorFocus,
          pdfPages: pdfReturns.save(editor.state.doc),
        })
      } else {
        cursors.delete(id)
      }
    })
    views.set(editor, async () => {
      await flushMarkdown(editor.view)
      await media.flush()
    })
    return { id, editor, writer, writeTransaction, playback, createdAt, flushMedia, flushVideoPositions, flushHeadingFolds,
      split: () => createView({ editor }),
      get readOnly() { return readOnly },
      setReadOnly(value) {
        readOnly = value
        for (const peer of views.keys()) peer.setEditable(!value, false)
      },
      get beforeChange() { return beforeChange },
      get hadEditorFocus() { return hadEditorFocus },
      get keepMounted() { return keepMounted },
      setPlaybackActive(active, tabOpen = false) {
        const prefs = mediaPreferences()
        playbackActive = active
        playbackTabOpen = active || tabOpen
        playback.setActive(active, tabOpen && prefs.keepYoutubePlaying !== false)
        refreshMediaFileViews(editor.view)
        if (playbackTabOpen) refreshAnimationPlayback(editor.view)
        keepMounted = false
        if (active || !tabOpen) return
        const root = editor.view.dom
        if (prefs.keepPdfOpen === false || prefs.previewPdf === false) {
          for (const card of root.querySelectorAll('.pdf-card')) card.dispatchEvent(new Event('close-preview'))
        }
        if (prefs.keepWebsiteOpen === false) {
          for (const card of root.querySelectorAll('.website-card')) card.dispatchEvent(new Event('close-preview'))
        }
        // Unmounting EditorContent discards every NodeView. Only pin the tab's
        // editor while media is open, including a paused YouTube card whose
        // iframe is suspended until the next visit.
        keepMounted = playback.hasExpandedCard || !!root.querySelector(
          '.document-preview:not([hidden]), .website-viewport, .media-file video, [data-animation-live]')
      },
      insertWebImage: url => media.insertWebImage(editor.view, url),
      insertFiles: (pick, pos) => media.insertFiles(editor.view, pick, pos),
      insertConversation: (html, importLocal, downloadExternal) => media.insertConversation(editor.view, html, importLocal, downloadExternal) }
  }
}
