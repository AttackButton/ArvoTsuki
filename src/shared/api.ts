import type { Language } from '../i18n/languages'
import type { PortableSettings, SettingsImport } from './settings-file'
import type { OcrReviewAction, OcrReviewState } from './ocr-review'
import type { SearchEntry, SearchKind } from './search-content'
import type { ChangedLinkPage, LinkIndexUpdate, LinkQuery, LinkResponse } from './link-occurrences'
import type { MarkdownTrimSpaces, MarkdownTyping } from './markdown-typing'
import type { LinkColors } from './link-colors'
import type { ImportedMedia } from './av-media'
import type { MediaBookmark, MediaBookmarkAction } from './media-bookmarks'
import type { DocumentPreview } from './document-file'
import type { OcrRegion, OcrResult, OcrReviewPreferences } from './ocr'
import type { AttachmentFormat, AttachmentMode } from './attachment-formats'
import type { ProjectImport, ProjectInfo } from './project-file'
import type { FileLocation, FileLocationInfo } from './file-location'
import type { AttachmentReference, AttachmentAction, AttachmentState } from './attachment-state'
import type { ListFormat } from './list-format'
import type { PageDateFormat } from './page-date'
import type { TabGroupBasis } from './tab-order'
import type { TableColorPalette } from './table-colors'
import type { FavoriteEntry } from './favorites'
import type { PluginCatalog, PluginPreferences } from './plugins'
import type { TagAction, TagState } from './tags'
import type { HeaderAction, HeaderState } from './headers'
import type { NoteTemplateAction, NoteTemplateState, TemplateUse } from './note-templates'
import type { TransferPreview, TransferRequest, TransferResult } from './note-transfer'
import type { PageLayout } from './reading-layout'
export type { FavoriteEntry } from './favorites'

export interface TreeItem {
  id: string
  kind: 'notebook' | 'page'
  parentId: string | null
  name: string
  position: number
}

export interface PageVersion {
  id: string
  pageId: string
  createdAt: string
  label: string | null
  /** Byte count and SHA-256 of the uncompressed Markdown without the managed date. */
  bytes: number
  digest: string
}

export interface RecoveryEntry {
  id: string
  pageId: string
  name: string
  path: string
  reason: 'pending' | 'cleared' | 'changed'
  updatedAt: string
  prompt: boolean
}

export type BackupNotice = 'intro' | 'setup' | 'same-volume' | 'same-disk'

export interface BackupStatus {
  folder: string | null
  recentFolders: string[]
  lastBackup: string | null
  completedAt: string | null
  running: boolean
  error: string | null
  destinationError: string | null
  checkingDestination: boolean
  destinationDismissed: boolean
}

export type SortOrder = 'keep' | 'asc' | 'desc'
export type SortGrouping = 'keep' | 'notebooks-first' | 'pages-first'
export type SiblingDirection = 'up' | 'down'

export interface SortOptions {
  notebooks: SortOrder
  pages: SortOrder
  grouping: SortGrouping
}

export interface TrashEntry {
  id: string
  kind: TreeItem['kind']
  name: string
  /** Includes the root and only the descendants archived in this entry. */
  notebookCount: number
  pageCount: number
  memberIds?: string[]
  parentId: string | null
  /** Archived group containing the original parent, if it is also in the trash. */
  parentEntryId?: string | null
  parentPath: string | null
  deletedAt: string | null
}

export interface TrashBatch {
  token: string
  /** Selected roots in tree order. Counts include their descendants. */
  ids: string[]
  pages: number
  notebooks: number
}

export interface TrashHistory {
  /** All archived notebooks and pages, including descendants and items from earlier sessions. */
  itemCount: number
  undo?: TrashBatch
  redo?: TrashBatch
  /** A still-visible notice can refer to an earlier batch. */
  undoTokens: string[]
}

export interface TrashHistoryResult extends TrashBatch {
  recovered: boolean
  pendingFiles: number
  history: TrashHistory
}

export type LinkTargetInfo =
  | { state: 'active'; item: TreeItem; previousNames: string[] }
  | { state: 'trash'; item: TreeItem; entry: TrashEntry; path: string }
  | { state: 'pending'; name: string }
  | { state: 'missing' }

export const MAX_RECENTLY_CLOSED_TABS = 20
export const MAX_RECENT_ITEMS = 30

export type PlaybackMode = 'auto' | 'click' | 'file'
export type AnimationMode = PlaybackMode

