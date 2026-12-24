import { displayName } from '../shared/branding'
import { t } from '../i18n'
import { useEffectEvent } from 'react'
import { pdfDestination, type PdfFormat } from '../shared/pdf-link'
import { changeCitationFormat, exportCitationPdf } from '../editor/pdf-citation-edit'
import { pdfSelectionAt } from '../editor/pdf-card'
import { attachmentId } from '../shared/attachment-identity'
import { installPdfWorkspace, pdfWorkspace } from '../editor/pdf-workspace'
import { createPdfWorkspace } from './pdf-citations'
import { missingPdfReading } from './pdf-locations'
import { AttachmentOccurrences, type AttachmentOccurrence } from './AttachmentOccurrences'
import { useAttachmentAvailability } from './use-attachment-availability'
import { matchingCards } from './attachment-cards'
import type { AttachmentReference } from '../shared/attachment-state'
import './pdf-citations.css'
import { AboutDialog } from './AboutDialog'
import { QuickGuide } from './QuickGuide'
import { BookOpenText, Info } from 'lucide-react'
import type { PluginCatalog } from '../shared/plugins'
import { pluginRegistry } from '../plugins/registry'
import { useHeaders } from '../plugins/properties/use-headers'
import type { HeaderHandle } from '../plugins/properties/PropertyHeader'
import { builtinKinds, headerKey, type BuiltinKind, type HeaderSearch, type PropertyField } from '../shared/header-index'
import { MaterialReader, type ReaderTarget } from '../plugins/properties/MaterialReader'
import { flushPropertyPlayback } from '../plugins/properties/MediaReader'
import { sidebarPanels } from '../plugins/sidebar'
import { PluginCommands } from './PluginCommands'
import { CommandPalette, type PaletteAction } from './CommandPalette'
import { NoteTemplates, type TemplateMode, type TemplateSource } from './NoteTemplates'
import { NoteTransfer } from './NoteTransfer'
import { defaultNoteTemplate, type NoteTemplate, type NoteTemplateState, type TemplateUse } from '../shared/note-templates'
import { captureNoteTemplate, insertNoteTemplate } from '../editor/note-templates'
import { templateContent } from '../editor/template-content'
import { NightGlyph, NightMode } from './NightMode'
import { nightScopeLabels } from './palette-preferences'
import { flushSync } from 'react-dom'
import { OpenMediaCommand, OpenMediaDialog, type OpenMediaTarget } from './OpenMedia'
import { liveMedia } from '../editor/live-media'
import { ObjectSizeDialog } from './ObjectSizeDialog'
import { MediaBookmarksDialog } from './MediaBookmarksDialog'
import { configurePrecision, precisionAt, type PrecisionController } from '../editor/precision'
import { PrecisionMenuItems } from './PrecisionMenuItems'
import { markInstantLabel } from '../editor/media-bookmark-menu'
import { YoutubeStartDialog } from './YoutubeStartDialog'
import { YoutubeTitleDialog } from './YoutubeTitleDialog'
import { YoutubeTitleBatchDialog } from './YoutubeTitleBatchDialog'
import { youtubeRestartLabel } from '../editor/youtube-start'
import { ImageEditDialog } from './ImageEditDialog'
import { contextMediaOccurrences, mediaAtTarget, selectedMediaUnderPointer, type MediaOccurrence } from '../editor/media-actions'
import { EditPreviewLinkDialog } from './EditPreviewLinkDialog'
import { EditorStorageIndicators, mediaReference } from './EditorStorageIndicators'
import { StorageIndicator, StorageProvider } from './StorageIndicator'
import { ContextMediaActions } from './ContextMediaActions'
import { AttachmentDialog } from './AttachmentDialog'
import { ImageTextDialog } from './ImageTextDialog'
import { OcrManager } from './OcrManager'
import { ocrNoteIds, selectedOcrFiles, type OcrScope } from './ocr-management'
import { extractedParagraph } from '../editor/image-text'
import { NoteClipboardActions } from './NoteClipboardActions'
import { PasteOptionsDialog, PasteOptionsMenu } from './PasteOptions'
import type { PasteOptions } from '../editor/paste-settings'
import { requestPaste } from '../editor/paste-request'
import type { PastePreview } from '../editor/paste-preview'
import { pending } from '../editor/pending-list'
import { LinkLibrary, type LinkLookup } from './LinkLibrary'
import { LinkRecoveryDialog, canRestoreHere, type RecoveryAction, type RecoveryRequest } from './LinkRecoveryDialog'
import { LinkReview, reviewLinks, type RenamedNote, type RenameReview } from './LinkReview'
import { RemovalReferences } from './RemovalReferences'
import { applyLinkRepair, updateLinkLabel, validateRepairSource } from './link-repair'
import { linkSource, unlinkOccurrence } from './link-actions'
import { OrphanNotes } from './OrphanNotes'
import { TagGlyph } from './TagGlyph'
import { readOnlyMessage } from '../shared/read-only'
import { focusPaneSelection, focusSelection, restoreExpandedCard } from '../editor/selection-focus'
import { PageTags, TagEntry, TagNotes, type TagForm } from './PageTags'
import { TagManager } from './TagManager'
import { TypingTags } from './TypingTags'
import { TypingMath } from './TypingMath'
import { MathDialog, MathMenu } from './MathDialog'
import { mathDraft, typedMathDraft, saveMath, formatMath, type MathDraft } from '../editor/math-commands'
import { configureMath, pauseMathGraphs, type MathAction } from '../editor/math-node'
import { setInlineTagCatalog } from '../editor/inline-tag'
import { useLibraryTags } from './use-library-tags'
import { linkNoteParent } from '../shared/link-note-folder'
import { linkFeedback, setLinkTargets, type LinkTargets } from '../editor/link-availability'
import { resolveOccurrence, type LibraryOccurrence } from '../shared/link-occurrences'
import { documentLinks, linkDraftRevision } from '../editor/link-occurrences'
import { cloneElement, Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { EditorContent } from '@tiptap/react'
import { NodeSelection, Selection, TextSelection, type SelectionBookmark, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import { insertTableText } from '../editor/table-clipboard'
import { TablePasteMenu } from './TablePasteMenu'
import { TableTextDialog } from './TableTextDialog'
import {
  ArrowDown,
  ArrowDownAZ,
  History as HistoryIcon,
  Highlighter,
  BookmarkPlus,
  Link2,
  Link2Off,
  RotateCcw,
  RefreshCw,
  CornerUpLeft,
  Crop,
  ArrowUp,
  PanelLeft,
  PanelRight,
  AlignCenter,
  PanelTop,
  Sigma,
  BookOpen,
  CircleAlert,
  CircleCheck,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Command,
  Copy,
  Eraser,
  Files,
  ImageDown,
  Globe,
  HardDrive,
  Maximize,
  ExternalLink,
  FilePlus2,
  LayoutTemplate,
  FolderInput,
  FolderOpen,
  FileInput,
  FileOutput,
  FolderPlus,
  Keyboard,
  LibraryBig,
  ListTree,
  Link,
  Moon,
  MoreHorizontal,
  PanelLeftOpen,
  PanelsTopLeft,
  SquarePlus,
  Palette,
  Puzzle,
  Pencil,
  Save,
  Scan,
  Search,
  ScanText,
  Settings2,
  ListChecks,
  SquarePlay,
  Star,
  Sun,
  Table2,
  Trash2,
  FileClock,
  ArchiveRestore,
  Type,
  Undo2,
  Redo2,
  Replace,
  X,
} from 'lucide-react'
import type { BackupNotice, BackupStatus, LinkTargetInfo, DesktopAPI, Preferences, ReadingPosition, RecoveryEntry, SearchPeriod, SearchScope, SiblingDirection, TabSession, TrashHistory, TreeItem } from '../shared/api'
import { RecoveryDialog } from './RecoveryDialog'
import { EmergencyCopy, type Draft } from './EmergencyCopy'
import { BackupDialog, BackupPreference, BackupWarning, backupErrorMessage } from './BackupDialog'
import { PageVersions, type VersionsSource } from './PageVersions'
import { libraryDestination, noteLink, notebookLink, type LibraryAnchor, type LibraryDestination } from '../shared/note-link'
import { HeadingOutline } from './HeadingOutline'
import { documentAnchors, outlineHeadings, type OutlineHeading } from '../editor/heading-anchors'
import { ensureHeadingLink, jumpToHeading, listPageHeadings } from './heading-links'
import { ensureTableLink, jumpToTable, tableAnchorPosition } from './table-links'
import { webAddress } from '../shared/web-links'
import { embedPreferences } from '../shared/embed-preferences'
import { isOCRImage } from '../shared/image-asset'
import { FIND_LIMITS } from '../shared/find-apply'
import { MAX_RECENT_ITEMS, MAX_RECENTLY_CLOSED_TABS } from '../shared/api'
import { formatPageDate } from '../shared/page-date'
import { pageLayoutFor, readingLayout } from '../shared/reading-layout'
import { namesakeLabels, MAX_NOTEBOOK_DEPTH, notesInNotebook, selectionRoots, validateMoveMany } from '../shared/tree'
import { orderOpenTabs, type TabOrder } from '../shared/tab-order'
import { addFavoriteTargets, createFavoriteFolder, favoriteFolderPaths, favoritesInTreeOrder, type FavoriteEntry } from '../shared/favorites'
import { actionLabels, isFunctionKey, shortcutHint, type ShortcutId } from '../editor/shortcut-map'
import { formatLabels } from '../editor/format-defaults'
import { currentTable } from '../editor/selected-table'
import { ShortcutDialog } from './ShortcutDialog'
import { keyboardAction, runDocumentHistory, runEditorAction } from '../editor/shortcuts'
import { selectionHistoryAction } from '../editor/selection-history'
import { editorMatches } from '../editor/search'
import { closeInternalSearch } from '../editor/document-search'
import { headingSectionsFromLevel, readHeadingFolds, restoreHeadingFolds, revealHeadingPosition,
  setHeadingFoldingEnabled, setSubheadingFolds, subheadingFolds } from '../editor/heading-fold'
import { copySelectedImage } from '../editor/copy-image'
import { copyWholeTable } from '../editor/copy-table'
import { videoURL, youtubeCardAttrs, youtubeId } from '../editor/schema'
import { youtubeLinkCard } from '../editor/youtube-title'
import { applyContextHighlight, applyTextColor, textColorTarget } from '../editor/text-color'
import { rememberTextColor } from '../shared/text-colors'
import { noteLinkAtSelection, noteLinkFromTarget } from '../editor/note-links'
import { setWebAutoLinkEnabled } from '../editor/plain-web-links'
import { canConvertTextToWebLinks, canConvertWebLinksToText, convertTextToWebLinks, convertWebLinksToText } from '../editor/selection-web-links'
import { linkedPreview, restorePreviewLink, showLinkedMedia } from '../editor/linked-media'
import { refreshTaskMarkerHints } from '../editor/task-marker-gap'
import { clickedMarker, editOrdinalAt, hasPickedMarkers, hasSelection, pickedLinePositions, selectedLines } from '../editor/line-selection'
import { refreshAnimationViews } from '../editor/animated-image-view'
import { setSelectedImageInfo } from '../editor/image-properties'
import { mountMoveHandle } from '../editor/move-handle'
import { moveHistory } from '../editor/move-history'
import { SelectionIndicator } from './SelectionIndicator'
import { showUnfocusedSelection } from './selection-highlight'
import { hasSelectedLines } from './selection-transfer'
import { mediaCardTime, refreshMediaFileViews, seekMediaCard } from '../editor/media-file-view'
import { refreshDocumentViews } from '../editor/document-file'
import { browserTooltip, fullscreenTooltip, previewLinkTooltip } from '../editor/card-fullscreen'
import { documentFormat, isLocalPdf } from '../shared/document-file'
import { canShowInFolder } from '../shared/project-file'
import { parseDocument, serializeMarkdown } from '../editor/codec'
import { anchorAt, Dialog, MenuItem, Popup, Tool, type Anchor } from './Controls'
import { surfaceRef } from './motion'
import { Library, describeItems, notebookPath, siblings, trail, type DropMode, type TreeAction } from './Library'
import { useLibrarySwitcher } from './LibrarySwitcher'
import { Favorites } from './Favorites'
import { FootnoteDialog, type FootnoteDialogValue } from './FootnoteDialog'
import { FootnoteIcon, FootnoteSection } from './FootnoteSection'
import { copyFootnoteToPage } from './footnote-copies'
import { readPageForEdit, writePageEdit } from './page-edit'
import { canInsertFootnote, footnotesIn } from '../editor/footnotes'
import { AddToFavoritesDialog } from './AddToFavoritesDialog'
import { FindBar, type FindBarHandle, type SearchTarget } from './FindBar'
import { FindApplyWorkspace, type FindApplyInitial } from './FindApplyWorkspace'
import { TrashDialog } from './TrashDialog'
import { countLibrarySelection, describeItemCounts, libraryActionMessage } from './library-action-summary'
import { useLibraryNotices } from './LibraryNotices'
import { SiblingSortDialog, type SiblingSortTarget } from './SiblingSortDialog'
import { LibraryAppearance } from './LibraryIcon'
import { TreeIconColorDialog } from './TreeIconColorDialog'
import { PageEmbedDialog } from './PageEmbedDialog'
import { WorkspaceDialog, type Form, type DialogValues } from './WorkspaceDialog'
import { LinkComposer, type LinkForm } from './LinkComposer'
import { Toolbar } from './Toolbar'
import { MarkdownToolbarHost } from './MarkdownToolbarHost'
import { flushMarkdown } from '../editor/markdown-session'
import { MarkdownFileEditor, type MarkdownGuard, type MarkdownTarget } from './MarkdownFileEditor'
import { HighlightMenu, TextColorMenu } from './TextColorMenu'
import { InsertTableDialog, TableActions, TableExpandActions, TableMergeActions, TableParagraphActions, editorContextAt, type ContextMarker } from './TableControls'
import { tableExpandAt, type TableExpansion } from '../editor/table-expand'
import { selectedTablePositions, TableGroupSelection } from '../editor/table-group-selection'
import { TableOperationDialog } from './TableOperationDialog'
import { TableMatchesDialog } from './TableMatchesDialog'
import { hasTables } from '../editor/table-matches'
import { clickedCell, type TableRequest } from '../editor/table-ranges'
import { tableAt, type TableReference } from '../editor/table-structure'
import { tableDeletion } from '../editor/table-batch'
import type { RemovalRequest } from '../editor/confirm-removal'
import { TableColorDialog } from './TableColorDialog'
import { PasteTableDialog } from './PasteTableDialog'
import { OrganizeLinesDialog } from './OrganizeLinesDialog'
import { OutlineTableDialog } from './OutlineTableDialog'
import { prepareOutlineTable, type OutlineTableSource } from '../editor/outline-table'
import { TaskCheckboxAction } from './TaskCheckboxAction'
import { ReadingPage } from './ReadingLayout'
import type { LayoutControls } from './PageLayoutPanel'
import { captureZoomAnchor, usePageZoomInput } from './usePageZoomInput'
import { captureReadingPosition, positionLinkOccurrence, positionSearchResult, restoreReadingPosition } from './reading-position'
import { refreshListFormat, removeLineMarkers } from '../editor/lists'
import { isMediaHead, MAX_INDENT_LEVEL } from '../editor/list-depth'
import { STANDARD_LIST_FORMAT } from '../shared/list-format'
import { paneActions, SplitHeader, splitDirections } from './SplitHeader'
import { SplitWorkspace } from './SplitWorkspace'
import { canIsolate, initialLayout, isolatedLayout, MAX_PANES, removeLeaf, splitLeaf, type SplitDirection, type SplitLayout } from './split-layout'
import { splitColor } from './split-color'
import { TabStrip, type TabCloseMode } from './TabStrip'
import type { TabCountChoice } from './tab-count'
import { NavigationControls } from './NavigationControls'
import { PageHistory, type HistoryCommand } from './PageHistory'
import { loadSession, type PageSession } from './PageSession'
import { PageName, PageNameField, type PageNameHandle } from './PageName'
import type { SaveState } from './SaveQueue'
import { FormatScopeDialog } from './FormatScopeDialog'
import { InsertFilesDialog } from './InsertFilesDialog'
import { formatPages, formatSummary, undoPageFormatting, type FormatOperation, type FormatResult, type FormatScope } from './format-pages'

type Pane = { id: number; pageId: string; tab: PageSession }
type Workspace = {
  layout: SplitLayout
  panels: Pane[]
  isolation?: { pageId: string; layout: SplitLayout }
}
type NoteOccurrence = LibraryOccurrence | AttachmentOccurrence
type BookmarkTarget = {
  card: MediaOccurrence
  seconds: number
  frame?: number
  frameTrack?: PrecisionController['frameTrack']
}
type PdfTarget = { ref: AttachmentReference; property: boolean; mark: string; page: number }
type MenuState = { bookmark?: BookmarkTarget; missingAnchor?: boolean; linkInfo?: LinkTargetInfo | null; name: string; at: Anchor; keyboard?: boolean; targets?: TreeItem[]; source?: TreeItem; href?: string | null; textLink?: boolean; sourceHref?: string; mediaElement?: Element; footnoteId?: string; math?: MathDraft; marker?: ContextMarker; tableReference?: TableReference; tableTrigger?: HTMLButtonElement; expansion?: TableExpansion; paste?: PastePreview; moveTarget?: Selection }
type FootnoteDraft = {
  mode: 'insert' | 'copy' | 'edit'; pageId: string; id: string
  initialText: string; excerpt: string; pos: number; completed: Set<string>; savedText?: string
}
type AppForm = Form | LinkForm | { type: 'linkRecovery'; request: RecoveryRequest } | { type: 'linkReview'; rename?: RenameReview } | { type: 'orphanNotes' } | { type: 'pluginCommands' } | { type: 'shortcuts' } | { type: 'insertTable' } | { type: 'insertFiles'; pageId: string } |
  { type: 'guide' } |
  { type: 'createPendingNote'; name: string; destination: string; skipNext?: boolean; confirm(skipNext: boolean): void } |
  { type: 'about' } |
  { type: 'commandPalette'; origin: Element | null; current(): boolean } |
  { type: 'versions'; source: VersionsSource; naming: boolean } |
  { type: 'math'; pageId: string; draft: MathDraft } |
  { type: 'noteTransfer'; direction: 'import' | 'export'; target?: TreeItem } |
  { type: 'noteTemplates'; mode: TemplateMode; initial: NoteTemplateState; source?: TemplateSource;
    destination?: TreeItem; path: string; current(): boolean } |
  { type: 'tableOperation'; pageId: string; request: TableRequest } |
  { type: 'tableMatches'; pageId: string; tablePos?: number } |
  { type: 'removeObjects'; pageId: string; title: string; summary: string; action: string; run: () => void;
    singleMedia: boolean; skipNext?: boolean } |
  { type: 'tableColors'; pageId: string } | { type: 'pasteTable'; pageId: string; text?: string } |
  { type: 'tableText'; pageId: string; table: PMNode } |
  { type: 'customPaste'; pageId: string; preview: PastePreview } |
  { type: 'organizeLines'; pageId: string } |
  { type: 'outlineTable'; pageId: string; source: OutlineTableSource } |
  { type: 'pageEmbed'; page: TreeItem } |
  { type: 'openMedia'; pageId?: string } |
  { type: 'ocr'; scope: OcrScope } |
  { type: 'objectSize'; pageId: string; cards: MediaOccurrence[] } |
  { type: 'youtubeStart'; pageId: string; card: MediaOccurrence } |
  { type: 'youtubeTitle'; pageId: string; card: MediaOccurrence; lookup?: Promise<string | null> } |
  { type: 'youtubeTitleBatch' } |
  ({ type: 'mediaBookmarks'; pageId: string; mode: 'add' | 'list' } & BookmarkTarget) |
  { type: 'editImage'; pageId: string; item: MediaOccurrence } |
  { type: 'attachment'; pageId: string; item: MediaOccurrence; copy: boolean } |
  { type: 'imageText'; pageId: string; item: MediaOccurrence } |
  { type: 'previewLink'; pageId: string; card: MediaOccurrence; visitedUrl?: string } |
  { type: 'sort'; target: SiblingSortTarget } | { type: 'iconColor'; targets: TreeItem[] } | TagForm
type SearchRequest = { scope: 'page' | 'library'; serial: number; folderId: string | null; tagId?: string; header?: HeaderSearch }
type LinkVisit = {
  source: string
  sourcePane?: number
  destination: string
  pos: number
  revision: string | null
  reading: ReadingPosition
}
type OpenPageOptions = {
  storedCopy?: boolean
  notebook?: string
  /** Only user visits count towards the history of recently opened notes. */
  recordVisit?: boolean
  newTab?: boolean
  historyTarget?: { index: number | undefined; occupant?: string }
  tabIds?: string[]
  closed?: string[]
  focusEditor?: boolean
  resumeEditingFrom?: Element | null
  search?: SearchTarget
  occurrence?: NoteOccurrence
  mediaTarget?: OpenMediaTarget
  pdf?: PdfTarget
  anchor?: LibraryAnchor
  fromLinkAt?: number
  returnTo?: LinkVisit
}
type TabBatchOptions = { preferredPageId?: string | null; recordVisit?: boolean; background?: boolean }

function returnToLinkPosition(tab: PageSession, visit: LinkVisit) {
  const { view } = tab.editor
  const { state } = view
  restoreExpandedCard(view)
  if (visit.revision !== tab.writer.savedRevision || visit.pos > state.doc.content.size ||
    !state.selection.empty || pickedLinePositions(state).length) return
  revealHeadingPosition(view, visit.pos)
  view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(visit.pos))))
}

function contextLinks(tab: PageSession, target?: EventTarget | null) {
  const { view } = tab.editor
  const media = mediaAtTarget(view, target)
  const element = media && view.nodeDOM(media.from)
  // Take a snapshot before playback advances while the menu is open.
  let bookmark: BookmarkTarget | undefined
  const precision = element instanceof HTMLElement ? precisionAt(element)?.controller : undefined
  const track = precision?.kind === 'animation' ? precision.state() : undefined
  const animation = track && !track.unavailable ? track : undefined
  if (media && element instanceof HTMLElement && (animation || ['youtubeCard', 'mediaFile'].includes(media.node.type.name))) {
    const seconds = media.node.type.name === 'youtubeCard' ? tab.playback.cardTime(element) :
      animation ? animation.seconds : mediaCardTime(element)
    bookmark = { card: { pos: media.from, node: media.node }, seconds,
      frame: animation?.frame, frameTrack: precision?.frameTrack }
  }
  const marked = media?.node.marks.find(mark => mark.type.name === 'link')?.attrs.href
  const video = media?.node.type.name === 'youtubeCard' ? videoURL(media.node.attrs.videoId, media.node.attrs.start) : undefined
  const href = marked || video || (target === undefined ? noteLinkAtSelection(view.state) : noteLinkFromTarget(target))
  const source: string | undefined = media?.node.attrs.sourceUrl || media?.node.attrs.src
  const sourceHref = source && webAddress(source) ? source : undefined
  return {
    href: href || sourceHref,
    textLink: !!href && !media,
    sourceHref: href && href !== sourceHref ? sourceHref : undefined,
    mediaElement: element instanceof Element ? element : undefined,
    bookmark,
  }
}

function copyTargetAt(view: EditorView, target: EventTarget) {
  const { state } = view
  if (!state.selection.empty || pickedLinePositions(state).length) return state.selection.getBookmark()
  const media = mediaAtTarget(view, target)
  if (!media) return null
  if (media.node.isInline) return TextSelection.create(state.doc, media.from).getBookmark()
  if (isMediaHead(media.$from.parent, media.$from.index()))
    return TextSelection.create(state.doc, media.$from.start() + 1).getBookmark()
  return media.getBookmark()
}

function selectOpenMedia(tab: PageSession, { element, resume }: OpenMediaTarget, area: HTMLElement | null) {
  const { view } = tab.editor
  // Resolve the actual occurrence after opening the tab. Another attachment
  // with the same file name or URL may sit next to the requested one.
  const media = mediaAtTarget(view, element)
  if (!media || view.nodeDOM(media.from) !== element)
    throw Error(t('A mídia já saiu desta nota. Consulte as mídias abertas novamente.'))
  revealHeadingPosition(view, media.from)
  focusSelection(view)
  tab.editor.chain().setNodeSelection(media.from).scrollIntoView().run()
  if (resume && !document.hidden) {
    // Activation refreshes the available controls and can recreate the YouTube iframe.
    const item = liveMedia(view, tab.playback).find(row => row.element === element)
    if (item?.kind === 'youtube') tab.playback.resumeInNote(element)
    else item?.resume?.()
  }
  if (area) return positionLinkOccurrence(area, view)
}
function selectNoteOccurrence(tab: PageSession, occurrence: NoteOccurrence, area: HTMLElement | null) {
  const editor = tab.editor
  let match: { from: number; to: number }
  if ('href' in occurrence) {
    const revision = occurrence.revision?.startsWith('draft:') ? linkDraftRevision(editor.state.doc) : tab.writer.savedRevision
    const link = resolveOccurrence(documentLinks(editor.state.doc), occurrence, revision)
    if (!link) throw Error(t('Esta ocorrência foi alterada. Consulte os links novamente.'))
    match = link
  } else {
    const cards = matchingCards(tab, occurrence)
    const card = cards[occurrence.index]
    if (card?.pos === undefined || cards.length !== occurrence.repetitions || card.pos !== occurrence.pos || card.heading !== occurrence.heading)
      throw Error(occurrence.kind === 'pdf' ? t('Esta ocorrência do PDF mudou. Abra a lista novamente.')
        : t('Esta ocorrência da mídia mudou. Abra a lista novamente.'))
    match = { from: card.pos, to: card.pos + 1 }
  }
  revealHeadingPosition(editor.view, match.from)
  const node = editor.state.doc.nodeAt(match.from)
  focusSelection(editor.view)
  const chain = editor.chain()
  if (node?.isAtom && !node.isText && node.nodeSize === match.to - match.from) chain.setNodeSelection(match.from)
  else chain.setTextSelection({ from: match.from, to: match.to })
  chain.scrollIntoView().run()
  if (area) return positionLinkOccurrence(area, editor.view)
}
function selectSearchResult(session: PageSession, { term, imageSrc, pdfSrc, pdfPage, kinds, occurrence, property }: SearchTarget) {
  const { view } = session.editor
  if (property) {
    restoreExpandedCard(view)
    const row = view.dom.closest('.paper-scroll')?.querySelector<HTMLElement>(`.note-property[data-search-field="${CSS.escape(property)}"]`)
    if (!row) return
    row.querySelector<HTMLButtonElement>('.property-glyph')?.focus({ preventScroll: true })
    return positionSearchResult(view, row)
  }
  if (pdfSrc && pdfPage) {
    let position: number | undefined
    view.state.doc.descendants((node, pos) => {
      if (position === undefined && node.type.name === 'documentFile' && node.attrs.src === pdfSrc) position = pos
    })
    if (position !== undefined) {
      revealHeadingPosition(view, position)
      const card = view.nodeDOM(position)
      if (card instanceof HTMLElement) {
        card.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        card.dispatchEvent(new CustomEvent('pdf-open-search', { detail: { page: pdfPage, query: term } }))
        return positionSearchResult(view, card)
      }
    }
    return
  }
  if (imageSrc) {
    let imagePos: number | undefined
    session.editor.state.doc.descendants((node, pos) => {
      if (imagePos !== undefined) return false
      if (node.type.name === 'image' && node.attrs.src === imageSrc) imagePos = pos
    })
    if (imagePos !== undefined) {
      revealHeadingPosition(view, imagePos)
      session.editor.chain().setNodeSelection(imagePos).scrollIntoView().run()
      return positionSearchResult(view)
    }
    return
  }
  const first = editorMatches(session.editor.state.doc, term, kinds, occurrence)[0]
  if (first) {
    revealHeadingPosition(view, first.from)
    const chain = session.editor.chain()
    if (first.card) chain.setNodeSelection(first.from)
    else chain.setTextSelection(first)
    chain.scrollIntoView().run()
    return positionSearchResult(view)
  }
}

function pageInNotebook(tree: TreeItem[], notebookId: string, lastVisited?: string) {
  const pages = siblings(tree, notebookId).filter((item) => item.kind === 'page')
  return (pages.find((item) => item.id === lastVisited) ?? pages[0])?.id ?? null
}

function selectedNoteIds(tree: TreeItem[], targets: TreeItem[]) {
  // A selected notebook must neither hide explicitly selected notes nor add its other children.
  const ids = targets.filter(node => node.kind === 'page').map(node => node.id)
  return ids.length > 1 ? selectionRoots(tree, ids).map(node => node.id) : ids
}

function pageZoomFor(prefs: Preferences | null, pageId?: string) {
  const local = pageId ? prefs?.pageZoomOverrides[pageId] : undefined
  return local ?? prefs?.pageZoom ?? readingLayout.pageZoom.initial
}