export interface ReadingPosition {
  top: number
  left: number
  anchor?: { pos: number; offset: number; revision: string }
}

export type TabCountMode = 'always' | 'auto' | 'temporary'
export type TagStyle = 'neutral' | 'colored' | 'outlined'

export interface TabSession {
  pageIds: string[]
  activePageId: string | null
}

export interface EmbedPreferences {
  pasteWebsiteCards: boolean
  pastePdfCards: boolean
}

export interface Preferences extends EmbedPreferences, PageLayout, OcrReviewPreferences {
  language: Language
  plugins: PluginPreferences
  /** Optional local calendar day (YYYY-MM-DD) by page UUID, independent of createdAt. */
  calendarDates: Record<string, string>
  tableColorPalette: TableColorPalette
  confirmTableDeletion: boolean
  showTableExpandButtons: boolean
  showMoveHandles: boolean
  confirmMediaDeletion: boolean
  /** Applies only when confirmMediaDeletion is enabled and no other content is removed. */
  confirmSingleMediaDeletion: boolean
  /** Unique lowercase #rrggbb values, most recently applied first. */
  recentTextColors: string[]
  hidePageHeader: boolean
  showPageName: boolean
  showPageDate: boolean
  showPagePath: boolean
  showPageTags: boolean
  openLinksOnClick: boolean
  autoLinkWebUrls: boolean
  confirmExternalLinks: boolean
  linkSuggestionsExplicit: boolean
  linkSuggestionsProse: boolean
  reviewLinksOnRename: boolean
  showLinkCounts: boolean
  showTagCounts: boolean
  tagStyle: TagStyle
  searchScope: 'page' | 'library'
  typedTags: 'inline' | 'header' | 'off'
  linkCountMode: 'destination' | 'library'
  linkColors: LinkColors
  linkTargetAliases: Record<string, string[]>
  /** 'current' appends in the source notebook, 'after' inserts next to the source, 'root' or a fixed notebook UUID appends there. */
  linkNoteFolder: string
  confirmPendingNoteCreation: boolean
  /** Read-only snapshot of names reserved by Main, keyed by destination UUID. */
  pendingNoteLinks: Record<string, string>
  enableConversationImport: boolean
  enableImageOCR: boolean
  enablePdfOCR: boolean
  autoImageOCR: boolean
  ocrLanguages: string[]
  downloadConversationImages: boolean
  includeImageSourceLink: boolean
  showSelectedImageInfo: boolean
  showImageOccurrences: boolean
  showVideoOccurrences: boolean
  showAudioOccurrences: boolean
  localAnimationMode: AnimationMode
  webAnimationMode: AnimationMode
  localMediaMode: PlaybackMode
  webMediaMode: PlaybackMode
  rememberMediaSpeed: boolean
  mediaFrameKeys: 'brackets' | 'auto' | 'shift' | 'punctuation' | 'off'
  mediaFrameWheel: 'off' | 'normal' | 'inverted'
  showLocalVideoThumbnails: boolean
  showWebVideoThumbnails: boolean
  showOpenMediaInDefaultApp: boolean
  previewPdf: boolean
  pdfColors: string[]
  pdfConfirmDelete: boolean
  pdfSelectionLinks: boolean
  showPdfOccurrences: boolean
  pdfResume: boolean
  pdfExpand: boolean
  previewMarkdown: boolean
  markdownAutoEdit: boolean
  markdownAutoSaveLinked: boolean
  previewText: boolean
  previewAseprite: boolean
  projectImport: ProjectImport
  fileAssociations: Record<string, ProjectImport>
  storageIndicators: 'always' | 'external' | 'hover' | 'hidden'
  pageEmbedOverrides: Record<string, Partial<EmbedPreferences>>
  pasteYoutubeCards: boolean
  fetchYoutubeTitleOnInsert: boolean
  includeYoutubeSourceLink: boolean
  resumeYoutubeOnReturn: boolean
  keepPdfOpen: boolean
  keepWebsiteOpen: boolean
  keepVideoPlaying: boolean
  keepYoutubePlaying: boolean
  keepAnimationPlaying: boolean
  playAnimationsOnOpen: boolean
  expandedYoutubeCards: Record<string, string>
  /** Local reading mode follows the note UUID, including through trash and restore. */
  readOnlyPageIds: string[]
  /** Display settings for notes and PDFs, independent of the interface theme and editing permissions. */
  nightMode: boolean
  nightPreserveImages: boolean
  nightMonochrome: boolean
  nightScope: 'all' | 'pdf' | 'notes'
  rememberReadingPosition: boolean
  readingPositions: Record<string, ReadingPosition>
  includePageDateInMarkdown: boolean
  pageDateFormat: PageDateFormat
  markdownTyping: MarkdownTyping
  markdownTrimSpaces: MarkdownTrimSpaces
  pageLayoutOverrides: Record<string, PageLayout>
  lineHeight: number
  pageZoom: number
  pageZoomOverrides: Record<string, number>
  highlightCurrentPage: boolean
  showCurrentPageIcon: boolean
  autoHideLibraryScrollbars: boolean
  autoHideHorizontalScrollbars: boolean
  treeIconStyle: 'classic' | 'folders'
  treeIconColors: Record<string, string>
  showPageOutline: boolean
  showHeadingFoldControls: boolean
  foldControlsOnHover: boolean
  enableFootnotes: boolean
  enableMath: boolean
  footnoteCopyPageIds: string[]
  restoreTabsOnStartup: boolean
  showTabCount: boolean
  tabCountMode: TabCountMode
  splitColors: boolean
  splitGlyphs: boolean
  splitFirstColor: string
  showSelectionIndicator: boolean
  openPageIds: string[] | null
  colorTabGroups: boolean
  tabGroupBasis: TabGroupBasis
  /** Most recently closed first. Entries follow the page UUID across moves and renames. */
  recentlyClosedPageIds: string[]
  /** Active pages in most-recently-visited order. */
  recentItemIds: string[]
  showRecentItemPaths: boolean
  favorites: FavoriteEntry[]
  includeListDescendants: boolean
  listMarkersByLevel: boolean
  autoRenumberFollowing: boolean
  preventHeadingLeadingSpaces: boolean
  preventBulletLeadingSpaces: boolean
  preventNumberLeadingSpaces: boolean
  applyNumericMarkerFormatToFollowing: boolean
  listFormat: ListFormat
  taskCheckboxPosition: 'after' | 'before'
  taskCheckboxShape: 'square' | 'circle'
  taskMarkerReplacement: 'bullets' | 'all' | 'none'
  leafPagesCollapsed: boolean
  confirmMoveMultiple: boolean
  showActionNotices: boolean
  versionHistoryEnabled: boolean
  versionIntervalMinutes: number
  versionRetentionDays: number
  versionStorageMB: number
  backupSetupReminder: boolean
  backupSetupMonths: 'auto' | 2 | 6 | 12
  backupDriveReminder: boolean
  backupDriveMonths: 6 | 12
  useTrash: boolean
  confirmTrashNotebooks: boolean
  confirmTrashMultiplePages: boolean
  confirmTrashSinglePage: boolean
  theme: 'dark' | 'light'
  panelWidth: number
  panelCollapsed: boolean
  expanded: string[]
  collapsedNotebooks: string[]
  lastPageId: string | null
  /** The other member of the Ctrl+Tab pair, only while both tabs remain open. */
  previousPageId: string | null
  lastPageByNotebook: Record<string, string>
  lastHighlight: string
  fontFamily: string
  fontSize: number
  shortcuts: Record<string, string>
}

export interface PageFolds {
  /** Positions of collapsed headings and list items in this exact revision of the note. */
  headingFolds?: number[]
  /** Exclusive ends for closed headings with newer, still visible text after them. */
  headingFoldEnds?: Record<number, number>
}

export interface PageSnapshot extends PageFolds {
  createdAt: string
  markdown: string
  revision: string
  /** Last watched second by video ID and its occurrence in this note. */
  youtubePositions?: Record<string, number>
}

export interface TagFilter {
  ids: string[]
  mode: 'all' | 'any'
  descendants: boolean
}

export type SearchScope = (
  | { kind: 'page' | 'folder' | 'notebook'; id: string }
  | { kind: 'library' }
  | { kind: 'custom' | 'tabs'; ids: string[] }
) & { tagFilter?: TagFilter; headerPageIds?: string[] }

export type SearchPeriod =
  | { kind: 'all' }
  | { kind: 'before' | 'after'; date: string }
  | { kind: 'between'; from: string; to: string }

export interface PageSearchQuery {
  text: string
  field: 'name' | 'content' | 'both' | 'images' | 'pdfs'
  kinds?: SearchKind[]
  fileLocation?: FileLocation
  scope: SearchScope
  period: SearchPeriod
  activePage?: { id: string; text: string; images?: string[]; pdfs?: string[]; entries?: SearchEntry[] }
}