const stateText: Record<SaveState, string> = {
  saved: t('Salvo'),
  saving: t('Salvando…'),
  slow: t('Gravação demorada'),
  pending: t('Alterações pendentes'),
  failed: t('Falha ao salvar'),
}
const imageTextStatus = {
  reading: t('Reconhecendo o texto da imagem…'),
  copied: t('Texto da imagem copiado.'),
  empty: t('Nenhum texto legível encontrado na imagem.'),
}
export function App({ api }: { api: DesktopAPI }) {
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const prefRef = useRef<Preferences | null>(null)
  const includeListDescendants = useCallback(() => prefRef.current?.includeListDescendants ?? true, [])
  const pendingPrefs = useRef<Promise<void>>(Promise.resolve())
  const [items, setItems] = useState<TreeItem[]>([])
  const [lastTabSession, setLastTabSession] = useState<TabSession | null>(null)
  const canRestoreLastSession = useMemo(() => {
    if (prefs?.restoreTabsOnStartup || !lastTabSession?.pageIds.length) return false
    const previousIds = new Set(lastTabSession.pageIds)
    return items.some(item => item.kind === 'page' && previousIds.has(item.id))
  }, [items, lastTabSession, prefs?.restoreTabsOnStartup])
  const [session, setSession] = useState<PageSession | null>(null)
  const [undoNotice, setUndoNotice] = useState<{ session: PageSession; doc: Transaction['doc']; message: string } | null>(null)
  const active = useRef<PageSession | null>(null)
  // The tab strip always navigates the primary pane. Keyboard, toolbar and
  // editing commands follow focus, even when several views show the same note.
  const navigationTab = useRef<PageSession | null>(null)
  const primary = navigationTab.current
  const [workspace, setWorkspace] = useState<Workspace>({ layout: initialLayout, panels: [] })
  const currentWorkspace = useRef(workspace)
  const { panels, isolation } = workspace
  const visibleLayout = isolation?.layout ?? workspace.layout
  const splitLimit = panels.length >= MAX_PANES - 1
  const sessions = useRef(new Map<string, PageSession>())
  function updateWorkspace(next: Workspace) {
    currentWorkspace.current = next
    setWorkspace(next)
  }
  function arrangePanels(layout: SplitLayout) {
    if (workspace !== currentWorkspace.current || locked.current) return
    updateWorkspace(isolation
      ? { ...workspace, isolation: { ...isolation, layout } }
      : { ...workspace, layout })
  }
  const pendingPaneScroll = useRef(new Map<PageSession, { top: number; left: number }>())
  const linkEditContext = useMemo(() => ({ api, sessions: sessions.current }), [api])
  const paperScroll = useRef<HTMLElement>(null)
  const stopReadingAlignment = useRef<(() => void) | undefined>(undefined)
  const closingReading = useRef<ReadingPosition | undefined>(undefined)
  const zoomAnchor = useRef<ReturnType<typeof captureZoomAnchor>>(null)
  const pageName = useRef<PageNameHandle>(null)
  const newPageName = useRef<PageNameHandle>(null)
  const [namingPage, setNamingPage] = useState<string | null>(null)
  const focusEditorOnMount = useRef(false)
  const resumedFromTree = useRef<PageSession | null>(null)
  const restoreCaretOnFocus = useRef(false)
  const searchOnMount = useRef<SearchTarget | undefined>(undefined)
  const [linkVisits, setLinkVisits] = useState<LinkVisit[]>([])
  const pageHistory = useRef(new PageHistory())
  const [navigation, setNavigation] = useState(() => pageHistory.current.snapshot())
  const [pendingTabs, setPendingTabs] = useState<{ ids: string[]; count: number; options: TabBatchOptions } | null>(null)
  const anchorOnMount = useRef<LibraryAnchor | undefined>(undefined)
  const returnOnMount = useRef<LinkVisit | undefined>(undefined)
  const locked = useRef(false)
  const [activity, setActivity] = useState<'busy' | 'navigation' | null>(null)
  const busy = activity !== null
  const switchingPage = activity === 'navigation'
  const [selected, setSelected] = useState<string[]>([])
  function followPage(id: string | null) {
    setSelected(current => current.length > 1 ? [...current] : id ? [id] : [])
  }
  const pendingReveal = useRef<{ id: string; target: 'tree' | 'tab'; focusRow?: boolean; group?: ReadonlySet<string> } | null>(null)
  const focusAfterRemoval = useRef(false)
  const scrollAfterStep = useRef<string | undefined>(undefined)
  const queuedActions = useRef<Array<() => Promise<void>>>([])
  const latestTree = useRef<TreeItem[]>([])
  function replaceTree(tree: TreeItem[]) {
    latestTree.current = tree
    setItems(tree)
    // An ordinary "Nova nota" can also fulfill a reservation. Forget the
    // pending state now so deleting the new page never offers to recreate it.
    const reserved = prefRef.current?.pendingNoteLinks
    if (reserved && Object.keys(reserved).length && tree.some(item => reserved[item.id])) {
      const pendingNoteLinks = { ...reserved }
      for (const item of tree) delete pendingNoteLinks[item.id]
      applyPreferences({ pendingNoteLinks })
    }
    if (pageHistory.current.removeMissing(new Set(tree.filter(node => node.kind === 'page').map(node => node.id)))) {
      setNavigation(pageHistory.current.snapshot())
    }
  }
  const [status, setStatus] = useState<SaveState>('saved')
  const saveDelayed = status === 'slow'
  useEffect(() => {
    if (!saveDelayed) return
    api.setSaveDelayed(true)
    return () => api.setSaveDelayed(false)
  }, [api, saveDelayed])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [preferenceWarning, setPreferenceWarning] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [importNotice, setImportNotice] = useState('')
  const [imageCopy, setImageCopy] = useState<keyof typeof imageTextStatus | null>(null)
  useEffect(() => {
    if (!imageCopy || imageCopy === 'reading') return
    const timer = window.setTimeout(() => setImageCopy(null), 6000)
    return () => window.clearTimeout(timer)
  }, [imageCopy])
  const [formatOperation, setFormatOperation] = useState<FormatOperation | null>(null)
  const [formatProgress, setFormatProgress] = useState('')
  const [formatResult, setFormatResult] = useState<(FormatResult & { undone?: boolean }) | null>(null)
  const [linkLookup, setLinkLookup] = useState<LinkLookup | null>(null)
  const mediaOnMount = useRef<OpenMediaTarget | undefined>(undefined)
  const pdfOnMount = useRef<PdfTarget | undefined>(undefined)
  const pdfVisit = useRef<AbortController | undefined>(undefined)
  const occurrenceOnMount = useRef<NoteOccurrence | undefined>(undefined)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [favoriteLocation, setFavoriteLocation] = useState<{ entryId?: string; serial: number } | null>(null)
  const [favoriteTargets, setFavoriteTargets] = useState<TreeItem[] | null>(null)
  const [footnoteDraft, setFootnoteDraft] = useState<FootnoteDraft | null>(null)
  const savingFootnotes = useRef(false)
  const pendingLinkEdits = useRef(0)
  const favoriteWrites = useRef(Promise.resolve())
  const [outlinePage, setOutlinePage] = useState<string | null>(null)
  const [form, setForm] = useState<AppForm | null>(null)
  const [markdownTarget, setMarkdownTarget] = useState<MarkdownTarget>()
  const markdownGuard = useRef<MarkdownGuard>(null)
  const [renamedNote, setRenamedNote] = useState<RenamedNote>()
  const attachmentPosition = useRef<number | null>(null)
  const contextCopyTarget = useRef<SelectionBookmark | null>(null)
  const mathContextTarget = useRef<Element | null>(null)
  const [formError, setFormError] = useState('')
  const [find, setFind] = useState<SearchRequest | null>(null)
  const findBar = useRef<FindBarHandle>(null)
  const [findApply, setFindApply] = useState<(FindApplyInitial & { serial: number }) | null>(null)
  const [trashOpen, setTrashOpen] = useState(false)
  const [trashHistory, setTrashHistory] = useState<TrashHistory>({ undoTokens: [], itemCount: 0 })
  const updateTrashCount = useCallback((itemCount: number) => {
    setTrashHistory(history => history.itemCount === itemCount ? history : { ...history, itemCount })
  }, [])
  const { libraryNotices, notifyLibraryAction } = useLibraryNotices(prefs?.showActionNotices ?? false,
    trashOpen ? null : trashHistory.undoTokens, token => runTrashHistory('undo', token), trashOpen ? undefined : showInTree)
  const [trashFocus, setTrashFocus] = useState<string>()
  const [recoveries, setRecoveries] = useState<RecoveryEntry[] | null>(null)
  const [backupOpen, setBackupOpen] = useState(false)
  const [backupNotice, setBackupNotice] = useState<BackupNotice | null>(null)
  const [backupFailure, setBackupFailure] = useState('')
  const [unavailableFolder, setUnavailableFolder] = useState<BackupStatus | null>(null)
  const [emptyNotebook, setEmptyNotebook] = useState<string | null>(null)
  const [catalog, setCatalog] = useState<PluginCatalog>({ packages: [], errors: [] })
  const plugins = useMemo(() => pluginRegistry(catalog, prefs?.plugins ?? {}), [catalog, prefs?.plugins])
  const [indentLimitPage, setIndentLimitPage] = useState<string | null>(null)
  const onIndentLimit = useCallback(() => setIndentLimitPage(active.current?.id ?? null), [])
  const [width, setWidth] = useState<number | null>(null)
  // Keep the restored workspace still while the initial note and its tree load.
  const [panelWasCollapsed, setPanelWasCollapsed] = useState(false)
  useEffect(() => {
    if (prefs?.panelCollapsed) setPanelWasCollapsed(true)
  }, [prefs?.panelCollapsed])
  const editor = session?.editor ?? null
  const readOnly = session?.readOnly === true
  useLayoutEffect(() => {
    if (!undoNotice) return
    const clear = () => setUndoNotice(null)
    if (session !== undoNotice.session || session.editor.state.doc !== undoNotice.doc) return clear()
    const editor = session.editor
    const timer = window.setTimeout(clear, 6000)
    editor.on('update', clear)
    return () => {
      window.clearTimeout(timer)
      editor.off('update', clear)
    }
  }, [undoNotice, session])
  useLayoutEffect(() => {
    if (!editor || !footnoteDraft || footnoteDraft.mode !== 'insert') return
    const mapPosition = ({ transaction }: { transaction: Transaction }) => {
      footnoteDraft.pos = transaction.mapping.map(footnoteDraft.pos)
    }
    editor.on('transaction', mapPosition)
    return () => { editor.off('transaction', mapPosition) }
  }, [editor, footnoteDraft])
  const choosingFiles = menu?.name === 'Opções da nota' || menu?.name === 'Opções de colagem' || form?.type === 'insertFiles'
  useLayoutEffect(() => {
    if (!choosingFiles || !editor) return
    const mapPosition = ({ transaction }: { transaction: Transaction }) => {
      if (attachmentPosition.current !== null)
        attachmentPosition.current = transaction.mapping.map(attachmentPosition.current)
      if (transaction.docChanged && contextCopyTarget.current)
        contextCopyTarget.current = contextCopyTarget.current.map(transaction.mapping)
    }
    editor.on('transaction', mapPosition)
    return () => {
      editor.off('transaction', mapPosition)
      attachmentPosition.current = null
    }
  }, [editor, choosingFiles])
  useLayoutEffect(() => {
    if (editor && !editor.isDestroyed) refreshTaskMarkerHints(editor.view)
  }, [editor, prefs?.taskCheckboxPosition, prefs?.taskMarkerReplacement])
  useLayoutEffect(() => {
    if (prefs) {
      for (const tab of [...sessions.current.values(), ...panels.map(pane => pane.tab)]) setHeadingFoldingEnabled(tab.editor.view, prefs)
    }
  }, [prefs?.showHeadingFoldControls, prefs?.foldControlsOnHover])
  useLayoutEffect(() => {
    if (!prefs) return
    for (const tab of [...sessions.current.values(), ...panels.map(pane => pane.tab)])
      setWebAutoLinkEnabled(tab.editor.view, prefs.autoLinkWebUrls !== false)
  }, [prefs?.autoLinkWebUrls])
  useEffect(() => {
    if (!indentLimitPage) return
    const clear = () => setIndentLimitPage(null)
    const timer = window.setTimeout(clear, 4000)
    editor?.on('update', clear)
    editor?.on('selectionUpdate', clear)
    return () => {
      window.clearTimeout(timer)
      editor?.off('update', clear)
      editor?.off('selectionUpdate', clear)
    }
  }, [editor, indentLimitPage])
  useEffect(() => {
    for (const tab of [...sessions.current.values(), ...panels.map(pane => pane.tab)]) refreshListFormat(tab.editor)
  }, [prefs?.listFormat, prefs?.listMarkersByLevel, prefs?.fontFamily])
  useLayoutEffect(() => {
    if (editor) refreshAnimationViews(editor.view)
  }, [editor, prefs?.localAnimationMode, prefs?.webAnimationMode])
  useLayoutEffect(() => {
    if (editor && !editor.isDestroyed) setSelectedImageInfo(editor.view, prefs?.showSelectedImageInfo === true)
  }, [editor, prefs?.showSelectedImageInfo])
  useLayoutEffect(() => {
    if (editor && !readOnly && !editor.isDestroyed && prefs?.showMoveHandles)
      return mountMoveHandle(editor, includeListDescendants, (moveTarget, at) =>
        setMenu({ name: 'Movimentação do bloco', moveTarget, at }))
  }, [editor, readOnly, includeListDescendants, prefs?.showMoveHandles])
  useLayoutEffect(() => {
    if (prefs) configurePrecision(prefs)
  }, [prefs?.mediaFrameKeys, prefs?.mediaFrameWheel])
  useLayoutEffect(() => {
    if (editor) refreshMediaFileViews(editor.view)
  }, [editor, prefs?.localMediaMode, prefs?.webMediaMode, prefs?.showLocalVideoThumbnails, prefs?.showWebVideoThumbnails])
  useLayoutEffect(() => {
    if (primary) refreshDocumentViews(primary.editor.view)
    for (const pane of panels) refreshDocumentViews(pane.tab.editor.view)
  }, [primary, panels, prefs?.readOnlyPageIds, prefs?.previewPdf, prefs?.previewMarkdown, prefs?.markdownAutoEdit, prefs?.markdownAutoSaveLinked, prefs?.previewText, prefs?.previewAseprite,
    prefs?.keepPdfOpen, prefs?.pdfResume, prefs?.pdfSelectionLinks, prefs?.pdfColors, prefs?.enablePdfOCR, prefs?.ocrLanguages])
  useLayoutEffect(() => {
    for (const tab of sessions.current.values()) {
      if (tab !== active.current && tab.keepMounted) tab.setPlaybackActive(false, true)
    }
  }, [prefs?.keepPdfOpen, prefs?.keepWebsiteOpen, prefs?.keepVideoPlaying,
    prefs?.keepYoutubePlaying, prefs?.keepAnimationPlaying, prefs?.playAnimationsOnOpen, prefs?.previewPdf])
  const dateFormat = prefs?.pageDateFormat
  const createdAt = primary?.createdAt
  const pageDate = useMemo(
    () => createdAt && dateFormat && formatPageDate(createdAt, dateFormat),
    [createdAt, dateFormat],
  )
  const page = items.find((i) => i.id === session?.id)
  const primaryPage = items.find(i => i.id === primary?.id)
  const linkItems = useMemo(() => new Map(items.map(item => [item.id, item])), [items])
  const panelChoices = useMemo(() => {
    if (!panels.length) return []
    const names = namesakeLabels(items)
    return (prefs?.openPageIds ?? []).flatMap(id => {
      const item = linkItems.get(id)
      return item ? [{ id, label: names.get(id) ?? item.name }] : []
    })
  }, [items, linkItems, panels.length, prefs?.openPageIds])
  const notify = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), [])
  const libraries = useLibrarySwitcher(api, notify, backupSettings => showForm({ type: 'preferences', backupSettings }))
  const tagLibrary = useLibraryTags(api, notify, locked)
  const { tags } = tagLibrary.state
  const headerPlugin = plugins.find(plugin => plugin.config.enabled && plugin.bundled?.header)
  const HeaderPanel = headerPlugin?.bundled?.header?.Panel
  const headerHandle = useRef<HeaderHandle>(null)
  const headers = useHeaders(api, !!prefs && !!HeaderPanel, items, tags, notify)
  const visibleTabs = useMemo(() => [...(primary ? [primary] : []), ...panels.map(pane => pane.tab)], [primary, panels])
  const countOptions = useMemo(() => ({
    pdf: prefs?.showPdfOccurrences !== false,
    image: prefs?.showImageOccurrences !== false,
    video: prefs?.showVideoOccurrences !== false,
    audio: prefs?.showAudioOccurrences !== false,
  }), [prefs?.showPdfOccurrences, prefs?.showImageOccurrences, prefs?.showVideoOccurrences, prefs?.showAudioOccurrences])
  const { unavailable: unavailablePdfs, cards } = useAttachmentAvailability(api, items, sessions.current,
    visibleTabs, countOptions, headers.state?.revision)
  const linkTargets = useMemo<LinkTargets>(() => {
    const folder = prefs?.linkNoteFolder ?? 'current'
    const parent = page && linkNoteParent(page, items, folder)
    const location = folder === 'after' ? t('logo abaixo da nota de origem') : parent
      ? t('no fim de “{0}”', notebookPath(items, trail(items, parent), ' › ')) : t('na raiz da biblioteca')
    return { items: linkItems, pending: prefs?.pendingNoteLinks ?? {}, location, unavailablePdfs }
  }, [items, linkItems, page, prefs?.pendingNoteLinks, prefs?.linkNoteFolder, unavailablePdfs])
  useLayoutEffect(() => {
    for (const { editor } of visibleTabs) if (!editor.isDestroyed) setLinkTargets(editor.view, linkTargets)
  }, [visibleTabs, linkTargets])
  const pagePath = useMemo(
    () => prefs?.showPagePath && primaryPage ? trail(items, primaryPage.id).map((node) => node.name).join(' › ') : null,
    [items, primaryPage, prefs?.showPagePath],
  )
  const selectedItem = items.find(item => item.id === selected.at(-1))
  const creationParent = selectedItem?.kind === 'notebook' ? selectedItem.id : selectedItem?.parentId ?? null
  const creationPath = useMemo(() => trail(items, creationParent), [items, creationParent])
  const canAddNotebook = creationPath.length < MAX_NOTEBOOK_DEPTH
  const [reader, setReader] = useState<ReaderTarget>()
  const readerTrigger = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!HeaderPanel || !headers.state || reader?.page !== page?.id) setReader(undefined)
  }, [page?.id, reader, HeaderPanel, headers.state])
  useLayoutEffect(() => {
    if (editor) setInlineTagCatalog(editor, tags)
  }, [editor, tags])
  useLayoutEffect(() => {
    if (editor) configureMath(editor, !!prefs?.enableMath, readOnly, (pos, action) => {
      if (active.current?.editor === editor) activateMath(pos, action)
    })
  }, [editor, prefs?.enableMath, readOnly])
  useEffect(() => api?.onFileAssociationsChanged?.(fileAssociations => applyPreferences({ fileAssociations })), [api])
  useEffect(() => api?.onBackupError(message => {
    setBackupNotice(null)
    setBackupFailure(message)
  }), [api])
  useEffect(() => {
    if (!api) return
    // Recover a failure if the renderer reloaded while Main kept running.
    let pending = true
    function syncFolder(status: BackupStatus) {
      if (status.destinationError) setBackupNotice(null)
      setUnavailableFolder(status.destinationError && !status.destinationDismissed ? status : null)
    }
    const off = api.onBackupStatus(status => {
      pending = false
      syncFolder(status)
      if (!status.error || !status.folder) setBackupFailure('')
    })
    void api.backupStatus().then(status => {
      if (!pending) return
      syncFolder(status)
      if (status.folder && status.error) setBackupFailure(status.error)
    }).catch(() => {})
    return () => { pending = false; off() }
  }, [api])
  useEffect(() => api?.onPageVersionWarning(notify), [api, notify])
  useEffect(() => api?.onYoutubeLink(url => {
    const id = youtubeId(url)
    if (id) for (const tab of sessions.current.values()) {
      if (tab.playback.isFloating && tab.playback.openPlayingVideo(id)) return
    }
    if (id && active.current?.playback.openPlayingVideo(id)) return
    void api.openLink(url).catch(notify)
  }), [api, notify])
  const openSearch = useCallback((scope: SearchRequest['scope'] | 'preferred', fallbackFolder?: string | null,
    filter?: Pick<SearchRequest, 'tagId' | 'header'>) => {
    if (locked.current) return
    const id = active.current?.id
    const folderId = id ? latestTree.current.find(node => node.id === id)?.parentId ?? null : fallbackFolder ?? null
    setMenu(null)
    setFindApply(null)
    if (active.current) closeInternalSearch(active.current.editor)
    if (scope !== 'library' && findBar.current?.paused) return
    if (scope === 'preferred' && findBar.current?.collapsed) {
      findBar.current.expand()
      return
    }
    const preferred = prefRef.current?.searchScope ?? 'page'
    setFind(current => {
      // Ctrl+F opens the remembered scope. While searching another location,
      // pressing it again jumps back to the active note without saving a choice.
      const requested = scope === 'preferred' ? (current ? 'page' : preferred) : scope
      return { scope: id ? requested : 'library', serial: (current?.serial ?? 0) + 1, folderId, ...filter }
    })
  }, [])
  const openFindApply = useCallback((term?: string, scope?: SearchScope, period: SearchPeriod = { kind: 'all' }) => {
    if (locked.current) return
    const currentField = document.querySelector<HTMLTextAreaElement>('.app .find-apply [data-find-term]')
    if (term === undefined && currentField) {
      setMenu(null)
      currentField.focus()
      currentField.select()
      return
    }
    const tab = active.current
    if (term === undefined && tab) {
      const { doc, selection } = tab.editor.state
      if (selection.ranges.length === 1 && selection.to - selection.from <= FIND_LIMITS.characters * 3) {
        const selectedText = doc.textBetween(selection.from, selection.to, '\n', node => node.type.name === 'hardBreak' ? '\n' : '\uFFFC')
        if (selectedText.length <= FIND_LIMITS.characters && selectedText.split('\n').length <= FIND_LIMITS.lines && !selectedText.includes('\uFFFC')) term = selectedText
      }
    }
    setMenu(null)
    setFind(null)
    setFindApply(current => ({ term: term ?? '', scope: scope ?? (tab ? { kind: 'page', id: tab.id } : { kind: 'library' }),
      period, serial: (current?.serial ?? 0) + 1 }))
  }, [])
  useEffect(() => {
    // Handle workspace navigation before the tree extends its selection
    // with Shift+arrows or the editor moves its caret.
    function onNavigationKeyDown(event: KeyboardEvent) {
      if (document.fullscreenElement?.matches('.markdown-card') ||
        event.target instanceof Element && event.target.closest('[data-markdown-visual], .markdown-options')) return
      const resumed = resumedFromTree.current
      if (resumed && !['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) resumedFromTree.current = null
      if (event.defaultPrevented || !prefRef.current) return
      const action = keyboardAction(event, prefRef.current.shortcuts)
      // A tree click can return the caret to the note before F2 arrives.
      // Allow a function key as the first command, keeping the editor's
      // own bindings and native navigation (e.g. Ctrl+Home) intact.
      if (resumed && resumed === active.current && event.target === resumed.editor.view.dom &&
          !action && isFunctionKey(event) && keyboardAction(event, prefRef.current.shortcuts, 'library') === 'treeRename' &&
          !(currentTable(resumed.editor.state) && keyboardAction(event, prefRef.current.shortcuts, 'table')) &&
          !document.querySelector('dialog[open]')) {
        const item = latestTree.current.find(node => node.id === resumed.id)
        if (item) {
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) renameItem(item)
          return
        }
      }
      if (action === 'toggleNightMode' && !document.querySelector('dialog[open]')) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) toggleNightMode()
        return
      }
      if (action === 'toggleReadOnly' && active.current && !document.querySelector('dialog[open]')) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) toggleReadOnly()
        return
      }
      if (action === 'addTag' && active.current && !document.querySelector('dialog[open]')) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat && !locked.current && !active.current.readOnly) showForm({ type: 'tagEntry', pageId: active.current.id })
        return
      }
      if ((action === 'commandPalette' || action === 'pluginCommands') && !document.querySelector('dialog[open]')) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat && !locked.current) {
          if (action === 'commandPalette') openPalette()
          else showForm({ type: 'pluginCommands' })
        }
        return
      }
      // Reassigned workspace keys (e.g. Ctrl+B for closing a tab) must
      // take precedence over the editor's built-in formatting shortcuts.
      const editor = active.current?.editor
      if (editor && active.current?.readOnly && event.target === editor.view.dom) {
        if (action === 'selectAll') {
          event.preventDefault()
          event.stopPropagation()
          focusSelection(editor.view)
          editor.commands.selectAll()
          return
        }
        if (action === 'save' || action === 'cut' || action === 'paste' || action === 'pastePlain') {
          event.preventDefault()
          event.stopPropagation()
          return
        }
      }
      if (editor && event.target === editor.view.dom &&
          (action === 'closeTab' || action === 'reopenTab' || action === 'findApply')) {
        if (action === 'reopenTab' && currentTable(editor.state)) return
        onKeyDown(event)
        if (event.defaultPrevented) event.stopPropagation()
        return
      }
      if (action !== 'navigateBack' && action !== 'navigateForward' && action !== 'toggleRecentTab') return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      setMenu(null)
      navigate(action)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || !prefRef.current || document.querySelector('dialog[open]') ||
        document.fullscreenElement?.matches('.markdown-card')) return
      const action = keyboardAction(event, prefRef.current.shortcuts)
      if (action === 'undo' || action === 'redo') {
        // A tree click or keyboard tab navigation leaves focus on that row.
        // Only recover a selection here. Document edits require editor focus.
        const tab = active.current
        const target = event.target
        if (!tab?.editor.isEditable || !(target instanceof HTMLElement)) return
        const activeRow = target.dataset.id === tab.id && target.matches('[role="treeitem"][aria-current="page"]')
        const activeTab = target.id === 'page-tab-' + tab.id && target.matches('[role="tab"][aria-selected="true"]')
        if (!activeRow && !activeTab) return
        const { view } = tab.editor
        if (selectionHistoryAction(view.state, action, view.dispatch)) {
          event.preventDefault()
          view.focus()
        }
      } else if (action === 'findApply') {
        event.preventDefault()
        openFindApply()
      } else if (action === 'find' || action === 'findLibrary') {
        event.preventDefault()
        openSearch(action === 'find' ? 'preferred' : 'library', emptyNotebook)
      } else if (action === 'closeTab' || action === 'reopenTab') {
        event.preventDefault()
        if (event.repeat) return
        const focused = currentWorkspace.current.panels.find(p => p.tab === active.current)
        if (action === 'closeTab' && focused) closePanels(pane => pane === focused)
        else if (action === 'closeTab') closeTabs(undefined, 'one')
        else reopenTab()
      }
    }
    window.addEventListener('keydown', onNavigationKeyDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onNavigationKeyDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [openSearch, openFindApply, emptyNotebook])
  const saveError = useRef('')
  const saveStates = useRef(new Map<string, { state: SaveState; error?: unknown }>())
  const report = useCallback((state: SaveState, cause?: unknown) => {
    setStatus(state)
    if (state === 'failed') {
      saveError.current = cause instanceof Error ? cause.message : String(cause || t('Falha ao salvar a nota.'))
      setError(saveError.current)
    } else if (state === 'saved' && saveError.current) {
      const previous = saveError.current
      saveError.current = ''
      setError(current => current === previous ? '' : current)
    }
  }, [])

  function applyPreferences(patch: Partial<Preferences>) {
    if (!prefRef.current) return
    prefRef.current = { ...prefRef.current, ...patch }
    setPrefs(prefRef.current)
  }
  function writePreferences(patch: Partial<Preferences>) {
    pendingPrefs.current = pendingPrefs.current.catch(() => {}).then(() => api.setPreferences(patch))
    return pendingPrefs.current
  }
  async function commitPreferences(patch: Partial<Preferences>) {
    await writePreferences(patch)
    applyPreferences(patch)
  }
  function prefer(patch: Partial<Preferences>) {
    if (!prefRef.current) return
    applyPreferences(patch)
    const write = writePreferences(patch)
    void write.catch(notify)
    return write
  }
  function preferView(patch: Partial<Preferences>) {
    // Keep an invalid name draft visible for correction when hiding its field.
    if ((patch.hidePageHeader || patch.showPageName === false) && pageName.current) {
      void pageName.current.commit().then(() => { prefer(patch) }).catch(() => {})
    } else prefer(patch)
  }
  function currentPageZoom() {
    return pageZoomFor(prefRef.current, active.current?.id)
  }
  function rememberExpandedCard(id: string, key: string | null) {
    const cards = prefRef.current?.expandedYoutubeCards
    if (!cards || (cards[id] ?? null) === key) return
    const next = { ...cards }
    if (key) next[id] = key
    else delete next[id]
    prefer({ expandedYoutubeCards: next })
  }
  function rememberView(current: PageSession | null, onClose = false) {
    const prefs = prefRef.current
    const area = paperScroll.current
    if (!current || current.editor.isDestroyed || !area?.contains(current.editor.view.dom)) return
    const persist = current === navigationTab.current && prefs?.rememberReadingPosition
    if (!persist && !onClose) return
    // The note's scroll range temporarily shrinks behind a fullscreen preview.
    if (area.contains(document.fullscreenElement) || area.querySelector('[data-preview-expanded]')) return
    const position = captureReadingPosition(area, current.editor.view, current.writer.savedRevision)
    // A cancelled close must also restore a split pane or a note with
    // reading history disabled, without saving it in preferences.
    if (onClose) closingReading.current = position
    if (!persist) return
    const saved = prefs.readingPositions[current.id]
    if (saved?.top === position.top && saved.left === position.left &&
        saved.anchor?.pos === position.anchor?.pos && saved.anchor?.offset === position.anchor?.offset &&
        saved.anchor?.revision === position.anchor?.revision) return
    const positions = { ...prefs.readingPositions }
    if (position.top || position.left || position.anchor) positions[current.id] = position
    else if (saved) delete positions[current.id]
    else return
    prefer({ readingPositions: positions })
  }
  function changePageZoom(value: number, point?: { clientX: number; clientY: number }) {
    const current = prefRef.current
    const id = active.current?.id
    if (!current || !id || pageZoomFor(current, id) === value) return
    zoomAnchor.current = captureZoomAnchor(paperScroll.current, point)
    if (Object.hasOwn(current.pageZoomOverrides, id)) {
      prefer({ pageZoomOverrides: { ...current.pageZoomOverrides, [id]: value } })
    } else {
      prefer({ pageZoom: value })
    }
  }
  function setOwnZoom(enabled: boolean) {
    const current = prefRef.current
    const id = active.current?.id
    if (!current || !id || Object.hasOwn(current.pageZoomOverrides, id) === enabled) return
    const overrides = { ...current.pageZoomOverrides }
    if (enabled) overrides[id] = current.pageZoom
    else {
      if (overrides[id] !== current.pageZoom) zoomAnchor.current = captureZoomAnchor(paperScroll.current)
      delete overrides[id]
    }
    prefer({ pageZoomOverrides: overrides })
  }
  function expand(id: string, open: boolean) {
    const current = prefRef.current
    if (!current) return
    const expanded = new Set(current.expanded)
    const collapsed = new Set(current.collapsedNotebooks)
    if (open) {
      expanded.add(id)
      collapsed.delete(id)
    } else {
      expanded.delete(id)
      collapsed.add(id)
    }
    prefer({ expanded: [...expanded], collapsedNotebooks: [...collapsed] })
  }
  function revealInTree(tree: TreeItem[], item: TreeItem, highlight?: 'focusRow' | 'keepEditorFocus', group?: ReadonlySet<string>) {
    const current = prefRef.current!
    const ancestors = new Set<string>()
    if (group) {
      const parents = new Map(tree.map(node => [node.id, node.parentId]))
      for (const id of group) {
        for (let parent = parents.get(id); parent && !ancestors.has(parent); parent = parents.get(parent))
          ancestors.add(parent)
      }
    } else for (const node of trail(tree, item.parentId)) ancestors.add(node.id)
    const expanded = new Set(current.expanded)
    for (const id of ancestors) expanded.add(id)
    const collapsed = current.collapsedNotebooks.filter(id => !ancestors.has(id))
    const needsExpansion = expanded.size !== current.expanded.length || collapsed.length !== current.collapsedNotebooks.length
    if (current.panelCollapsed || needsExpansion) {
      prefer({ panelCollapsed: false, expanded: [...expanded], collapsedNotebooks: collapsed })
    }
    if (highlight) pendingReveal.current = { id: item.id, target: 'tree', focusRow: highlight === 'focusRow', group }
  }
  function showForm(next: AppForm) {
    setMenu(null)
    setFormError('')
    setForm(next)
  }
  function manageOcr(scope: OcrScope) {
    showForm({ type: 'ocr', scope })
  }
  function noteOcr(note: TreeItem) {
    manageOcr({ kind: 'note', id: note.id, name: note.name })
  }
  function openPalette() {
    if (locked.current || document.querySelector('dialog[open]')) return
    const source = active.current
    const snapshot = source?.editor.state
    showForm({ type: 'commandPalette', origin: document.activeElement, current: () =>
      active.current === source && (!source || (!source.editor.isDestroyed &&
        source.editor.state.doc === snapshot?.doc && source.editor.state.selection.eq(snapshot.selection))) })
  }
  useEffect(() => {
    if (!session) return
    const root = session.editor.view.dom
    function editSize(event: Event) {
      showForm({ type: 'objectSize', pageId: session!.id, cards: (event as CustomEvent<MediaOccurrence[]>).detail })
    }
    function editYoutubeCard(event: Event) {
      const card = (event as CustomEvent<MediaOccurrence & { lookup?: boolean }>).detail
      if (event.type === 'edit-youtube-title') {
        const lookup = card.lookup ? api.fetchYoutubeTitle(card.node.attrs.videoId).catch(() => null) : undefined
        showForm({ type: 'youtubeTitle', pageId: session!.id, card, lookup })
      } else showForm({ type: 'youtubeStart', pageId: session!.id, card })
    }
    function mediaOptions(event: Event) {
      const { bookmark, mediaElement } = contextLinks(session!, event.target)
      if (bookmark) setMenu({ name: 'Marcadores de tempo', bookmark, mediaElement, at: (event as CustomEvent<Anchor>).detail })
    }
    function precisionMark(event: Event) {
      const { bookmark } = contextLinks(session!, event.target)
      if (bookmark) showForm({ type: 'mediaBookmarks', pageId: session!.id, mode: 'add', ...bookmark })
    }
    function editBookmarks(event: Event) {
      const detail = (event as CustomEvent<BookmarkTarget & { mode: 'add' | 'list' }>).detail
      showForm({ type: 'mediaBookmarks', pageId: session!.id, ...detail })
    }
    root.addEventListener('precision-mark', precisionMark)
    root.addEventListener('media-options', mediaOptions)
    root.addEventListener('edit-media-bookmarks', editBookmarks)
    root.addEventListener('edit-object-size', editSize)
    root.addEventListener('edit-youtube-start', editYoutubeCard)
    root.addEventListener('edit-youtube-title', editYoutubeCard)
    return () => {
      root.removeEventListener('precision-mark', precisionMark)
      root.removeEventListener('media-options', mediaOptions)
      root.removeEventListener('edit-media-bookmarks', editBookmarks)
      root.removeEventListener('edit-object-size', editSize)
      root.removeEventListener('edit-youtube-start', editYoutubeCard)
      root.removeEventListener('edit-youtube-title', editYoutubeCard)
    }
  }, [session])
  useLayoutEffect(() => {
    if (!session) return
    const { view } = session.editor
    const pageId = session.id
    const offerUndo = (message: string) => setUndoNotice({ session, doc: view.state.doc, message })
    function resized(event: Event) {
      const count = (event as CustomEvent<number>).detail
      if (count && active.current === session)
        offerUndo(count === 1 ? t('1 objeto redimensionado.') : t('{0} objetos redimensionados.', count))
    }
    const remove = (count: number, confirm: boolean, title: string, summary: string, action: string, run: () => void, singleMedia = false) => {
      if (!view.editable || active.current !== session) return
      if (confirm) {
        showForm({ type: 'removeObjects', pageId, title, summary, action, run, singleMedia })
        return
      }
      const before = view.state.doc
      run()
      if (view.state.doc !== before) offerUndo(count === 1 ? t('1 item removido.') : t('{0} itens removidos.', count))
      view.focus()
    }
    function removeObjects(event: Event) {
      event.preventDefault()
      const { media, singleMedia, filledTable, count, summary, run } = (event as CustomEvent<RemovalRequest>).detail
      const prefs = prefRef.current
      const confirmMedia = media && prefs?.confirmMediaDeletion !== false &&
        (!singleMedia || prefs?.confirmSingleMediaDeletion !== false)
      const confirm = confirmMedia || (filledTable && prefs?.confirmTableDeletion !== false)
      const title = count === 1 ? t('Remover 1 item da nota?') : t('Remover {0} itens da nota?', count)
      remove(count, confirm, title, summary, t('Remover'), run, singleMedia)
    }
    function tableOperation(event: Event) {
      const request = (event as CustomEvent<TableRequest>).detail
      if (!view.editable || !tableAt(view.state, request.reference)) return
      if (request.tool === 'delete') {
        const deletion = tableDeletion(view.state, request.reference, request.axis)
        if (deletion.disabled) return
        const { count, title, filled } = deletion
        remove(count, filled > 0 && prefRef.current?.confirmTableDeletion !== false, title + '?',
          filled === 1 ? t('Uma célula contém dados.') : t('{0} células contêm dados.', filled), title, () => deletion.run(view))
        return
      }
      showForm({ type: 'tableOperation', pageId, request })
    }
    view.dom.addEventListener('resized-objects', resized)
    view.dom.addEventListener('remove-objects', removeObjects)
    view.dom.addEventListener('table-operation', tableOperation)
    return () => {
      view.dom.removeEventListener('resized-objects', resized)
      view.dom.removeEventListener('remove-objects', removeObjects)
      view.dom.removeEventListener('table-operation', tableOperation)
    }
  }, [session])
  function showTableColors() {
    if (session?.editor.isEditable) showForm({ type: 'tableColors', pageId: session.id })
  }
  function showTableMatches(tablePos?: number) {
    if (session?.editor.isEditable) showForm({ type: 'tableMatches', pageId: session.id, tablePos })
  }
  function showTableDialog() {
    if (!session?.editor.isEditable) return
    if (!hasSelection(session.editor.state)) return showForm({ type: 'insertTable' })
    const { source, error } = prepareOutlineTable(session.editor)
    if (source) showForm({ type: 'outlineTable', pageId: session.id, source })
    else if (error) notify(error)
  }
  function showOrganizeLines() {
    if (active.current?.editor.isEditable) showForm({ type: 'organizeLines', pageId: active.current.id })
  }
  const footnoteMenu = useCallback((id: string, at: Anchor) => {
    if (prefRef.current?.enableFootnotes) setMenu({ name: 'Nota de rodapé', at, footnoteId: id })
  }, [])
  function showMath(pos?: number) {
    const tab = active.current
    if (!tab || locked.current || (pos === undefined && (!tab.editor.isEditable || !prefRef.current?.enableMath))) return false
    const draft = mathDraft(tab.editor.state, pos)
    if (!draft) return false
    showForm({ type: 'math', pageId: tab.id, draft })
    return true
  }
  function activateMath(pos: number, action: MathAction) {
    const tab = active.current
    if (!tab || locked.current) return
    const draft = mathDraft(tab.editor.state, pos)
    if (!draft) return
    if (typeof action === 'object') {
      setMenu({ name: 'Fórmula', at: action, keyboard: action.keyboard, math: draft })
      return
    }
    if (action === 'edit' || !tab.editor.isEditable || !prefRef.current?.enableMath || !draft.allowBlock ||
        /[\r\n]/.test(draft.tex)) return showMath(pos)
    setMenu(null)
    try {
      saveMath(tab.editor, draft, draft.tex, !draft.block, draft.graph)
      focusSelection(tab.editor.view)
    } catch (error) { notify(error) }
  }
  function finishTypedMath(from: number, to: number, tex: string, block: boolean) {
    const tab = active.current
    if (!tab || tab.editor !== editor || !editor.isEditable) return
    const draft = typedMathDraft(editor.state, from, to, tex, block)
    if (!draft) return
    if (!tex) return showForm({ type: 'math', pageId: tab.id, draft })
    try { saveMath(editor, draft, tex, block, null) }
    catch (error) { notify(error) }
  }
  function showFootnote(mode: FootnoteDraft['mode'] = 'insert', sourceId?: string) {
    const current = active.current
    if (!current?.editor.isEditable || !prefRef.current?.enableFootnotes) return false
    const { state } = current.editor
    const entry = sourceId ? footnotesIn(state).find(note => note.id === sourceId) : undefined
    if (mode === 'insert' ? !canInsertFootnote(state) : !entry) return false
    const id = mode === 'edit' ? entry!.id : 'fn-' + crypto.randomUUID()
    const excerpt = mode === 'insert' ? state.doc.textBetween(state.selection.from, state.selection.to, ' ') : ''
    setMenu(null)
    setFootnoteDraft({ mode, id, pageId: current.id, initialText: entry?.text ?? '',
      excerpt, pos: state.selection.to, completed: new Set() })
    return true
  }
  async function saveFootnote(draft: FootnoteDraft, value: FootnoteDialogValue) {
    const current = active.current
    if (savingFootnotes.current || !current || current.id !== draft.pageId) throw Error(t('A nota de origem já não está ativa.'))
    if (draft.completed.size && draft.savedText !== value.text) throw Error(t('Alguns destinos já receberam esta versão. Mantenha o texto para concluir os destinos restantes.'))
    savingFootnotes.current = true
    try {
      const pages = new Map(latestTree.current.filter(item => item.kind === 'page').map(item => [item.id, item]))
      if (value.local && !draft.completed.has(current.id)) {
        const context = { api, sessions: sessions.current }
        const source = pages.get(current.id)
        if (!source) throw Error(t('A nota de origem já não está na biblioteca.'))
        const page = await readPageForEdit(source, context)
        const { state } = page
        const tr = state.tr
        if (draft.mode === 'insert') {
          if (!canInsertFootnote(state, draft.pos)) throw Error(t('Escolha uma posição no texto para a referência.'))
          tr.insert(draft.pos, state.schema.nodes.footnoteReference.create({ id: draft.id, text: value.text }))
          tr.setSelection(Selection.near(tr.doc.resolve(draft.pos + 1)))
        } else {
          const note = footnotesIn(state).find(entry => entry.id === draft.id)
          if (!note || note.text !== draft.initialText) throw Error(t('A nota de rodapé mudou. Abra-a novamente para editar.'))
          for (const pos of note.positions) {
            const node = state.doc.nodeAt(pos)!
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, text: value.text }, node.marks)
          }
        }
        await writePageEdit(context, page, tr, serializeMarkdown(tr.doc))
        draft.completed.add(current.id)
        draft.savedText = value.text
      }
      const errors: string[] = []
      for (const id of new Set(value.targets)) {
        if (id === current.id || draft.completed.has(id)) continue
        const item = pages.get(id)
        try {
          if (!item) throw Error(t('A nota de destino já não está na biblioteca.'))
          await copyFootnoteToPage(api, sessions.current, item, { id: draft.id, text: value.text, excerpt: draft.excerpt })
          draft.completed.add(id)
          draft.savedText = value.text
        } catch (error) { errors.push((item?.name ?? t('Destino indisponível')) + ' — ' + (error instanceof Error ? error.message : String(error))) }
      }
      if (errors.length) throw Error(t('Destinos pendentes:') + ' ' + errors.join('\n'))
      if (value.remember) await commitPreferences({ footnoteCopyPageIds: value.targets.filter(id => pages.has(id) && id !== current.id) })
    } finally { savingFootnotes.current = false }
  }
  function copyTable() {
    if (editor && !copyWholeTable(editor.view)) notify(t('Não foi possível copiar a tabela.'))
  }
  function closeEditorForm() {
    setForm(null)
    requestAnimationFrame(() => { if (editor && active.current?.editor === editor) focusSelection(editor.view) })
  }
  function pasteWithOptions(preview: PastePreview, options: PasteOptions) {
    setMenu(null)
    setForm(null)
    // A modal dialog keeps the editor inert until React closes it.
    requestAnimationFrame(() => {
      if (!editor || active.current?.editor !== editor || editor.isDestroyed) return
      const { view } = editor
      if (!view.editable || view.state.doc !== preview.doc || !view.state.selection.eq(preview.selection))
        return notify(t('O destino da colagem mudou. Escolha a posição e tente novamente.'))
      view.focus()
      if (preview.suggestion && !pending.getState(view.state))
        view.dispatch(view.state.tr.setMeta(pending, preview.suggestion))
      requestPaste(view, options, () => api.pasteInNote(), notify, preview.matches)
    })
  }
  function renameItem(item: TreeItem) {
    if (isReadOnly(item.id)) return notify(readOnlyMessage)
    showForm({ type: 'rename', item })
  }
  async function applyName(id: string, name: string) {
    const previous = latestTree.current.find(item => item.id === id)
    await api.rename(id, name.trim())
    const tree = await api.list()
    replaceTree(tree)
    const renamed = tree.find(item => item.id === id)
    if (prefRef.current?.reviewLinksOnRename && previous?.kind === 'page' && renamed && previous.name !== renamed.name)
      setRenamedNote({ id, previousName: previous.name, name: renamed.name })
  }
  // A title blur can also open another dialog. Wait for that action to finish,
  // and keep the successful rename independent of the link index.
  useEffect(() => {
    if (!renamedNote || form || menu || busy || trashOpen || backupOpen || namingPage) return
    if (!prefs?.reviewLinksOnRename || linkItems.get(renamedNote.id)?.name !== renamedNote.name) {
      setRenamedNote(undefined)
      return
    }
    let canceled = false
    reviewLinks(linkEditContext, () => canceled, renamedNote).then(result => {
      if (canceled) return
      setRenamedNote(undefined)
      if (result?.rows.length) showForm({ type: 'linkReview', rename: { ...renamedNote, ...result } })
    }, () => {
      if (canceled) return
      setRenamedNote(undefined)
      notify(t('A nota foi renomeada, mas não foi possível verificar os links. Use Ferramentas → Revisar links…'))
    })
    return () => { canceled = true }
  }, [renamedNote, form, menu, busy, trashOpen, backupOpen, namingPage, prefs?.reviewLinksOnRename, linkItems, linkEditContext, notify])
  function displayedViews() {
    const views = currentWorkspace.current.panels.map(pane => pane.tab)
    if (navigationTab.current) views.push(navigationTab.current)
    return views
  }
  async function flush() {
    const displayed = new Set(displayedViews().map(tab => tab.id))
    for (const id of displayed) {
      const current = sessions.current.get(id)
      await current?.flushMedia()
      await current?.writer.flush()
      await current?.flushHeadingFolds()
    }
    await pageName.current?.commit()
    await newPageName.current?.commit()
  }
  function isReadOnly(id: string) {
    return prefRef.current?.readOnlyPageIds.includes(id) === true
  }
  function toggleNightMode() {
    setMenu(null)
    if (prefRef.current) prefer({ nightMode: !prefRef.current.nightMode })
  }
  function toggleReadOnly() {
    const tab = active.current
    if (!tab || locked.current) return
    setMenu(null)
    void exclusive(async () => {
      const next = !tab.readOnly
      if (next) {
        if (pendingLinkEdits.current || savingFootnotes.current || headers.pending.current || tagLibrary.pending.current)
          throw Error(t('Aguarde a alteração em andamento e ative o modo somente leitura novamente.'))
        // Freeze new input first. Let the same writer and media queue finish any
        // existing edit before the library starts rejecting writes to this note.
        pauseMathGraphs(tab.editor)
        tab.editor.setEditable(false, false)
      }
      try {
        if (next) await flush()
        const ids = prefRef.current!.readOnlyPageIds
        const patch = { readOnlyPageIds: next ? [...ids, tab.id] : ids.filter(id => id !== tab.id) }
        await writePreferences(patch)
        tab.setReadOnly(next)
        applyPreferences(patch)
        setUndoNotice(null)
        setError('')
        focusSelection(tab.editor.view)
      } catch (error) {
        if (!tab.editor.isDestroyed) tab.editor.setEditable(!tab.readOnly, false)
        throw error
      }
    })
  }
  async function saveCurrentPage() {
    const current = active.current
    if (current) pauseMathGraphs(current.editor)
    await current?.flushMedia()
    await current?.writer.save()
  }
  function formatContext() {
    return { api, sessions: sessions.current, prefs: prefRef.current!, viewport: paperScroll.current!,
      progress: setFormatProgress }
  }
  function applyFormatting(operation: FormatOperation, scope: FormatScope, pages: TreeItem[]) {
    void exclusive(async () => {
      const result = await formatPages(formatContext(), operation, scope, pages)
      setFormatResult(result)
      setFormatOperation(null)
      active.current?.editor.view.focus()
    })
  }
  function rememberPage(tree: TreeItem[], id: string | null, { tabIds, closed, recordVisit }: {
    tabIds?: string[]; closed?: string[]; recordVisit?: boolean
  } = {}) {
    const owner = tree.find((item) => item.id === id)?.parentId
    const current = prefRef.current
    if (!current) return
    const patch: Partial<Preferences> = {}
    if (recordVisit && id && current.recentItemIds[0] !== id) {
      patch.recentItemIds = [id, ...current.recentItemIds.filter(pageId => pageId !== id)].slice(0, MAX_RECENT_ITEMS)
    }
    if (id !== current.lastPageId) patch.lastPageId = id
    // A change to the tab strip alone (e.g. opening a background tab) is not a visit.
    const prior = id === current.lastPageId ? current.previousPageId : navigationTab.current?.id
    const previous = id && prior && id !== prior && (tabIds ?? current.openPageIds)?.includes(prior) ? prior : null
    if (previous !== current.previousPageId) patch.previousPageId = previous
    if (owner && id && current.lastPageByNotebook[owner] !== id) {
      patch.lastPageByNotebook = { ...current.lastPageByNotebook, [owner]: id }
    }
    if (tabIds && (current.openPageIds?.length !== tabIds.length ||
      tabIds.some((pageId, index) => pageId !== current.openPageIds?.[index]))) {
      patch.openPageIds = tabIds
    }
    if (tabIds && (closed?.length || current.recentlyClosedPageIds.length)) {
      const open = new Set(tabIds)
      const recent = [...new Set([...(closed ?? []), ...current.recentlyClosedPageIds])]
        .filter(pageId => !open.has(pageId)).slice(0, MAX_RECENTLY_CLOSED_TABS)
      if (recent.length !== current.recentlyClosedPageIds.length ||
        recent.some((pageId, i) => current.recentlyClosedPageIds[i] !== pageId)) patch.recentlyClosedPageIds = recent
    }
    if (!Object.keys(patch).length) return
    // An explicit tab batch supplies the closed IDs (empty for an opening batch).
    // Commit it before switching editors so a failed write can be retried.
    if (closed || patch.recentlyClosedPageIds) return commitPreferences(patch)
    prefer(patch)
  }
  async function createSession(id: string, snapshot: Awaited<ReturnType<DesktopAPI['readPage']>>) {
    const loaded = await loadSession(
      api,
      id,
      {
        bindings: prefRef.current?.shortcuts,
        getBindings: () => prefRef.current?.shortcuts,
        onInsertFootnote: () => showFootnote(),
        onInsertMath: () => showMath(),
        onPaste: plain => { void api.pasteInNote(plain).catch(notify) },
        includeListDescendants,
        onIndentLimit,
        listFormat: () => prefRef.current?.listFormat ?? STANDARD_LIST_FORMAT,
        pageFont: () => prefRef.current?.fontFamily ?? 'Inter',
        listMarkersByLevel: () => prefRef.current?.listMarkersByLevel ?? true,
        autoRenumberFollowing: () => prefRef.current?.autoRenumberFollowing ?? true,
        leadingSpacePreferences: () => prefRef.current ?? undefined,
        markdownTyping: () => {
          const prefs = prefRef.current
          return prefs ? { ...prefs.markdownTyping, trimSpaces: prefs.markdownTrimSpaces } : undefined
        },
        getHighlightColor: () => prefRef.current?.lastHighlight,
        foldPreferences: () => prefRef.current ?? undefined,
        mediaPreferences: () => ({ ...prefRef.current!, ...embedPreferences(prefRef.current!, id) }),
        editMarkdown: (pos, node, convert) => {
          const tab = sessions.current.get(id)
          if (locked.current || !tab?.editor.isEditable || tab.readOnly || document.querySelector('dialog[open]')) return
          setMenu(null)
          setMarkdownTarget({ pageId: id, pos, node, convert })
        },
        editWebsiteLink: (pos, visitedUrl) => {
          const tab = active.current
          if (tab?.id !== id || !tab.editor.isEditable) return
          const node = tab.editor.state.doc.nodeAt(pos)
          if (node?.type.name === 'websiteCard') showForm({ type: 'previewLink', pageId: id, card: { pos, node }, visitedUrl })
        },
        openLinksOnClick: () => prefRef.current?.openLinksOnClick === true,
        openDestination: openLinkedDestination,
        expandedCard: () => prefRef.current?.expandedYoutubeCards[id] ?? null,
        setExpandedCard: key => rememberExpandedCard(id, key),
        showPage: () => selectTab(id),
        onSave: () => void saveCurrentPage().catch(notify),
        onLink: () => showForm({ type: 'link' }),
        onOrganizeLines: showOrganizeLines,
        onFind: scope => openSearch(scope === 'page' ? 'preferred' : 'library'),
      },
      (state, error) => {
        if (state === 'saved') saveStates.current.delete(id)
        else saveStates.current.set(id, { state, error })
        // Recovery actions must always refer to the document that failed.
        if (state === 'failed' && id !== active.current?.id) {
          const failed = navigationTab.current?.id === id ? navigationTab.current
            : currentWorkspace.current.panels.find(pane => pane.pageId === id)?.tab
          if (failed) {
            const current = currentWorkspace.current
            if (failed !== navigationTab.current && current.isolation && current.isolation.pageId !== id)
              updateWorkspace({ ...current, isolation: undefined })
            focusPane(failed)
          }
        }
        if (id === active.current?.id) report(state, error)
      },
      notify,
      snapshot,
    )
    loaded.setReadOnly(isReadOnly(id))
    return loaded
  }
  function hasPanel(pageId: string) {
    return currentWorkspace.current.panels.some(pane => pane.pageId === pageId)
  }
  function visiblePanel(pageId: string, paneId?: number) {
    return currentWorkspace.current.panels.find(p => p.pageId === pageId && (paneId === undefined || p.id === paneId) &&
      !p.tab.editor.isDestroyed && p.tab.editor.view.dom.closest('.paper-scroll'))
  }
  function focusPane(tab: PageSession | null) {
    if (tab === active.current || tab?.editor.isDestroyed) return
    const previous = active.current
    if (previous === navigationTab.current) rememberView(previous)
    if (previous?.id !== tab?.id && !findBar.current?.collapsed) setFind(null)
    active.current = tab
    restoreCaretOnFocus.current = false
    setSession(tab)
    const value = tab && saveStates.current.get(tab.id)
    report(value?.state ?? 'saved', value?.error)
    setMenu(null)
  }
  function activatePane(tab: PageSession) {
    if (locked.current || tab.editor.isDestroyed) return
    focusPane(tab)
    focusPaneSelection(tab.editor.view)
  }
  function layoutActions(tab: PageSession, id: number) {
    return paneActions(visibleLayout, id, layout => {
      if (locked.current || workspace !== currentWorkspace.current || tab.editor.isDestroyed) return
      flushSync(() => arrangePanels(layout))
      activatePane(tab)
      // Reveal the moved pane in a small window without scrolling its contents.
      tab.editor.view.dom.closest('.paper-scroll')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }
  function isolatePanels(pageId?: string) {
    if (locked.current) return
    const { panels, layout, isolation } = currentWorkspace.current
    if (pageId && !canIsolate(panels, pageId)) return
    const next = pageId ? { pageId, layout: isolatedLayout(layout, panels, pageId) } : undefined
    // A hidden pane stays mounted and keeps receiving edits from the other views.
    // Capture its scroll before hiding it, just as we do for a new split.
    for (const pane of panels) {
      if (!next || pane.pageId === pageId || (isolation && isolation.pageId !== pane.pageId)) continue
      const { tab } = pane
      const dom = tab.editor.view.dom
      const area = dom.closest<HTMLElement>('.paper-scroll')
      if (area) pendingPaneScroll.current.set(tab, { top: area.scrollTop, left: dom.scrollLeft })
      tab.setPlaybackActive(false, true)
    }
    const focused = active.current
    const target = next && focused !== navigationTab.current && focused?.id !== pageId
      ? panels.find(pane => pane.pageId === pageId)?.tab : focused
    flushSync(() => {
      updateWorkspace({ layout, panels, isolation: next })
      if (target) focusPane(target)
    })
    if (target) focusPaneSelection(target.editor.view)
  }
  async function copyPane(pageId: string, original?: PageSession) {
    const source = original ?? sessions.current.get(pageId) ?? await createSession(pageId, await api.readPage(pageId))
    if (!sessions.current.has(pageId)) sessions.current.set(pageId, source)
    if (!source.readOnly && !source.editor.isEditable) source.setReadOnly(false)
    const area = source.editor.view.dom.closest<HTMLElement>('.paper-scroll')
    const saved = prefRef.current?.rememberReadingPosition && prefRef.current.readingPositions[pageId]
    const tab = source.split()
    pendingPaneScroll.current.set(tab, area ? { top: area.scrollTop, left: source.editor.view.dom.scrollLeft }
      : saved || { top: 0, left: 0 })
    return tab
  }
  function splitPage(pageId: string, direction: SplitDirection, target = 0) {
    enqueueAction(async () => {
      const { panels, layout, isolation } = currentWorkspace.current
      if (panels.length >= MAX_PANES - 1 || !latestTree.current.some(node => node.id === pageId)) return
      const original = target ? panels.find(pane => pane.id === target)?.tab : undefined
      if (target ? !original : !prefRef.current?.openPageIds?.includes(pageId)) return
      let id = 1
      while (panels.some(pane => pane.id === id)) id++
      const tab = await copyPane(pageId, original)
      const add = (tree: SplitLayout) => splitLeaf(tree, target, id, direction)
      updateWorkspace({
        layout: add(layout), panels: [...panels, { id, pageId, tab }],
        isolation: isolation?.pageId === pageId ? { pageId, layout: add(isolation.layout) } : undefined,
      })
    })
  }
  function changePanel(id: number, pageId: string) {
    enqueueAction(async () => {
      const { panels, layout } = currentWorkspace.current
      const previous = panels.find(pane => pane.id === id)
      if (!previous || previous.pageId === pageId || !prefRef.current?.openPageIds?.includes(pageId)) return
      const tab = await drainPanes([previous], () => copyPane(pageId))
      focusPane(tab)
      previous.tab.editor.destroy()
      updateWorkspace({ layout, panels: panels.map(pane => pane === previous ? { id, pageId, tab } : pane) })
      discardClosedSessions(prefRef.current?.openPageIds ?? [])
    })
  }
  function removePanels(remove: Pane[], fallback = navigationTab.current) {
    if (!remove.length) return
    const { panels, layout, isolation } = currentWorkspace.current
    if (remove.some(pane => pane.tab === active.current)) focusPane(fallback)
    for (const pane of remove) {
      pendingPaneScroll.current.delete(pane.tab)
      pane.tab.editor.destroy()
    }
    const remaining = panels.filter(pane => !remove.includes(pane))
    const prune = (root: SplitLayout) => remove.reduce((tree, pane) => removeLeaf(tree, pane.id), root)
    updateWorkspace({
      layout: prune(layout), panels: remaining,
      isolation: isolation && canIsolate(remaining, isolation.pageId)
        ? { ...isolation, layout: prune(isolation.layout) } : undefined,
    })
  }
  async function drainPanes<T>(leaving: Pane[], finish: () => Promise<T>) {
    for (const pane of leaving) pane.tab.editor.setEditable(false, false)
    try {
      for (const pageId of new Set(leaving.map(pane => pane.pageId))) {
        const owner = sessions.current.get(pageId)!
        await owner.flushMedia()
        await owner.writer.flush()
        await owner.flushVideoPositions()
      }
      return await finish()
    } catch (error) {
      for (const { tab } of leaving) tab.editor.setEditable(!tab.readOnly, false)
      throw error
    }
  }
  function closeNotePanels(pageId: string, keep?: Pane) {
    closePanels(pane => pane.pageId === pageId, keep)
  }
  function closePanels(matches: (pane: Pane) => boolean = () => true, keep?: Pane) {
    enqueueAction(async () => {
      const { panels } = currentWorkspace.current
      // A queued close must not target a replacement that reused the same slot.
      if (keep && !panels.includes(keep)) return
      const remove = panels.filter(pane => pane !== keep && matches(pane))
      if (!remove.length) return
      await drainPanes(remove, async () => {})
      const restore = remove.some(pane => pane.tab === active.current)
      removePanels(remove, keep?.tab)
      discardClosedSessions(prefRef.current?.openPageIds ?? [])
      if (restore || keep?.tab === active.current) active.current?.editor.view.focus()
    })
  }
  function openInTabs(pageId: string) {
    enqueueAction(async () => {
      await openPage(pageId, latestTree.current, { newTab: true, focusEditor: true })
      // Reveal after the tab strip commits, even if the source was already active.
      pendingReveal.current = { id: pageId, target: 'tab' }
      followPage(pageId)
    })
  }
  function discardClosedSessions(ids: string[]) {
    const open = new Set(ids)
    if (pageHistory.current.syncTabs(open)) setNavigation(pageHistory.current.snapshot())
    for (const [id, cached] of sessions.current) {
      if (open.has(id) || hasPanel(id)) continue
      cached.editor.destroy()
      sessions.current.delete(id)
      saveStates.current.delete(id)
    }
  }
  function openPage(id: string | null, tree: TreeItem[], options: OpenPageOptions = {}) {
    const old = navigationTab.current
    // Keep the outgoing note's controls steady during the write and read.
    // The exclusive action still owns the lock and queues further navigation.
    if (old && old.id !== id && locked.current) setActivity('navigation')
    // Include the initial flush when a split pane has focus.
    const finishSwitch = old && old.id !== id ? old.playback.beginTabSwitch() : undefined
    return loadPage(old, id, tree, options).finally(finishSwitch)
  }
  async function loadPage(old: PageSession | null, id: string | null, tree: TreeItem[], options: OpenPageOptions) {
    const origin = active.current
    if (origin !== old) {
      if (!options.storedCopy) await flush()
      flushSync(() => focusPane(old))
    }
    const ids = [...(options.tabIds ?? prefRef.current?.openPageIds ?? [])]
    let replaced: string | undefined
    if (id && !ids.includes(id)) {
      const reuse = options.historyTarget ? options.historyTarget.occupant : options.newTab ? undefined : old?.id
      const index = reuse ? ids.indexOf(reuse) : -1
      if (index < 0) ids.push(id)
      else {
        replaced = ids[index]
        ids[index] = id
      }
    }
    const pagePrefs = { tabIds: ids, closed: options.closed, recordVisit: options.recordVisit ?? true }
    function commitVisit() {
      pageHistory.current.visit(id, replaced, options.historyTarget?.index)
      setNavigation(pageHistory.current.snapshot())
      discardClosedSessions(ids)
    }
    function prepareEditorFocus(tab: PageSession) {
      resumedFromTree.current = null
      if (options.focusEditor) return true
      // The user may have moved to another row while the page was loading.
      if (!options.resumeEditingFrom || document.activeElement !== options.resumeEditingFrom) return false
      const { state } = tab.editor
      const { selection } = state
      // Disjoint ranges can contain only images, and cells can contain text.
      const resume = selection instanceof TextSelection && selection.$cursor
        ? tab.hadEditorFocus && !pickedLinePositions(state).length
        : selection.from !== selection.to && !(selection instanceof NodeSelection || selection instanceof CellSelection) &&
          hasSelectedLines(state)
      if (resume) resumedFromTree.current = tab
      return resume
    }
    if (id && id === active.current?.id) {
      await rememberPage(tree, id, pagePrefs)
      commitVisit()
      const pos = options.anchor && anchorPosition(active.current, options.anchor)
      if (options.fromLinkAt !== undefined && (options.anchor || options.pdf))
        rememberLinkVisit(origin ?? active.current, id, options.fromLinkAt)
      if (options.anchor) jumpToAnchor(active.current, options.anchor, pos)
      if (options.returnTo) restoreLinkVisit(active.current, options.returnTo)
      if (prepareEditorFocus(active.current)) focusPaneSelection(active.current.editor.view)
      if (options.pdf) showPdfTarget(active.current, options.pdf)
      if (options.mediaTarget) {
        stopReadingAlignment.current?.()
        stopReadingAlignment.current = selectOpenMedia(active.current, options.mediaTarget, paperScroll.current)
      }
      if (options.occurrence) {
        await showNoteOccurrence(active.current, options.occurrence)
      }
      if (options.search) {
        stopReadingAlignment.current?.()
        stopReadingAlignment.current = selectSearchResult(active.current, options.search)
      }
      return
    }
    if (old) pauseMathGraphs(old.editor)
    old?.editor.setEditable(false, false)
    try {
      if (!options.storedCopy) await flush()
      if (replaced && replaced !== old?.id) {
        const background = sessions.current.get(replaced)
        await background?.writer.flush()
        await background?.flushHeadingFolds()
        await background?.flushVideoPositions()
      }
      let next = id ? sessions.current.get(id) ?? null : null
      if (id) {
        // Reuse undo history only while the canonical file still has the
        // revision saved when this tab was last active.
        const snapshot = await api.readPage(id)
        if (next?.writer.savedRevision !== snapshot.revision) {
          const cached = next
          if (hasPanel(id)) throw Error(t('A nota está aberta em uma divisão e foi alterada no disco. Feche as divisões dessa nota antes de recarregar.'))
          next = await createSession(id, snapshot)
          cached?.editor.destroy()
          sessions.current.set(id, next)
        }
      }
      if (options.anchor && next) anchorPosition(next, options.anchor)
      await rememberPage(tree, id, pagePrefs)
      if (id && origin && options.fromLinkAt !== undefined) rememberLinkVisit(origin, id, options.fromLinkAt)
      rememberView(old)
      const keepTab = !!old && ids.includes(old.id)
      old?.setPlaybackActive(false, keepTab)
      const savingPlayback = old?.flushVideoPositions().catch(notify)
      navigationTab.current = next
      active.current = next
      if (old && hasPanel(old.id)) old.editor.setEditable(!old.readOnly, false)
      next?.setReadOnly(isReadOnly(next.id))
      focusEditorOnMount.current = !!next && prepareEditorFocus(next)
      searchOnMount.current = options.search
      mediaOnMount.current = options.mediaTarget
      pdfOnMount.current = options.pdf
      occurrenceOnMount.current = options.occurrence
      anchorOnMount.current = options.anchor
      returnOnMount.current = options.returnTo
      setSession(next)
      setEmptyNotebook(next ? null : (options.notebook ?? null))
      setStatus('saved')
      if (!options.search && !findBar.current?.collapsed) setFind(null)
      setError('')
      commitVisit()
      // Show the new note immediately, but finish saving before a queued
      // Back command can recreate the discarded players from disk.
      if (!keepTab) await savingPlayback
    } catch (e) {
      discardClosedSessions(prefRef.current?.openPageIds ?? [])
      old?.editor.setEditable(!old.readOnly, false)
      throw e
    }
  }
  async function exclusive(task: () => Promise<void>, modal = false) {
    if (locked.current) return
    locked.current = true
    setActivity('busy')
    try {
      await task()
    } catch (e) {
      if (modal) setFormError(e instanceof Error ? e.message : String(e))
      else notify(e)
    } finally {
      locked.current = false
      setActivity(null)
      const next = queuedActions.current.shift()
      if (next) void exclusive(next)
    }
  }

  function enqueueAction(task: () => Promise<void>) {
    if (locked.current) queuedActions.current.push(task)
    else void exclusive(task)
  }
  // EditorContent recreates the card's node view on mount. An event sent to
  // the detached editor just after setSession would miss its reader entirely.
  function showPdfTarget(tab: PageSession, dest: PdfTarget) {
    if (tab.editor.isDestroyed) return
    stopReadingAlignment.current?.()
    pdfVisit.current?.abort()
    pdfVisit.current = new AbortController()
    const { signal } = pdfVisit.current
    const { src, documentId } = dest.ref
    const detail = { id: dest.mark, page: dest.page, signal }
    const view = tab.editor.view
    let found: number | undefined
    view.state.doc.descendants((node, pos) => {
      if (found !== undefined) return false
      if (node.type.name === 'documentFile' && node.attrs.src === src &&
          attachmentId(src, node.attrs.documentId) === documentId) found = pos
    })
    if (found !== undefined) {
      revealHeadingPosition(view, found)
      const card = view.nodeDOM(found)
      if (card instanceof HTMLElement && card.classList.contains('pdf-card')) {
        card.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        card.dispatchEvent(new CustomEvent('pdf-open-point', { detail }))
        return
      }
    }
    // Only a verified file property has no inline reader of its own.
    if (!dest.property) return notify(missingPdfReading())
    void import('./pdf-reference')
      .then(({ openPdfReference }) => {
        if (!signal.aborted && active.current === tab) return openPdfReference(api, dest.ref, detail)
      }).catch(notify)
  }
  const visitPdf = useEffectEvent((href: string, pos?: number) => {
    const dest = pdfDestination(href)
    if (!dest) return
    enqueueAction(async () => {
      if (prefRef.current?.previewPdf === false) throw Error(t('A leitura deste formato na nota está desativada nas preferências.'))
      const current = active.current
      const workspace = pdfWorkspace()
      if (!current || !workspace) return
      const fromLinkAt = pos ?? current.editor.state.selection.from
      let location = await workspace.locate(dest)
      let page = location.pages.find(p => p.id === dest.origin)
      if (!page && location.pages.length === 1) page = location.pages[0]
      if (!page) {
        const { choosePdfDestination } = await import('./pdf-reference')
        const id = await choosePdfDestination(latestTree.current, location.pages.map(p => p.id))
        if (!id) return
        location = await workspace.locate(dest)
        page = location.pages.find(p => p.id === id)
        if (!page) throw Error(missingPdfReading())
      }
      if (current !== active.current || workspace !== pdfWorkspace()) return
      const pdf = { ref: location.ref, property: page.property, mark: dest.mark, page: location.mark.page }
      if (page.id === current.id) return showPdfTarget(current, pdf)
      const pane = visiblePanel(page.id)
      if (pane && navigationTab.current?.id !== page.id) {
        rememberLinkVisit(current, page.id, fromLinkAt)
        flushSync(() => focusPane(pane.tab))
        return showPdfTarget(pane.tab, pdf)
      }
      await openPage(page.id, latestTree.current, { newTab: true, fromLinkAt, pdf })
    })
  })
  async function leavePdfReader() {
    if (document.fullscreenElement) await document.exitFullscreen()
    document.querySelector<HTMLDialogElement>('dialog.pdf-reference[open]')?.close()
    if (active.current) restoreExpandedCard(active.current.editor.view)
  }
  async function showNoteOccurrence(tab: PageSession, row: NoteOccurrence) {
    if (tab.writer.savedRevision && (await api.readPage(tab.id)).revision !== tab.writer.savedRevision)
      throw Error(t('Esta nota também mudou no disco. Reabra a nota para consultar a ocorrência atual.'))
    if (active.current !== tab) flushSync(() => focusPane(tab))
    stopReadingAlignment.current?.()
    stopReadingAlignment.current = selectNoteOccurrence(tab, row, paperScroll.current)
  }
  const followPdfCitation = useEffectEvent((row: LibraryOccurrence, rows: LibraryOccurrence[]) => enqueueAction(async () => {
    const matches = rows.filter(r => r.pageId === row.pageId)
    if (!matches.length || !resolveOccurrence(matches, row, matches[0].revision))
      throw Error(t('Esta ocorrência foi alterada. Consulte os links novamente.'))
    await followNoteOccurrence(row)
  }))
  async function followNoteOccurrence(row: NoteOccurrence) {
    pdfVisit.current?.abort()
    await leavePdfReader()
    const pane = visiblePanel(row.pageId)
    if (!('href' in row) && active.current?.id === row.pageId) await showNoteOccurrence(active.current, row)
    else if (pane && navigationTab.current?.id !== row.pageId) await showNoteOccurrence(pane.tab, row)
    else await openPage(row.pageId, latestTree.current, { newTab: true, focusEditor: true, occurrence: row })
    followPage(row.pageId)
  }
  function createExtractedNote(blocks: PMNode[], pdfPage?: string) {
    const origin = active.current
    return new Promise<void>((resolve, reject) => enqueueAction(async () => {
      let note: TreeItem
      try {
        if (origin !== active.current) throw Error(t('Abra a nota e tente novamente.'))
        await flush()
        const source = latestTree.current.find(item => item.id === origin?.id)
        if (origin && !source) throw Error(t('Abra a nota e tente novamente.'))
        const label = [t('Texto extraído'), pdfPage, source?.name].filter(Boolean).join(' — ')
        const name = label.slice(0, 200).replace(/[\ud800-\udbff]$/, '')
        const doc = blocks[0].type.schema.topNodeType.createChecked(null, blocks)
        note = await api.create('page', source?.parentId ?? null, name, serializeMarkdown(doc))
      } catch (error) {
        reject(error)
        return
      }
      // The new file is committed. A navigation failure must not offer to
      // create it a second time or leave the original preview blocking access.
      resolve()
      if (pdfPage) await leavePdfReader().catch(notify)
      openRecoveredCopy(note)
    }))
  }
  const createPdfTextNote = useEffectEvent((text: string, page: string) => {
    const schema = active.current?.editor.schema ?? parseDocument('').type.schema
    return createExtractedNote([extractedParagraph(schema, text)], page)
  })
  const createPdfNote = useEffectEvent(async (name: string) => {
    const source = latestTree.current.find(item => item.id === active.current?.id)
    const item = await api.create('page', source?.parentId ?? null, name)
    replaceTree(await api.list())
    return item.id
  })
  useEffect(() => {
    const dispose = installPdfWorkspace(createPdfWorkspace({
      api, sessions: sessions.current, preferences: () => prefRef.current,
      preserveOcrLines: enabled => prefer({ ocrPreserveLines: enabled }),
      current: () => active.current?.id, pages: () => latestTree.current,
      create: createPdfNote, createFromText: createPdfTextNote, follow: followPdfCitation, show: visitPdf,
    }))
    function exportCopy(e: Event) {
      const { ref, includeComments } = (e as CustomEvent<{ ref: AttachmentReference; includeComments: boolean }>).detail
      void api.exportAnnotatedPdf(ref, includeComments).catch(notify)
    }
    document.addEventListener('pdf-export-copy', exportCopy)
    return () => {
      dispose()
      document.removeEventListener('pdf-export-copy', exportCopy)
    }
  }, [api])
  function openVersions(item: TreeItem, naming = false) {
    setMenu(null)
    enqueueAction(async () => {
      const tab = sessions.current.get(item.id)
      const source: VersionsSource = { page: item, versions: [] }
      try {
        if (tab) {
          pauseMathGraphs(tab.editor)
          await tab.flushMedia()
          await tab.writer.flush()
        }
        const disk = await api.readPage(item.id)
        if (tab && tab.writer.savedRevision !== disk.revision) throw Error(t('A nota mudou no disco.'))
        source.current = disk
      } catch (error) {
        // History remains useful even when the canonical file cannot be opened.
        source.warning = (error instanceof Error ? error.message : String(error)) +
          ' ' + t('A comparação e a criação de versões estão indisponíveis.')
      }
      source.versions = await api.listPageVersions(item.id)
      showForm({ type: 'versions', source, naming })
    })
  }
  async function prepareBackup() {
    await flush()
    await pendingPrefs.current
    setBackupNotice(null)
  }
  function openBackups() {
    void exclusive(async () => {
      await prepareBackup()
      setBackupOpen(true)
    }, form?.type === 'preferences')
  }
  function dismissBackupWarning() {
    if (unavailableFolder) {
      setUnavailableFolder(null)
      void api.dismissBackupFolderWarning().catch(notify)
    }
    setBackupFailure('')
  }
  function retryBackup(action: 'retry' | 'chooseBackupFolder') {
    void exclusive(async () => {
      await prepareBackup()
      // A scheduled retry may have started or finished while saving edits.
      const status = await api.backupStatus()
      if (!status.folder || status.running || !(status.error || status.destinationError)) return
      try {
        if (action === 'chooseBackupFolder') await api.chooseBackupFolder()
        else if (status.destinationError) await api.recheckBackupFolder()
        else await api.backupNow()
      } catch (cause) {
        const latest = await api.backupStatus()
        if (latest.error || latest.destinationError) setBackupFailure(backupErrorMessage(cause))
        else notify(cause)
      }
    })
  }
  async function linkCalendarDate(id: string, date: string | null) {
    const calendarDates = { ...prefRef.current!.calendarDates }
    if (date) calendarDates[id] = date
    else delete calendarDates[id]
    await commitPreferences({ calendarDates })
  }
  function openTemplates(mode: TemplateMode) {
    const tab = active.current
    const snapshot = tab?.editor.state
    const current = () => active.current === tab && (!tab || (!tab.editor.isDestroyed &&
      tab.editor.state.doc === snapshot?.doc && tab.editor.state.selection.eq(snapshot.selection)))
    const parent = mode === 'insert' ? page?.parentId ?? null : creationParent
    const destination = items.find(item => item.id === parent)
    const path = notebookPath(items, trail(items, parent), ' › ')
    enqueueAction(async () => {
      const initial = await api.noteTemplates()
      let source: TemplateSource | undefined
      if (mode === 'save' && tab && page && snapshot) {
        const [layouts, labels] = await Promise.all([api.headers(), api.tags()])
        source = {
          name: page.name, selected: !snapshot.selection.empty, header: layouts.pages[tab.id],
          tagIds: labels.tags.filter(t => (t.manualPageIds ?? t.pageIds).includes(tab.id)).map(t => t.id),
          capture(onlySelection) {
            if (!current()) throw Error(t('A nota ou a seleção mudou. Abra o diálogo novamente.'))
            return captureNoteTemplate(tab.editor, onlySelection)
          },
        }
      }
      if (mode !== 'create' && (!current() || !tab)) throw Error(t('Abra a nota e tente novamente.'))
      showForm({ type: 'noteTemplates', mode, initial, source, destination, path, current })
    })
  }
  async function prepareTemplate(parentId: string | null,
    choice?: { template?: NoteTemplate; revision: number }): Promise<TemplateUse | undefined> {
    if (!choice) {
      const catalog = await api.noteTemplates(parentId)
      choice = { template: defaultNoteTemplate(catalog, parentId), revision: catalog.revision }
    }
    const { template, revision } = choice
    if (!template) return
    const notebook = latestTree.current.find(item => item.id === parentId)?.name ?? libraries.name
    const { markdown } = templateContent(template.markdown, notebook)
    return { parentId, id: template.id, revision, markdown: markdown === template.markdown ? undefined : markdown }
  }
  function linkedTemplate(sourceId: string) {
    const tree = latestTree.current
    const source = tree.find(item => item.id === sourceId)
    if (source) return prepareTemplate(linkNoteParent(source, tree, prefRef.current!.linkNoteFolder))
  }
  async function createNote(parent: string | null, name: string, choice?: { template?: NoteTemplate; revision: number }) {
    const use = await prepareTemplate(parent, choice)
    return use ? api.createFromTemplate(parent, name, use.id, use.revision, use.markdown) : api.create('page', parent, name)
  }
  function addItem(kind: TreeItem['kind'], dated?: { date: string; name: string },
    choice?: { template?: NoteTemplate; revision: number; destination?: TreeItem }) {
    if (kind === 'notebook') {
      showForm({ type: 'createNotebook', parent: creationParent })
      return
    }
    enqueueAction(async () => {
      await flush()
      const parent = choice ? choice.destination?.id ?? null : creationParent
      const note = await createNote(parent, dated?.name ?? t('Untitled'), choice)
      const tree = await api.list()
      replaceTree(tree)
      if (dated) {
        try { await linkCalendarDate(note.id, dated.date) }
        catch { notify(new Error(t('A nota foi criada, mas não foi possível vinculá-la à data. Use “Vincular nota atual” para tentar novamente.'))) }
      }
      await openPage(note.id, tree, dated ? { newTab: true, focusEditor: true } : {})
      revealInTree(tree, note)
      setSelected([note.id])
      if (!dated) setNamingPage(note.id)
    })
  }
  function organizeTabs(order: TabOrder) {
    enqueueAction(async () => {
      const current = prefRef.current
      const ids = current?.openPageIds
      if (!current || !ids || ids.length < 2) return
      const sorted = orderOpenTabs(ids, latestTree.current, order)
      const patch: Partial<Preferences> = {}
      if (sorted.some((id, i) => id !== ids[i])) patch.openPageIds = sorted
      if (order !== 'name' && order !== current.tabGroupBasis) patch.tabGroupBasis = order
      if (Object.keys(patch).length) await commitPreferences(patch)
    })
  }
  function openBackground(id: string) {
    if (selected.length > 1 && selected.includes(id)) {
      const selection = new Set(selected)
      openPageTabs(selectedNoteIds(items, items.filter(node => selection.has(node.id))), { background: true })
    } else openPageTabs([id], { background: true })
  }
  function openPageTabs(pageIds: string[], options: TabBatchOptions = {}, confirmedCount?: number) {
    enqueueAction(async () => {
      const tree = latestTree.current
      const available = new Set(tree.filter(item => item.kind === 'page').map(item => item.id))
      const ids = pageIds.filter(id => available.has(id))
      if (!ids.length) return
      const tabIds = new Set(prefRef.current?.openPageIds)
      const before = tabIds.size
      for (const id of ids) tabIds.add(id)
      const count = tabIds.size - before
      if (count > 10 && confirmedCount !== count) {
        setPendingTabs({ ids, count, options })
        return
      }
      if (options.background) {
        if (!count) return
        // Add only tab IDs. Opening an editor would move focus away from the current pane.
        await rememberPage(tree, navigationTab.current?.id ?? null, { tabIds: [...tabIds], closed: [] })
        pageHistory.current.syncTabs(tabIds)
        return
      }
      const activeId = options.preferredPageId === undefined ? navigationTab.current?.id : options.preferredPageId
      const id = activeId && ids.includes(activeId) ? activeId : ids[0]
      await openPage(id, tree, { tabIds: [...tabIds], closed: [], focusEditor: true, recordVisit: options.recordVisit })
      setError('')
    })
  }
  function showFavorites(entryId?: string) {
    if (prefRef.current?.panelCollapsed) prefer({ panelCollapsed: false })
    setFavoriteLocation(current => ({ entryId, serial: (current?.serial ?? 0) + 1 }))
  }
  function updateFavorites(edit: (entries: FavoriteEntry[]) => FavoriteEntry[]) {
    const next = favoriteWrites.current.then(async () => {
      const current = prefRef.current!.favorites
      const favorites = edit(current)
      if (favorites !== current) await commitPreferences({ favorites })
    })
    favoriteWrites.current = next.catch(() => {})
    return next
  }
  async function addToFavorites(ids: string[], parentId: string | null, newFolderName?: string) {
    const available = new Set(latestTree.current.map(node => node.id))
    if (!ids.length || ids.some(id => !available.has(id))) throw Error(t('Um dos itens selecionados já não está na biblioteca.'))
    let message = ''
    await updateFavorites(entries => {
      const folders = newFolderName === undefined ? entries : createFavoriteFolder(entries, parentId, newFolderName)
      const destination = folders === entries ? parentId : folders[folders.length - 1].id
      const result = addFavoriteTargets(folders, destination, ids)
      const path = favoriteFolderPaths(folders).get(destination)!
      const added = result.length - folders.length
      if (added === 0) message = ids.length === 1 ? t('O atalho já está em') + ' ' + path + '.' : t('Os atalhos já estão em') + ' ' + path + '.'
      else message = (added === 1 ? t('Atalho salvo em') + ' ' : added + ' ' + t('atalhos salvos em') + ' ') + path + '.'
      return result
    })
    notifyLibraryAction({ tone: 'link', message })
  }
  function setTabCountMode(mode: TabCountChoice) {
    enqueueAction(() => commitPreferences(mode === 'hidden'
      ? { showTabCount: false }
      : { showTabCount: true, tabCountMode: mode }))
  }
  function toggleTabColors() {
    enqueueAction(async () => {
      const current = prefRef.current
      if (current) await commitPreferences({ colorTabGroups: !current.colorTabGroups })
    })
  }
  function closeTabs(reference: string | undefined, mode: TabCloseMode) {
    enqueueAction(async () => {
      const ids = prefRef.current?.openPageIds ?? []
      const activeId = navigationTab.current?.id
      const id = reference ?? activeId
      if (!id) return
      const index = ids.indexOf(id)
      if (index < 0) return
      const closed = ids.filter((tab, i) => {
        switch (mode) {
          case 'one': return tab === id
          case 'others': return tab !== id
          case 'left': return i < index
          case 'right': return i > index
          case 'all': return true
        }
      })
      if (!closed.length) return
      const closing = new Set(closed)
      const remaining = ids.filter(tab => !closing.has(tab))
      const tree = latestTree.current
      // Only the active editor accepts edits. Finish any queued background writes as well.
      await Promise.all(closed.filter(tab => tab !== activeId).map(async tab => {
        const session = sessions.current.get(tab)
        await session?.writer.flush()
        await session?.flushHeadingFolds()
        await session?.flushVideoPositions()
      }))
      if (activeId && closing.has(activeId)) {
        const next = ids.slice(ids.indexOf(activeId) + 1).find(tab => !closing.has(tab)) ?? remaining.at(-1) ?? null
        const history = [activeId, ...closed.filter(tab => tab !== activeId)]
        const focusEditor = !reference && active.current?.editor.view.hasFocus()
        await openPage(next, tree, { tabIds: remaining, closed: history, focusEditor, recordVisit: false })
        followPage(next)
      } else {
        await rememberPage(tree, activeId ?? null, { tabIds: remaining, closed })
        discardClosedSessions(remaining)
      }
    })
  }
  function reopenTab(requested?: string) {
    enqueueAction(async () => {
      const history = prefRef.current?.recentlyClosedPageIds ?? []
      const id = requested ?? history[0]
      if (!id || !history.includes(id)) return
      const tree = latestTree.current
      if (!tree.some(node => node.id === id && node.kind === 'page')) return
      await openPage(id, tree, { newTab: true, focusEditor: true })
      followPage(id)
    })
  }
  function showInTree(ids: readonly string[], focus: 'focusRow' | 'keepEditorFocus' = 'focusRow') {
    enqueueAction(async () => {
      await newPageName.current?.commit()
      // Another action can move or remove a row while its notice is visible.
      const tree = latestTree.current
      const valid = ids.length > 1 ? new Set(tree.map(node => node.id)) : null
      const group = ids.filter(id => !valid || valid.has(id))
      const id = group[0]
      const item = tree.find(node => node.id === id)
      if (!item) return
      if (focus === 'keepEditorFocus') {
        // The first click may have failed to activate the tab. Don't reveal a different note.
        if (navigationTab.current?.id !== id) return
        if (prefRef.current?.panelCollapsed) zoomAnchor.current = captureZoomAnchor(paperScroll.current)
      } else setFavoriteLocation(null)
      revealInTree(tree, item, focus, group.length > 1 ? new Set(group) : undefined)
      if (focus === 'keepEditorFocus') followPage(id)
      else setSelected(group)
    })
  }
  useLayoutEffect(() => {
    if (focusAfterRemoval.current) {
      focusAfterRemoval.current = false
      const tree = document.querySelector<HTMLElement>('.library .tree-scroll')
      const focus = tree?.querySelector<HTMLElement>('[role="treeitem"][aria-selected="true"]') ??
        tree?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]') ?? tree
      focus?.focus({ preventScroll: true })
    }
    const reveal = pendingReveal.current
    if (!reveal) return
    pendingReveal.current = null
    const item = reveal.target === 'tab'
      ? document.getElementById('page-tab-' + reveal.id)?.closest<HTMLElement>('.page-tab.current')
      : document.querySelector<HTMLElement>(`.app [role="treeitem"][data-id="${CSS.escape(reveal.id)}"]`)
    if (!item) return
    if (reveal.focusRow) item.focus({ preventScroll: true })
    item.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const rows = reveal.group && reveal.group.size > 1
      ? [...document.querySelectorAll<HTMLElement>('.library [role="treeitem"]')].filter(row => reveal.group!.has(row.dataset.id!))
      : [item]
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    // Forced colors can flatten the entire background pulse to the same color.
    if (reveal.target === 'tree' && (reduced || matchMedia('(forced-colors: active)').matches)) {
      for (const row of rows) row.dataset.revealed = ''
      const clear = () => { for (const row of rows) delete row.dataset.revealed }
      const timer = window.setTimeout(clear, 1400)
      return () => {
        window.clearTimeout(timer)
        clear()
      }
    }
    if (reduced) return
    const animations = rows.map(row => row.animate([
      { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, var(--side))', offset: 0.32 },
    ], { id: reveal.target + '-reveal', duration: 950, easing: 'ease-in-out' }))
    return () => { for (const animation of animations) animation.cancel() }
  }, [selected])
  useLayoutEffect(() => {
    const id = scrollAfterStep.current
    if (id) {
      scrollAfterStep.current = undefined
      document.querySelector<HTMLElement>(`.app [role="treeitem"][data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [items])
  function selectTab(id: string, focusEditor = false) {
    enqueueAction(async () => {
      const tree = latestTree.current
      if (!prefRef.current?.openPageIds?.includes(id)) return
      await openPage(id, tree, { focusEditor })
      followPage(id)
    })
  }
  function navigate(request: number | HistoryCommand) {
    enqueueAction(async () => {
      // Resolve shortcuts after queued visits. A click targets the exact
      // note displayed when its menu or button was used.
      const target = pageHistory.current.destination(request)
      if (!target || (typeof request === 'number' && target.id !== navigation.entries[request])) return
      await openPage(target.id, latestTree.current, { historyTarget: target, focusEditor: true })
      followPage(target.id)
    })
  }
  function openSearchResult(id: string, term: string, imageSrc?: string, target?: Partial<SearchTarget>) {
    enqueueAction(async () => {
      const tree = latestTree.current
      if (!tree.some(node => node.id === id && node.kind === 'page')) throw Error(t('A nota já saiu da biblioteca.'))
      await openPage(id, tree, { newTab: true, focusEditor: true, search: { term, imageSrc, ...target } })
      followPage(id)
    })
  }
  function copyNoteLink(id: string) {
    void exclusive(async () => {
      await newPageName.current?.commit()
      await pageName.current?.commit()
      await api.copyNoteLink(id)
      notifyLibraryAction({ tone: 'link', message: t('Link da nota copiado.') })
    })
  }
  async function copyImageText(src: string) {
    if (imageCopy === 'reading') return
    setImageCopy('reading')
    try {
      const copied = await api.copyImageText(src)
      setImageCopy(copied ? 'copied' : 'empty')
    } catch (e) {
      setImageCopy(null)
      notify(e)
    }
  }
  function rememberLinkVisit(origin: PageSession, destination: string, pos: number) {
    // openPage may already have moved focus (and paperScroll) to the main tab.
    const area = origin.editor.view.dom.closest<HTMLElement>('.paper-scroll')
    if (!area) return
    const sourcePane = currentWorkspace.current.panels.find(pane => pane.tab === origin)?.id
    const revision = origin.writer.savedRevision
    const visit = { source: origin.id, sourcePane, destination, pos, revision,
      reading: captureReadingPosition(area, origin.editor.view, revision) }
    setLinkVisits(history => [...history.slice(-49), visit])
  }
  function anchorPosition(tab: PageSession, anchor: LibraryAnchor) {
    if (anchor.kind === 'table') return tableAnchorPosition(tab.editor.state.doc, anchor.anchorId)
    const heading = outlineHeadings(tab.editor.state.doc).find(entry => entry.anchorId === anchor.anchorId)
    if (!heading) throw Error(t('O título de destino já não está nesta nota.'))
    return heading.pos
  }
  function jumpToAnchor(tab: PageSession, anchor: LibraryAnchor, pos = anchorPosition(tab, anchor)) {
    if (anchor.kind === 'table') jumpToTable(tab.editor.view, pos)
    else jumpToHeading(tab.editor.view, pos)
  }
  async function reserveNoteLink(name: string) {
    const result = await api.reserveNoteLink(name)
    if (!latestTree.current.some(item => item.id === result.id)) {
      applyPreferences({ pendingNoteLinks: { ...prefRef.current!.pendingNoteLinks, [result.id]: result.name } })
    }
    return result
  }
  function visitOccurrence(row: LibraryOccurrence) {
    enqueueAction(async () => {
      const tree = latestTree.current
      await openPage(row.pageId, tree, { occurrence: row, newTab: true, focusEditor: true })
      const item = tree.find(node => node.id === row.pageId)
      if (item) revealInTree(tree, item, 'keepEditorFocus')
      followPage(row.pageId)
    })
  }
  function viewArchivedLink(id: string) {
    setForm(null)
    setTrashFocus(id)
    setTrashOpen(true)
  }
  async function restoreLinkedNote(request: RecoveryRequest, parent: string | null) {
    const { id, info, source } = request
    if (info.state !== 'trash') return
    await flush()
    const current = await api.linkTargetInfo(id)
    if (current.state !== 'trash' || current.entry.id !== info.entry.id || current.entry.deletedAt !== info.entry.deletedAt)
      throw Error(t('A Lixeira mudou. Consulte novamente o link.'))
    await api.restore(info.entry.id, parent)
    setForm(null)
    await Promise.all([reloadHierarchy(), syncTrashHistory()])
    notifyLibraryAction({ tone: 'restore', message: '“' + info.item.name + t('” restaurada.') })
    openLinkedDestination(libraryDestination(source.href)!, source.pos, source.pageId)
  }
  function applyRecovery(request: RecoveryRequest, action: RecoveryAction) {
    setFormError('')
    void exclusive(async () => {
      if (action.kind === 'restore') return restoreLinkedNote(request, action.parent)
      const { destination, plan, all } = action
      await flush()
      await pendingPrefs.current
      await validateRepairSource(linkEditContext, plan)
      if ((await api.linkTargetInfo(request.id)).state !== 'missing')
        throw Error(t('O destino original mudou. Consulte novamente o link.'))
      const creating = 'name' in destination
      const item = creating
        ? await api.createReplacementNote(request.id, request.source.pageId, destination.name, await linkedTemplate(request.source.pageId))
        : (await api.list()).find(node => node.id === destination.id && node.kind === 'page')
      if (!item) throw Error(t('A nota escolhida não está mais disponível.'))
      const result = await applyLinkRepair(linkEditContext, plan, noteLink(item.id), all)
      if (creating) await reloadHierarchy()
      setForm(null)
      if (result.changed) {
        notifyLibraryAction({ tone: 'link', message: result.changed === 1
          ? t('Link atualizado para “') + item.name + '”.' : result.changed + ' ' + t('links atualizados para “') + item.name + '”.' })
      }
      if (result.errors.length) {
        const message = result.changed ? result.changed + ' ' + t('link(s) atualizado(s).') + ' ' :
          creating ? t('A nota “') + item.name + t('” foi criada, mas o vínculo não foi salvo.') + ' ' : ''
        notify(message + result.errors.join('\n'))
        return
      }
      openLinkedDestination({ kind: 'note', id: item.id }, request.source.pos, request.source.pageId)
    }, true)
  }
  function openLinkedDestination(target: LibraryDestination, pos?: number, sourceId = active.current?.id,
    row?: LibraryOccurrence, confirmation?: { skipNext: boolean }) {
    enqueueAction(async () => {
      let tree = latestTree.current
      let item = tree.find(item => item.id === target.id &&
        item.kind === (target.kind === 'notebook' ? 'notebook' : 'page'))
      const current = prefRef.current
      if (!item && target.kind === 'note' && sourceId && current?.pendingNoteLinks[target.id]) {
        if (current.confirmPendingNoteCreation && !confirmation) {
          const source = tree.find(node => node.id === sourceId && node.kind === 'page')
          if (!source) throw Error(t('A nota de origem não está disponível.'))
          const parent = linkNoteParent(source, tree, current.linkNoteFolder)
          const path = notebookPath(tree, trail(tree, parent), ' › ')
          showForm({
            type: 'createPendingNote', name: current.pendingNoteLinks[target.id],
            destination: current.linkNoteFolder === 'after' ? path + ' · ' + t('Logo abaixo da nota de origem') : path,
            confirm: skipNext => openLinkedDestination(target, pos, sourceId, row, { skipNext }),
          })
          return
        }
        await flush()
        await pendingPrefs.current
        item = await api.createLinkedNote(target.id, sourceId, await linkedTemplate(sourceId))
        if (confirmation?.skipNext) await commitPreferences({ confirmPendingNoteCreation: false }).catch(notify)
        tree = await api.list()
        replaceTree(tree)
        const location = item.parentId ? t('em “{0}”', notebookPath(tree, trail(tree, item.parentId), ' › ')) : t('na raiz da biblioteca')
        notifyLibraryAction({ tone: 'link', message: t('Nota “') + item.name + t('” criada') + ' ' + location + '.' })
      }
      if (!item && target.kind !== 'notebook' && sourceId && pos !== undefined) {
        const info = await api.linkTargetInfo(target.id)
        if (info.state === 'trash' || info.state === 'missing') {
          // An explorer result can refer to a different source tab. Use that
          // note for the repair location, occurrence and return navigation.
          if (row && row.pageId !== active.current?.id) {
            await openPage(row.pageId, tree, { newTab: true, focusEditor: true })
            followPage(row.pageId)
          }
          const tab = active.current
          if (row && tab) {
            const revision = row.revision?.startsWith('draft:') ? linkDraftRevision(tab.editor.state.doc) : tab.writer.savedRevision
            if (row.revision !== revision) throw Error(t('A nota mudou. Consulte os links novamente.'))
          }
          const source = linkSource(tab, row?.href ?? noteLink(target.id) +
            ('anchorId' in target ? '#' + target.kind + '-' + target.anchorId : ''), pos)
          if (!source || source.pageId !== sourceId || (row && (source.label !== row.label || source.pos !== row.from)))
            throw Error(t('O link mudou. Abra a ocorrência novamente.'))
          showForm({ type: 'linkRecovery', request: { source, id: target.id, info } })
          return
        }
      }
      if (!item) throw Error((target.kind === 'notebook' ? t('Caderno de destino indisponível.') : t('Nota de destino indisponível.')) +
        ' ' + t('Verifique a Lixeira ou a biblioteca de origem do link.'))
      if (item.kind === 'notebook') {
        await newPageName.current?.commit()
        if (active.current && pos !== undefined) rememberLinkVisit(active.current, active.current.id, pos)
        setFavoriteLocation(null)
      } else await openPage(item.id, tree, { newTab: true, focusEditor: true, fromLinkAt: pos,
        anchor: 'anchorId' in target ? target : undefined })
      revealInTree(tree, item, item.kind === 'notebook' ? 'focusRow' : 'keepEditorFocus')
      followPage(item.id)
    })
  }
  function openTableLink(tablePos: number) {
    const origin = active.current
    const item = latestTree.current.find(item => item.id === origin?.id)
    const table = origin?.editor.state.doc.nodeAt(tablePos)
    if (!origin || !item || !table) return
    enqueueAction(async () => {
      if (origin !== active.current || !origin.editor.isEditable) throw Error(t('A nota de origem já não está ativa.'))
      const { href, label } = await ensureTableLink({ api, sessions: sessions.current }, item, tablePos, table)
      await api.copyLink(href, label)
      notifyLibraryAction({ tone: 'link', message: t('Link da tabela copiado.') })
    })
  }
  function copyOutlineHeading(heading: OutlineHeading) {
    const origin = active.current
    const item = latestTree.current.find(item => item.id === origin?.id)
    if (!origin || !item) return
    const node = origin.editor.state.doc.nodeAt(heading.pos)
    enqueueAction(async () => {
      const context = { api, sessions: sessions.current }
      const headings = await listPageHeadings(context, item)
      const target = headings.find(entry => entry.pos === heading.pos)
      if (!target || origin.editor.state.doc.nodeAt(heading.pos) !== node) throw Error(t('O título mudou. Abra o sumário novamente.'))
      const href = await ensureHeadingLink(context, item, target)
      await api.copyLink(href, target.label)
      notifyLibraryAction({ tone: 'link', message: t('Link do título copiado.') })
    })
  }
  function restoreLinkVisit(tab: PageSession, visit: LinkVisit) {
    if (!paperScroll.current) return
    returnToLinkPosition(tab, visit)
    paperScroll.current.scrollTop = visit.reading.top
    tab.editor.view.dom.scrollLeft = visit.reading.left
  }
  function returnFromLink(visit: LinkVisit) {
    void exclusive(async () => {
      pdfVisit.current?.abort()
      const pane = visit.sourcePane !== undefined && visiblePanel(visit.source, visit.sourcePane)
      if (pane) {
        flushSync(() => focusPane(pane.tab))
        restoreLinkVisit(pane.tab, visit)
        focusSelection(pane.tab.editor.view)
      } else await openPage(visit.source, latestTree.current, { newTab: true, focusEditor: true, returnTo: visit })
      setLinkVisits(history => history.filter(entry => entry !== visit))
      followPage(visit.source)
    })
  }
  function selectTreeItem(item: TreeItem, action: TreeAction) {
    if (action === 'toggle') {
      setSelected((current) =>
        current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id],
      )
      return
    }
    if (action === 'newTab') openLibraryItem(item, true)
    else openLibraryItem(item, false, action)
  }
  function openLibraryItem(item: TreeItem, newTab: boolean, treeSource?: 'click' | 'keyboard') {
    const resumeEditingFrom = treeSource === 'click' && item.kind === 'page' ? document.activeElement : null
    if (treeSource) setSelected([item.id])
    else followPage(item.id)
    enqueueAction(async () => {
      const tree = latestTree.current
      const node = tree.find((n) => n.id === item.id)
      if (!node) return
      const pageId =
        node.kind === 'page'
          ? node.id
          : pageInNotebook(tree, node.id, prefRef.current?.lastPageByNotebook[node.id])
      try {
        await openPage(pageId, tree, {
          notebook: node.kind === 'notebook' ? node.id : undefined,
          newTab,
          resumeEditingFrom,
        })
      } catch (error) {
        setSelected((current) =>
          current.length === 1 && current[0] === item.id
            ? active.current
              ? [active.current.id]
              : []
            : current,
        )
        throw error
      }
    })
  }
  function openRecentItem(item: TreeItem, newTab: boolean) {
    revealInTree(latestTree.current, item, 'focusRow')
    openLibraryItem(item, newTab)
  }
  function showItemMenu(item: TreeItem, at: Anchor) {
    const inSelection = selected.includes(item.id)
    if (!inSelection) setSelected([item.id])
    const ids = new Set(inSelection ? selected : [item.id])
    setMenu({ name: 'item', at, targets: items.filter((node) => ids.has(node.id)), source: item })
  }
  function openMenuNote(id: string, newTab: boolean) {
    enqueueAction(async () => {
      const tree = latestTree.current
      if (tree.some(node => node.id === id && node.kind === 'page')) {
        await openPage(id, tree, { newTab, focusEditor: true })
      }
    })
  }
  function selectSiblings(source: TreeItem) {
    const others = siblings(items, source.parentId).filter((node) => node.id !== source.id)
    setSelected([...others.map((node) => node.id), source.id])
  }

  useEffect(() => {
    let disposed = false
    async function boot() {
      if (!api) throw Error(t('A biblioteca precisa do aplicativo desktop. Inicie com npm run dev.'))
      const previous = await api.beginTabSession()
      const [initial, tree, preferenceIssue, history, libraryCatalog] = await Promise.all([
        api.preferences(), api.list(), api.preferenceWarning(), api.trashHistory(), api.libraryCatalog(),
      ])
      if (disposed) return
      libraries.setCatalog(libraryCatalog)
      const warning = [libraryCatalog.warning, preferenceIssue].filter(Boolean).join(' ') || null
      setTrashHistory(history)
      setPreferenceWarning(warning)
      setLastTabSession(previous)
      prefRef.current = initial
      setPrefs(initial)
      replaceTree(tree)
      const pages = new Set(tree.filter((item) => item.kind === 'page').map((item) => item.id))
      const tabIds = initial.openPageIds?.filter((id) => pages.has(id))
      const last = initial.lastPageId
      const id = tabIds
        ? (last && tabIds.includes(last) ? last : tabIds[0] ?? null)
        : (last && pages.has(last) ? last : pages.values().next().value ?? null)
      if (id) setSelected([id])
      let needsRecovery = false
      try {
        await openPage(id, tree, { tabIds: tabIds ?? [], recordVisit: false })
        pageHistory.current.restorePair(last, initial.previousPageId)
        setNavigation(pageHistory.current.snapshot())
      } finally {
        // A missing or unreadable last note must not hide the rescue dialog.
        if (!disposed) {
          const entries = await api.listRecoveries()
          needsRecovery = entries.some(entry => entry.prompt)
          if (!disposed && needsRecovery) setRecoveries(entries)
        }
      }
      if (!disposed && !needsRecovery && !warning) {
        // A removable backup drive can take time to respond. Keep the editor available.
        void api.backupNotice().then(notice => {
          if (!disposed) setBackupNotice(notice)
        }).catch(() => {})
      }
    }
    // Post after the first frame with the note, empty library or recovery
    // message. Chromium may throttle a second frame while the window is hidden.
    void exclusive(boot).then(() => {
      if (!disposed) requestAnimationFrame(() => setTimeout(() => {
        if (!disposed) api?.libraryReady?.()
      }, 0))
    })
    // Start the Markdown writes before playback, network transfers or window
    // state can delay them. The queue reports errors and retains dirty edits.
    const flushNotes = () => Promise.all([...sessions.current.values()].map(tab => tab.writer.flush()))
    const checkpoint = () => {
      if (active.current) pauseMathGraphs(active.current.editor)
      void flushMarkdown().catch(notify)
      void flushNotes().catch(() => {})
    }
    const onVisibility = () => { if (document.hidden) checkpoint() }
    window.addEventListener('blur', checkpoint)
    window.addEventListener('pagehide', checkpoint)
    document.addEventListener('visibilitychange', onVisibility)
    const offSuspend = api?.onSuspend(checkpoint)
    async function flushPlayback(reason?: 'backup') {
      const tabs = [...sessions.current.values()].map(tab => tab.flushVideoPositions(reason))
      const saved = await Promise.all([flushPropertyPlayback(), ...tabs])
      return !saved.includes(false)
    }
    const offBackup = api?.onBeforeBackup(async () => {
      await flushMarkdown()
      await flushNotes()
      return flushPlayback('backup')
    })
    let closing: symbol | undefined
    function resumeEditing() {
      if (!closing) return
      closing = undefined
      const saved = closingReading.current
      closingReading.current = undefined
      const current = active.current
      current?.setPlaybackActive(true)
      for (const tab of displayedViews()) tab.editor.setEditable(!tab.readOnly, false)
      locked.current = false
      const area = paperScroll.current
      if (saved && current && area?.contains(current.editor.view.dom)) {
        stopReadingAlignment.current?.()
        stopReadingAlignment.current = restoreReadingPosition(area, current.editor.view, current.writer.savedRevision, saved)
      }
    }
    const off = api?.onCloseRequest(async () => {
      if (markdownGuard.current && !markdownGuard.current.allowClose()) return 'cancel' as const
      if (locked.current || savingFootnotes.current || pendingLinkEdits.current || tagLibrary.pending.current || headers.pending.current) {
        checkpoint()
        return false
      }
      const attempt = Symbol()
      closing = attempt
      locked.current = true
      if (active.current) pauseMathGraphs(active.current.editor)
      for (const tab of displayedViews()) tab.editor.setEditable(false, false)
      try {
        await flushMarkdown()
        await flushNotes()
        if (closing !== attempt) return false
        rememberView(active.current, true)
        active.current?.setPlaybackActive(false)
        // Include any objects whose insertion finishes during shutdown.
        await flush()
        await flushPlayback()
        await Promise.all([...sessions.current.values()].map(tab => tab.flushHeadingFolds()))
        await favoriteWrites.current
        try {
          await pendingPrefs.current
        } catch (e) {
          if (!prefRef.current) throw e
          await api.setPreferences(prefRef.current)
        }
        // Keep the editor locked until the window actually closes. Main can
        // cancel a timed-out session request while a write is still in flight.
        return closing === attempt
      } catch (e) {
        if (closing === attempt) {
          resumeEditing()
          notify(e)
        }
        return false
      }
    }, resumeEditing)
    return () => {
      disposed = true
      off?.()
      offSuspend?.()
      offBackup?.()
      window.removeEventListener('blur', checkpoint)
      window.removeEventListener('pagehide', checkpoint)
      document.removeEventListener('visibilitychange', onVisibility)
      active.current = navigationTab.current = null
      currentWorkspace.current = { panels: [], layout: initialLayout }
      discardClosedSessions([])
    }
    // One storage connection and one close handshake per window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api])

  useLayoutEffect(() => {
    for (const pane of panels) {
      if (isolation && pane.pageId !== isolation.pageId) continue
      const tab = pane.tab
      const saved = pendingPaneScroll.current.get(tab)
      if (!saved) continue
      pendingPaneScroll.current.delete(tab)
      const area = tab.editor.view.dom.closest<HTMLElement>('.paper-scroll')
      if (area) area.scrollTop = saved.top
      tab.editor.view.dom.scrollLeft = saved.left
      tab.setPlaybackActive(true)
    }
  }, [panels, isolation?.pageId])
  useLayoutEffect(() => {
    const session = primary
    if (paperScroll.current && session) {
      restoreCaretOnFocus.current = !focusEditorOnMount.current
      if (focusEditorOnMount.current) focusPaneSelection(session.editor.view)
      focusEditorOnMount.current = false
      session.setPlaybackActive(true)
      const saved = prefRef.current?.rememberReadingPosition && prefRef.current.readingPositions[session.id]
      const area = paperScroll.current
      const view = session.editor.view
      const mediaTarget = mediaOnMount.current
      mediaOnMount.current = undefined
      const pdfTarget = pdfOnMount.current
      pdfOnMount.current = undefined
      const occurrence = occurrenceOnMount.current
      occurrenceOnMount.current = undefined
      const anchor = anchorOnMount.current
      anchorOnMount.current = undefined
      const returning = returnOnMount.current
      returnOnMount.current = undefined
      if (returning) returnToLinkPosition(session, returning)
      stopReadingAlignment.current = restoreReadingPosition(area, view, session.writer.savedRevision,
        returning?.reading ?? (saved && !anchor && !occurrence && !mediaTarget && !pdfTarget && searchOnMount.current === undefined ? saved : undefined))
      if (pdfTarget) showPdfTarget(session, pdfTarget)
      if (mediaTarget) {
        try { stopReadingAlignment.current = selectOpenMedia(session, mediaTarget, area) } catch (e) { notify(e) }
      }
      if (occurrence) {
        try { stopReadingAlignment.current = selectNoteOccurrence(session, occurrence, area) } catch (e) { notify(e) }
      }
      if (anchor) jumpToAnchor(session, anchor)
      if (searchOnMount.current) {
        stopReadingAlignment.current?.()
        stopReadingAlignment.current = selectSearchResult(session, searchOnMount.current)
      }
      searchOnMount.current = undefined
      let timer: ReturnType<typeof setTimeout> | undefined
      const save = () => {
        clearTimeout(timer)
        // Removing thumbnails on close shortens the note. Neither the
        // debounced scroll event nor pagehide should save that layout.
        if (!closingReading.current && active.current === session) rememberView(session)
      }
      const schedule = () => {
        clearTimeout(timer)
        timer = setTimeout(save, 350)
      }
      area.addEventListener('scroll', schedule)
      view.dom.addEventListener('scroll', schedule)
      window.addEventListener('pagehide', save)
      const stopHighlight = showUnfocusedSelection(session.editor)
      return () => {
        stopHighlight?.()
        clearTimeout(timer)
        stopReadingAlignment.current?.()
        stopReadingAlignment.current = undefined
        area.removeEventListener('scroll', schedule)
        view.dom.removeEventListener('scroll', schedule)
        window.removeEventListener('pagehide', save)
      }
    }
  }, [primary])

  // The returning editor must already be active. Its background policy
  // would otherwise stop the animations requested on entry.
  useLayoutEffect(() => {
    if (editor && prefs?.playAnimationsOnOpen) refreshAnimationViews(editor.view, true)
  }, [editor, prefs?.playAnimationsOnOpen])

  usePageZoomInput(paperScroll, page && page.id + ':' + (panels.find(pane => pane.tab === session)?.id ?? 0), currentPageZoom, changePageZoom, prefs?.shortcuts)
  const zoom = pageZoomFor(prefs, page?.id)
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current
    zoomAnchor.current = null
    const article = paperScroll.current
    if (anchor && article?.contains(anchor.range.startContainer)) {
      article.scrollTop += anchor.range.getBoundingClientRect().top - anchor.top
    }
  }, [zoom, page?.id, prefs?.panelCollapsed])

  useEffect(() => {
    document.documentElement.dataset.theme = prefs?.theme || 'dark'
  }, [prefs?.theme])
  useEffect(() => {
    let disposed = false
    void api.listPlugins().then(next => {
      if (!disposed) setCatalog(next)
    }, () => {
      if (!disposed) setCatalog({ packages: [], errors: [t('Não foi possível carregar os plugins locais.')] })
    })
    return () => { disposed = true }
  }, [api])

  async function reloadHierarchy() {
    const tree = await api.list()
    replaceTree(tree)
    const current = prefRef.current!
    const nodes = new Map(tree.map((node) => [node.id, node]))
    setEmptyNotebook((id) => (id && nodes.has(id) ? id : null))
    const visits = Object.entries(current.lastPageByNotebook)
    const valid = visits.filter(([folder, id]) => nodes.get(id)?.parentId === folder)
    const expanded = current.expanded.filter((id) => nodes.has(id))
    const collapsed = current.collapsedNotebooks.filter((id) => nodes.has(id))
    const patch: Partial<Preferences> = {}
    if (valid.length !== visits.length) patch.lastPageByNotebook = Object.fromEntries(valid)
    if (expanded.length !== current.expanded.length) patch.expanded = expanded
    if (collapsed.length !== current.collapsedNotebooks.length) patch.collapsedNotebooks = collapsed
    if (current.lastPageId && !nodes.has(current.lastPageId)) patch.lastPageId = null
    if (current.previousPageId && !nodes.has(current.previousPageId)) patch.previousPageId = null
    const recent = current.recentlyClosedPageIds.filter(id => nodes.has(id))
    if (recent.length !== current.recentlyClosedPageIds.length) patch.recentlyClosedPageIds = recent
    const recentItems = current.recentItemIds.filter(id => nodes.get(id)?.kind === 'page')
    if (recentItems.length !== current.recentItemIds.length) patch.recentItemIds = recentItems
    const removedPanes = currentWorkspace.current.panels.filter(pane => !nodes.has(pane.pageId))
    if (removedPanes.length) {
      removePanels(removedPanes)
      discardClosedSessions((current.openPageIds ?? []).filter(id => nodes.has(id)))
    }
    if (current.openPageIds) {
      const open = current.openPageIds.filter((id) => nodes.get(id)?.kind === 'page')
      if (open.length !== current.openPageIds.length) {
        patch.openPageIds = open
        discardClosedSessions(open)
      }
    }
    if (Object.keys(patch).length) prefer(patch)
    return tree
  }
  async function refreshLibrary() {
    const tree = await reloadHierarchy()
    if (navigationTab.current) rememberPage(tree, navigationTab.current.id)
    else if (emptyNotebook) {
      const id = pageInNotebook(tree, emptyNotebook, prefRef.current?.lastPageByNotebook[emptyNotebook])
      if (id) await openPage(id, tree, { recordVisit: false })
    }
  }
  function transferNotes(direction: 'import' | 'export', target?: TreeItem) {
    enqueueAction(async () => {
      await flush()
      for (const tab of sessions.current.values()) if (tab !== active.current) await tab.writer.flush()
      showForm({ type: 'noteTransfer', direction, target })
    })
  }
  async function importTreeFile() {
    setImportNotice('')
    await flush()
    const result = await api.importTreeFile()
    if (!result) return
    await refreshLibrary()
    setError('')
    setImportNotice(
      t('Estrutura importada. Itens criados: {0}. Itens já existentes: {1}.', result.created, result.reused),
    )
  }
  async function move(roots: TreeItem[], parent: string | null, index: number, dropMode?: DropMode) {
    const before = latestTree.current
    const ids = roots.map(node => node.id)
    await api.moveMany(ids, parent, index)
    // A drag also offers to reveal items reordered within their original notebook.
    const moved = dropMode ? ids : roots.filter(node => node.parentId !== parent).map(node => node.id)
    if (moved.length && prefRef.current?.showActionNotices) {
      const counts = countLibrarySelection(before, new Set(moved))
      const path = parent && notebookPath(before, trail(before, parent))
      const destination = !path ? t('para a raiz da biblioteca')
        : dropMode === 'inside' ? t('para o fim de “{0}”', path) : t('para “{0}”', path)
      notifyLibraryAction({
        tone: 'move', dropIds: dropMode ? ids : undefined, message: libraryActionMessage(counts, 'move', destination),
      })
    }
    await refreshLibrary()
  }
  async function requestMove(ids: string[], parent: string | null, index: number, dropMode?: DropMode) {
    const tree = latestTree.current
    const invalid = validateMoveMany(tree, ids, parent)
    if (invalid) throw Error(invalid)
    const roots = selectionRoots(tree, ids)
    const destination = siblings(tree, parent)
    const reorder = roots.every((root) => root.parentId === parent)
    if (reorder && roots.every((root, offset) => destination[index + offset]?.id === root.id)) {
      setForm(null)
      return
    }
    if (ids.length > 1 && prefRef.current?.confirmMoveMultiple) {
      const coveredCount = ids.length - roots.length
      showForm({ type: 'confirmMove', targets: roots, parent, index, coveredCount, reorder, dropMode })
      return
    }
    await move(roots, parent, index, dropMode)
    setForm(null)
  }
  async function stepSiblings(ids: string[], direction: SiblingDirection) {
    await api.stepSiblings(ids, direction)
    const tree = await api.list()
    scrollAfterStep.current = ids.at(-1)
    replaceTree(tree)
  }
  function stepSelection(direction: SiblingDirection) {
    const ids = selected
    enqueueAction(async () => {
      if (ids.length > 1 && prefRef.current?.confirmMoveMultiple) {
        const targets = selectionRoots(latestTree.current, ids)
        showForm({ type: 'confirmStep', direction, targets, coveredCount: ids.length - targets.length })
      } else {
        await stepSiblings(ids, direction)
      }
    })
  }
  async function insertFiles(pick: () => ReturnType<DesktopAPI['pickFiles']>, pos?: number) {
    const current = active.current
    if (!current) return
    try {
      await current.insertFiles(pick, pos)
    } catch (e) {
      notify(e)
    } finally {
      if (current === active.current && !current.editor.isDestroyed && current.editor.isEditable) current.editor.view.focus()
    }
  }
  async function insertConversation() {
    const current = active.current
    if (!current || !prefRef.current?.enableConversationImport) return
    await pendingPrefs.current
    const file = await api.pickConversationHTML()
    if (!file) return
    try {
      if (current !== active.current || current.editor.isDestroyed) return
      current.editor.view.focus()
      await current.insertConversation(file.html, reference => api.importConversationImage(file.token, reference),
        prefRef.current?.downloadConversationImages === true)
    } finally {
      await api.finishConversationImport(file.token)
    }
  }
  function emergencyCopy() {
    // This path must remain usable during a blocked save, even while a tab
    // switch holds the normal UI lock and is waiting for the storage queue.
    const tab = active.current
    if (tab && !tab.editor.isDestroyed)
      setDraft({ name: page?.name ?? t('Nota'), current: tab.editor.state.doc, previous: tab.beforeChange })
  }
  async function saveCopy() {
    const current = active.current
    if (!current || !page) return
    current.editor.setEditable(false, false)
    try {
      await current.flushMedia()
      const md = serializeMarkdown(current.editor.state.doc)
      const copy = await api.create('page', page.parentId, page.name + ' ' + t('(cópia)'), md)
      const tree = await api.list()
      replaceTree(tree)
      // Keep the disk revision untouched and release only the views whose
      // pending text is now safely in the new note.
      const ids = (prefRef.current?.openPageIds ?? []).map(id => id === current.id ? copy.id : id)
      if (!ids.includes(copy.id)) ids.push(copy.id)
      const main = navigationTab.current
      if (main && main.id !== current.id) {
        await main.flushMedia()
        await main.writer.flush()
      }
      await openPage(copy.id, tree, { storedCopy: true, tabIds: ids })
      removePanels(currentWorkspace.current.panels.filter(pane => pane.pageId === current.id))
      discardClosedSessions(ids)
      setSelected([copy.id])
    } catch (e) {
      if (!current.editor.isDestroyed) current.editor.setEditable(!current.readOnly, false)
      throw e
    }
  }
  async function recoverNote(id: string) {
    const copy = await api.restoreRecovery(id)
    setRecoveries(null)
    openRecoveredCopy(copy)
  }
  function openRecoveredCopy(copy: TreeItem) {
    enqueueAction(async () => {
      const tree = await api.list()
      replaceTree(tree)
      setSelected([copy.id])
      revealInTree(tree, copy)
      await openPage(copy.id, tree, { newTab: true, focusEditor: true })
    })
  }
  function requestDelete(selection: TreeItem[]) {
    setMenu(null)
    const current = prefRef.current!
    const targets = selectionRoots(items, selection.map((node) => node.id))
    const pages = selection.filter((item) => item.kind === 'page').length
    const confirm =
      !current.useTrash ||
      (selection.length > pages && current.confirmTrashNotebooks) ||
      (pages > 1 && current.confirmTrashMultiplePages) ||
      (pages === 1 && current.confirmTrashSinglePage)
    if (confirm) showForm({ type: 'delete', targets, useTrash: current.useTrash })
    else void exclusive(() => removeTargets(targets, current.useTrash))
  }
  async function syncTrashHistory() {
    const history = await api.trashHistory()
    setTrashHistory(history)
    return history
  }
  function runTrashHistory(direction: 'undo' | 'redo', token?: string) {
    setMenu(null)
    enqueueAction(async () => {
      // Repeated shortcuts resolve after the preceding operation. A notice
      // always refers to its own batch, even if it is no longer the newest.
      const batch = (await api.trashHistory())[direction]
      const actionToken = token ?? batch?.token
      if (!actionToken) return
      try {
        if (direction === 'redo') {
          if (!batch || actionToken !== batch.token) return
          const ids = new Set(batch.ids)
          await removeTargets(latestTree.current.filter(node => ids.has(node.id)), true, batch.token)
          return
        }
        const result = await api.undoTrash(actionToken)
        setTrashHistory(result.history)
        const tree = await reloadHierarchy()
        const first = tree.find(node => node.id === result.ids[0])
        if (first) {
          setFavoriteLocation(null)
          revealInTree(tree, first, 'focusRow', new Set(result.ids))
          setSelected(result.ids)
        }
        const counts = { notebookCount: result.notebooks, pageCount: result.pages }
        notifyLibraryAction({ tone: 'restore', message: libraryActionMessage(counts, 'restore') +
          (result.recovered ? ' ' + t('Os itens sem destino original estão em “Recuperados”.') : '') })
        if (!navigationTab.current && first?.kind === 'page')
          await openPage(first.id, tree, { recordVisit: false }).catch(notify)
        await tagLibrary.refresh()
      } catch (error) {
        await syncTrashHistory()
        throw error
      }
    })
  }
  async function removeTargets(targets: TreeItem[], useTrash: boolean, redoToken?: string) {
    const before = latestTree.current
    const current = navigationTab.current
    const oldTabs = prefRef.current?.openPageIds ?? []
    const removed = new Set(targets.map((node) => node.id))
    const oldPath = trail(before, current?.id ?? null)
    const deletingCurrent = oldPath.some((node) => removed.has(node.id))
    if (deletingCurrent) current?.editor.setEditable(false, false)
    let pendingFiles: number
    let undoToken: string | undefined
    try {
      await flush()
      await pendingPrefs.current
      if (redoToken) {
        const result = await api.redoTrash(redoToken)
        pendingFiles = result.pendingFiles
        setTrashHistory(result.history)
        undoToken = result.token
      } else {
        pendingFiles = await api.removeMany([...removed], useTrash)
        const history = await syncTrashHistory().catch(notify)
        if (useTrash && history?.undo?.ids.length === removed.size && history.undo.ids.every(id => removed.has(id)))
          undoToken = history.undo.token
      }
      if (!useTrash) await tagLibrary.refresh()
    } catch (error) {
      if (deletingCurrent) current?.editor.setEditable(!current.readOnly, false)
      throw error
    }
    const counts = countLibrarySelection(before, removed)
    notifyLibraryAction({
      tone: useTrash ? 'trash' : 'delete',
      undoToken,
      message: pendingFiles && !useTrash
        ? libraryActionMessage(counts, 'remove', t('da biblioteca'))
        : libraryActionMessage(counts, useTrash ? 'trash' : 'delete'),
    })
    setForm(null)
    if (deletingCurrent) {
      navigationTab.current = null
      active.current = null
      setSession(null)
      setFind(null)
    }
    const tree = await reloadHierarchy()
    const surviving = new Set(tree.map((node) => node.id))
    const near = oldPath.findLast((node) => node.kind === 'notebook' && surviving.has(node.id))
    focusAfterRemoval.current = true
    if (deletingCurrent) {
      const index = current ? oldTabs.indexOf(current.id) : -1
      const nearestTab = [...oldTabs.slice(index + 1), ...oldTabs.slice(0, index).reverse()]
        .find((id) => surviving.has(id))
      const id = nearestTab ?? (near
        ? pageInNotebook(tree, near.id, prefRef.current?.lastPageByNotebook[near.id])
        : (tree.find((node) => node.kind === 'page')?.id ?? null))
      setSelected(id ? [id] : near ? [near.id] : [])
      await openPage(id, tree, { notebook: near?.id, recordVisit: false }).catch(notify)
    } else {
      setSelected((currentSelection) => {
        const rest = currentSelection.filter((id) => surviving.has(id))
        return rest.length ? rest : current ? [current.id] : []
      })
    }
    if (pendingFiles > 0) {
      setError(
        t('A biblioteca foi atualizada. {0} pendente em {1} arquivo(s). O {app} tentará novamente na próxima abertura.', useTrash ? t('Transferência para a Lixeira') : t('Exclusão em disco'), pendingFiles),
      )
    }
  }
  async function submit(form: Form, { term, videoTitle, videoTitleRequested, preferences }: DialogValues) {
    await exclusive(async () => {
      if (form.type === 'createNotebook') {
        await flush()
        const node = await api.create('notebook', form.parent, term.trim())
        const tree = await api.list()
        replaceTree(tree)
        revealInTree(tree, node, 'focusRow')
        setForm(null)
        setSelected([node.id])
        await openPage(null, tree, { notebook: node.id }).catch(notify)
      } else if (form.type === 'rename') {
        await applyName(form.item.id, term)
      } else if (form.type === 'delete') {
        await removeTargets(form.targets, form.useTrash)
      } else if (form.type === 'move') {
        const ids = form.targets.map((node) => node.id)
        return requestMove(
          ids,
          term || null,
          siblings(items, term || null).filter((node) => !ids.includes(node.id)).length,
        )
      } else if (form.type === 'confirmMove') {
        await move(form.targets, form.parent, form.index, form.dropMode)
      } else if (form.type === 'confirmStep') {
        await stepSiblings(form.targets.map(node => node.id), form.direction)
      } else if (form.type === 'preferences') {
        try {
          // An imported layout can hide an in-progress page title or sidebar edit.
          if ('panelCollapsed' in preferences || 'hidePageHeader' in preferences || 'showPageName' in preferences) await flush()
          // Main checks the saved preview setting when a card requests its thumbnail.
          const trashChanged = prefRef.current?.useTrash !== preferences.useTrash
          await commitPreferences(preferences.rememberReadingPosition ? preferences : { ...preferences, readingPositions: {} })
          if (trashChanged) await syncTrashHistory()
        } catch (error) {
          const saved = await api.preferences()
          prefRef.current = saved
          setPrefs(saved)
          throw error
        }
      } else if (form.type === 'webImage' && active.current) {
        await active.current.insertWebImage(term.trim())
      } else if (form.type === 'video' && editor) {
        const source = term.trim()
        const videoId = youtubeId(source)
        if (!videoId) throw Error(t('Informe um link válido de vídeo do YouTube.'))
        const title = videoTitle.trim()
        const attrs = youtubeCardAttrs(videoId, source, title || t('Vídeo do YouTube'))
        const card = youtubeLinkCard(editor.schema, attrs, !title && !videoTitleRequested)
        editor.chain().focus().insertContent(card).setMeta('insertYoutubeLink', true).run()
      }
      setForm(null)
    }, true)
  }
  const theme = () => prefer({ theme: prefs?.theme === 'dark' ? 'light' : 'dark' })
  const panel = async () => {
    try {
      await newPageName.current?.commit()
      prefer({ panelCollapsed: !prefRef.current?.panelCollapsed })
    } catch (e) { notify(e) }
  }
  const choice = (
    name: string,
    fn: () => void,
    icon?: React.ReactNode,
    hint?: string,
    disabled = false,
    title?: string,
  ) => (
    <MenuItem
      label={name}
      icon={icon}
      hint={hint}
      title={title}
      disabled={disabled}
      onClick={() => {
        setMenu(null)
        fn()
      }}
    />
  )
  const openMediaCommand = () => <OpenMediaCommand ids={prefs?.openPageIds ?? []} sessions={sessions.current}
    open={() => showForm({ type: 'openMedia' })} />
  const showInFolder = (src: string) => { void api.showInFolder(src).catch(notify) }
  const folderChoice = (src: string, label = t('Mostrar na pasta')) =>
    choice(label, () => showInFolder(src), <FolderOpen />)
  const targets = menu?.targets ?? []
  const moves = menu?.moveTarget && editor && !editor.isDestroyed ? moveHistory(editor, menu.moveTarget) : undefined
  const contextLink = menu?.href
  const contextPdf = contextLink && pdfDestination(contextLink)
  const pdfSource = contextPdf && contextLink && editor?.isEditable
    ? linkSource(session, contextLink, attachmentPosition.current ?? editor.state.selection.from) : undefined
  const contextDestination = contextLink ? libraryDestination(contextLink) : null
  const contextSource = contextDestination && contextLink && editor
    ? linkSource(session, contextLink, attachmentPosition.current ?? editor.state.selection.from) : undefined
  // Active notes already have their current title in the tree. Only missing
  // targets and links to specific headings or tables need another lookup.
  useEffect(() => {
    if (!menu || menu.linkInfo !== undefined || !contextDestination || contextDestination.kind === 'notebook') return
    const id = contextDestination.id
    const item = linkItems.get(id)
    const done = (linkInfo: LinkTargetInfo | null, missingAnchor = false) => setMenu(current =>
      current === menu ? { ...current, linkInfo, missingAnchor, at: { ...current.at } } : current)
    if (item && 'anchorId' in contextDestination) {
      const key = contextDestination.kind + '-' + contextDestination.anchorId
      const doc = sessions.current.get(id)?.editor.state.doc
      if (doc) done(null, !documentAnchors(doc).includes(key))
      else void api.readPage(id).then(page => done(null, !documentAnchors(parseDocument(page.markdown)).includes(key)))
        .catch(() => done(null))
      return
    }
    if (item) return
    api.linkTargetInfo(id).then(info => done(info), () => done(null))
  }, [menu, contextDestination?.id, linkItems, api])
  const contextHeading = menu?.name === 'Opções da nota' && editor && attachmentPosition.current !== null &&
    outlineHeadings(editor.state.doc).find(heading => {
      const pos = attachmentPosition.current!
      return pos > heading.pos && pos < heading.pos + editor.state.doc.nodeAt(heading.pos)!.nodeSize
    })
  const subheadings = contextHeading && editor && subheadingFolds(editor.state, contextHeading.pos)
  function foldSubheadings(collapse: boolean) {
    if (!contextHeading || !editor || editor.isDestroyed) return
    setSubheadingFolds(editor.view, contextHeading.pos, collapse)
    focusSelection(editor.view)
  }
  const mediaMenu = menu?.name === 'Opções da nota' || menu?.name === 'Exibição da mídia'
  const tableMenu = menu?.name === 'Opções da tabela' || (menu?.name === 'Opções da nota' && editor?.isActive('table'))
  const contextClipboard = menu && (menu.name === 'Opções da nota' || tableMenu) && editor?.isEditable && <>
    <NoteClipboardActions api={api} view={editor.view} at={menu.at} close={() => setMenu(null)} notify={notify}
      copyTarget={tableMenu ? undefined : contextCopyTarget} copyTable={tableMenu ? copyTable : undefined}
      pasteOptions={preview => setMenu(current => {
        if (current?.at !== menu.at || current.name !== menu.name) return current
        const { content } = preview.slice
        if (content.childCount === 1 && content.firstChild?.type.spec.tableRole === 'table')
          return { ...current, name: 'Colar tabela' }
        return { ...current, name: 'Opções de colagem', paste: preview }
      })} />
    <hr />
  </>
  const pasteBackLabel = menu?.tableTrigger ? t('Voltar à tabela') : t('Voltar à nota')
  function backFromPaste() {
    setMenu(current => current && { ...current, name: current.tableTrigger ? 'Opções da tabela' : 'Opções da nota', paste: undefined })
  }
  const contextMarker = menu?.name === 'Opções da nota' ? menu.marker : undefined
  const mediaItems = editor && mediaMenu ? contextMediaOccurrences(editor.view, menu.mediaElement) : []
  const ocrFiles = selectedOcrFiles(mediaItems)
  const bookmark = menu?.name === 'Marcadores de tempo' || (menu?.name === 'Opções da nota' && mediaItems.length <= 1)
    ? menu.bookmark : undefined
  const preview = editor?.isEditable && menu?.textLink && contextLink && mediaItems.length <= 1 &&
    linkedPreview(editor.state, attachmentPosition.current, contextLink)
  const card = mediaItems.length === 1 ? mediaItems[0] : undefined
  const previewCard = card && (card.node.type.name === 'websiteCard' ||
    card.node.type.name === 'documentFile' && documentFormat(card.node.attrs.src) === 'pdf') ? card : undefined
  const previewDom = card && (previewCard || card.node.type.name === 'documentFile') ? editor?.view.nodeDOM(card.pos) : null
  const fillButton = previewDom instanceof Element &&
    previewDom.querySelector<HTMLButtonElement>('.card-fill:not([hidden])')
  const fullscreenButton = previewDom instanceof Element &&
    previewDom.querySelector<HTMLButtonElement>('.card-fullscreen:not([hidden])')
  const contextMedia = editor && mediaItems.length === 1 && menu?.mediaElement ? mediaAtTarget(editor.view, menu.mediaElement) : undefined
  const contextImage = contextMedia?.node.type.name === 'image' ? contextMedia : undefined
  const previousNote = useMemo(() => items.find(item => item.id === navigation.previousAccessId),
    [items, navigation.previousAccessId])
  const linkOrigin = useMemo(() => {
    for (let i = linkVisits.length - 1; i >= 0; i--) {
      const visit = linkVisits[i]
      if (visit.destination !== session?.id) continue
      const source = items.find(item => item.id === visit.source)
      if (source) return { visit, name: source.name }
    }
  }, [items, linkVisits, session?.id])
  const item = targets.length === 1 ? targets[0] : undefined
  const favoriteOccurrences = useMemo(() => {
    if (!item || !prefs?.favorites.length) return []
    const ancestors = trail(items, item.parentId)
    const notebookPaths = new Map(ancestors.map((node, index) => [node.id, notebookPath(items, ancestors.slice(0, index + 1))]))
    const occurrences: { entry: FavoriteEntry; via?: string }[] = []
    for (const entry of favoritesInTreeOrder(prefs.favorites)) {
      if (entry.kind !== 'shortcut') continue
      if (entry.targetId === item.id) occurrences.push({ entry })
      else if (notebookPaths.has(entry.targetId)) occurrences.push({ entry, via: notebookPaths.get(entry.targetId) })
    }
    return occurrences
  }, [item, items, prefs?.favorites])
  const favoritePaths = useMemo(() => menu?.name === 'Encontrar nos Favoritos' && prefs
    ? favoriteFolderPaths(prefs.favorites) : null, [menu?.name, prefs?.favorites])
  const source = menu?.source
  const notebookNotes = useMemo(
    () => source?.kind === 'notebook' ? notesInNotebook(items, source.id) : [],
    [items, source],
  )
  const directNotes = notebookNotes.filter(note => note.parentId === source?.id)
  const selectedNotes = useMemo(() => {
    if (menu?.name !== 'item' || !menu.targets || menu.targets.length < 2) return []
    return selectedNoteIds(items, menu.targets)
  }, [items, menu?.name, menu?.targets])
  const outlineTable = useMemo(() => {
    if (!editor?.isEditable || (menu?.name !== 'Editar' && menu?.name !== 'Opções da nota')) return
    const result = prepareOutlineTable(editor)
    if (menu.name === 'Opções da nota' && !result.source && !hasSelection(editor.state)) return
    return result
  }, [editor, menu?.name, editor?.state.doc, editor?.state.selection])
  if (!prefs) return <main className="startup">{error || t('Abrindo biblioteca…')}</main>
  const layoutFor = (id?: string): LayoutControls => ({
    value: pageLayoutFor(prefs, id),
    own: !!id && Object.hasOwn(prefs.pageLayoutOverrides, id),
    showOutline: prefs.showPageOutline,
    setShowOutline: showPageOutline => prefer({ showPageOutline }),
    change(patch) {
      const current = prefRef.current
      if (!current) return
      if (id && Object.hasOwn(current.pageLayoutOverrides, id)) {
        const next = { ...current.pageLayoutOverrides[id], ...patch }
        prefer({ pageLayoutOverrides: { ...current.pageLayoutOverrides, [id]: next } })
      } else prefer(patch)
    },
    setOwn(enabled) {
      const current = prefRef.current
      if (!current || !id || Object.hasOwn(current.pageLayoutOverrides, id) === enabled) return
      const overrides = { ...current.pageLayoutOverrides }
      if (enabled) overrides[id] = pageLayoutFor(current)
      else delete overrides[id]
      prefer({ pageLayoutOverrides: overrides })
    },
  })
  const layout = layoutFor(page?.id)
  const positions = [
    ['left', t('Posicionar nota mais à esquerda'), PanelLeft],
    ['center', t('Centralizar nota'), AlignCenter],
    ['right', t('Posicionar nota à direita'), PanelRight],
  ] as const
  const contextFeedback = contextLink && linkFeedback(linkTargets, contextLink)
  const pendingDestination = !!contextFeedback && contextFeedback.state === 'pending'
  const brokenNote = contextFeedback && contextFeedback.state === 'unavailable' &&
    contextDestination?.kind !== 'notebook' && contextSource
  const linkInfo = menu?.linkInfo
  const recovery = brokenNote && contextDestination && (linkInfo?.state === 'trash' || linkInfo?.state === 'missing')
    ? { source: brokenNote, id: contextDestination.id, info: linkInfo } : undefined
  const linkedNote = contextDestination?.kind === 'note' ? linkItems.get(contextDestination.id) : undefined
  const updatedName = menu?.textLink && contextSource && !contextSource.isMedia &&
    linkedNote?.kind === 'page' && contextSource.label !== linkedNote.name ? linkedNote.name : undefined
  const creationLocation = creationParent ? t('em {0}', notebookPath(items, creationPath, ' › ')) : t('na raiz da biblioteca')
  const sidePanels = sidebarPanels(plugins, {
    items, pageId: page?.id, creationLocation, openItem: openRecentItem,
    listSearchCandidates: api.listSearchCandidates, calendarDates: prefs.calendarDates,
    linkDate: (id, date) => enqueueAction(() => linkCalendarDate(id, date)),
    createForDate: (date, name) => addItem('page', { date, name }),
  }, (plugin, patch) => {
    const current = prefRef.current!.plugins
    const id = plugin.manifest.id
    const values = { ...plugin.config.values, ...current[id]?.values, ...patch }
    prefer({ plugins: { ...current, [id]: { ...plugin.config, values } } })
  })
  const keyHint = (id: ShortcutId) => shortcutHint(id, prefs.shortcuts) || undefined
  const recentLabel = t('Voltar à última nota acessada')
  const recentKey = keyHint('toggleRecentTab')
  const originAction = linkOrigin && {
    label: t('Voltar ao trecho de origem'), name: linkOrigin.name, run: () => returnFromLink(linkOrigin.visit),
  }
  const modeLabel = readOnly ? t('Editar nota') : t('Modo somente leitura')
  const modeIcon = readOnly ? <Pencil /> : <BookOpen />
  const modeCommand = page && <MenuItem label={modeLabel} icon={modeIcon} shortcut={keyHint('toggleReadOnly')}
    onClick={toggleReadOnly} disabled={busy} />
  const paletteActions = () => {
    const commands: PaletteAction[] = []
    const ThemeIcon = prefs.theme === 'dark' ? Sun : Moon
    const add = (icon: React.ReactNode, label: string, detail: string, run: () => void, key?: ShortcutId, keywords?: string) =>
      commands.push({ icon, label, detail, run, shortcut: key && keyHint(key), keywords })
    add(<FilePlus2 />, t('Nova nota'), creationLocation, () => addItem('page'), undefined, t('criar página adicionar'))
    add(<LayoutTemplate />, t('Nova nota a partir de template'), creationLocation, () => openTemplates('create'),
      undefined, t('modelos criar gerenciar padrão galeria'))
    if (page && editor?.isEditable && !hasSelection(editor.state) && !editor.isActive('table'))
      add(<Table2 />, t('Inserir tabela'), page.name, showTableDialog, undefined, t('criar linhas colunas'))
    add(<Search />, t('Pesquisar na biblioteca'), t('Busca'), () => openSearch('library', emptyNotebook), 'findLibrary', t('buscar localizar'))
    add(<Settings2 />, t('Preferências'), t('Ferramentas'), () => showForm({ type: 'preferences' }), undefined, t('configurações ajustes opções'))
    for (const label of [t('Exportar configurações…'), t('Importar configurações…')]) {
      add(<Settings2 />, label, t('Preferências'), () => showForm({ type: 'preferences', initialQuery: label }))
    }
    if (canAddNotebook) add(<FolderPlus />, t('Novo caderno'), creationLocation, () => addItem('notebook'), undefined, t('criar pasta adicionar'))
    add(<Keyboard />, t('Atalhos de teclado'), t('Ferramentas'), () => showForm({ type: 'shortcuts' }), undefined, t('teclas configurar paleta de comandos'))
    add(<BookOpenText />, t('Guia rápido'), t('Ferramentas'), () => showForm({ type: 'guide' }), undefined, t('Ajuda'))
    add(<Info />, t('Sobre o {app}'), t('Ferramentas'), () => showForm({ type: 'about' }),
      undefined, [t('Versão'), t('Licenças e créditos')].join(' '))
    add(<TagGlyph />, t('Gerenciar tags'), t('Ferramentas'), () => showForm({ type: 'tagManager' }), undefined, 'etiquetas')
    add(<Puzzle />, t('Comandos de plugins'), t('Ferramentas'), () => showForm({ type: 'pluginCommands' }), 'pluginCommands')
    add(<Puzzle />, t('Gerenciar plugins'), t('Preferências'), () => showForm({ type: 'preferences', pluginsOpen: true }), undefined, t('extensões instalar'))
    add(<Link />, t('Revisar links'), t('Ferramentas'), () => showForm({ type: 'linkReview' }), undefined, t('vínculos quebrados pendentes'))
    add(<SquarePlay />, t('Buscar títulos do YouTube'), t('Ferramentas'), () => showForm({ type: 'youtubeTitleBatch' }), undefined, 'Shorts')
    add(<Search />, t('Notas órfãs'), t('Ferramentas'), () => showForm({ type: 'orphanNotes' }), undefined, t('sem links'))
    add(<Replace />, t('Localizar e aplicar'), t('Busca'), () => openFindApply(), 'findApply', 'substituir')
    add(<LibraryBig />, t('Alternar biblioteca'), t('Arquivo'), () => libraries.picker())
    add(<SquarePlus />, t('Nova biblioteca'), t('Arquivo'), libraries.create)
    add(<FolderOpen />, t('Abrir biblioteca'), t('Arquivo'), libraries.open)
    add(<Settings2 />, t('Gerenciar bibliotecas'), t('Arquivo'), libraries.manage)
    add(<HardDrive />, t('Backup da biblioteca'), t('Arquivo'), openBackups, undefined, t('cópia segurança restaurar'))
    add(<ArchiveRestore />, t('Restaurar backup'), t('Arquivo'), libraries.restore)
    add(<FileClock />, t('Recuperar notas'), t('Arquivo'), () => void exclusive(async () => setRecoveries(await api.listRecoveries())))
    add(<FileInput />, t('Importar notas'), t('Arquivo'), () => transferNotes('import'), undefined, 'markdown md pasta obsidian joplin evernote onenote html txt')
    add(<FileOutput />, t('Exportar notas'), t('Arquivo'), () => transferNotes('export'), undefined, t('markdown md pasta caderno biblioteca anexos'))
    add(<FileInput />, t('Importar estrutura'), t('Arquivo'), () => void exclusive(importTreeFile))
    add(<Trash2 />, t('Lixeira'), t('Arquivo'), () => setTrashOpen(true), undefined, t('restaurar excluídas'))
    for (const direction of ['undo', 'redo'] as const) {
      const batch = trashHistory[direction]
      if (!batch || direction === 'redo' && !prefs.useTrash) continue
      add(direction === 'undo' ? <Undo2 /> : <Redo2 />,
        direction === 'undo' ? t('Desfazer envio à Lixeira') : t('Refazer envio à Lixeira'),
        describeItemCounts({ notebookCount: batch.notebooks, pageCount: batch.pages }),
        () => runTrashHistory(direction, batch.token), direction)
    }
    add(<SquarePlay />, t('Mídias abertas'), t('Exibir'), () => showForm({ type: 'openMedia' }), undefined, t('vídeos áudio pdf'))
    add(<PanelLeft />, prefs.panelCollapsed ? t('Mostrar cadernos') : t('Recolher cadernos'), t('Exibir'), panel, undefined, t('painel barra lateral'))
    add(<PanelTop />, prefs.hidePageHeader ? t('Mostrar cabeçalho em todas as notas') : t('Ocultar cabeçalho em todas as notas'),
      t('Exibir'), () => preferView({ hidePageHeader: !prefs.hidePageHeader }), undefined, t('propriedades esconder exibir'))
    add(<ThemeIcon />, prefs.theme === 'dark' ? t('Tema claro') : t('Tema escuro'), t('Exibir'), theme, undefined, t('aparência trocar tema'))
    add(<NightGlyph />, t('Modo noturno'), (prefs.nightMode ? t('Ativado') : t('Desativado')) + ' · ' + nightScopeLabels[prefs.nightScope],
      toggleNightMode, 'toggleNightMode', t('night mode leitura noturna') + ' ' + (prefs.nightMode ? 'desativar' : 'ativar'))
    if (prefs.recentlyClosedPageIds.length) add(<RotateCcw />, t('Reabrir última aba fechada'), t('Abas'), reopenTab, 'reopenTab')
    for (const key of ['navigateBack', 'navigateForward', 'toggleRecentTab'] as const) {
      if (pageHistory.current.destination(key)) add(<CornerUpLeft />, actionLabels[key], t('Navegação'), () => navigate(key), key,
        key === 'toggleRecentTab' ? recentLabel : undefined)
    }
    if (originAction) add(<Link2 />, originAction.label, originAction.name, originAction.run, undefined, t('Voltar à nota de origem'))
    if (!session || !editor || !page) return commands
    const note = page.name
    add(modeIcon, modeLabel, note, toggleReadOnly, 'toggleReadOnly',
      readOnly ? t('sair do modo somente leitura desbloquear voltar edição') : t('proteger bloquear edição ler'))
    add(<LayoutTemplate />, t('Salvar como template'), note, () => openTemplates('save'), undefined, t('modelo seleção trecho'))
    add(<HistoryIcon />, t('Histórico de versões'), note, () => openVersions(page), undefined, t('comparar alterações restaurar recuperar'))
    add(<BookmarkPlus />, t('Salvar versão com nome'), note, () => openVersions(page, true), undefined, t('histórico manual revisão'))
    add(<Search />, t('Pesquisar na nota'), note, () => openSearch('page'), 'find', t('buscar localizar'))
    const currentPane = panels.find(pane => pane.tab === session)
    const paneId = currentPane?.id ?? 0
    for (const { Icon, label, run } of layoutActions(session, paneId))
      add(<Icon />, label, note, run, undefined, 'split')
    if (isolation?.pageId !== session.id && canIsolate(panels, session.id))
      add(<Scan />, t('Isolar divisões desta nota'), note, () => isolatePanels(session.id), undefined, 'split')
    if (isolation)
      add(<PanelsTopLeft />, t('Mostrar todas as divisões'), note, () => isolatePanels(), undefined, 'split')
    if (!splitLimit) for (const { direction, Icon, label } of splitDirections) {
      add(<Icon />, label, note, () => splitPage(session.id, direction, paneId), undefined, 'split')
    }
    if (currentPane && panels.some(pane => pane.pageId === session.id && pane !== currentPane))
      add(<X />, t('Fechar outras divisões desta nota'), note, () => closeNotePanels(session.id, currentPane), undefined, 'split')
    if (hasPanel(session.id))
      add(<X />, t('Fechar divisões desta nota'), note, () => closeNotePanels(session.id), undefined, 'split')
    if (panels.length) add(<X />, t('Fechar todas as divisões'), note, () => closePanels(), undefined, 'split')
    add(<ListTree />, t('Sumário da nota'), note, () => setOutlinePage(session.id), undefined, t('títulos índice'))
    if (!readOnly) add(<TagGlyph />, t('Adicionar tag'), note, () => showForm({ type: 'tagEntry', pageId: session.id }), 'addTag', 'etiqueta')
    add(<X />, t('Fechar aba ativa'), note, () => closeTabs(undefined, 'one'), 'closeTab')
    const { min, max, step, initial } = readingLayout.pageZoom
    if (zoom < max) add(<Search />, actionLabels.zoomIn, note, () => changePageZoom(Math.min(zoom + step, max)), 'zoomIn')
    if (zoom > min) add(<Search />, actionLabels.zoomOut, note, () => changePageZoom(Math.max(zoom - step, min)), 'zoomOut')
    add(<Search />, actionLabels.zoomReset, note, () => changePageZoom(initial), 'zoomReset')
    for (const [pageAlignment, label, Icon] of positions) {
      if (layout.value.pageAlignment !== pageAlignment)
        add(<Icon />, label, note, () => layout.change({ pageAlignment }), undefined, t('posição da nota alinhamento'))
    }
    if (!editor.isEditable) return commands
    add(<LayoutTemplate />, t('Inserir template'), note, () => openTemplates('insert'), undefined, t('modelo trecho'))
    add(<Save />, t('Salvar'), note, () => void exclusive(saveCurrentPage), 'save')
    add(<Link />, t('Inserir link'), note, () => showForm({ type: 'link' }), 'link', t('vínculo URL'))
    if (prefs.enableMath && mathDraft(editor.state))
      add(<Sigma />, t('Inserir fórmula'), note, () => showMath(), 'insertMath', t('TeX LaTeX matemática gráfico equação'))
    if (!editor.state.selection.$head.parent.type.spec.code)
      add(<Files />, t('Inserir arquivos'), note, () => {
        attachmentPosition.current = editor.state.selection.head
        showForm({ type: 'insertFiles', pageId: session.id })
      }, undefined, t('anexar anexo PDF'))
    add(<ImageDown />, t('Inserir imagem'), note, () => void insertFiles(api.pickImages), undefined, 'foto')
    add(<Globe />, t('Inserir imagem da internet'), note, () => showForm({ type: 'webImage' }), undefined, 'URL web')
    add(<SquarePlay />, t('Inserir áudio ou vídeo'), note, () => void insertFiles(api.pickMedia), undefined, t('mídia'))
    add(<SquarePlay />, t('Inserir cartão do YouTube'), note, () => showForm({ type: 'video' }), undefined, t('vídeo'))
    if (prefs.enableFootnotes && canInsertFootnote(editor.state))
      add(<FootnoteIcon />, t('Inserir nota de rodapé'), note, () => showFootnote(), 'insertFootnote')
    if (headerPlugin && headers.state) {
      add(<SquarePlus />, t('Adicionar propriedade'), t('Cabeçalho'), () => headerHandle.current?.open('add'))
      add(<Pencil />, t('Editar cabeçalho'), note, () => headerHandle.current?.open('edit'), undefined, 'propriedades')
      add(<PanelsTopLeft />, t('Modelos de cabeçalho'), note, () => headerHandle.current?.open('models'), undefined, 'templates')
      add(<Settings2 />, showSelectors ? t('Ocultar seletores de miniatura ou link') : t('Mostrar seletores de miniatura ou link'),
        t('Cabeçalho'), () => togglePropertySetting('selectors'))
    }
    add(<ArrowDownAZ />, t('Organizar linhas'), note, showOrganizeLines, 'organizeLines', 'ordenar')
    if (hasTables(editor.state.doc)) add(<Search />, t('Localizar células'), note, () => showTableMatches(), undefined, 'tabela')
    const outline = prepareOutlineTable(editor).source
    if (outline) add(<Table2 />, t('Converter em tabela'), note, () => showForm({ type: 'outlineTable', pageId: session.id, source: outline }))
    const edit = (key: ShortcutId) => add(<Type />, actionLabels[key], t('Editar ·') + ' ' + note, () => {
      editor.view.focus()
      runEditorAction(editor, key, { includeListDescendants, onIndentLimit })
    }, key)
    if (editor.can().undo()) edit('undo')
    if (editor.can().redo()) edit('redo')
    if (!hasPickedMarkers(editor.state)) { edit('moveLineUp'); edit('moveLineDown') }
    for (const key of ['bold', 'italic', 'underline', 'strike', 'bulletList', 'orderedList', 'cycleTaskState',
      'indent', 'outdent', 'expandSelection', 'selectAll', 'previousBlock', 'nextBlock'] as const) edit(key)
    for (const key of Object.keys(formatLabels) as (keyof typeof formatLabels)[]) edit(key)
    return commands
  }
  const tagPage = form?.type === 'tagEntry' ? items.find(item => item.id === form.pageId) : undefined
  const viewedTag = form?.type === 'tagNotes' ? tags.find(tag => tag.id === form.id) : undefined
  function noteTags(pageId: string, launcher = false, grip?: React.ReactNode, headerOptions?: React.ReactNode) {
    const tab = launcher ? session : primary
    const editor = tab?.editor
    const readOnly = switchingPage ? tab?.readOnly : !editor?.isEditable
    return editor && <PageTags key={'tags-' + pageId} readOnly={readOnly} tags={tags} pageId={pageId} show={showForm} editor={editor} counts={prefs!.showTagCounts}
      tagStyle={prefs!.tagStyle} launcher={launcher} grip={grip} headerOptions={headerOptions} shortcut={keyHint('addTag')} assign={(id, assigned) => {
        void tagLibrary.run({ type: 'assign', id, pageId, assigned }).catch(notify)
      }} />
  }
  const builtin = (kind: BuiltinKind, grip?: React.ReactNode, headerOptions?: React.ReactNode) => {
    const page = primaryPage, editor = primary?.editor, readOnly = primary?.readOnly
    if (!page || !editor) return null
    switch (kind) {
      case 'name': return prefs.showPageName && <PageName ref={pageName} readOnly={readOnly} name={page.name} grip={grip}
        rename={name => applyName(page.id, name)} focusBody={() => editor.view.focus()} />
      case 'created': return prefs.showPageDate && pageDate && primary &&
        <time className="page-created-at" dateTime={primary.createdAt} lang={prefs.pageDateFormat.locale}>
          {grip}
          {pageDate.date && <span>{pageDate.date}</span>}
          {pageDate.date && pageDate.time && ' '}
          {pageDate.time && <span>{pageDate.time}</span>}
        </time>
      case 'path': return pagePath && <p className="page-library-path">{grip}{pagePath}</p>
      case 'tags': return prefs.showPageTags && noteTags(page.id, false, grip, headerOptions)
    }
  }
  const showProperties = headerPlugin?.config.values.visible !== false
  const showSelectors = headerPlugin?.config.values.selectors !== false
  const togglePropertySetting = (key: 'visible' | 'selectors') => {
    if (!headerPlugin) return
    const { config, manifest } = headerPlugin
    prefer({ plugins: { ...prefs.plugins, [manifest.id]: {
      ...config, values: { ...config.values, [key]: config.values[key] === false },
    } } })
  }
  function openMaterialNote(id: string, target?: ReaderTarget) {
    enqueueAction(async () => {
      if (active.current?.id !== page?.id) return
      const tree = latestTree.current
      const item = tree.find(i => i.id === id && i.kind === 'page')
      if (!item) throw Error(t('Nota indisponível. Verifique a Lixeira ou edite a propriedade.'))
      await openPage(id, tree, { newTab: true, focusEditor: !target,
        fromLinkAt: id !== reader?.source ? editor?.state.selection.from : undefined })
      setReader(target)
      revealInTree(tree, item, 'keepEditorFocus')
      followPage(id)
    })
  }
  function openMaterial(field: PropertyField, direct = false) {
    if (!page) return
    if (field.kind === 'note') return openMaterialNote(field.value)
    const target = { page: page.id, source: page.id, key: headerKey(field) }
    readerTrigger.current = document.activeElement as HTMLElement | null
    if (!direct && field.referenceId && field.referenceId !== page.id && items.some(i => i.id === field.referenceId))
      openMaterialNote(field.referenceId, { ...target, page: field.referenceId })
    else setReader(target)
  }
  const pageHeader = headerPlugin && HeaderPanel && headers.state && primaryPage && primary
    ? <HeaderPanel key={primaryPage.id} readOnly={primary.readOnly} handle={headerHandle} state={headers.state} values={headers.index?.get(primaryPage.id) ?? []}
        pageId={primaryPage.id} hidden={prefs.hidePageHeader} visible={showProperties} actions={headerPlugin.config.values.actions !== false}
        editor={primary.editor} builtin={builtin} update={headers.run} notify={notify}
        editLinkedMarkdown={prefs.previewMarkdown ? (src, name) => {
          if (!locked.current) setMarkdownTarget({ pageId: primaryPage.id, pos: null, src, name, convert: false })
        } : undefined}
        api={api} items={items} open={openMaterial} selectors={showSelectors} toggleSelectors={() => togglePropertySetting('selectors')}
        search={header => openSearch('library', emptyNotebook, { header })} />
    : !prefs.hidePageHeader && builtinKinds.map(kind => <Fragment key={kind}>{builtin(kind)}</Fragment>)
  const colorMenu = menu?.name === 'Cor do texto' || menu?.name === 'Marca-texto'
  const contextColor = editor?.isEditable && (menu?.name === 'Opções da nota' || colorMenu)
    ? textColorTarget(editor, true, menu?.name === 'Marca-texto' ? 'highlight' : 'textStyle') : null
  const colorText = (color: string | null, contextLine = false) => {
    if (!editor || editor.isDestroyed) return
    if (applyTextColor(editor, color, contextLine) && color) {
      const recentTextColors = rememberTextColor(prefs.recentTextColors, color)
      if (recentTextColors !== prefs.recentTextColors) prefer({ recentTextColors })
    }
    editor.view.focus()
  }
  const favoriteActions = menu && <>
    {choice(t('Adicionar aos favoritos'), () => setFavoriteTargets(targets), <Star />)}
    {choice(t('Copiar para Favoritos'), () => {
      void api.copyFavoriteTargets(targets.map(node => node.id))
        .then(() => notifyLibraryAction({ tone: 'link', message: t('Seleção copiada para colar nos Favoritos.') })).catch(notify)
    }, <Copy />)}
    {item && <button type="button" className="menu-item" disabled={!favoriteOccurrences.length}
      aria-haspopup="true" onClick={() => setMenu({ ...menu, name: 'Encontrar nos Favoritos' })}>
      <Star aria-hidden="true" /><span>{t('Encontrar nos Favoritos')}</span><ChevronRight aria-hidden="true" className="favorite-menu-arrow" />
    </button>}
  </>
  const organizeLinesItem = <MenuItem label={t('Organizar linhas…')} icon={<ArrowDownAZ />}
    shortcut={keyHint('organizeLines')}
    disabled={!editor?.isEditable} onClick={showOrganizeLines} />
  const outlineTableItem = outlineTable && session && <MenuItem label={t('Converter em tabela…')} icon={<Table2 />}
    disabled={!outlineTable.source} title={outlineTable.error}
    onClick={() => outlineTable.source && showForm({ type: 'outlineTable', pageId: session.id, source: outlineTable.source })} />
  const insertMathItem = prefs.enableMath && <MenuItem label={t('Inserir fórmula…')} icon={<Sigma aria-hidden="true" />}
    shortcut={keyHint('insertMath')} disabled={!editor?.isEditable || !mathDraft(editor.state)} onClick={() => showMath()} />
  const insertFootnoteItem = prefs.enableFootnotes && <MenuItem label={t('Inserir nota de rodapé…')} icon={<FootnoteIcon aria-hidden="true" />}
    shortcut={keyHint('insertFootnote')}
    disabled={!editor?.isEditable || !canInsertFootnote(editor.state)} onClick={() => showFootnote()} />
  const markdownPage = markdownTarget && sessions.current.get(markdownTarget.pageId)
  const mainToolbar = (
    <Toolbar
      key={readOnly ? 'reading' : 'editing'}
      switchingPage={switchingPage}
      reading={readOnly ? <div className="reading-tools">
        <span role="status"><BookOpen aria-hidden="true" />{t('Somente leitura')}</span>
        <button type="button" disabled={activity === 'busy'} title={keyHint('toggleReadOnly')} onClick={toggleReadOnly}>
          <Pencil aria-hidden="true" />{t('Editar nota')}
        </button>
        <Tool label={t('Pesquisar na nota')} onClick={() => openSearch('page')}><Search /></Tool>
        <Tool label={t('Sumário da nota')} onClick={() => setOutlinePage(session.id)}><ListTree /></Tool>
      </div> : undefined}
      properties={headerPlugin && headers.state && page ? {
        visible: showProperties, selectors: showSelectors,
        toggle: togglePropertySetting,
        open: mode => headerHandle.current?.open(mode),
      } : undefined}
      openTableDialog={showTableDialog}
      tableColors={showTableColors}
      tableMenuOpen={!!menu?.tableTrigger}
      toggleTableMenu={trigger => setMenu(menu?.tableTrigger === trigger ? null : {
        name: 'Opções da tabela', at: anchorAt(trigger), tableTrigger: trigger,
      })}
      editor={editor}
      prefs={prefs}
      zoom={zoom}
      ownZoom={!!page && Object.hasOwn(prefs.pageZoomOverrides, page.id)}
      layout={layout}
      changeZoom={changePageZoom}
      setOwnZoom={setOwnZoom}
      prefer={preferView}
      includeListDescendants={includeListDescendants}
      onIndentLimit={onIndentLimit}
      link={() => showForm({ type: 'link' })}
      math={() => showMath()}
      image={() => void insertFiles(api.pickImages)}
      mediaFile={() => void insertFiles(api.pickMedia)}
      webImage={() => showForm({ type: 'webImage' })}
      video={() => showForm({ type: 'video' })}
      otherMediaPages={kind => setFormatOperation({ kind, choice: 'minWidth' })}
      onTextCase={mode => setFormatOperation({ kind: 'case', mode })}
      onTextColor={colorText}
      onOrganizeLines={showOrganizeLines}
    />
  )
  return (
    <LibraryAppearance.Provider value={prefs}>
    <StorageProvider read={api.attachmentLocations} mode={prefs.storageIndicators}>
    <main
      className="app"
      data-task-checkbox-position={prefs.taskCheckboxPosition}
      data-task-checkbox-shape={prefs.taskCheckboxShape}
      data-task-marker-replacement={prefs.taskMarkerReplacement}
      data-youtube-source={prefs.includeYoutubeSourceLink}
      data-highlight-page={prefs.highlightCurrentPage}
      data-table-expand-buttons={prefs.showTableExpandButtons}
      data-auto-hide-library-scrollbars={prefs.autoHideLibraryScrollbars}
      data-auto-hide-horizontal-scrollbars={prefs.autoHideHorizontalScrollbars}
      onPointerDownCapture={() => { resumedFromTree.current = null }}
      onKeyDown={event => {
        const target = event.target
        if (!event.defaultPrevented && target instanceof HTMLElement &&
            target.closest('.library .tree-scroll') && !target.closest('input, textarea, select, [contenteditable=true]') &&
            !document.querySelector('dialog[open]')) {
          const action = keyboardAction(event.nativeEvent, prefs.shortcuts)
          if ((action === 'undo' || action === 'redo') && trashHistory[action] && (action === 'undo' || prefs.useTrash)) {
            event.preventDefault()
            event.stopPropagation()
            if (!event.repeat) runTrashHistory(action)
            return
          }
        }
        // ProseMirror prevents the default Escape action even with an empty selection.
        if ((find || findApply) && !locked.current && event.key === 'Escape' && !event.nativeEvent.isComposing &&
          editor?.view.dom.contains(event.target as Node) && (!event.defaultPrevented || (find && event.target === editor.view.dom)) &&
          !document.querySelector('.popup:not([popover], [data-leaving]), :popover-open')) {
          event.preventDefault()
          setFind(null)
          setFindApply(null)
        }
      }}
      style={
        {
          '--sidebar-width': (width ?? prefs.panelWidth) + 'px',
          '--page-font': prefs.fontFamily,
          '--page-size': prefs.fontSize + 'pt',
          '--folio-line-height': prefs.lineHeight,
          '--internal-link-color': prefs.linkColors[prefs.theme].internal,
          '--external-link-color': prefs.linkColors[prefs.theme].external,
        } as CSSProperties
      }
    >
      <header className="menubar">
        <span className="brand-icon" aria-hidden="true" />
        <strong className="brand">{displayName}</strong>
        <span className="menu-divider" />
        <nav aria-label={t('Menu principal')}>
          {['Arquivo', 'Editar', 'Exibir', 'Ferramentas'].map((name) => (
            <button
              key={name}
              className={menu?.name === name ? 'active' : ''}
              data-editor-toolbar-popup={name === 'Editar' || name === 'Ferramentas' ? '' : undefined}
              onMouseDown={event => {
                if ((name === 'Editar' || name === 'Ferramentas') && editor?.view.hasFocus()) event.preventDefault()
              }}
              onClick={(e) => setMenu({ name, at: anchorAt(e.currentTarget) })}
            >
              {t(name)}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        <button type="button" className="palette-trigger" data-editor-toolbar-popup=""
          aria-label={t('Paleta de comandos')} aria-haspopup="dialog" title={t('Buscar comandos, notas, cadernos e preferências')}
          onMouseDown={e => e.preventDefault()} onClick={openPalette}>
          <Command aria-hidden="true" /><span>{t('Comandos')}</span>
          {keyHint('commandPalette') && <kbd>{keyHint('commandPalette')}</kbd>}
        </button>
        <Tool
          label={keyHint('find') ? t('Pesquisar ({0})', keyHint('find')!) : t('Pesquisar')}
          expanded={!!find}
          onClick={() => find && !findBar.current?.paused ? setFind(null) : openSearch('preferred', emptyNotebook)}
        >
          <Search />
        </Tool>
        <NightMode prefs={prefs} prefer={prefer} toggle={toggleNightMode} shortcut={keyHint('toggleNightMode')} />
        <Tool label={prefs.theme === 'dark' ? t('Usar tema claro') : t('Usar tema escuro')} onClick={theme}>
          {prefs.theme === 'dark' ? <Sun /> : <Moon />}
        </Tool>
      </header>
      <MarkdownToolbarHost>{mainToolbar}</MarkdownToolbarHost>
      {markdownTarget && markdownPage && <MarkdownFileEditor
        api={api} prefs={prefs} page={markdownPage} target={markdownTarget} guard={markdownGuard}
        toolbar={markdown => cloneElement(mainToolbar, { editor: null, properties: undefined, reading: undefined, markdown })}
        close={() => setMarkdownTarget(undefined)} created={openRecoveredCopy} />}
      <div className="workspace" data-panel-reopened={panelWasCollapsed ? '' : undefined}>
        {!prefs.panelCollapsed && (
          <>
            <Library
              libraryName={libraries.name}
              librarySwitcher={libraries.button()}
              panels={sidePanels}
              prefs={prefs}
              items={items}
              selected={selected}
              pageId={page?.id}
              select={selectTreeItem}
              openBackground={openBackground}
              openRecent={openRecentItem}
              canRestoreLastSession={canRestoreLastSession}
              onRestoreLastSession={() => {
                if (lastTabSession) openPageTabs(lastTabSession.pageIds, { preferredPageId: lastTabSession.activePageId, recordVisit: false })
              }}
              recentContext={(item, at) => setMenu({ name: 'Opções da nota recente', at, targets: [item] })}
              toggleFavorites={() => favoriteLocation ? setFavoriteLocation(null) : showFavorites()}
              favoritesContext={at => setMenu({ name: 'Opções dos Favoritos', at })}
              dropOnFavorites={ids => void addToFavorites(ids, null).catch(notify)}
              favoritesPanel={favoriteLocation && <Favorites shortcuts={prefs.shortcuts} entries={prefs.favorites} items={items}
                location={favoriteLocation} close={() => setFavoriteLocation(null)}
                change={updateFavorites}
                openItem={openLibraryItem} openPages={openPageTabs}
                revealItem={id => showInTree([id])}
                pasteTargets={() => api.readFavoriteTargets()} notify={notify} />}
              setRecentOptions={prefer}
              selectRange={setSelected}
              expand={expand}
              sort={(target) => showForm({ type: 'sort', target })}
              step={stepSelection}
              expandAll={(expanded, leafPagesCollapsed) => {
                prefer({ expanded, leafPagesCollapsed, collapsedNotebooks: [] })
              }}
              trashItemCount={trashHistory.itemCount}
              openTrash={() => {
                setMenu(null)
                setTrashOpen(true)
              }}
              collapse={panel}
              add={addItem}
              templates={() => openTemplates('create')}
              canAddNotebook={canAddNotebook}
              creationLocation={creationLocation}
              nameField={namingPage && page?.id === namingPage ? {
                id: namingPage,
                field: <PageNameField ref={newPageName} name={page.name} newPage
                  rename={(name) => applyName(namingPage, name)}
                  finish={(returnFocus) => {
                    setNamingPage(current => current === namingPage ? null : current)
                    if (returnFocus && active.current?.id === namingPage) active.current.editor.view.focus()
                  }} />,
              } : null}
              context={showItemMenu}
              rename={renameItem}
              move={(...a) => void exclusive(() => requestMove(...a))}
            />
            <div
              role="separator"
              aria-label={t('Largura do painel')}
              aria-orientation="vertical"
              aria-valuenow={width ?? prefs.panelWidth}
              tabIndex={0}
              className="resizer"
              onKeyDown={(e) => {
                if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                  e.preventDefault()
                  prefer({
                    panelWidth: Math.max(
                      170,
                      Math.min(480, prefs.panelWidth + (e.key === 'ArrowRight' ? 12 : -12)),
                    ),
                  })
                }
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                setWidth(prefs.panelWidth)
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  setWidth(Math.max(170, Math.min(480, e.clientX, innerWidth * 0.55)))
              }}
              onPointerUp={(e) => {
                if (width !== null) prefer({ panelWidth: width })
                setWidth(null)
                e.currentTarget.releasePointerCapture(e.pointerId)
              }}
              onPointerCancel={() => setWidth(null)}
            />
          </>
        )}
        <section className="document" aria-label={t('Nota aberta')}
          style={{ '--split-first-color': prefs.splitFirstColor } as CSSProperties}>
          <div className="doc-nav">
            {prefs.panelCollapsed && (
              <Tool label={t('Mostrar cadernos')} onClick={panel}>
                <PanelLeftOpen />
              </Tool>
            )}
            <NavigationControls items={items} {...navigation} navigate={navigate} shortcuts={prefs.shortcuts}
              origin={busy ? undefined : originAction} />
            <Tool label={recentLabel} disabled={!previousNote || activity === 'busy'}
              hint={[recentLabel, previousNote?.name, recentKey].filter(Boolean).join(' · ')}
              onClick={() => navigate('toggleRecentTab')}><CornerUpLeft aria-hidden="true" /></Tool>
            <TabStrip ids={prefs.openPageIds ?? []} items={items} activeId={primary?.id} onCopyLink={copyNoteLink}
              split={{ panels, limit: splitLimit, open: splitPage, closeNote: closeNotePanels, closeAll: () => closePanels(),
                isolatedPageId: isolation?.pageId, isolate: isolatePanels,
                colors: prefs.splitColors, glyphs: prefs.splitGlyphs }}
              onShowInFolder={id => showInFolder(noteLink(id))}
              media={{ sessions: sessions.current, open: pageId => showForm({ type: 'openMedia', pageId }), ocr: noteOcr }}
              select={selectTab} onCloseTabs={closeTabs} onReopen={reopenTab} onReveal={(id, focus) => showInTree([id], focus)} onRename={renameItem}
              tabGroupBasis={prefs.tabGroupBasis} colorTabGroups={prefs.colorTabGroups}
              tabCountMode={prefs.showTabCount ? prefs.tabCountMode : 'hidden'} onTabCountMode={setTabCountMode}
              onOrganize={organizeTabs} onToggleTabColors={toggleTabColors}
              recentlyClosed={prefs.recentlyClosedPageIds} readOnlyPageIds={prefs.readOnlyPageIds} shortcuts={prefs.shortcuts} />
            {prefs.showSelectionIndicator && page && editor && <SelectionIndicator key={page.id} editor={editor}
              source={page} items={items} context={linkEditContext} notice={notifyLibraryAction} notify={notify} />}
            {page && !readOnly && <Tool label={t('Modo somente leitura')} disabled={activity === 'busy'}
              hint={[t('Modo somente leitura'), keyHint('toggleReadOnly')].filter(Boolean).join(' · ')}
              onClick={toggleReadOnly}><BookOpen /></Tool>}
            {page && noteTags(page.id, true)}
            {page && (
              <Tool
                label={t('Opções da nota')}
                onClick={(e) => showItemMenu(page, anchorAt(e.currentTarget))}
              >
                <MoreHorizontal />
              </Tool>
            )}
          </div>
          {find && <FindBar ref={findBar} request={find} editor={editor} items={items} tags={tags} headers={headers.index} pageId={session?.id ?? null}
            folderId={find.folderId} dirtyPage={!!session && session.writer.savedRevision === null}
            openPageIds={prefs.openPageIds ?? []} openFindApply={openFindApply}
            rememberScope={searchScope => { if (prefs.searchScope !== searchScope) prefer({ searchScope }) }}
            listCandidates={api.listSearchCandidates} attachmentLocations={api.attachmentLocations}
            searchPages={api.searchPages} enableImageOCR={prefs.enableImageOCR} cancelPageSearch={api.cancelPageSearch}
            pdfOcr={prefs.enablePdfOCR && prefs.previewPdf ? api : undefined} ocrLanguages={prefs.ocrLanguages.join('+')}
            clearOcr={manageOcr} openResult={openSearchResult} close={() => setFind(null)} />}
          {findApply && <FindApplyWorkspace key={findApply.serial} initial={findApply} api={api} prefs={prefs} tags={tags}
            session={session} sessions={sessions.current} items={items} folderId={page ? page.parentId : emptyNotebook}
            exclusive={exclusive} result={setFormatResult} close={() => setFindApply(null)}
            navigateTo={(id, arrived) => enqueueAction(async () => {
              const tree = latestTree.current
              if (!tree.some(node => node.id === id && node.kind === 'page')) throw Error(t('A nota já saiu da biblioteca.'))
              await openPage(id, tree, { newTab: true, search: { term: '' } })
              followPage(id)
              arrived()
            })} />}
          {formatResult && <div ref={surfaceRef} role="status" className="import-notice format-result">
            {formatResult.errors.length ? <CircleAlert /> : <CircleCheck />}
            <div className="format-summary">{formatSummary(formatResult)}
              {formatResult.errors.length > 0 && <details><summary>{t('Ver avisos (')}{formatResult.errors.length})</summary>
                <ul>{formatResult.errors.map((error, i) => <li key={i}>{error}</li>)}</ul></details>}
            </div>
            {formatResult.undo.length > 0 && <button type="button" disabled={busy}
              onClick={() => void exclusive(async () => {
                setFormatResult({ ...await undoPageFormatting(formatContext(), formatResult.undo), undone: true })
              })}>{t('Desfazer alteração em lote')}</button>}
            <Tool label={t('Fechar resultado da formatação')} onClick={() => setFormatResult(null)}><X /></Tool>
          </div>}
          {importNotice && (
            <div ref={surfaceRef} role="status" className="import-notice">
              <CircleCheck />
              <span>{importNotice}</span>
              <Tool label={t('Fechar resultado da importação')} onClick={() => setImportNotice('')}>
                <X />
              </Tool>
            </div>
          )}
          {(backupFailure || unavailableFolder) && !backupOpen && !recoveries && <BackupWarning
            failure={backupFailure} destination={unavailableFolder} busy={busy} retry={retryBackup} dismiss={dismissBackupWarning} />}
          {!backupFailure && !unavailableFolder && backupNotice && backupNotice !== 'intro' &&
            (backupNotice === 'setup' ? prefs.backupSetupReminder : prefs.backupDriveReminder) &&
            <div ref={surfaceRef} role="region" aria-label={t('Lembrete de backup')} className="import-notice backup-reminder">
              <HardDrive />
              <span>{backupNotice === 'setup'
                ? t('Escolha uma pasta para fazer backups automáticos da biblioteca.')
                : t('O backup fica no mesmo {0} da biblioteca. Prefira outro disco.', backupNotice === 'same-volume' ? t('volume') : t('disco'))}</span>
              <button type="button" disabled={busy} onClick={openBackups}>{t('Configurar agora')}</button>
              <button type="button" onClick={() => setBackupNotice(null)}>{t('Lembrar depois')}</button>
              <button type="button" disabled={busy} onClick={() => void exclusive(async () => {
                await commitPreferences(backupNotice === 'setup' ? { backupSetupReminder: false } : { backupDriveReminder: false })
                setBackupNotice(null)
              })}>{t('Não lembrar novamente')}</button>
            </div>}
          {preferenceWarning && <div ref={surfaceRef} className="error" role="alert">
            <CircleAlert /><span>{preferenceWarning}</span>
            <Tool label={t('Fechar aviso de configurações')} onClick={() => setPreferenceWarning(null)}><X /></Tool>
          </div>}
          {status === 'slow' && <div ref={surfaceRef} className="error save-alert" role="alert">
            <CircleAlert />
            <span>{t('A gravação ainda não foi confirmada. Aguarde ou copie a nota antes de sair.')}</span>
            <button type="button" onClick={emergencyCopy}>{t('Cópia de emergência…')}</button>
          </div>}
          {error && (
            <div ref={surfaceRef} className="error" role="alert">
              <CircleAlert />
              <span>{error}</span>
              {status === 'failed' && (
                <>
                  <button onClick={() => void exclusive(saveCurrentPage)}>{t('Tentar salvar')}</button>
                  <button onClick={() => void exclusive(saveCopy)}>{t('Salvar cópia')}</button>
                  <button type="button" onClick={emergencyCopy}>{t('Cópia de emergência…')}</button>
                </>
              )}
              <Tool label={t('Fechar aviso')} onClick={() => setError('')}>
                <X />
              </Tool>
            </div>
          )}
          <SplitWorkspace layout={visibleLayout} onLayout={arrangePanels}>
          {[...sessions.current.values(), ...panels.map(pane => pane.tab)].map(tab => {
            const panel = panels.find(pane => pane.tab === tab)
            const paneId = panel?.id ?? 0
            const inTabs = tab === primary && !!primaryPage
            const visible = inTabs || (!!panel && (!isolation || panel.pageId === isolation.pageId))
            if (!visible && !panel && !tab.keepMounted) return null
            const focused = tab === session
            const editor = tab.editor
            const readOnly = tab.readOnly
            const label = paneId ? t('Divisão {0}', paneId) : t('Navegação por abas')
            const name = linkItems.get(tab.id)?.name ?? ''
            // Keep each editor under a stable parent. Splitting and resizing
            // must not remount webviews or disturb selection in a neighbour.
            return (
              <article key={panel ? 'split-' + paneId + '-' + tab.id : tab.id}
                hidden={!visible} inert={!visible} data-read-only={tab.readOnly || undefined}
                data-pane={visible ? paneId : undefined} data-pane-active={focused || undefined}
                style={{ '--pane-color': paneId && !prefs.splitColors ? 'var(--muted)' : splitColor(paneId) } as CSSProperties}
                className={(visible ? 'paper-scroll' : 'cached-paper') + (tab.readOnly ? ' note-read-only' : '')}
                ref={focused ? paperScroll : undefined}
                onPointerDownCapture={event => {
                  if (visible && !focused && !locked.current && !(event.target as Element).closest('.split-header'))
                    flushSync(() => focusPane(tab))
                }}
                onFocusCapture={event => {
                  if (visible && !locked.current && !(event.target as Element).closest('.split-header')) focusPane(tab)
                }}
                id={inTabs ? 'page-tab-panel' : undefined} role={panel ? 'region' : 'tabpanel'}
                aria-label={panel ? label + ' · ' + name : undefined}
                aria-labelledby={panel ? undefined : 'page-tab-' + tab.id}>
                {visible && panels.length > 0 && <SplitHeader id={paneId} title={name} glyphs={prefs.splitGlyphs}
                  activate={() => activatePane(tab)} actions={layoutActions(tab, paneId)}
                  pageId={tab.id} choices={panelChoices} change={pageId => changePanel(paneId, pageId)}
                  limit={splitLimit} split={direction => splitPage(tab.id, direction, paneId)}
                  isolate={isolation?.pageId !== tab.id && canIsolate(panels, tab.id) ? () => isolatePanels(tab.id) : undefined}
                  showAll={isolation ? () => isolatePanels() : undefined}
                  open={() => openInTabs(tab.id)} close={() => closePanels(pane => pane === panel)}
                  closeNote={panels.some(pane => pane.pageId === tab.id && pane !== panel)
                    ? () => closeNotePanels(tab.id, panel) : undefined}
                  closeAll={() => closePanels()} />}
                <ReadingPage editor={editor} prefs={prefs} zoom={pageZoomFor(prefs, tab.id)}
                  layout={focused ? layout : layoutFor(tab.id)} header={inTabs && pageHeader}>
                  <EditorContent
                    editor={editor}
                    onMouseDownCapture={event => {
                      // Resolve the click ourselves. Chromium can otherwise select a
                      // word or collapse the existing selection before the menu opens.
                      if (event.button === 2 && (editor.isEditable || readOnly)) event.preventDefault()
                      // Chromium can retarget contextmenu to the paragraph
                      // around a small inline atom. Keep the actual hit.
                      mathContextTarget.current = event.button === 2 && event.target instanceof Element
                        ? event.target.closest('.math-expression') : null
                    }}
                    onContextMenuCapture={event => {
                      if (event.target instanceof Element &&
                        event.target.closest('.markdown-card:fullscreen, .markdown-inline, .document-markdown :is(a.markdown-link, [data-markdown-section])')) return
                      const expression = mathContextTarget.current ??
                        (event.target instanceof Element && event.target.closest('.math-expression'))
                      mathContextTarget.current = null
                      if (expression && !expression.closest('a[href]') && editor.view.dom.contains(expression)) {
                        const root = expression.closest('.note-math')!
                        const parent = root.parentNode!
                        const pos = editor.view.posAtDOM(parent, Array.prototype.indexOf.call(parent.childNodes, root))
                        event.preventDefault()
                        event.stopPropagation()
                        root.querySelector('.math-plot')?.dispatchEvent(new Event('pause-graph'))
                        activateMath(pos, { x: event.clientX, y: event.clientY, keyboard: false })
                        return
                      }
                      if (event.target instanceof Element && event.target.closest('.website-nav, .inline-tag')) return
                      if (pdfSelectionAt(event.target)) return
                      if (readOnly) {
                        if (event.target instanceof Element &&
                            event.target.closest('input, textarea, select, video, audio, .document-file:fullscreen, .website-card[data-fullscreen]')) return
                        event.preventDefault()
                        event.stopPropagation()
                        const at = { x: event.clientX, y: event.clientY }
                        const { view } = editor
                        const markerHead = clickedMarker(event.nativeEvent)
                        attachmentPosition.current = markerHead ? view.posAtDOM(markerHead, 0)
                          : view.posAtCoords({ left: at.x, top: at.y })?.pos ?? view.state.selection.head
                        // A read-only right click leaves the caret in its previous line or cell.
                        // Capture the clicked target without moving it or losing a selection.
                        const cell = event.target instanceof Element && event.target.closest('td,th')
                        const pos = cell ? view.posAtDOM(cell, 0) : attachmentPosition.current
                        contextCopyTarget.current = copyTargetAt(view, event.target)
                          ?? Selection.near(view.state.doc.resolve(pos)).getBookmark()
                        setMenu({ name: 'Opções da nota', at, ...contextLinks(tab, event.target) })
                        return
                      }
                      if (!editor.isEditable) return
                      const expansion = tableExpandAt(event.target)
                      if (expansion) {
                        event.preventDefault()
                        event.stopPropagation()
                        setMenu({ name: expansion.axis === 'row' ? 'Adicionar linha' : 'Adicionar coluna',
                          at: { x: event.clientX, y: event.clientY }, expansion })
                        return
                      }
                      contextCopyTarget.current = copyTargetAt(editor.view, event.target)
                      const { selection } = editor.state
                      const target = event.target
                      if (target instanceof Element && target.closest('.tableWrapper')) {
                        const tables = selectedTablePositions(selection)
                        if (tables.length > 1 && tables.some(pos => editor.view.nodeDOM(pos)?.contains(target))) {
                          event.preventDefault()
                          event.stopPropagation()
                          attachmentPosition.current = selection.head
                          setMenu({ name: selection instanceof TableGroupSelection ? 'Tabelas selecionadas' : 'Opções da nota',
                            at: { x: event.clientX, y: event.clientY } })
                          return
                        }
                      }
                      if (clickedMarker(event.nativeEvent)) return
                      const captionLink = event.target instanceof Element && event.target.closest('.youtube-card a[href]')
                      const card = captionLink ? mediaAtTarget(editor.view, event.target) : undefined
                      const inSelection = selectedMediaUnderPointer(editor.view, event.nativeEvent)
                      if (!card && !inSelection) return
                      // Let a link in the caption use the note's link menu, while the player keeps its media menu.
                      event.preventDefault()
                      event.stopPropagation()
                      if (card && !inSelection && !editor.state.selection.eq(card))
                        editor.view.dispatch(editor.state.tr.setSelection(card))
                      attachmentPosition.current = card?.from ??
                        editor.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? editor.state.selection.head
                      setMenu({ name: 'Opções da nota', at: { x: event.clientX, y: event.clientY },
                        ...contextLinks(tab, event.target) })
                    }}
                    onKeyDown={event => {
                      if (event.defaultPrevented || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return
                      if (event.target !== editor.view.dom || (!editor.isEditable && !readOnly)) return
                      const selectedMath = editor.state.selection instanceof NodeSelection && mathDraft(editor.state)
                      if (selectedMath) {
                        event.preventDefault()
                        const rect = editor.view.coordsAtPos(selectedMath.from)
                        pauseMathGraphs(editor)
                        activateMath(selectedMath.from, { x: rect.left, y: rect.bottom, keyboard: true })
                        return
                      }
                      const group = editor.state.selection instanceof TableGroupSelection ? editor.state.selection : null
                      const caret = editor.view.coordsAtPos(group?.positions.at(-1) ?? editor.state.selection.head)
                      event.preventDefault()
                      contextCopyTarget.current = editor.state.selection.getBookmark()
                      attachmentPosition.current = editor.state.selection.head
                      setMenu({ name: group ? 'Tabelas selecionadas' : 'Opções da nota', keyboard: true, at: { x: caret.left, y: caret.bottom },
                        ...contextLinks(tab) })
                    }}
                    onContextMenu={event => {
                      const links = contextLinks(tab, event.target)
                      const at = editorContextAt(editor, event)
                      if (!at) return
                      event.preventDefault()
                      contextCopyTarget.current ??= editor.state.selection.getBookmark()
                      attachmentPosition.current = at.pos
                      const tableReference = event.target instanceof Element ? clickedCell(editor.view, event.target) : undefined
                      setMenu({ name: 'Opções da nota', at, marker: at.marker, tableReference, ...links })
                    }}
                    onPointerDownCapture={() => { restoreCaretOnFocus.current = false }}
                    onBlurCapture={() => { resumedFromTree.current = null }}
                    onInputCapture={() => { resumedFromTree.current = null }}
                    onCompositionStartCapture={() => { resumedFromTree.current = null }}
                    onFocusCapture={(event) => {
                      if (restoreCaretOnFocus.current && event.target === editor.view.dom) {
                        // A freshly remounted contenteditable can receive keyboard
                        // focus before Chromium has a selection inside its DOM.
                        restoreCaretOnFocus.current = false
                        editor.view.focus()
                      }
                    }}
                  />
                  {visible && <EditorStorageIndicators editor={editor} />}
                  {visible && <FootnoteSection key={tab.id} editor={editor} menu={prefs.enableFootnotes && !readOnly ? footnoteMenu : undefined} />}
                </ReadingPage>
              </article>
            )
          })}
          {(!primary || !primaryPage) && (
            <div className="empty-page" data-pane={0}>
              <LibraryBig />
              <h1>
                {busy
                  ? t('Abrindo nota…')
                  : emptyNotebook && selectedItem?.id === emptyNotebook
                    ? t('Nenhuma nota neste caderno')
                    : t('Biblioteca aberta')}
              </h1>
              {!busy && (
                <button
                  className="primary"
                  onClick={() => addItem('page')}
                >
                  {t('Criar nota')}
                </button>
              )}
            </div>
          )}
          </SplitWorkspace>
        </section>
        {HeaderPanel && headers.state && reader && reader.page === page?.id &&
          <MaterialReader key={reader.source + reader.key} target={reader} state={headers.state} items={items} readOnlyPageIds={prefs.readOnlyPageIds}
            api={api} update={headers.run} open={openMaterialNote} reload={reloadHierarchy} notify={notify}
            edit={index => headerHandle.current?.open(index)} close={() => {
              setReader(undefined)
              if (readerTrigger.current?.isConnected) readerTrigger.current.focus({ preventScroll: true })
              else if (editor) focusSelection(editor.view)
            }} />}
      </div>
      <footer className="statusbar">
        {prefs.panelCollapsed && libraries.button(true)}
        <span aria-live="polite" className={'save-state ' + status}>
          {status === 'saved' ? <CircleCheck /> : <CircleAlert />}
          {stateText[status]}
        </span>
        {plugins.map(({ manifest, config, bundled }) => {
          const Status = bundled?.Status
          return config.enabled && Status && <Status key={manifest.id} editor={editor} settings={config.values} />
        })}
        <span role="status">{indentLimitPage && indentLimitPage === session?.id &&
          t('Limite de {0} níveis de recuo atingido.', MAX_INDENT_LEVEL)}</span>
        <span role="status">{imageCopy && imageTextStatus[imageCopy]}</span>
        {undoNotice && undoNotice.session === session && <span className="undo-notice" role="status">
          {undoNotice.message}
          <button type="button" onClick={() => {
            const { editor } = undoNotice.session
            if (active.current === undoNotice.session && editor.isEditable && editor.state.doc === undoNotice.doc) {
              runDocumentHistory(editor, 'undo')
              editor.view.focus()
            }
            setUndoNotice(null)
          }}>{t('Desfazer')}</button>
        </span>}
        <span className="spacer" />
        <span>
          Markdown
        </span>
        <i>·</i>
        <span>UTF-8</span>
      </footer>
      {menu && (
        <Popup key={menu.name} label={t(menu.name)} at={menu.at} close={() => setMenu(null)} trigger={menu.tableTrigger}
          focusVisible={menu.expansion || menu.math || menu.name === 'Opções da nota' || menu.name === 'Tabelas selecionadas' ? !!menu.keyboard : undefined}
          keepMarkerSelection={!!menu.moveTarget || mediaMenu || menu.name === 'Editar' || colorMenu || menu.name === 'Colar tabela' || menu.name === 'Opções de colagem' || menu.name === 'Tabelas selecionadas'}
          focusFirst={!!bookmark || !!menu.math || !!menu.moveTarget || !!menu.expansion || colorMenu || ['Arquivo', 'Editar', 'item', 'Nota de rodapé', 'Colar tabela', 'Opções de colagem', 'Opções da tabela', 'Tabelas selecionadas', 'Opções da nota recente', 'Opções dos Favoritos', 'Encontrar nos Favoritos', 'Expandir ou recolher títulos'].includes(menu.name) || mediaMenu}>
          {contextHeading && <h3>{t('Título {0}', contextHeading.level)}</h3>}
          {subheadings && <>
            {choice(t('Expandir subtítulos'), () => foldSubheadings(false), <ChevronsUpDown />, undefined, !subheadings.canExpand)}
            {choice(t('Recolher subtítulos'), () => foldSubheadings(true), <ChevronsDownUp />, undefined, !subheadings.canCollapse)}
            <hr />
          </>}
          {menu.name === 'Opções da nota' && card && <StorageIndicator summary {...mediaReference(card.node)} />}
          {menu.math && editor && <MathMenu draft={menu.math} readOnly={readOnly || !prefs.enableMath}
            activate={action => {
              if (menu.math!.doc !== editor.state.doc) return setMenu(null)
              activateMath(menu.math!.from, action)
            }}
            copy={() => { setMenu(null); void api.copyDraft(menu.math!.tex).catch(notify) }}
            format={options => {
              try { setMenu({ ...menu, math: formatMath(editor, menu.math!, options) }) }
              catch (error) { setMenu(null); notify(error) }
            }} />}
          {menu.moveTarget && <>
            {choice(t('Desfazer último movimento'), () => { moves?.undo(); editor?.view.focus() }, <Undo2 />, undefined, !moves,
              moves ? t('Desfazer o último arraste deste bloco') : t('Disponível depois de mover este bloco pela alça'))}
            {moves && moves.count > 1 && choice(t('Voltar à posição original'), () => { moves.restore(); editor?.view.focus() }, <CornerUpLeft />,
              undefined, false, t('Desfazer os') + ' ' + moves.count + ' ' + t('arrastes consecutivos deste bloco'))}
          </>}
          {menu.expansion && <TableExpandActions target={menu.expansion} close={() => setMenu(null)} />}
          {tableMenu && editor?.isEditable && <>
            <TableParagraphActions editor={editor} reference={menu.tableReference} close={() => setMenu(null)} />
            {contextClipboard}
          </>}
          {menu.name === 'Opções de colagem' && menu.paste && session && editor?.isEditable &&
            <PasteOptionsMenu view={editor.view} slice={menu.paste.slice}
              paste={options => pasteWithOptions(menu.paste!, options)}
              customize={() => showForm({ type: 'customPaste', pageId: session.id, preview: menu.paste! })}
              backLabel={pasteBackLabel} back={backFromPaste} />}
          {(menu.name === 'Tabelas selecionadas' || menu.name === 'Opções da nota') && editor?.isEditable &&
            <TableMergeActions editor={editor} close={() => setMenu(null)} notify={notify} standalone={menu.name === 'Tabelas selecionadas'} />}
          {menu.name === 'Colar tabela' && session && editor?.isEditable &&
            <TablePasteMenu api={api} view={editor.view} notify={notify} close={() => setMenu(null)}
              backLabel={pasteBackLabel} back={backFromPaste}
              manual={text => showForm({ type: 'pasteTable', pageId: session.id, text })}
              customize={table => showForm({ type: 'tableText', pageId: session.id, table })} />}
          {menu.name === 'Cor do texto' && contextColor &&
            <TextColorMenu recent={prefs.recentTextColors} target={contextColor} close={() => setMenu(null)}
              onChoose={color => { setMenu(null); colorText(color, true) }} />}
          {menu.name === 'Marca-texto' && editor && contextColor &&
            <HighlightMenu {...contextColor} onChoose={color => {
              setMenu(null)
              if (!applyContextHighlight(editor, color)) return
              if (color && color !== prefs.lastHighlight) prefer({ lastHighlight: color })
              editor.view.focus()
            }} />}
          {menu.name === 'Nota de rodapé' && prefs.enableFootnotes && <>
            {choice(t('Editar nota de rodapé…'), () => showFootnote('edit', menu.footnoteId), <Pencil />)}
            {choice(t('Copiar nota de rodapé para…'), () => showFootnote('copy', menu.footnoteId), <Copy />)}
          </>}
          {menu.name === 'Opções da nota recente' && item && <>
            {choice(t('Abrir'), () => openRecentItem(item, false), <BookOpen />)}
            {item.kind === 'page' && folderChoice(noteLink(item.id))}
            {favoriteActions}
          </>}
          {menu.name === 'Opções dos Favoritos' && <>
            {choice(t('Abrir Favoritos'), () => showFavorites(), <Star />)}
            {choice(t('Colar nos Favoritos'), () => {
              void api.readFavoriteTargets().then(ids => addToFavorites(ids, null)).catch(notify)
            }, <Copy />, keyHint('favoritePaste'))}
          </>}
          {menu.name === 'Encontrar nos Favoritos' && favoriteOccurrences.map(({ entry, via }) =>
            <MenuItem key={entry.id} label={favoritePaths!.get(entry.parentId)! + (via ? ' ' + t('· pelo caderno') + ' ' + via : '')} icon={<Star />}
              onClick={() => { setMenu(null); showFavorites(entry.id) }} />)}
          {contextHeading && (!readOnly || contextHeading.anchorId) && choice(t('Copiar link para este título'), () => copyOutlineHeading(contextHeading), <Link />)}
          {menu.name === 'Opções da nota' && contextPdf && contextLink && <>
            {choice(t('Ir à marcação no PDF'), () => pdfWorkspace()?.show(contextLink), <BookOpen />)}
            {pdfSource && !pdfSource.isMedia && editor && <label className="menu-item">
              <BookOpenText />{t('Exibição do link')}
              <select aria-label={t('Exibição do link')} value={contextPdf.format}
                style={{ marginInlineStart: 'auto', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 4, padding: 3 }}
                onKeyDown={e => { if (e.key.startsWith('Arrow')) e.stopPropagation() }}
                onChange={e => {
                  setMenu(null)
                  void changeCitationFormat(api, editor, pdfSource, e.target.value as PdfFormat).catch(notify)
                }}>
                <option value="panel">{t('Painel de citação')}</option>
                <option value="text">{t('Trecho e página')}</option>
                <option value="page">{t('Somente página')}</option>
                <option value="title">{t('Somente título')}</option>
                <option value="dots">{t('Somente reticências')}</option>
              </select>
            </label>}
            {choice(t('Exportar cópia anotada…'), () => { void exportCitationPdf(api, contextPdf).catch(notify) }, <FileOutput />)}
            {folderChoice('../assets/' + contextPdf.file + '.pdf')}
          </>}
          {menu.name === 'Opções da nota' && mediaItems.length <= 1 && contextLink && !contextPdf && (!recovery || menu.keyboard) && choice(
            brokenNote ? t('Recuperar link…') : pendingDestination ? t('Criar e abrir nota') : contextDestination ? (contextDestination.kind === 'heading' ? t('Ir ao título vinculado') :
              contextDestination.kind === 'table' ? t('Ir à tabela vinculada') :
              contextDestination.kind === 'notebook' ? t('Mostrar caderno na biblioteca') : t('Abrir nota vinculada')) :
              /^mailto:/i.test(contextLink) ? t('Abrir no aplicativo de e-mail') : t('Abrir no navegador'),
            () => contextDestination ? openLinkedDestination(contextDestination, attachmentPosition.current ?? editor!.state.selection.from) : void api.openLink(contextLink).catch(notify),
            pendingDestination ? <SquarePlus /> : contextDestination ? <BookOpen /> : <ExternalLink />, undefined, false,
            contextFeedback ? contextFeedback.buttonTitle ?? contextFeedback.title : webAddress(contextLink) ? browserTooltip : undefined,
          )}
          {menu.name === 'Opções da nota' && mediaItems.length <= 1 && contextLink && !contextFeedback &&
            canShowInFolder(contextLink) && folderChoice(contextLink,
              card && canShowInFolder(card.node.attrs.src) ? t('Mostrar nota vinculada na pasta') : undefined)}
          {mediaItems.length <= 1 && recovery && linkInfo?.state === 'trash' && <>
            {choice(t('Restaurar e abrir'), () => {
              if (linkInfo.entry.id !== recovery.id || !canRestoreHere(linkInfo.entry, items))
                showForm({ type: 'linkRecovery', request: recovery })
              else void exclusive(() => restoreLinkedNote(recovery, linkInfo.entry.parentId))
            }, <RotateCcw />)}
            {choice(t('Ver na Lixeira'), () => viewArchivedLink(linkInfo.entry.id), <Trash2 />)}
          </>}
          {!readOnly && mediaItems.length <= 1 && recovery && linkInfo?.state === 'missing' && <>
            {choice(t('Vincular a outra nota…'), () => showForm({ type: 'linkRecovery', request: { ...recovery, step: 'existing' } }), <Link />)}
            {choice(t('Criar e vincular nova nota…'), () => showForm({ type: 'linkRecovery', request: { ...recovery, step: 'create' } }), <FilePlus2 />)}
          </>}
          {updatedName && contextSource && editor?.isEditable && choice(t('Atualizar nome do link'), () => {
            if (updateLinkLabel(editor, contextSource, updatedName)) editor.view.focus()
            else notify(t('O link mudou. Abra o menu novamente para atualizar o nome.'))
          }, <RefreshCw />, undefined, false, t('Usar “') + updatedName + t('” apenas neste link.'))}
          {menu.name === 'Opções da nota' && menu.textLink && contextLink && editor?.isEditable &&
            choice(t('Editar alias…'), () => showForm({ type: 'link', aliasAt: attachmentPosition.current ?? editor.state.selection.from }), <Pencil />)}
          {menu.name === 'Opções da nota' && mediaItems.length <= 1 && contextLink && editor && choice(t('Explorar na biblioteca…'), () => {
            const pos = attachmentPosition.current ?? editor.state.selection.from
            const link = documentLinks(editor.state.doc).find(value => value.href === contextLink && value.from <= pos && pos <= value.to)
            setLinkLookup({ href: contextLink, label: link?.label ?? contextLink, pos, mode: 'tree' })
          }, <LibraryBig />)}
          {menu.name === 'Opções da nota' && mediaItems.length <= 1 && contextLink && choice(t('Copiar link'), () => {
            if (contextPdf) {
              const text = pdfSource && pdfSource.label || documentLinks(editor!.state.doc).find(link => link.href === contextLink)?.label || t('Página') + ' ' + contextPdf.page
              void api.copyDraft(serializeMarkdown({type:'doc',content:[{type:'paragraph',content:[{type:'text',text,marks:[{type:'link',attrs:{href:contextLink}}]}]}]})).catch(notify)
            }
            else if (contextDestination && contextFeedback) void api.copyLink(contextLink, contextSource?.label ?? contextLink).catch(notify)
            else if (contextDestination && contextDestination.kind === 'note') copyNoteLink(contextDestination.id)
            else void api.copyLink(contextLink).catch(notify)
          }, <Copy />)}
          {contextSource && (contextFeedback || menu.missingAnchor) && editor?.isEditable && mediaItems.length <= 1 &&
            <MenuItem danger icon={<Link2Off />} label={pendingDestination ? t('Excluir link pendente') : t('Excluir link quebrado')}
              title={t('Manter o conteúdo e remover apenas este vínculo')} onClick={() => {
                setMenu(null)
                if (!unlinkOccurrence(editor, contextSource)) notify(t('O link mudou. Confira o texto antes de tentar novamente.'))
              }} />}
          {bookmark && session && <>
            {choice(markInstantLabel(bookmark.seconds, bookmark.frame),
              () => showForm({ type: 'mediaBookmarks', pageId: session.id, mode: 'add', ...bookmark }), <BookmarkPlus />)}
            {choice(t('Marcadores desta mídia'),
              () => showForm({ type: 'mediaBookmarks', pageId: session.id, mode: 'list', ...bookmark }), <ListChecks />)}
            <PrecisionMenuItems target={menu.mediaElement} at={menu.at} close={() => setMenu(null)} />
            {menu.name === 'Marcadores de tempo' && canShowInFolder(bookmark.card.node.attrs.src) &&
              folderChoice(bookmark.card.node.attrs.src)}
          </>}
          {menu.name === 'Opções da nota' && editor && session && card?.node.type.name === 'youtubeCard' && <>
            {choice(youtubeRestartLabel(card.node.attrs.start), () => {
              const dom = editor.view.nodeDOM(card.pos)
              if (dom instanceof HTMLElement) session.playback.restartCard(dom)
            }, <SquarePlay />)}
            {editor.isEditable && choice(t('Editar início…'),
              () => showForm({ type: 'youtubeStart', pageId: session.id, card }), <Pencil />)}
            {editor.isEditable && choice(t('Editar título…'),
              () => showForm({ type: 'youtubeTitle', pageId: session.id, card }), <Pencil />)}
          </>}
          {menu.name === 'Opções da nota' && editor && preview && choice(
            preview.pdf ? t('Exibir documento na nota') : t('Abrir site na nota'),
            () => preview.convert(editor.view), preview.pdf ? <SquarePlay /> : <Globe />, undefined, false,
            preview.pdf ? t('Ler o PDF dentro desta nota') : t('Navegar no site dentro desta nota'))}
          {menu.name === 'Opções da nota' && fillButton &&
            choice(fillButton.title, () => fillButton.click(), <Maximize />)}
          {menu.name === 'Opções da nota' && fullscreenButton &&
            choice(t('Exibir em tela cheia'), () => fullscreenButton.click(), <Maximize />, undefined, false, fullscreenTooltip)}
          {menu.name === 'Opções da nota' && editor && previewCard && <>
            {previewCard.node.type.name === 'documentFile' && prefs.previewPdf && <>
              {!webAddress(previewCard.node.attrs.src) && <>
                {choice(t('Marcadores e destaques'), () => editor.view.nodeDOM(previewCard.pos)?.dispatchEvent(new CustomEvent('pdf-open-panel', { detail: 'marks' })), <BookmarkPlus />)}
                {choice(t('Quem cita'), () => editor.view.nodeDOM(previewCard.pos)?.dispatchEvent(new CustomEvent('pdf-open-panel', { detail: 'links' })), <Link />)}
                {choice(t('Exportar cópia anotada…'), () => editor.view.nodeDOM(previewCard.pos)?.dispatchEvent(new Event('pdf-export')), <FileOutput />)}
              </>}
            </>}
            {!readOnly && session && webAddress(previewCard.node.attrs.src) && <>
              {choice(t('Editar link original…'), () => showForm({ type: 'previewLink', pageId: session.id, card: previewCard }),
                <Pencil />, undefined, false, previewLinkTooltip)}
              {choice(t('Mostrar como link'), () => restorePreviewLink(editor.view, previewCard.pos, previewCard.node),
                <Link />, undefined, false, t('Substituir o cartão pelo link original na nota'))}
            </>}
          </>}
          {menu.name === 'Opções da nota' && !preview && mediaItems.length <= 1 && menu.textLink && contextLink && editor?.isEditable && showLinkedMedia(editor.state, attachmentPosition.current, contextLink) &&
            choice(documentFormat(contextLink) ? t('Exibir documento na nota') : t('Exibir mídia na nota'), () => {
              if (showLinkedMedia(editor.state, attachmentPosition.current, contextLink, editor.view.dispatch)) editor.view.focus()
            }, <SquarePlay />)}
          {menu.name === 'Opções da nota' && mediaItems.length <= 1 && menu.sourceHref && <>
            {choice(t('Abrir origem da mídia'), () => void api.openLink(menu.sourceHref!).catch(notify), <ExternalLink />,
              undefined, false, t('Abrir o endereço de origem da mídia no navegador padrão do sistema'))}
            {choice(t('Copiar link de origem'), () => void api.copyLink(menu.sourceHref!).catch(notify), <Copy />,
              undefined, false, t('Copiar o endereço de onde a mídia foi obtida'))}
          </>}
          {menu.name === 'Opções da nota' && contextImage && editor && <>
            {choice(t('Copiar imagem'), () => void copySelectedImage(editor.view, api.copyNoteImage, contextImage).catch(notify),
              <Copy />, undefined, false, t('Copiar a imagem para colar em outra nota ou em um editor de imagens'))}
            {editor.isEditable && session && card && choice(t('Recortar e editar imagem…'),
              () => showForm({ type: 'editImage', pageId: session.id, item: card }), <Crop />, undefined, false,
              t('Recortar, girar, espelhar e ajustar as cores da imagem'))}
            {prefs.enableImageOCR && isOCRImage(contextImage.node.attrs.src) &&
              choice(t('Copiar texto da imagem'), () => void copyImageText(contextImage.node.attrs.src), <ScanText />,
                undefined, imageCopy === 'reading', t('Reconhecer e copiar o texto visível na imagem'))}
            {!readOnly && session && card && isOCRImage(contextImage.node.attrs.src) &&
              choice(t('Extrair texto da imagem…'), () => showForm({ type: 'imageText', pageId: session.id, item: card }),
                <ScanText />, undefined, false, t('Revisar o texto reconhecido, copiar ou inserir na nota'))}
          </>}
          {menu.name === 'Opções da nota' && ocrFiles.length > 0 &&
            <MenuItem danger="soft" icon={<Eraser />}
              label={mediaItems.length > 1 ? t('Limpar OCR da seleção…') :
                isLocalPdf(ocrFiles[0].src) ? t('Limpar OCR do PDF…') : t('Limpar OCR da imagem…')}
              title={t('As notas, os textos inseridos e os anexos serão preservados. Uma nova busca pode refazer as leituras.')}
              onClick={() => manageOcr({ kind: 'files', files: ocrFiles, title: ocrFiles.length === 1 && ocrFiles[0].name ||
                t('Anexos selecionados · {0}', ocrFiles.length) })} />}
          {menu.name === 'Opções da nota' && contextImage && <>
            {choice(t('Copiar arquivo de imagem'), () => {
              const { src, alt } = contextImage.node.attrs
              void api.exportNoteImage(src, 'copyFile', alt).catch(notify)
            }, <Files />, undefined, false, t('Copiar o arquivo da imagem para colar em uma pasta'))}
            {choice(t('Salvar imagem como…'), () => {
              const { src, alt } = contextImage.node.attrs
              void api.exportNoteImage(src, 'saveAs', alt).catch(notify)
            }, <ImageDown />, undefined, false, t('Escolher o nome e a pasta para salvar uma cópia da imagem'))}
          </>}
          {editor && mediaItems.length > 0 && <ContextMediaActions view={editor.view} target={menu.mediaElement} items={mediaItems}
            showAttachment={(item, copy) => showForm({ type: 'attachment', pageId: session!.id, item, copy })}
            modes={menu.name === 'Exibição da mídia'} close={() => setMenu(null)}
            switchMenu={() => setMenu({ ...menu, name: menu.name === 'Opções da nota' ? 'Exibição da mídia' : 'Opções da nota' })}
            showInFolder={showInFolder} showOpenFile={prefs.showOpenMediaInDefaultApp}
            openFile={src => { void api.openMediaInDefaultApp(src).catch(notify) }} />}
          {editor && contextMarker?.kind === 'orderedList' && choice(t('Alterar marcador numérico…'),
            () => editOrdinalAt(editor.view, contextMarker.head), <Pencil />)}
          {editor && contextMarker && choice(
            contextMarker.kind === 'orderedList'
              ? (selectedLines(editor.state).length > 1 ? t('Remover numerações selecionadas') : t('Remover numeração'))
              : (selectedLines(editor.state).length > 1 ? t('Remover bullets selecionados') : t('Remover bullet')),
            () => { removeLineMarkers(editor, contextMarker.kind); editor.view.focus() }, <ListChecks />,
          )}
          {tableMenu && editor?.isEditable &&
            <TableActions editor={editor} reference={menu.tableReference} close={() => setMenu(null)} openColors={showTableColors}
              openTableLink={openTableLink}
              openMatches={showTableMatches}
              pointer={menu.tableReference && !menu.keyboard ? menu.at : undefined}
              onIndent={action => runEditorAction(editor, action, { includeListDescendants, onIndentLimit })} />}
          {!tableMenu && contextClipboard}
          {menu.name === 'Opções da nota' && editor?.isEditable && <>
            {!tableMenu && !hasSelection(editor.state) && choice(t('Inserir tabela…'), showTableDialog, <Table2 />)}
            {outlineTableItem}
            {!tableMenu && <TaskCheckboxAction editor={editor} close={() => setMenu(null)} />}
          </>}
          {menu.name === 'Opções da nota' && editor?.isEditable && !contextLink && !mediaItems.length &&
            choice(t('Inserir link…'), () => showForm({ type: 'link' }), <Link />, keyHint('link'))}
          {(menu.name === 'Opções da nota' || menu.name === 'Tabelas selecionadas') && editor?.isEditable && <>
            {canConvertTextToWebLinks(editor.state) && choice(t('Converter endereços em links da web'), () => {
              if (!editor.isEditable) return
              if (!convertTextToWebLinks(editor.state, editor.view.dispatch))
                notify(t('Nenhum endereço da web válido na seleção.'))
              editor.view.focus()
            }, <Link2 />)}
            {canConvertWebLinksToText(editor.state) && choice(t('Converter links da web em texto comum'), () => {
              if (editor.isEditable && convertWebLinksToText(editor.state, editor.view.dispatch)) editor.view.focus()
            }, <Link2Off />)}
          </>}
          {menu.name === 'Opções da nota' && contextColor &&
            ([[t('Cor do texto'), Type], [t('Marca-texto'), Highlighter]] as const).map(([name, Icon]) =>
              <button key={name} type="button" className="menu-item" aria-haspopup="true"
                onKeyDown={event => { if (event.key === 'ArrowRight') event.currentTarget.click() }}
                onClick={() => setMenu({ name, at: menu.at })}>
                <Icon aria-hidden="true" />{name}<ChevronRight aria-hidden="true" className="favorite-menu-arrow" />
              </button>)}
          {menu.name === 'Opções da nota' && !readOnly && organizeLinesItem}
          {menu.name === 'Opções da nota' && !readOnly && insertMathItem}
          {menu.name === 'Opções da nota' && !readOnly && insertFootnoteItem}
          {menu.name === 'Opções da nota' && session && editor?.isEditable &&
            <button type="button" className="menu-item" aria-haspopup="true" disabled={!!editor.state.selection.$from.parent.type.spec.code}
              onKeyDown={event => { if (event.key === 'ArrowRight') event.currentTarget.click() }}
              onClick={() => setMenu({ ...menu, name: 'Colar tabela' })}>
              <Table2 aria-hidden="true" />{t('Colar tabela')}<ChevronRight aria-hidden="true" className="favorite-menu-arrow" />
            </button>}
          {menu.name === 'Opções da nota' && session && editor?.isEditable && choice(t('Inserir arquivos…'),
            () => showForm({ type: 'insertFiles', pageId: session.id }), <Files />, undefined,
            attachmentPosition.current === null || !!editor.state.doc.resolve(attachmentPosition.current).parent.type.spec.code)}
          {menu.name === 'Arquivo' && (
            <>
              {choice(
                t('Nova nota'),
                () => addItem('page'),
                <FilePlus2 />,
              )}
              {choice(t('Nova nota a partir de template…'), () => openTemplates('create'), <LayoutTemplate />)}
              {choice(
                t('Novo caderno'),
                () => addItem('notebook'),
                <FolderPlus />,
                undefined,
                !canAddNotebook,
              )}
              <hr />
              {choice(t('Salvar'), () => void exclusive(saveCurrentPage), <Save />, keyHint('save'), !editor?.isEditable)}
              {choice(t('Salvar como template…'), () => openTemplates('save'), <LayoutTemplate />, undefined, !editor)}
              {choice(t('Histórico de versões…'), () => page && openVersions(page), <HistoryIcon />, undefined, !page)}
              {(status === 'slow' || status === 'failed') && choice(t('Cópia de emergência…'), emergencyCopy, <Copy />)}
              {choice(t('Recuperar notas…'), () => void exclusive(async () => {
                setRecoveries(await api.listRecoveries())
              }), <FileClock />)}
              <button type="button" className="menu-item" aria-haspopup="true"
                onKeyDown={event => { if (event.key === 'ArrowRight') event.currentTarget.click() }}
                onClick={() => { setMenu(null); libraries.picker(menu.at) }}>
                <LibraryBig aria-hidden="true" />{t('Bibliotecas')}<ChevronRight aria-hidden="true" className="favorite-menu-arrow" />
              </button>
              {choice(t('Backup da biblioteca…'), openBackups, <HardDrive />)}
              {choice(t('Restaurar backup…'), libraries.restore, <ArchiveRestore />)}
              <hr />
              {choice(t('Importar notas…'), () => transferNotes('import'), <FileInput />)}
              {choice(t('Exportar notas…'), () => transferNotes('export'), <FileOutput />)}
              {prefs.enableConversationImport && choice(t('Inserir conversa de arquivo HTML…'), () => void exclusive(insertConversation), <FileInput />, undefined, !editor?.isEditable)}
              {choice(t('Importar estrutura…'), () => void exclusive(importTreeFile), <FileInput />, undefined, false,
                t('Cria cadernos e notas a partir de um arquivo JSON.'))}
              {choice(t('Lixeira'), () => setTrashOpen(true), <Trash2 />)}
            </>
          )}
          {menu.name === 'Editar' && (
            <>
              {!readOnly && <>
              {choice(
                t('Desfazer'),
                () => {
                  if (editor) runEditorAction(editor, 'undo')
                },
                <Undo2 />,
                keyHint('undo'),
                !editor?.can().undo(),
              )}
              {choice(
                t('Refazer'),
                () => {
                  if (editor) runEditorAction(editor, 'redo')
                },
                <Redo2 />,
                keyHint('redo'),
                !editor?.can().redo(),
              )}
              <hr />
              </>}
              <NoteClipboardActions api={api} view={editor?.view} at={menu.at} editMenu
                close={() => setMenu(null)} notify={notify} />
              {!readOnly && choice(t('Inserir template…'), () => openTemplates('insert'), <LayoutTemplate />, undefined, !editor?.isEditable)}
              <hr />
              {!readOnly && <>
              {choice(
                t('Mover linha para cima'),
                () => {
                  if (editor) {
                    editor.commands.focus()
                    runEditorAction(editor, 'moveLineUp')
                  }
                },
                <ArrowUp />,
                keyHint('moveLineUp'),
                !editor || hasPickedMarkers(editor.state),
              )}
              {choice(
                t('Mover linha para baixo'),
                () => {
                  if (editor) {
                    editor.commands.focus()
                    runEditorAction(editor, 'moveLineDown')
                  }
                },
                <ArrowDown />,
                keyHint('moveLineDown'),
                !editor || hasPickedMarkers(editor.state),
              )}
              {organizeLinesItem}
              {outlineTableItem}
              {choice(t('Apagar linhas em branco…'), () => setFormatOperation({ kind: 'blankLines' }), <Eraser />,
                undefined, busy || !items.some(item => item.kind === 'page'))}
              {insertMathItem}
              {insertFootnoteItem}
              <hr />
              {choice(t('Alternar estado da tarefa'), () => {
                if (editor) {
                  runEditorAction(editor, 'cycleTaskState')
                  editor.view.focus()
                }
              }, <ListChecks />, keyHint('cycleTaskState'), !editor)}
              <hr />
              </>}
              {choice(t('Pesquisar na nota'), () => openSearch('page', emptyNotebook), <Search />, keyHint('find'), !editor)}
              {choice(t('Pesquisar na biblioteca'), () => openSearch('library', emptyNotebook), <Search />, keyHint('findLibrary'))}
              {choice(t('OCR da nota…'), () => page && noteOcr(page), <ScanText />, undefined, !page)}
              {choice(t('Limpar OCR da biblioteca…'), () => manageOcr({ kind: 'library' }), <ScanText />)}
              {choice(t('Localizar e aplicar…'), () => openFindApply(), <Replace />, keyHint('findApply'))}
              {!readOnly && choice(t('Localizar células…'), () => showTableMatches(), <Search />, undefined,
                !editor?.isEditable || !hasTables(editor.state.doc))}
            </>
          )}
          {menu.name === 'Exibir' && (
            <>
              {modeCommand}
              <MenuItem label={t('Modo noturno')} icon={<NightGlyph />} shortcut={keyHint('toggleNightMode')}
                hint={prefs.nightMode ? t('Ativado') : t('Desativado')} pressed={prefs.nightMode} onClick={toggleNightMode} />
              {openMediaCommand()}
              {choice(t('Sumário da nota'), () => setOutlinePage(session!.id), <ListTree />, undefined, !session)}
              {prefs.showHeadingFoldControls && choice(t('Expandir ou recolher títulos'), () => setMenu({ name: 'Expandir ou recolher títulos', at: menu.at }), <ListTree />,
                undefined, !editor || !headingSectionsFromLevel(editor.state, 1).length)}
              {positions.map(([pageAlignment, label, Icon]) => layout.value.pageAlignment !== pageAlignment &&
                <Fragment key={pageAlignment}>{choice(label, () => layout.change({ pageAlignment }), <Icon />)}</Fragment>)}
              {choice(
                prefs.panelCollapsed ? t('Mostrar cadernos') : t('Recolher cadernos'),
                panel,
                <ListTree />,
              )}
              {choice(
                prefs.theme === 'dark' ? t('Tema claro') : t('Tema escuro'),
                theme,
                prefs.theme === 'dark' ? <Sun /> : <Moon />,
              )}
            </>
          )}
          {menu.name === 'Expandir ou recolher títulos' && prefs.showHeadingFoldControls && editor && <>
            {choice(t('Expandir todas as seções'), () => {
              restoreHeadingFolds(editor.view, [])
              editor.view.focus()
            }, undefined, undefined, !readHeadingFolds(editor.state).length)}
            <hr />
            {[1, 2, 3, 4, 5, 6].map(level => {
              const positions = headingSectionsFromLevel(editor.state, level)
              return <MenuItem key={level} label={t('Recolher a partir de H') + level} disabled={!positions.length}
                onClick={() => {
                  setMenu(null)
                  restoreHeadingFolds(editor.view, positions)
                  editor.view.focus()
                }} />
            })}
          </>}
          {menu.name === 'Ferramentas' && (
            <>
              <MenuItem label={t('Paleta de comandos…')} icon={<Command />} shortcut={keyHint('commandPalette')} onClick={openPalette} />
              {choice(
                t('Cartão do YouTube'),
                () => showForm({ type: 'video' }),
                <SquarePlay />,
                undefined,
                !editor?.isEditable,
              )}
              {choice(t('Buscar títulos do YouTube…'), () => showForm({ type: 'youtubeTitleBatch' }), <SquarePlay />)}
              {choice(t('Revisar links…'), () => showForm({ type: 'linkReview' }), <Link />)}
              {choice(t('Adicionar tag…'), () => showForm({ type: 'tagEntry', pageId: session!.id }), <TagGlyph />, keyHint('addTag'), !session || readOnly)}
              {choice(t('Gerenciar tags…'), () => showForm({ type: 'tagManager' }), <TagGlyph />)}
              {choice(t('Notas órfãs…'), () => showForm({ type: 'orphanNotes' }), <Search />)}
              {choice(t('Comandos de plugins…'), () => showForm({ type: 'pluginCommands' }), <Puzzle />, keyHint('pluginCommands'))}
              {choice(t('Preferências'), () => showForm({ type: 'preferences' }), <Settings2 />)}
              {choice(t('Atalhos de teclado'), () => showForm({ type: 'shortcuts' }), <Keyboard />)}
              {choice(t('Guia rápido'), () => showForm({ type: 'guide' }), <BookOpenText />)}
              {choice(t('Sobre o {app}'), () => showForm({ type: 'about' }), <Info />)}
            </>
          )}
          {menu.name === 'item' && targets.length > 0 && (
            <>
              {targets.length > 1 && <h3>{describeItems(targets)}</h3>}
              {selectedNotes.length > 1 && choice(t('Abrir notas selecionadas em novas abas ({0})', selectedNotes.length),
                () => openPageTabs(selectedNotes), <PanelsTopLeft />)}
              {source?.id === session?.id && source?.kind === 'page' && <>{modeCommand}{openMediaCommand()}</>}
              {item?.kind === 'page' ? choice(t('OCR da nota…'), () => noteOcr(item), <ScanText />) :
                choice(item ? t('Limpar OCR do caderno…') : t('Limpar OCR da seleção…'), () => {
                  const ids = ocrNoteIds(items, targets)
                  manageOcr({ kind: 'notes', ids, title: item ? t('Notas do caderno “{0}” e dos subcadernos · {1}', item.name, ids.length) :
                    t('Notas selecionadas · {0}', ids.length) })
                }, <ScanText />)}
              {source?.kind === 'page' && <>
                {choice(t('Abrir nota na aba atual'), () => openMenuNote(source.id, false), <BookOpen />)}
                {targets.length === 1 && !isReadOnly(source.id) && choice(t('Tags da nota…'), () => showForm({ type: 'tagEntry', pageId: source.id }), <TagGlyph />)}
                {targets.length === 1 && choice(t('Histórico de versões…'), () => openVersions(source), <HistoryIcon />)}
                {choice(t('Abrir nota em nova aba'), () => openMenuNote(source.id, true), <SquarePlus />)}
                <hr />
              </>}
              {source?.kind === 'notebook' && <>
                {choice(t('Abrir todas as notas em novas abas ({0})', directNotes.length),
                  () => openPageTabs(directNotes.map(note => note.id)), <PanelsTopLeft />, undefined, !directNotes.length)}
                {choice(t('Abrir notas deste caderno e dos subcadernos em abas ({0})', notebookNotes.length),
                  () => openPageTabs(notebookNotes.map(note => note.id)), <ListTree />, undefined, !notebookNotes.length)}
                <hr />
              </>}
              {choice(t('Nova nota'), () => addItem('page'), <FilePlus2 />)}
              {choice(t('Nova nota a partir de template…'), () => openTemplates('create'), <LayoutTemplate />)}
              {choice(selectedItem?.kind === 'notebook' ? t('Novo subcaderno') : t('Novo caderno'),
                () => addItem('notebook'), <FolderPlus />, undefined, !canAddNotebook)}
              <hr />
              {item && (
                <MenuItem
                  label={t('Renomear')}
                  disabled={isReadOnly(item.id)}
                  icon={<Pencil />}
                  shortcut={keyHint('treeRename')}
                  onClick={() => renameItem(item)}
                />
              )}
              {item?.kind === 'notebook' && choice(t('Copiar link do caderno'), () => {
                void api.copyLink(notebookLink(item.id)).then(() => notifyLibraryAction({ tone: 'link', message: t('Link do caderno copiado.') })).catch(notify)
              }, <Link />)}
              {item?.kind === 'page' && choice(t('Copiar link da nota'), () => copyNoteLink(item.id), <Link />)}
              {item?.kind === 'page' && folderChoice(noteLink(item.id))}
              {item && choice(item.kind === 'page' ? t('Exportar nota…') : t('Exportar caderno…'),
                () => transferNotes('export', item), <FileOutput />)}
              {item?.kind === 'page' && choice(t('Incorporação de sites e PDFs…'), () => showForm({ type: 'pageEmbed', page: item }), <Settings2 />)}
              {favoriteActions}
              {menu.source && choice(t('Selecionar irmãos'), () => selectSiblings(menu.source!), <ListChecks />)}
              {choice(t('Cor do ícone…'), () => showForm({ type: 'iconColor', targets }), <Palette />)}
              {choice(
                t('Mover para…'),
                () => showForm({ type: 'move', targets }),
                <FolderInput />,
              )}
              <hr />
              <MenuItem
                danger
                label={prefs.useTrash ? t('Enviar para a lixeira…') : t('Excluir permanentemente…')}
                icon={<Trash2 />}
                onClick={() => requestDelete(targets)}
              />
            </>
          )}
          {menu.name === 'Opções da nota' && readOnly && editor && <>
            <NoteClipboardActions api={api} view={editor.view} at={menu.at} copyTarget={contextCopyTarget}
              close={() => setMenu(null)} notify={notify} />
            <hr />
            {modeCommand}
          </>}
        </Popup>
      )}
      {libraries.overlay()}
      {pendingTabs && <Dialog title={t('Abrir {0} novas abas?', pendingTabs.count)} close={() => setPendingTabs(null)}>
        <p>{t('As notas que já estão abertas permanecerão nas suas abas.')}</p>
        <div className="dialog-actions">
          <button type="button" className="cancel" autoFocus onClick={() => setPendingTabs(null)}>{t('Cancelar')}</button>
          <button type="button" className="primary" onClick={() => {
            setPendingTabs(null)
            openPageTabs(pendingTabs.ids, pendingTabs.options, pendingTabs.count)
          }}>{t('Abrir abas')}</button>
        </div>
      </Dialog>}
      {formatOperation && (formatOperation.kind === 'blankLines' || (page && editor)) && <FormatScopeDialog operation={formatOperation}
        items={items} page={page} editor={editor} selected={selected} openPageIds={prefs.openPageIds ?? []} progress={formatProgress}
        busy={busy} apply={applyFormatting} close={() => { if (!busy) setFormatOperation(null) }} />}
      {!trashOpen && libraryNotices}
      {footnoteDraft && <FootnoteDialog key={footnoteDraft.id} mode={footnoteDraft.mode} shortcuts={prefs.shortcuts}
        pageId={footnoteDraft.pageId} items={items} initialText={footnoteDraft.initialText}
        defaultTargets={prefs.footnoteCopyPageIds.filter(id => id !== footnoteDraft.pageId)}
        submit={value => saveFootnote(footnoteDraft, value)}
        close={() => {
          if (savingFootnotes.current) return
          setFootnoteDraft(null)
          requestAnimationFrame(() => { if (active.current?.id === footnoteDraft.pageId) active.current.editor.view.focus() })
        }} />}
      {favoriteTargets && <AddToFavoritesDialog entries={prefs.favorites} targets={favoriteTargets}
        close={() => setFavoriteTargets(null)} save={(parentId, newFolderName) =>
          addToFavorites(favoriteTargets.map(node => node.id), parentId, newFolderName)} />}
      {outlinePage && outlinePage === session?.id && editor && <HeadingOutline editor={editor} copy={copyOutlineHeading} close={() => setOutlinePage(null)} />}
      {cards && <AttachmentOccurrences visible={visibleTabs} items={items} snapshot={cards} enabled={countOptions}
        visit={row => enqueueAction(() => followNoteOccurrence(row))} />}
      {session && <LinkLibrary key={'links-' + session.id} api={api} items={items} session={session} sessions={sessions.current}
        counts={prefs.showLinkCounts} countMode={prefs.linkCountMode} request={linkLookup} setRequest={setLinkLookup}
        targets={linkTargets}
        follow={async (href, pos, sourceId, row) => {
          if (pdfDestination(href)) { pdfWorkspace()?.show(href); return true }
          const target = libraryDestination(href)
          if (target) {
            openLinkedDestination(target, pos, sourceId, row)
            return true
          }
          try {
            return await api.openLink(href)
          } catch (error) {
            notify(error)
            return false
          }
        }}
        visit={visitOccurrence} />}
      {(backupOpen || backupNotice === 'intro') && <BackupDialog api={api} intro={backupNotice === 'intro'}
        restore={form ? undefined : libraries.restore}
        close={() => { setBackupOpen(false); setBackupNotice(null); dismissBackupWarning() }} />}
      {draft && <EmergencyCopy draft={draft} copy={api.copyDraft} close={() => setDraft(null)} />}
      {recoveries && <RecoveryDialog entries={recoveries} read={id => api.readRecovery(id)}
        restore={recoverNote} close={() => setRecoveries(null)}
        discard={async id => {
          await api.discardRecovery(id)
          setRecoveries(current => current?.filter(entry => entry.id !== id) ?? null)
        }} />}
      {trashOpen && (
        <TrashDialog
          onItemCountChange={updateTrashCount}
          api={api}
          items={items}
          focusEntryId={trashFocus}
          sessions={sessions.current}
          visit={visitOccurrence}
          close={() => {
            setTrashOpen(false)
            setTrashFocus(undefined)
            void tagLibrary.refresh()
            void syncTrashHistory().catch(notify)
          }}
          onRestore={refreshLibrary}
          notices={libraryNotices}
          onNotice={notifyLibraryAction}
        />
      )}
      {form?.type === 'ocr' ? (
        <OcrManager scope={form.scope} api={api} sessions={sessions.current} prefs={prefs} enable={commitPreferences} close={closeEditorForm} />
      ) : form?.type === 'insertFiles' ? (
        <InsertFilesDialog rules={prefs.fileAssociations} choose={(formats, mode) => {
          const pos = attachmentPosition.current
          setForm(null)
          if (active.current?.id === form.pageId && pos !== null) void insertFiles(() => api.pickFiles(formats, mode), pos)
        }} close={() => {
          setForm(null)
          requestAnimationFrame(() => { if (active.current?.id === form.pageId) active.current.editor.view.focus() })
        }} />
      ) : form?.type === 'organizeLines' ? editor && session?.id === form.pageId && (
        <OrganizeLinesDialog editor={editor} close={closeEditorForm} />
      ) : form?.type === 'outlineTable' ? editor && session?.id === form.pageId && (
        <OutlineTableDialog editor={editor} source={form.source} close={closeEditorForm} />
      ) : form?.type === 'pasteTable' ? editor && session?.id === form.pageId && (
        <PasteTableDialog editor={editor} close={closeEditorForm} initialText={form.text} />
      ) : form?.type === 'customPaste' ? editor && session?.id === form.pageId && (
        <PasteOptionsDialog view={editor.view} slice={form.preview.slice} close={closeEditorForm}
          paste={options => pasteWithOptions(form.preview, options)} />
      ) : form?.type === 'tableText' ? editor && session?.id === form.pageId && (
        <TableTextDialog table={form.table} close={closeEditorForm} insert={blocks => insertTableText(editor.view, blocks)} />
      ) : form?.type === 'createPendingNote' ? (
        <Dialog title={t('Criar nota?')} close={closeEditorForm} keepMarkerSelection>
          <div className="pending-note-details">
            <p>{t('Deseja criar e abrir a nota “{0}”?', form.name)}</p>
            <p><strong>{t('Destino')}:</strong> {form.destination}</p>
          </div>
          <label className="pref-check">
            <input type="checkbox" checked={form.skipNext ?? false}
              onChange={event => setForm({ ...form, skipNext: event.target.checked })} />
            {t('Não perguntar novamente')}
          </label>
          <div className="dialog-actions">
            <button type="button" className="cancel" data-initial-focus onClick={closeEditorForm}>{t('Cancelar')}</button>
            <button type="button" className="primary" onClick={() => {
              setForm(null)
              form.confirm(!!form.skipNext)
            }}>{t('Criar e abrir')}</button>
          </div>
        </Dialog>
      ) : form?.type === 'removeObjects' ? editor && session?.id === form.pageId && (
        <Dialog title={form.title} close={closeEditorForm} keepMarkerSelection>
          <p>{form.summary} {keyHint('undo') && t('Você pode desfazer esta ação com {0}.', keyHint('undo')!)}</p>
          {form.singleMedia && <label className="pref-check">
            <input type="checkbox" checked={form.skipNext ?? false}
              onChange={event => setForm({ ...form, skipNext: event.target.checked })} />
            {t('Não perguntar novamente ao remover um único item')}
          </label>}
          <div className="dialog-actions">
            <button type="button" className="cancel" data-initial-focus onClick={closeEditorForm}>{t('Cancelar')}</button>
            <button type="button" className="danger" onClick={() => {
              if (active.current === session && !editor.isDestroyed && editor.isEditable) {
                const before = editor.state.doc
                form.run()
                if (form.singleMedia && form.skipNext && editor.state.doc !== before)
                  void commitPreferences({ confirmSingleMediaDeletion: false }).catch(notify)
              }
              closeEditorForm()
            }}>{form.action}</button>
          </div>
        </Dialog>
      ) : form?.type === 'imageText' ? editor && session?.id === form.pageId && (
        <ImageTextDialog view={editor.view} item={form.item} api={api} enabled={prefs.enableImageOCR}
          options={prefs} prefer={prefer} createNote={createExtractedNote} close={closeEditorForm} />
      ) : form?.type === 'attachment' ? editor && session?.id === form.pageId && (
        <AttachmentDialog view={editor.view} item={form.item} attachmentDocument={api.attachmentDocument} copy={form.copy} close={closeEditorForm} />
      ) : form?.type === 'editImage' ? editor && session?.id === form.pageId && (
        <ImageEditDialog view={editor.view} item={form.item} api={api} close={closeEditorForm} />
      ) : form?.type === 'tableOperation' ? editor && session?.id === form.pageId && (
        <TableOperationDialog view={editor.view} request={form.request} close={closeEditorForm} />
      ) : form?.type === 'tableMatches' ? editor && session?.id === form.pageId && (
        <TableMatchesDialog view={editor.view} tablePos={form.tablePos} close={closeEditorForm}
          onChange={message => setUndoNotice({ session, doc: editor.state.doc, message })} />
      ) : form?.type === 'tableColors' ? editor && session?.id === form.pageId && (
        <TableColorDialog editor={editor} palette={prefs.tableColorPalette} remember={tableColorPalette => prefer({ tableColorPalette })}
          close={closeEditorForm} />
      ) : form?.type === 'versions' ? (
        <PageVersions api={api} prefs={prefs} {...form} close={closeEditorForm}
          settings={() => showForm({ type: 'preferences', initialQuery: t('Histórico de versões') })}
          restored={copy => { setForm(null); openRecoveredCopy(copy) }} />
      ) : form?.type === 'math' ? editor && session?.id === form.pageId && (
        <MathDialog draft={form.draft} readOnly={readOnly || !prefs.enableMath} close={closeEditorForm}
          copy={tex => api.copyDraft(tex)} save={(tex, block, graph, appearance) => {
            saveMath(editor, form.draft, tex, block, graph, appearance)
            closeEditorForm()
          }} />
      ) : form?.type === 'insertTable' ? editor && (
        <InsertTableDialog editor={editor} close={closeEditorForm} />
      ) : form?.type === 'openMedia' ? (
        <OpenMediaDialog sessions={sessions.current} ids={prefs.openPageIds ?? []} activeId={session?.id} items={items} pageId={form.pageId}
          close={() => setForm(null)} go={(id, mediaTarget) => {
            setForm(null)
            enqueueAction(async () => {
              if (!prefRef.current?.openPageIds?.includes(id)) throw Error(t('A aba desta mídia já foi fechada.'))
              await openPage(id, latestTree.current, { mediaTarget, focusEditor: true })
              followPage(id)
            })
          }} />
      ) : form?.type === 'objectSize' ? editor && session?.id === form.pageId && (
        <ObjectSizeDialog view={editor.view} cards={form.cards} close={closeEditorForm} />
      ) : form?.type === 'mediaBookmarks' ? editor && session?.id === form.pageId && (
        <MediaBookmarksDialog api={api} mode={form.mode} seconds={form.seconds} close={() => setForm(null)}
          frame={form.frame} frameTrack={form.frameTrack}
          documentId={form.card.node.attrs.documentId}
          src={form.card.node.type.name === 'youtubeCard' ? videoURL(form.card.node.attrs.videoId) : form.card.node.attrs.src}
          seek={(seconds, frame) => {
            const { node, pos } = form.card
            if (editor.isDestroyed || editor.state.doc.nodeAt(pos) !== node) return
            const dom = editor.view.nodeDOM(pos)
            if (!(dom instanceof HTMLElement)) return
            if (node.type.name === 'youtubeCard') session.playback.restartCard(dom, seconds)
            else if (node.type.name === 'image') {
              const controller = precisionAt(dom)?.controller
              if (frame != null && controller?.seekFrame) controller.seekFrame(frame)
              else controller?.seek?.(seconds)
            } else seekMediaCard(dom, seconds)
          }} />
      ) : form?.type === 'youtubeStart' ? editor && session?.id === form.pageId && (
        <YoutubeStartDialog view={editor.view} card={form.card} close={closeEditorForm} />
      ) : form?.type === 'youtubeTitle' ? editor && session?.id === form.pageId && (
        <YoutubeTitleDialog api={api} view={editor.view} card={form.card} lookup={form.lookup} close={closeEditorForm} />
      ) : form?.type === 'youtubeTitleBatch' ? (
        <YoutubeTitleBatchDialog api={api} sessions={sessions.current} items={items} page={page} prefs={prefs}
          exclusive={exclusive} result={setFormatResult} close={closeEditorForm} />
      ) : form?.type === 'previewLink' ? editor && session?.id === form.pageId && (
        <EditPreviewLinkDialog editor={editor} card={form.card} visitedUrl={form.visitedUrl} close={closeEditorForm} />
      ) : form?.type === 'pageEmbed' ? (
        <PageEmbedDialog page={form.page} prefs={prefs}
          busy={busy} error={formError} close={() => { if (!busy) setForm(null) }}
          save={overrides => void exclusive(async () => {
            const pageEmbedOverrides = { ...prefRef.current!.pageEmbedOverrides }
            if (Object.keys(overrides).length) pageEmbedOverrides[form.page.id] = overrides
            else delete pageEmbedOverrides[form.page.id]
            await commitPreferences({ pageEmbedOverrides })
            setForm(null)
          }, true)} />
      ) : form?.type === 'iconColor' ? (
        <TreeIconColorDialog targets={form.targets} colors={prefs.treeIconColors}
          busy={busy} error={formError} close={() => { if (!busy) setForm(null) }}
          save={color => void exclusive(async () => {
            const treeIconColors = { ...prefRef.current!.treeIconColors }
            for (const item of form.targets) {
              if (color === null) delete treeIconColors[item.id]
              else treeIconColors[item.id] = color
            }
            await commitPreferences({ treeIconColors })
            setForm(null)
          }, true)} />
      ) : form?.type === 'sort' ? (
        <SiblingSortDialog
          target={form.target}
          busy={busy}
          error={formError}
          submit={(options) => void exclusive(async () => {
            await api.sortSiblings(form.target.parentId, options)
            await reloadHierarchy()
            setForm(null)
          }, true)}
          close={() => { if (!busy) setForm(null) }}
        />
      ) : form?.type === 'linkRecovery' ? (
        <LinkRecoveryDialog request={form.request} context={linkEditContext} items={items} prefs={prefs} tags={tags} headers={headers.index}
          location={linkTargets.location} busy={busy} error={formError} close={() => { if (!locked.current) closeEditorForm() }}
          viewTrash={viewArchivedLink} apply={action => applyRecovery(form.request, action)} />
      ) : form?.type === 'linkReview' ? (
        <LinkReview context={linkEditContext} items={items} targets={linkTargets} close={closeEditorForm} rename={form.rename}
          operation={delta => { pendingLinkEdits.current += delta }}
          visit={row => { setForm(null); visitOccurrence(row) }} />
      ) : form?.type === 'tagEntry' ? tagPage && (
        <TagEntry page={tagPage} initialPath={form.path} tags={tags} run={tagLibrary.run} show={showForm} close={closeEditorForm}
          tagStyle={prefs.tagStyle} editor={tagPage.id === session?.id ? session.editor : undefined} ensure={tagLibrary.ensure} />
      ) : form?.type === 'tagManager' ? (
        <TagManager state={tagLibrary.state} run={tagLibrary.run} initialId={form.id}
          openTag={id => showForm({ type: 'tagNotes', id })} close={closeEditorForm} />
      ) : form?.type === 'tagNotes' ? viewedTag && (
        <TagNotes readOnly={readOnly} tag={viewedTag} tags={tags} api={api} items={items} show={showForm} close={closeEditorForm}
          open={item => { setForm(null); openRecentItem(item, true) }} trash={viewArchivedLink}
          search={id => { setForm(null); openSearch('library', emptyNotebook, { tagId: id }) }} />
      ) : form?.type === 'orphanNotes' ? (
        <OrphanNotes api={api} items={items} sessions={sessions.current} close={closeEditorForm}
          open={item => { setForm(null); openRecentItem(item, true) }} />
      ) : form?.type === 'noteTransfer' ? (
        <NoteTransfer api={api} direction={form.direction} items={items}
          restore={preview => { setForm(null); libraries.preview(preview) }}
          page={form.target?.kind === 'notebook' ? undefined : form.target ?? page}
          notebook={form.target?.kind === 'notebook' ? form.target :
            items.find(i => i.id === (form.target?.parentId ?? page?.parentId ?? creationParent))}
          useTrash={prefs.useTrash} run={work => void exclusive(work)}
          refresh={async () => { await Promise.all([reloadHierarchy(), syncTrashHistory(), tagLibrary.refresh()]) }}
          open={id => {
            setForm(null)
            enqueueAction(async () => {
              const tree = latestTree.current
              const note = tree.find(n => n.id === id)
              if (!note) return
              await openPage(id, tree, { newTab: true, focusEditor: true })
              revealInTree(tree, note)
              setSelected([id])
            })
          }}
          close={closeEditorForm} />
      ) : form?.type === 'noteTemplates' ? (
        <NoteTemplates {...form} api={api} libraryName={libraries.name} tags={tags} close={closeEditorForm}
          create={(template, revision) => {
            setForm(null)
            addItem('page', undefined, { template, revision, destination: form.destination })
          }}
          insert={markdown => {
            if (!editor || !form.current()) throw Error(t('A nota ou a seleção mudou. Escolha o local novamente.'))
            insertNoteTemplate(editor, markdown)
            closeEditorForm()
          }} />
      ) : form?.type === 'commandPalette' ? (
        <CommandPalette items={items} recent={prefs.recentItemIds} plugins={plugins}
          actions={paletteActions()} editor={editor} title={page?.name ?? ''} current={form.current}
          open={openRecentItem} preferences={initialQuery => showForm({ type: 'preferences', initialQuery })}
          manage={() => showForm({ type: 'preferences', pluginsOpen: true })}
          close={() => {
            flushSync(() => setForm(null))
            const view = active.current?.editor.view
            if (form.origin instanceof HTMLElement && form.origin.isConnected && form.origin !== view?.dom)
              form.origin.focus({ preventScroll: true })
            else if (view) focusSelection(view)
          }}
          execute={run => {
            // Close the modal before a command focuses the editor or opens another dialog.
            flushSync(() => setForm(null))
            if (form.current() && !locked.current) run()
            else notify(t('A nota ou a seleção mudou. Abra a paleta novamente.'))
          }} />
      ) : form?.type === 'pluginCommands' ? (
        <PluginCommands editor={editor} title={page?.name ?? ''} plugins={plugins}
          current={() => active.current?.editor === editor}
          manage={() => showForm({ type: 'preferences', pluginsOpen: true })} close={closeEditorForm} />
      ) : form?.type === 'guide' ? (
        <QuickGuide close={closeEditorForm} preferences={() => showForm({ type: 'preferences', initialQuery: t('Idioma da interface') })} />
      ) : form?.type === 'about' ? (
        <AboutDialog close={closeEditorForm} />
      ) : form?.type === 'shortcuts' ? (
        <ShortcutDialog initial={prefs.shortcuts} busy={busy} error={formError}
          close={() => { if (!busy) setForm(null) }}
          save={shortcuts => void exclusive(async () => {
            await commitPreferences({ shortcuts })
            setForm(null)
          }, true)} />
      ) : form && form.type !== 'link' && (
        <WorkspaceDialog
          settingsApi={api}
          youtubeApi={api}
          ocrApi={api}
          backupSettings={<BackupPreference api={api} open={openBackups} />}
          removalReferences={form.type === 'delete' && <RemovalReferences api={api} items={items} targets={form.targets}
            sessions={sessions.current} useTrash={form.useTrash} visit={row => { setForm(null); visitOccurrence(row) }} />}
          pluginManager={{ api, catalog, update: setCatalog }}
          key={form.type}
          form={form}
          prefs={prefs}
          items={items}
          busy={busy}
          formError={formError}
          submit={submit}
          close={() => {
            if (!busy) setForm(null)
          }}
        />
      )}
      {page && editor && !readOnly && !form && !menu && !footnoteDraft && !trashOpen && !outlinePage && !formatOperation && prefs.enableMath &&
        <TypingMath key={'typing-math-' + page.id} editor={editor} enabled={prefs.enableMath} bindings={prefs.shortcuts}
          tags={prefs.typedTags !== 'off'} links={prefs.linkSuggestionsExplicit} insert={finishTypedMath} />}
      {page && editor && !readOnly && !form && !menu && !footnoteDraft && !trashOpen && !outlinePage && !formatOperation && prefs.typedTags !== 'off' &&
        <TypingTags key={'typing-tags-' + page.id} pageId={page.id} editor={editor} tags={tags} prefs={prefs}
          ensure={tagLibrary.ensure} notify={notify} />}
      {page && editor && !readOnly && <LinkComposer key={page.id} page={page} editor={editor} items={items} prefs={prefs} tags={tags} headers={headers.index}
        notify={notify} reserveNoteLink={reserveNoteLink}
        form={form?.type === 'link' ? form : undefined} context={linkEditContext}
        blocked={!!((form && form.type !== 'link') || menu || footnoteDraft || trashOpen || outlinePage || formatOperation)}
        closeForm={closeEditorForm}
        operation={delta => { pendingLinkEdits.current += delta }}
        isCurrent={() => active.current?.editor === editor && editor.isEditable}
        checkTargets={async ids => {
          if (!ids.length) return
          const tree = await api.list()
          const available = new Set(tree.map(item => item.id))
          if (ids.some(id => !available.has(id))) throw Error(t('Um dos destinos saiu da biblioteca. Escolha outro.'))
        }}
        createNote={async (name, parent) => {
          const item = await createNote(parent, name)
          replaceTree([...latestTree.current.filter(node => node.id !== item.id), item])
          return item
        }}
        changeAlias={async (id, name, remove) => {
          const aliases = { ...prefRef.current!.linkTargetAliases }
          const previous = aliases[id] ?? []
          const names = remove ? previous.filter(existing => existing !== name) : [...new Set([...previous, name])]
          if (names.length) aliases[id] = names
          else delete aliases[id]
          await commitPreferences({ linkTargetAliases: aliases })
        }} />}
    </main>
    </StorageProvider>
    </LibraryAppearance.Provider>
  )
}