export interface PageSearchHit {
  occurrence?: number
  kind?: SearchKind
  id: string
  name: string
  path: string
  createdAt: string
  snippet: string
  imageSrc?: string
  pdfSrc?: string
  pdfPage?: number
}

export interface PageSearchResponse {
  results: PageSearchHit[]
  unreadable: number
  imageWarning?: string
}

export const MAX_IMAGE_BYTES = 32 * 1024 * 1024
export type ImageImportSource =
  | { kind: 'bytes'; bytes: Uint8Array; name?: string }
  | { kind: 'file'; path: string }
  | { kind: 'url'; url: string }
  | { kind: 'joplin'; id: string; filename?: string }
export interface ImportedImage {
  src: string
  alt: string
}

export interface LibraryEntry {
  id: string
  name: string
  path: string
  original: boolean
}

export interface LibraryCatalogState {
  currentId: string
  entries: LibraryEntry[]
  warning?: string
}

export interface BackupPreview {
  token: string
  source: string
  parent: string
  name: string
  date: number
  notebooks: number
  notes: number
  /** All archived notebooks and notes, including descendants. */
  trash: number
  /** Top-level entries displayed as rows in Trash. */
  trashGroups: number
  attachments: number
  settings: boolean
}

export type LibraryActionResult = LibraryCatalogState & { restore?: BackupPreview }

// Only Main may accept a new filesystem location, through the native folder picker.
export type LibraryAction =
  | { type: 'create'; name: string; chooseParent?: boolean }
  | { type: 'open' }
  | { type: 'previewBackup' }
  | { type: 'restoreBackup'; token: string; name: string; trusted: boolean }
  | { type: 'cancelRestore'; token: string }
  | { type: 'switch' | 'forget' | 'show'; id: string }
  | { type: 'rename'; id: string; name: string }

export interface DesktopAPI {
  readonly interfaceLanguage: Language
  libraryReady(): void
  libraryCatalog(): Promise<LibraryCatalogState>
  libraryAction(action: LibraryAction): Promise<LibraryActionResult | null>
  list(): Promise<TreeItem[]>
  headers(): Promise<HeaderState>
  updateHeaders(revision: number, action: HeaderAction): Promise<HeaderState>
  /** Omit for the whole catalog. Pass the destination (null for root) for just the effective default. */
  noteTemplates(forNotebook?: string | null): Promise<NoteTemplateState>
  updateNoteTemplates(revision: number, action: NoteTemplateAction): Promise<NoteTemplateState>
  createFromTemplate(parentId: string | null, name: string, templateId: string, revision: number, markdown?: string): Promise<TreeItem>
  tags(): Promise<TagState>
  onInlineTagsChanged(callback: () => void): () => void
  updateTags(revision: number, action: TagAction): Promise<TagState>
  changedLinkPages(ids?: string[]): Promise<ChangedLinkPage[]>
  indexLinkPages(updates: LinkIndexUpdate[]): Promise<void>
  queryLinks(query: LinkQuery): Promise<LinkResponse>
  onLinkFilesChanged(callback: (ids?: string[]) => void): () => void
  searchPages(query: PageSearchQuery): Promise<PageSearchResponse>
  cancelPageSearch(): Promise<void>
  listSearchCandidates(scope: SearchScope, period: SearchPeriod): Promise<PageSearchHit[]>
  readPageForSearch(id: string): Promise<PageSnapshot>
  reserveNoteLink(name: string): Promise<{ id: string; name: string }>
  createLinkedNote(id: string, sourceId: string, template?: TemplateUse): Promise<TreeItem>
  linkTargetInfo(id: string): Promise<LinkTargetInfo>
  createReplacementNote(missingId: string, sourceId: string, name: string, template?: TemplateUse): Promise<TreeItem>
  createMarkdownNote(sourceId: string, name: string, text: string): Promise<TreeItem>
  create(
    kind: TreeItem['kind'],
    parentId: string | null,
    name: string,
    initialMarkdown?: string,
  ): Promise<TreeItem>
  rename(id: string, name: string): Promise<void>
  remove(id: string): Promise<void>
  removeMany(ids: string[], useTrash: boolean): Promise<number>
  trashHistory(): Promise<TrashHistory>
  undoTrash(token: string): Promise<TrashHistoryResult>
  redoTrash(token: string): Promise<TrashHistoryResult>
  listTrash(): Promise<TrashEntry[]>
  restore(id: string, destination: string | null): Promise<TreeItem>
  purgeTrash(id: string): Promise<number>
  move(id: string, parentId: string | null, index: number): Promise<void>
  moveMany(ids: string[], parentId: string | null, index: number): Promise<void>
  stepSiblings(ids: string[], direction: SiblingDirection): Promise<void>
  sortSiblings(parentId: string | null, options: SortOptions): Promise<void>
  readPage(id: string): Promise<PageSnapshot>
  listPageVersions(pageId: string): Promise<PageVersion[]>
  readPageVersion(pageId: string, versionId: string): Promise<string>
  savePageVersion(pageId: string, revision: string, label: string): Promise<PageVersion>
  restorePageVersion(pageId: string, versionId: string): Promise<TreeItem>
  deletePageVersion(pageId: string, versionId: string): Promise<void>
  onPageVersionWarning(callback: (message: string) => void): () => void
  /** A null body applies the current header preference to the saved bytes. */
  savePage(id: string, markdown: string | null, revision: string, protectPrevious?: boolean): Promise<string>
  protectPage(id: string, markdown: string, revision: string, reason?: 'changed'): Promise<void>
  copyDraft(text: string): Promise<void>
  backupStatus(): Promise<BackupStatus>
  backupNotice(): Promise<BackupNotice | null>
  chooseBackupFolder(recentFolder?: string): Promise<BackupStatus>
  forgetBackupFolder(folder: string | null): Promise<BackupStatus>
  backupNow(): Promise<BackupStatus>
  recheckBackupFolder(): Promise<BackupStatus>
  dismissBackupFolderWarning(): Promise<void>
  disableBackup(): Promise<BackupStatus>
  onBeforeBackup(callback: () => Promise<boolean>): () => void
  onBackupStatus(callback: (status: BackupStatus) => void): () => void
  onBackupError(callback: (message: string) => void): () => void
  checkpointPage(id: string, markdown: string, revision: string): Promise<void>
  listRecoveries(): Promise<RecoveryEntry[]>
  readRecovery(id: string): Promise<string>
  restoreRecovery(id: string): Promise<TreeItem>
  discardRecovery(id: string): Promise<void>
  saveHeadingFolds(id: string, revision: string, positions: number[], ends?: Record<number, number>): Promise<void>
  saveYoutubePositions(id: string, changes: Record<string, number>): Promise<void>
  fetchYoutubeTitle(videoId: string): Promise<string | null>
  mediaBookmarks(src: string, action?: MediaBookmarkAction, documentId?: string | null): Promise<MediaBookmark[]>
  mediaSpeed(src: string, rate?: number): Promise<number | null>
  /** Captures the previous session once per window, before reading the current tabs. */
  beginTabSession(): Promise<TabSession>
  preferences(): Promise<Preferences>
  exportSettings(settings: PortableSettings): Promise<boolean>
  importSettings(backupToken?: string): Promise<SettingsImport | null>
  preferenceWarning(): Promise<string | null>
  setPreferences(patch: Partial<Preferences>): Promise<void>
  listPlugins(): Promise<PluginCatalog>
  installPlugin(): Promise<PluginCatalog | null>
  uninstallPlugin(id: string): Promise<PluginCatalog | null>
  previewNoteTransfer(request: TransferRequest): Promise<TransferPreview | { restore: BackupPreview } | null>
  finishNoteTransfer(token: string, confirm: boolean): Promise<TransferResult | null>
  importTreeFile(): Promise<{ created: number; reused: number } | null>
  pickConversationHTML(): Promise<{ html: string; name: string; token: string } | null>
  importConversationImage(token: string, reference: string): Promise<ImportedImage>
  finishConversationImport(token: string): Promise<void>
  pickImage(): Promise<ImportedImage | null>
  pickImages(): Promise<(ImportedImage | ImportedMedia)[]>
  pickMedia(): Promise<(ImportedImage | ImportedMedia)[]>
  pickFiles(formats: AttachmentFormat[] | 'all', mode?: AttachmentMode): Promise<(ImportedImage | ImportedMedia)[]>
  importMedia(file: File | string): Promise<ImportedMedia>
  importLocalFiles(files: (File | string)[]): Promise<(ImportedImage | ImportedMedia)[]>
  onFileAssociationsChanged(callback: (rules: Preferences['fileAssociations']) => void): () => void
  copyAttachmentPath(src: string): Promise<void>
  changeAttachmentFile(src: string, action: 'embed' | 'associate' | 'relink'): Promise<ImportedMedia | null>
  projectInfo(src: string): Promise<ProjectInfo>
  attachmentLocations(sources: string[]): Promise<Record<string, FileLocationInfo>>
  showInFolder(src: string): Promise<void>
  attachmentDocument(ref: AttachmentReference, action?: AttachmentAction): Promise<AttachmentState>
  exportAnnotatedPdf(ref: AttachmentReference, includeComments: boolean): Promise<boolean>
  readDocument(src: string, id?: string): Promise<DocumentPreview>
  /** Only linked Markdown documents. Notifications are hints to reread the authorized reference. */
  onMarkdownFileChanged(src: string, listener: () => void): () => void
  /** Only revision authorizes a save. The fingerprint identifies the version across sessions. */
  openMarkdownFile(src: string): Promise<{ text: string; revision: string; fingerprint: string }>
  saveMarkdownFile(src: string, revision: string, text: string): Promise<{ src: string; revision: string; fingerprint: string }>
  /** A draft stores the original fingerprint in revision, never the window's save authorization. */
  readMarkdownDraft(src: string): Promise<{ text: string; revision: string; original: string } | null>
  writeMarkdownDraft(src: string, draft: { text: string; revision: string; original: string } | null): Promise<void>
  cancelDocumentRead(id: string): Promise<void>
  canPasteInNote(): Promise<boolean>
  pasteInNote(plain?: boolean): Promise<void>
  /** null means that the user cancelled. An empty array allows a bitmap fallback. */
  importClipboardFiles(): Promise<(ImportedMedia | ImportedImage)[] | null>
  saveMedia(src: string, name: string): Promise<void>
  openMediaInDefaultApp(src: string): Promise<void>
  prepareCompatibleVideo(src: string, id: string): Promise<string | null>
  releaseCompatibleVideo(id: string): Promise<void>
  /** Sorted presentation times near the cursor, in seconds. Empty if unavailable. */
  videoFrameTimes(src: string, around: number): Promise<number[]>
  cacheMedia(url: string, id: string): Promise<ImportedMedia>
  finishMediaCache(id: string): Promise<void>
  cancelMediaCache(id: string): Promise<void>
  exportNoteImage(src: string, action: 'copyFile' | 'saveAs', suggestedName?: string): Promise<void>
  importImage(source: ImageImportSource): Promise<ImportedImage>
  readAnimation(src: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: 'image/gif' | 'image/webp' | 'image/png' | 'image/jpeg'; animated: boolean; frameCount?: number; width: number; height: number }>
  importClipboardImages(): Promise<ImportedImage[]>
  copyNoteImage(src: string, html: string, text: string, clipboardToken?: string): Promise<void>
  copyImageText(src: string): Promise<boolean>
  ocrModels(): Promise<string[]>
  changeOcrModel(code: string, install: boolean): Promise<string[]>
  clearOcrCache(): Promise<void>
  noteOcrSources(id: string): Promise<string[]>
  inspectImageOcr(src: string): Promise<boolean>
  inspectPdfOcrPages(hashes: string[]): Promise<boolean[]>
  clearOcrSources(images: string[], pageHashes: string[]): Promise<number>
  recognizePdfPage(bytes: Uint8Array, requestId: string, rescan?: boolean): Promise<OcrResult>
  cancelPdfOcr(requestId: string): Promise<void>
  extractImageText(src: string, rescan?: boolean, regions?: OcrRegion[]): Promise<OcrResult>
  cancelImageExtraction(): Promise<void>
  imageOcrReview(src: string, action?: OcrReviewAction): Promise<OcrReviewState>
  copyNoteLink(id: string): Promise<void>
  copyFavoriteTargets(ids: string[]): Promise<void>
  readFavoriteTargets(): Promise<string[]>
  copyLink(href: string, libraryLabel?: string): Promise<void>
  openLink(url: string): Promise<boolean>
  onYoutubeLink(callback: (url: string) => void): () => void
  onSuspend(callback: () => void): () => void
  setSaveDelayed(delayed: boolean): void
  onCloseRequest(callback: () => Promise<boolean | 'cancel'>, cancelled: () => void): () => void
}

declare global {
  interface Window {
    desktop: DesktopAPI
  }
}
