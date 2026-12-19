import { getLanguage, t } from '../src/i18n'
import { createHash, randomUUID } from 'node:crypto'
import { updateAttachment } from './attachment-documents'
import { readHeaders, updateHeaders } from './header-store'
import { applyTemplateMetadata, pruneTemplateDefaults, readNoteTemplates, templateForUse, updateNoteTemplates } from './note-template-store'
import type { NoteTemplate, NoteTemplateAction, TemplateUse } from '../src/shared/note-templates'
import { readOnlyWarning } from '../src/shared/read-only'
import type { HeaderAction } from '../src/shared/headers'
import { indexInlineTags, readTags, updateTags } from './tag-store'
import { inlineTagIds } from './inline-tags'
import type { TagAction } from '../src/shared/tags'
import type { AttachmentReference, AttachmentAction } from '../src/shared/attachment-state'
import { mediaBookmarkSource, type MediaBookmark, type MediaBookmarkAction } from '../src/shared/media-bookmarks'
import { constants, type BigIntStats } from 'node:fs'
import {
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  unlink,
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import type { ImageImportSource, LinkTargetInfo, PageSearchQuery, Preferences, SearchPeriod, SearchScope, SiblingDirection, SortOptions, TabSession, TrashBatch, TrashEntry, TrashHistoryResult, TreeItem } from '../src/shared/api'
import { FIND_LIMITS } from '../src/shared/find-apply'
import { isYoutubeCardKey } from '../src/shared/web-media'
import { expandBulletLevels } from '../src/shared/list-format'
import { readImageSource, type FetchImage } from './image-import'
import { storeAsset } from './asset-store'
import { sortSiblingItems, validateSortOptions } from '../src/shared/sorting'
import { pageStamps, planRestore, TrashSession, type ArchivedGroup, type Restoration } from './trash-history'
import { childrenByParent, normalizeName, selectionRoots, siblingStepOrders, validateMove, validateMoveMany, validateSelection } from '../src/shared/tree'
import { examples } from './example'
import { baseLanguage, type Language } from '../src/i18n/languages'
import { defaults, isId, validatePrefs, type WindowBounds } from './preferences'
import { serializeSettings, settingsFileName } from './settings-file'
import { projectAssociations } from '../src/shared/file-associations'
import { withPageDate, withoutPageDate } from './page-date-header'
import { PageRecovery, emptyBody, hash, noteBody, syncDirectory, writeExclusive } from './recovery'
import { PageVersions, versionMetadata, versionSchema } from './note-versions'
import type { ImportedEntry } from '../src/shared/note-transfer'
import { importHierarchy, importMetadata } from './import-metadata'
import { LibraryLinkIndex } from './link-index'
import type { LinkQuery, LinkIndexUpdate } from '../src/shared/link-occurrences'
import { linkNoteParent } from '../src/shared/link-note-folder'
import { searchCandidates, searchPageFiles, SearchTextCache, type SearchTreeItem } from './page-search'
import { attachmentLocations } from './project-file'
import { ImageOCR, imageReviewKey } from './image-ocr'
import { originalLines } from '../src/shared/ocr-line-breaks'
import { openOcrReviews, reviewAction } from './ocr-reviews'
import type { OcrReviewAction } from '../src/shared/ocr-review'
import { isOCRImage } from '../src/shared/image-asset'
import type { OcrRegion } from '../src/shared/ocr'
import { changeOcrModel, ocrModels } from './ocr-models'
import { readSearchDocument } from './search-document'
import {
  parseTreeManifest,
  planTreeImport,
  type ImportResult,
  type TreeManifest,
} from './tree-manifest'

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}

async function fileExists(path: string) {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if (missing(error)) return false
    throw error
  }
}

type PageCreation = { reservedId?: string; after?: number; template?: NoteTemplate }
type InlineTagUpdate = { id: string; ids: ReadonlySet<string>; stamp?: string }
type InlineTagFile = { id: string; archived?: number; stamp?: string | null }

export async function atomicWrite(path: string, content: string | Buffer | AsyncIterable<Uint8Array>, beforeReplace?: () => Promise<void>) {
  const temporary = join(dirname(path), '.' + basename(path) + '.' + randomUUID() + '.tmp')
  try {
    await writeExclusive(temporary, content)
    await beforeReplace?.()
    await rename(temporary, path)
    await syncDirectory(dirname(path))
  } finally {
    await unlink(temporary).catch((error) => {
      if (!missing(error)) throw error
    })
  }
}

// Retain a UTF-8 BOM while working on the file envelope. The editor receives just the body.
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// Previously released versions reject unknown keys in preferences.json and
// library-icons.json. Keep each file readable by the version that created it.
const sidecars = ['library-icons', 'current-page-icon', 'scrollbars', 'media-paste', 'image-playback', 'selected-image-info', 'media-playback', 'media-controls', 'playback-continuity', 'video-thumbnails', 'external-media', 'document-previews', 'pdf-reader', 'project-files', 'file-associations', 'embed-preferences', 'table-colors', 'table-editing', 'media-editing', 'single-media-removal', 'text-colors', 'library-notices', 'backup-reminders', 'task-appearance', 'task-shape', 'task-markers', 'links', 'conversation-import', 'image-ocr', 'ocr-options', 'ocr-review', 'ocr-layout', 'ocr-lines', 'search-preferences', 'heading-folds', 'recent-items', 'favorites', 'footnotes', 'tab-session', 'tab-count', 'split-preferences', 'selection-indicator', 'move-handles', 'link-preferences', 'link-aliases', 'link-count-mode', 'web-url-linking', 'external-link-confirmation', 'markdown-spaces', 'list-numbering', 'list-format', 'numeric-marker-dialog', 'list-levels', 'plugin-settings', 'calendar-dates', 'link-note-folder', 'link-rename-review', 'tag-preferences', 'tag-style', 'read-only-pages', 'night-mode', 'night-scope', 'version-history', 'page-layout', 'language', 'youtube-starts'] as const
function preferenceFiles(prefs: Preferences) {
  const {
    language, plugins, calendarDates, showTagCounts, showPageTags, typedTags, tagStyle, treeIconStyle, treeIconColors, showCurrentPageIcon, pasteYoutubeCards, showActionNotices,
    backupSetupReminder, backupSetupMonths, backupDriveReminder, backupDriveMonths,
    autoHideLibraryScrollbars, autoHideHorizontalScrollbars, searchScope,
    localAnimationMode, webAnimationMode, showSelectedImageInfo, localMediaMode, webMediaMode,
    showLocalVideoThumbnails, showWebVideoThumbnails, showOpenMediaInDefaultApp,
    rememberMediaSpeed, mediaFrameKeys, mediaFrameWheel,
    tableColorPalette, confirmTableDeletion, showTableExpandButtons, confirmMediaDeletion, confirmSingleMediaDeletion, recentTextColors,
    previewPdf, previewMarkdown, previewText, previewAseprite, projectImport, fileAssociations, storageIndicators, showHeadingFoldControls, readOnlyPageIds,
    pdfColors, pdfConfirmDelete, pdfResume, pdfExpand,
    nightMode, nightPreserveImages, nightMonochrome, nightScope,
    versionHistoryEnabled, versionIntervalMinutes, versionRetentionDays, versionStorageMB,
    pageWidthMode, pageLayoutOverrides,
    keepPdfOpen, keepWebsiteOpen, keepVideoPlaying, keepYoutubePlaying, keepAnimationPlaying, playAnimationsOnOpen,
    pasteWebsiteCards, pastePdfCards, pageEmbedOverrides,
    enableFootnotes, footnoteCopyPageIds, markdownTrimSpaces, autoRenumberFollowing, listFormat, listMarkersByLevel, applyNumericMarkerFormatToFollowing,
    recentItemIds, showRecentItemPaths, favorites, restoreTabsOnStartup, showTabCount, tabCountMode, showSelectionIndicator, showMoveHandles,
    splitColors, splitGlyphs, splitFirstColor,
    linkSuggestionsExplicit, linkSuggestionsProse, showLinkCounts, linkCountMode, linkColors, linkTargetAliases, confirmExternalLinks,
    linkNoteFolder, reviewLinksOnRename, autoLinkWebUrls, pendingNoteLinks: _reservations,
    taskCheckboxPosition, taskCheckboxShape, taskMarkerReplacement, openLinksOnClick, enableConversationImport, downloadConversationImages,
    enableImageOCR, enablePdfOCR, autoImageOCR, ocrLanguages, highlightOcrTitles, highlightOcrParagraphs, ocrTableHighlight,
    ocrReadingOrder, ocrCompactTable, ocrBulletPerParagraph, ocrBlankLine, ocrListMode, ocrPreserveLines, ...general
  } = prefs
  // Older builds read the fixed width and accept only left or center. Only
  // the new right-hand position needs to override the general file.
  const right = general.pageAlignment === 'right' ? general.pageAlignment : undefined
  if (right) general.pageAlignment = 'center'
  // Legacy releases reject the entire settings file for unknown date locales.
  const regionalDate = extendedDate(prefs.pageDateFormat) ? prefs.pageDateFormat : undefined
  if (regionalDate) general.pageDateFormat = { ...regionalDate, locale: 'pt-BR' }
  // A previous release would reject all of preferences.json on seeing a timed card key.
  const timed = Object.entries(general.expandedYoutubeCards).filter(([, key]) => key.includes('@'))
  if (timed.length) {
    general.expandedYoutubeCards = { ...general.expandedYoutubeCards }
    for (const [page] of timed) delete general.expandedYoutubeCards[page]
  }
  return {
    'youtube-starts': { expandedYoutubeCards: Object.fromEntries(timed) },
    'library-icons': { treeIconStyle, treeIconColors },
    'current-page-icon': { showCurrentPageIcon },
    scrollbars: { autoHideLibraryScrollbars, autoHideHorizontalScrollbars },
    'media-paste': { pasteYoutubeCards },
    'image-playback': { localAnimationMode, webAnimationMode },
    'selected-image-info': { showSelectedImageInfo },
    'media-playback': { localMediaMode, webMediaMode },
    'media-controls': { rememberMediaSpeed, mediaFrameKeys, mediaFrameWheel },
    'playback-continuity': { keepPdfOpen, keepWebsiteOpen, keepVideoPlaying, keepYoutubePlaying, keepAnimationPlaying, playAnimationsOnOpen },
    'video-thumbnails': { showLocalVideoThumbnails, showWebVideoThumbnails },
    'external-media': { showOpenMediaInDefaultApp },
    'document-previews': { previewPdf, previewMarkdown, previewText },
    'pdf-reader': { pdfColors, pdfConfirmDelete, pdfResume, pdfExpand },
    'project-files': { previewAseprite, projectImport },
    'file-associations': { fileAssociations, storageIndicators },
    'embed-preferences': { pasteWebsiteCards, pastePdfCards, pageEmbedOverrides },
    'table-colors': { tableColorPalette },
    'table-editing': { confirmTableDeletion, showTableExpandButtons },
    'media-editing': { confirmMediaDeletion },
    'single-media-removal': { confirmSingleMediaDeletion },
    'text-colors': { recentTextColors },
    'library-notices': { showActionNotices },
    'backup-reminders': { backupSetupReminder, backupSetupMonths, backupDriveReminder, backupDriveMonths },
    'task-appearance': { taskCheckboxPosition },
    'task-shape': { taskCheckboxShape },
    'task-markers': { taskMarkerReplacement },
    links: { openLinksOnClick },
    'link-preferences': { linkSuggestionsExplicit, linkSuggestionsProse, showLinkCounts, linkColors },
    'link-count-mode': { linkCountMode },
    'web-url-linking': { autoLinkWebUrls },
    'external-link-confirmation': { confirmExternalLinks },
    'link-aliases': { linkTargetAliases },
    'link-note-folder': { linkNoteFolder },
    'link-rename-review': { reviewLinksOnRename },
    'conversation-import': { enableConversationImport, downloadConversationImages },
    'image-ocr': { enableImageOCR },
    'ocr-options': { enablePdfOCR, autoImageOCR, ocrLanguages },
    'ocr-review': { highlightOcrTitles, highlightOcrParagraphs, ocrTableHighlight },
    'ocr-lines': { ocrPreserveLines },
    'ocr-layout': { ocrReadingOrder, ocrCompactTable, ocrBulletPerParagraph, ocrBlankLine, ocrListMode },
    'search-preferences': { searchScope },
    'heading-folds': { showHeadingFoldControls },
    'read-only-pages': { readOnlyPageIds },
    'night-mode': { nightMode, nightPreserveImages, nightMonochrome, nightScope },
    'night-scope': { nightScope: nightScope === 'pdf' ? nightScope : undefined },
    'version-history': { versionHistoryEnabled, versionIntervalMinutes, versionRetentionDays, versionStorageMB },
    language: { language, pageDateFormat: regionalDate },
    'page-layout': { pageWidthMode, pageLayoutOverrides, pageAlignment: right },
    footnotes: { enableFootnotes, footnoteCopyPageIds },
    'recent-items': { recentItemIds, showRecentItemPaths },
    favorites: { favorites },
    'tab-session': { restoreTabsOnStartup },
    'tab-count': { showTabCount, tabCountMode },
    'split-preferences': { splitColors, splitGlyphs, splitFirstColor },
    'selection-indicator': { showSelectionIndicator },
    'move-handles': { showMoveHandles },
    'markdown-spaces': { markdownTrimSpaces },
    'list-numbering': { autoRenumberFollowing },
    'list-format': { listFormat },
    'list-levels': { listMarkersByLevel },
    'plugin-settings': { plugins },
    'calendar-dates': { calendarDates },
    'tag-preferences': { showTagCounts, showPageTags, typedTags },
    'tag-style': { tagStyle },
    'numeric-marker-dialog': { applyNumericMarkerFormatToFollowing },
    preferences: general,
  }
}
function extendedDate(format: Preferences['pageDateFormat']) {
  return !['pt-BR', 'en-GB', 'en-US'].includes(format.locale)
}
type PreferenceFile = keyof ReturnType<typeof preferenceFiles>
type SettingsFile = PreferenceFile | 'window'

const settingNames = new Set([...sidecars, 'preferences', 'window'].map(name => name + '.json'))
export const isSettingFile = (name: string) => settingNames.has(name)
const captureMarker = '.notarium-capture'
const activeCaptures = new Set<string>()

async function cleanInterruptedCaptures(root: string) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('.backup-') || !isId(entry.name.slice(8))) continue
    const path = join(root, entry.name)
    if (activeCaptures.has(path)) continue
    try {
      const marker = await lstat(join(path, captureMarker))
      if (marker.isFile() && marker.size === 0) await rm(path, { recursive: true, force: true })
    } catch (error) {
      if (!missing(error)) console.warn('Limpeza de backup temporário pendente.', error)
    }
  }
}

type CapturedFile = { source: string; destination: string; expected: BigIntStats }

function checkCapture(expected: BigIntStats, actual: BigIntStats) {
  if (!actual.isFile() || expected.dev !== actual.dev || expected.ino !== actual.ino ||
      expected.size !== actual.size || expected.mtimeNs !== actual.mtimeNs)
    throw Error(t('Arquivo alterado durante a preparação do backup.'))
}

// Detach mutable content from temporary hard links. Also used on volumes
// without hard links. Never follow a symlink or load an entire video into RAM.
async function copyCapturedFile({ source, destination, expected }: CapturedFile, signal: AbortSignal) {
  signal.throwIfAborted()
  const input = await open(source, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    checkCapture(expected, await input.stat({ bigint: true }))
    const target = await open(destination, 'wx', 0o600)
    try {
      const stream = input.createReadStream({ autoClose: false, signal })
      await target.writeFile(stream, { signal })
      checkCapture(expected, await input.stat({ bigint: true }))
      if ((await target.stat({ bigint: true })).size !== expected.size) throw Error(t('Cópia de backup incompleta.'))
      await target.utimes(expected.atime, expected.mtime)
    } finally { await target.close() }
  } finally { await input.close() }
}

async function captureBatch<T>(files: T[], signal: AbortSignal, work: (item: T) => Promise<void>) {
  for (let index = 0; index < files.length; index += 8) {
    signal.throwIfAborted()
    // Do not tear down the staging directory under concurrent writers.
    const results = await Promise.allSettled(files.slice(index, index + 8).map(work))
    for (const result of results) if (result.status === 'rejected') throw result.reason
  }
}

function validBounds(b: WindowBounds) {
  return !!b && Number.isSafeInteger(b.width) && b.width >= 640 &&
    Number.isSafeInteger(b.height) && b.height >= 480 &&
    ((b.x === undefined && b.y === undefined) || (Number.isSafeInteger(b.x) && Number.isSafeInteger(b.y)))
}

function readNightScope(saved: Partial<Preferences> & { nightPdf?: unknown }) {
  if (!Object.hasOwn(saved, 'nightPdf')) return
  if (typeof saved.nightPdf !== 'boolean') throw Error(t('Preferência inválida: {0}', 'nightPdf'))
  if (saved.nightScope === undefined) saved.nightScope = saved.nightPdf ? 'all' : 'notes'
  delete saved.nightPdf
}

function legacyTaskMarkerMode(saved: Partial<Preferences> & { taskCheckboxReplacesMarker?: unknown }) {
  if (!Object.hasOwn(saved, 'taskCheckboxReplacesMarker')) return
  const flag = saved.taskCheckboxReplacesMarker
  if (typeof flag !== 'boolean') throw Error(t('Preferência inválida: taskCheckboxReplacesMarker'))
  delete saved.taskCheckboxReplacesMarker
  return flag ? 'all' : 'none'
}

function validateDraft(markdown: string, revision: string) {
  if (typeof markdown !== 'string' || typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision))
    throw Error(t('Documento inválido.'))
}

function pageSnapshot(bytes: Buffer, createdAt: string) {
  const markdown = withoutPageDate(utf8.decode(bytes)).replace(/^\uFEFF/, '')
  return { markdown, revision: hash(bytes), createdAt }
}

async function readSearchFile(path: string) {
  const handle = await open(path, 'r')
  try {
    const { size } = await handle.stat()
    const tooLarge = t('A nota excede o limite de 4 MiB da busca avançada.')
    if (size > FIND_LIMITS.pageBytes) throw Error(tooLarge)
    // The extra byte detects a growing file without reading it to the end.
    const bytes = Buffer.allocUnsafe(size + 1)
    let length = 0
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length)
      if (!bytesRead) break
      length += bytesRead
    }
    if (length !== size) {
      if (length > FIND_LIMITS.pageBytes || (await handle.stat()).size > FIND_LIMITS.pageBytes) throw Error(tooLarge)
      throw Error(t('A nota mudou durante a leitura. Repita a busca.'))
    }
    return bytes.subarray(0, length)
  } finally {
    await handle.close()
  }
}

const mediaBookmarkTable = `
  CREATE TABLE IF NOT EXISTS media_bookmarks (
    id TEXT PRIMARY KEY, source TEXT NOT NULL, seconds REAL NOT NULL CHECK(seconds >= 0),
    title TEXT NOT NULL CHECK(length(title) <= 200)
  ) STRICT;
`

function validateOcrHashes(hashes: string[]) {
  if (!Array.isArray(hashes) || hashes.length > 100_000 ||
    !Array.from(hashes).every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)))
    throw Error(t('Identificador de página de PDF inválido.'))
}

export class Library {
  private initializedNow = false
  get newProfile() { return this.initializedNow }
  onInlineTagsChanged?: () => void
  onPageVersionWarning?: (message: string) => void

  private recovery: PageRecovery
  private versions: PageVersions
  private nextVersionWarning = 0
  private trashSession = new TrashSession()
  private pending: Promise<void> = Promise.resolve()
  private linkIndex = new LibraryLinkIndex(id => this.pagePath(id))
  private searchCache = new SearchTextCache()
  private imageOCR?: ImageOCR
  private prefs: Preferences = structuredClone(defaults)
  private settingChanges = new Map<SettingsFile, string | null>()
  private restoredSettings = new Set<string>()
  private resetSettings = new Set<string>()
  private backupUnavailable = false
  private hasSavedLastPage = false
  private constructor(
    readonly root: string,
    private db: DatabaseSync,
  ) {
    this.recovery = new PageRecovery(join(root, 'pages'))
    this.versions = new PageVersions(db, work => this.transaction(work))
  }

  static async open(root: string, initialLanguage: Language = baseLanguage, options: { examples?: boolean } = {}) {
    await Promise.all(
      ['pages', 'assets', 'trash'].map((dir) => mkdir(join(root, dir), { recursive: true })),
    )
    const lib = new Library(root, new DatabaseSync(join(root, 'library.sqlite')))
    try {
      await lib.initialize(initialLanguage, options.examples !== false)
      return lib
    } catch (error) {
      lib.db.close()
      throw error
    }
  }

  private async initialize(initialLanguage: Language, includeExamples: boolean) {
    await cleanInterruptedCaptures(this.root).catch(error => console.warn('Limpeza de backups pendente.', error))
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY, parentId TEXT REFERENCES items(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('notebook', 'page')),
        name TEXT NOT NULL, position INTEGER NOT NULL CHECK(position >= 0), createdAt TEXT
      );
      CREATE INDEX IF NOT EXISTS siblings ON items(parentId,position);
      CREATE TABLE IF NOT EXISTS pending_note_links (
        id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE
      );
      CREATE TABLE IF NOT EXISTS initialization (version INTEGER PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS preference_backups (
        name TEXT PRIMARY KEY, content TEXT NOT NULL, digest TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pending_trash (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS trash_items (
        id TEXT PRIMARY KEY, parentId TEXT, kind TEXT NOT NULL,
        name TEXT NOT NULL, position INTEGER NOT NULL, createdAt TEXT
      );
      CREATE TABLE IF NOT EXISTS pending_purge (id TEXT PRIMARY KEY, location TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pending_restore (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS header_revision (
        id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>=0)
      );
      INSERT OR IGNORE INTO header_revision(id,revision) VALUES(1,0);
      CREATE TABLE IF NOT EXISTS page_headers (pageId TEXT PRIMARY KEY, layout TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS header_glyphs (propertyKey TEXT PRIMARY KEY, glyph TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS header_templates (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, nameKey TEXT NOT NULL UNIQUE,
        body TEXT NOT NULL, fields TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS note_template_revision (
        id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>=0)
      );
      INSERT OR IGNORE INTO note_template_revision(id,revision) VALUES(1,0);
      CREATE TABLE IF NOT EXISTS note_templates (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, nameKey TEXT NOT NULL UNIQUE,
        markdown TEXT NOT NULL, header TEXT, tagIds TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS note_template_defaults (
        notebookId TEXT PRIMARY KEY, templateId TEXT NOT NULL
      );
      CREATE TRIGGER IF NOT EXISTS purge_page_headers AFTER INSERT ON pending_purge BEGIN
        UPDATE header_revision SET revision=revision+1
          WHERE EXISTS(SELECT 1 FROM page_headers WHERE pageId=NEW.id);
        DELETE FROM page_headers WHERE pageId=NEW.id;
      END;
      CREATE TABLE IF NOT EXISTS tag_revision (
        id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>=0)
      );
      INSERT OR IGNORE INTO tag_revision(id,revision) VALUES(1,0);
      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL,
        parentId TEXT REFERENCES tags(id) DEFERRABLE INITIALLY DEFERRED
      );
      CREATE INDEX IF NOT EXISTS tags_by_parent ON tags(parentId);
      CREATE TABLE IF NOT EXISTS page_tags (
        pageId TEXT NOT NULL, tagId TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY(pageId,tagId)
      );
      CREATE INDEX IF NOT EXISTS pages_by_tag ON page_tags(tagId);
      CREATE TABLE IF NOT EXISTS inline_page_tags (
        pageId TEXT NOT NULL, tagId TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY(pageId,tagId)
      );
      CREATE INDEX IF NOT EXISTS inline_pages_by_tag ON inline_page_tags(tagId);
      CREATE TABLE IF NOT EXISTS tag_aliases (
        alias TEXT PRIMARY KEY, tagId TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS aliases_by_tag ON tag_aliases(tagId);
      CREATE TABLE IF NOT EXISTS indexed_tag_files (pageId TEXT PRIMARY KEY, stamp TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS purge_tag_references AFTER INSERT ON pending_purge BEGIN
        UPDATE tag_revision SET revision=revision+1
          WHERE EXISTS(SELECT 1 FROM page_tags WHERE pageId=NEW.id)
             OR EXISTS(SELECT 1 FROM inline_page_tags WHERE pageId=NEW.id);
        DELETE FROM page_tags WHERE pageId=NEW.id;
        DELETE FROM inline_page_tags WHERE pageId=NEW.id;
        DELETE FROM indexed_tag_files WHERE pageId=NEW.id;
      END;
      CREATE TABLE IF NOT EXISTS previous_page_names (
        pageId TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(pageId,name)
      );
      CREATE TRIGGER IF NOT EXISTS remember_page_name AFTER UPDATE OF name ON items
        WHEN OLD.kind='page' AND OLD.name<>NEW.name BEGIN
        DELETE FROM previous_page_names WHERE pageId=NEW.id AND name=NEW.name;
        INSERT OR IGNORE INTO previous_page_names(pageId,name) VALUES(OLD.id,OLD.name);
      END;
      CREATE TRIGGER IF NOT EXISTS purge_previous_page_names AFTER INSERT ON pending_purge BEGIN
        DELETE FROM previous_page_names WHERE pageId=NEW.id;
      END;
      CREATE TABLE IF NOT EXISTS project_links (id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL);
      CREATE TABLE IF NOT EXISTS attachment_documents (
        id TEXT PRIMARY KEY, src TEXT NOT NULL, name TEXT NOT NULL,
        createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, sourceId TEXT,
        data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS documents_by_asset ON attachment_documents(src);
      CREATE TABLE IF NOT EXISTS youtube_positions (
        pageId TEXT NOT NULL, card TEXT NOT NULL, seconds INTEGER NOT NULL CHECK(seconds > 0),
        PRIMARY KEY(pageId,card)
      );
      CREATE TRIGGER IF NOT EXISTS purge_youtube_positions AFTER INSERT ON pending_purge BEGIN
        DELETE FROM youtube_positions WHERE pageId=NEW.id;
      END;
      CREATE TABLE IF NOT EXISTS media_speeds (
        source TEXT PRIMARY KEY, rate REAL NOT NULL CHECK(rate BETWEEN 0.1 AND 4)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS heading_folds (
        pageId TEXT NOT NULL, revision TEXT NOT NULL, position INTEGER NOT NULL CHECK(position >= 0),
        PRIMARY KEY(pageId,position)
      );
      CREATE TRIGGER IF NOT EXISTS purge_heading_folds AFTER INSERT ON pending_purge BEGIN
        DELETE FROM heading_folds WHERE pageId=NEW.id;
      END;
      ${versionSchema}
    `)
    this.transaction(() => {
      // Preserve old whole-second bookmarks and their insertion order at equal times.
      const oldBookmarks = this.db.prepare("SELECT 1 FROM pragma_table_info('media_bookmarks') WHERE name='seconds' AND type='INTEGER'").get()
      if (oldBookmarks) this.db.exec('ALTER TABLE media_bookmarks RENAME TO media_bookmarks_seconds')
      this.db.exec(mediaBookmarkTable)
      if (oldBookmarks) this.db.exec(`
        INSERT INTO media_bookmarks(rowid,id,source,seconds,title)
          SELECT rowid,id,source,seconds,title FROM media_bookmarks_seconds;
        DROP TABLE media_bookmarks_seconds;
      `)
      this.db.exec('CREATE INDEX IF NOT EXISTS bookmarks_by_source ON media_bookmarks(source,seconds)')
      this.db.exec('DROP TRIGGER IF EXISTS archive_deleted_item')
      this.db.exec('DROP TRIGGER IF EXISTS purge_page_tags')
      if (
        !this.db.prepare("SELECT name FROM pragma_table_info('trash_items') WHERE name='entryId'").get()
      ) {
        this.db.exec(`
          ALTER TABLE trash_items ADD COLUMN entryId TEXT;
          ALTER TABLE trash_items ADD COLUMN deletedAt TEXT;
          ALTER TABLE trash_items ADD COLUMN parentPath TEXT;
          UPDATE trash_items SET entryId=id;
          CREATE INDEX IF NOT EXISTS trash_groups ON trash_items(entryId);
        `)
      }
      for (const table of ['items', 'trash_items']) {
        const column = this.db.prepare(`SELECT name FROM pragma_table_info('${table}') WHERE name='createdAt'`)
        if (!column.get())
          this.db.exec(`ALTER TABLE ${table} ADD COLUMN createdAt TEXT`)
      }
    })
    const initialized = this.db.prepare('SELECT version FROM initialization').get()
    // This records which defaults the library was created with. Even a
    // library with no saved preferences keeps its layout across restarts.
    if (initialized?.version === 1) {
      this.prefs.pageAlignment = 'left'
      this.prefs.pageWidth = 780
    }
    if (!initialized) {
      this.prefs.language = initialLanguage
      // Pick a regional default just once. Later language changes leave this alone.
      const regions = { en: 'en-US', es: 'es-ES', 'zh-Hans': 'zh-CN', hi: 'hi-IN', ja: 'ja-JP' } as const
      if (initialLanguage !== 'pt-BR') this.prefs.pageDateFormat.locale = regions[initialLanguage]
    }
    await this.loadPreferences()
    try { this.versions.prune(this.prefs) }
    catch (error) { console.warn('Limpeza do histórico de versões pendente.', error) }
    if (!initialized) {
      const { exampleItems, examplePages } = includeExamples
        ? examples(this.prefs.language) : { exampleItems: [], examplePages: {} }
      if (this.prefs.language !== baseLanguage) {
        const files = preferenceFiles(this.prefs)
        await this.writeSettings('language', files.language)
        if (!files.language.pageDateFormat) await this.writeSettings('preferences', files.preferences)
      }
      const createdAt = new Date().toISOString()
      for (const [id, content] of Object.entries(examplePages)) {
        const path = this.pagePath(id)
        try {
          await stat(path)
        } catch (error) {
          if (!missing(error)) throw error
          await atomicWrite(path, withPageDate(content, createdAt, this.prefs))
        }
      }
      this.transaction(() => {
        exampleItems.forEach((item) => this.insert(item, createdAt))
        this.db.prepare('INSERT INTO initialization VALUES(2)').run()
      })
      this.initializedNow = true
    }
    await this.recovery.initialize()
    await this.rollbackPendingRestores()
    await this.collectTrash()
    await this.collectPurge()
    await this.importLegacyTrash()
    await this.backfillCreationDates()
    openOcrReviews(this.db)
    await this.refreshInlineTags()
  }

  private async loadPreferences() {
    const groups = preferenceFiles(defaults)
    const sidecarsToWrite = new Set<PreferenceFile>()
    let rewriteGeneral = false
    let migrateMarkerMode = false
    let hasFileAssociations = false
    await this.readSettings('preferences', data => {
      const saved: Partial<Preferences> & { showFullTabPath?: boolean; openYoutubeOnClick?: boolean } = JSON.parse(data)
      // Older profiles could display the notebook hierarchy in tab labels.
      delete saved.showFullTabPath
      // Play is now inline. The title always opens YouTube.
      delete saved.openYoutubeOnClick
      const typing = saved.markdownTyping
      if (typing && typeof typing === 'object' && 'renumberPreviousItems' in typing)
        delete typing.renumberPreviousItems
      const hadRecentFilter = 'recentItemFilter' in saved
      if (hadRecentFilter) delete saved.recentItemFilter
      const mode = legacyTaskMarkerMode(saved)
      if (mode && saved.taskMarkerReplacement === undefined) saved.taskMarkerReplacement = mode
      readNightScope(saved)
      validatePrefs(saved)
      // The previous shortcut field could persist its own default as an
      // override. Let Ctrl+T follow the new default even in those profiles.
      if (saved.shortcuts?.insertFootnote?.toLowerCase() === 'ctrl+t' && saved.shortcuts.expandSelection === undefined)
        delete saved.shortcuts.insertFootnote
      this.hasSavedLastPage = Object.hasOwn(saved, 'lastPageId')
      hasFileAssociations = saved.fileAssociations !== undefined
      for (const name of sidecars) {
        if (Object.keys(saved).some(key => Object.hasOwn(groups[name], key) &&
          (key !== 'expandedYoutubeCards' || Object.values(saved.expandedYoutubeCards!).some(card => card.includes('@'))) &&
          (key !== 'pageAlignment' || saved.pageAlignment === 'right') &&
          (key !== 'pageDateFormat' || extendedDate(saved.pageDateFormat!)))) sidecarsToWrite.add(name)
      }
      rewriteGeneral = hadRecentFilter || sidecarsToWrite.size > 0
      this.prefs = { ...this.prefs, ...saved }
      this.prefs.markdownTyping = { ...defaults.markdownTyping, ...saved.markdownTyping }
      if (typing?.orderedList !== undefined) {
        this.prefs.markdownTyping.romanOrderedList = typing.romanOrderedList ?? typing.orderedList
        this.prefs.markdownTyping.alphaOrderedList = typing.alphaOrderedList ?? typing.orderedList
      }
    })
    for (const name of sidecars) {
      await this.readSettings(name, data => {
        const saved = JSON.parse(data) as Partial<Preferences>
        const hadRecentFilter = name === 'recent-items' && 'recentItemFilter' in saved
        if (hadRecentFilter) delete saved.recentItemFilter
        const legacyMode = name === 'task-appearance' ? legacyTaskMarkerMode(saved) : undefined
        if (name === 'night-mode') readNightScope(saved)
        validatePrefs(saved)
        if (Object.keys(saved).some(key => !Object.hasOwn(groups[name], key))) throw Error(t('Preferência inválida.'))
        if (saved.fileAssociations !== undefined) hasFileAssociations = true
        if (hadRecentFilter) sidecarsToWrite.add(name)
        // A previous build may have since turned PDF processing off.
        if (name === 'night-scope' && saved.nightScope === 'pdf' && this.prefs.nightScope === 'notes') {
          sidecarsToWrite.add(name)
          return
        }
        if (name === 'youtube-starts')
          saved.expandedYoutubeCards = { ...saved.expandedYoutubeCards, ...this.prefs.expandedYoutubeCards }
        this.prefs = { ...this.prefs, ...saved }
        if (legacyMode) {
          this.prefs.taskMarkerReplacement = legacyMode
          migrateMarkerMode = true
        } else if (saved.taskMarkerReplacement !== undefined) migrateMarkerMode = false
      })
    }
    if (migrateMarkerMode) sidecarsToWrite.add('task-markers')
    // A saved map is complete, even when the user removed every association.
    if (!hasFileAssociations && this.prefs.projectImport !== defaults.projectImport) {
      Object.assign(this.prefs.fileAssociations, projectAssociations(this.prefs.projectImport))
      sidecarsToWrite.add('file-associations')
    }
    this.prefs.listFormat = expandBulletLevels(this.prefs.listFormat)
    this.prefs.recentTextColors = this.prefs.recentTextColors.map(color => color.toLowerCase())
    const recentPages = this.activePageIds(this.prefs.recentItemIds)
    if (recentPages.length !== this.prefs.recentItemIds.length) sidecarsToWrite.add('recent-items')
    this.prefs.recentItemIds = recentPages
    // Write embedded values first so an interrupted migration can safely repeat.
    const files = preferenceFiles(this.prefs)
    for (const name of sidecarsToWrite) await this.writeSettings(name, files[name])
    if (rewriteGeneral) await this.writeSettings('preferences', files.preferences)
    this.commitSettingBackups()
  }

  get preferenceWarning() {
    const messages = []
    if (this.restoredSettings.size)
      messages.push(t('O {app} recuperou as configurações de {0} usando a última cópia válida.', [...this.restoredSettings].join(', ')))
    if (this.resetSettings.size)
      messages.push(t('Sem cópia válida para {0}, o {app} usou as configurações padrão.', [...this.resetSettings].join(', ')))
    if (messages.length)
      messages.push(t('Os arquivos originais foram preservados na pasta da biblioteca com a marca .invalid-.'))
    if (this.backupUnavailable) messages.push(t('Não foi possível atualizar a cópia de segurança das configurações.'))
    return messages.join(' ') || null
  }

  private async readSettings(name: SettingsFile, apply: (data: string) => void) {
    const path = join(this.root, name + '.json')
    let bytes: Buffer
    try {
      bytes = await readFile(path)
    } catch (error) {
      if (!missing(error)) throw error
      // Removing a JSON file deliberately resets that group of preferences.
      this.settingChanges.set(name, null)
      return
    }
    try {
      const data = utf8.decode(bytes)
      apply(data)
      this.settingChanges.set(name, data)
      return
    } catch { /* Invalid UTF-8, JSON, or a value not accepted by this version. */ }
    const invalid = join(this.root, name + '.invalid-' + randomUUID() + '.json')
    const backup = this.db.prepare('SELECT content, digest FROM preference_backups WHERE name=?').get(name)
    if (typeof backup?.content === 'string' && hash(backup.content) === backup.digest) {
      let valid = false
      try {
        // Use exactly the same validation and migrations as a regular file.
        apply(backup.content)
        valid = true
      } catch { /* A previous release may have saved incompatible values. */ }
      if (valid) {
        // Keep the original in place until both its quarantine copy and the
        // replacement are durable. A crash can safely retry the repair.
        await writeExclusive(invalid, bytes)
        await syncDirectory(this.root)
        await atomicWrite(path, backup.content, async () => {
          if (!(await readFile(path)).equals(bytes)) throw Error(t('Configurações alteradas durante a recuperação.'))
        })
        this.restoredSettings.add(basename(path))
        return
      }
    }
    await rename(path, invalid)
    await syncDirectory(this.root)
    this.settingChanges.set(name, null)
    this.resetSettings.add(basename(path))
  }

  // The JSON files remain authoritative. Record one checked copy per group,
  // batching a whole preference update in one transaction. Reopening an
  // unchanged profile does not rewrite the stored copies.
  private commitSettingBackups() {
    try {
      this.transaction(() => {
        const save = this.db.prepare(`
          INSERT INTO preference_backups(name,content,digest) VALUES(?,?,?)
          ON CONFLICT(name) DO UPDATE SET content=excluded.content,digest=excluded.digest
          WHERE content<>excluded.content OR digest<>excluded.digest
        `)
        const forget = this.db.prepare('DELETE FROM preference_backups WHERE name=?')
        for (const [name, content] of this.settingChanges) {
          if (content === null) forget.run(name)
          else save.run(name, content, hash(content))
        }
      })
    } catch (error) {
      // A failed secondary copy must not roll back an already saved JSON.
      this.backupUnavailable = true
      console.warn('Falha ao proteger as configurações.', error)
      // If SQLite can still delete rows, invalidate only out-of-date copies.
      // In particular do not restore an option the user has since disabled.
      try {
        const stale = this.db.prepare('DELETE FROM preference_backups WHERE name=? AND content IS NOT ?')
        for (const [name, content] of this.settingChanges) stale.run(name, content)
      } catch (cause) { console.warn('Falha ao invalidar cópias antigas das configurações.', cause) }
    } finally {
      this.settingChanges.clear()
    }
  }

  private async writeSettings(name: SettingsFile, values: Partial<Preferences> | WindowBounds) {
    // Older versions reject unknown fields in night-mode.json. Only the PDF-only
    // override needs a separate file, read after the original nightPdf flag.
    const stored = name === 'night-mode' && 'nightScope' in values
      ? { ...values, nightScope: undefined, nightPdf: values.nightScope !== 'notes' } : values
    const data = JSON.stringify(stored, null, 2) + '\n'
    await atomicWrite(join(this.root, name + '.json'), data)
    this.settingChanges.set(name, data)
  }

  // Serialize file checks, metadata changes and commits across overlapping IPC requests.
  private run<T>(work: () => Promise<T> | T): Promise<T> {
    const result = this.pending.then(work)
    this.pending = result.then(
      () => {},
      () => {},
    )
    return result
  }
  idle() {
    return this.pending
  }

  attachmentDocument(ref: AttachmentReference, action?: AttachmentAction) {
    return this.run(() => updateAttachment(this.db, this.root, ref, action))
  }

  private async mediaKey(src: string, requireFile: boolean) {
    const source = mediaBookmarkSource(src)
    if (!source) throw Error(t('Anexo de mídia inválido.'))
    if (requireFile && source.startsWith('../assets/')) {
      const file = await lstat(join(this.root, 'assets', basename(source))).catch(() => null)
      if (!file?.isFile()) throw Error(t('O arquivo deste anexo não está disponível na biblioteca.'))
    }
    // A direct media URL may contain a signed query. Keep only its digest in the library.
    return /^https?:/.test(source) ? 'av:' + hash(source) : source
  }

  mediaSpeed(src: string, rate?: number): Promise<number | null> {
    return this.run(async () => {
      if (!this.prefs.rememberMediaSpeed) return null
      if (rate !== undefined && (!Number.isFinite(rate) || rate < 0.1 || rate > 4))
        throw Error(t('Preferência inválida.'))
      const key = await this.mediaKey(src, rate !== undefined)
      if (rate === undefined) {
        const row = this.db.prepare('SELECT rate FROM media_speeds WHERE source=?').get(key)
        return row ? Number(row.rate) : null
      }
      this.db.prepare(`
        INSERT INTO media_speeds(source,rate) VALUES(?,?)
        ON CONFLICT(source) DO UPDATE SET rate=excluded.rate
      `).run(key, rate)
      return rate
    })
  }

  mediaBookmarks(src: string, action?: MediaBookmarkAction): Promise<MediaBookmark[]> {
    return this.run(async () => {
      const key = await this.mediaKey(src, action?.type === 'add' || action?.type === 'edit')
      const list = () => this.db.prepare('SELECT id,seconds,title FROM media_bookmarks WHERE source=? ORDER BY seconds,rowid')
        .all(key).map(row => ({ id: String(row.id), seconds: Number(row.seconds), title: String(row.title) }))
      if (action === undefined) return list()
      if (!action || typeof action !== 'object' || Array.isArray(action) || !['add', 'edit', 'remove'].includes(action.type) ||
          (action.type !== 'add' && !isId(action.id))) throw Error(t('Não foi possível atualizar esta marcação.'))
      if (action.type !== 'remove') {
        const seconds = action.seconds
        const wholeSeconds = key.startsWith('youtube:') || key.startsWith('spotify:')
        if (!Number.isFinite(seconds) || seconds < 0 || (!Number.isSafeInteger(seconds) &&
            (wholeSeconds || !Number.isSafeInteger(Math.round(seconds * 1000)) || Math.round(seconds * 1000) / 1000 !== seconds)))
          throw Error(t('Posição inválida.'))
        if (typeof action.title !== 'string' || action.title.length > 200 || /[\u0000-\u001f\u007f\p{Surrogate}]/u.test(action.title))
          throw Error(t('Não foi possível atualizar esta marcação.'))
      }
      return this.transaction(() => {
        if (action.type === 'add') {
          this.db.prepare('INSERT INTO media_bookmarks(id,source,seconds,title) VALUES(?,?,?,?)')
            .run(randomUUID(), key, action.seconds, action.title.trim())
        } else {
          const result = action.type === 'remove'
            ? this.db.prepare('DELETE FROM media_bookmarks WHERE id=? AND source=?').run(action.id, key)
            : this.db.prepare('UPDATE media_bookmarks SET seconds=?,title=? WHERE id=? AND source=?')
              .run(action.seconds, action.title.trim(), action.id, key)
          if (!result.changes) throw Error(t('A marcação mudou em outra aba. Confira a versão atual.'))
        }
        return list()
      })
    })
  }

  portableSettings() {
    return this.run(() => serializeSettings(this.prefs))
  }

  backupMetadataDigest() {
    // Hash the committed rows, including WAL changes. The database file's
    // timestamp can miss recent changes or reflect just a checkpoint.
    return this.run(() => {
      const digest = createHash('sha256')
      for (const query of [
        'SELECT * FROM items ORDER BY id',
        'SELECT * FROM page_headers ORDER BY pageId',
        'SELECT * FROM header_glyphs ORDER BY propertyKey',
        'SELECT * FROM header_templates ORDER BY id',
        'SELECT * FROM header_revision',
        'SELECT * FROM note_templates ORDER BY id',
        'SELECT * FROM note_template_defaults ORDER BY notebookId',
        'SELECT * FROM note_template_revision',
        'SELECT * FROM tags ORDER BY id',
        'SELECT * FROM page_tags ORDER BY pageId,tagId',
        'SELECT * FROM inline_page_tags ORDER BY pageId,tagId',
        'SELECT * FROM tag_aliases ORDER BY alias',
        'SELECT * FROM tag_revision',
        'SELECT * FROM pending_note_links ORDER BY id',
        'SELECT * FROM previous_page_names ORDER BY pageId,name',
        'SELECT * FROM trash_items ORDER BY id',
        'SELECT * FROM heading_folds ORDER BY pageId,position',
        versionMetadata,
        'SELECT * FROM youtube_positions ORDER BY pageId,card',
        'SELECT * FROM media_bookmarks ORDER BY id',
        'SELECT * FROM media_speeds ORDER BY source',
        'SELECT * FROM attachment_documents ORDER BY id',
        'SELECT * FROM project_links ORDER BY id',
      ]) {
        digest.update(query)
        for (const row of this.db.prepare(query).iterate()) digest.update(JSON.stringify(row)).update('\n')
      }
      return digest.digest('hex')
    })
  }

  async captureBackup(signal: AbortSignal) {
    const staging = join(this.root, '.backup-' + randomUUID())
    const directory = join(staging, 'library')
    const copies: CapturedFile[] = []
    let cleanup: Promise<void> | undefined
    const dispose = () => cleanup ??= rm(staging, { recursive: true, force: true, maxRetries: 2 })
      .finally(() => activeCaptures.delete(staging))
    try {
      await this.run(async () => {
        signal.throwIfAborted()
        if (!(await lstat(this.root)).isDirectory() || !(await lstat(join(this.root, 'library.sqlite'))).isFile())
          throw Error(t('Origem de backup inválida ou com link simbólico.'))
        await mkdir(staging, { mode: 0o700 })
        activeCaptures.add(staging)
        await writeExclusive(join(staging, captureMarker), '')
        await mkdir(directory, { mode: 0o700 })
        // Snapshot the open database, including committed changes in its WAL.
        await backup(this.db, join(directory, 'library.sqlite'))
        // Export inside the same queue as the database and preference files.
        // A portable file left in a restored library is never a source.
        await writeExclusive(join(directory, settingsFileName), serializeSettings(this.prefs))
        const requiredAssets = new Set(this.db.prepare(`
          SELECT src FROM attachment_documents
          UNION SELECT source FROM media_bookmarks WHERE source LIKE '../assets/%'
        `).all()
          .map(row => String(row.src)))
        // Include fields in unused templates and trashed notes even if their
        // attachments have never been opened by a reader.
        for (const row of this.db.prepare(`
          SELECT json_extract(f.value, '$.value') AS src FROM page_headers h, json_each(h.layout, '$.fields') f
            WHERE json_extract(f.value, '$.kind')='file'
          UNION SELECT json_extract(f.value, '$.value') FROM header_templates h, json_each(h.fields) f
            WHERE json_extract(f.value, '$.kind')='file'
          UNION SELECT json_extract(f.value, '$.value') FROM note_templates n, json_each(n.header, '$.fields') f
            WHERE json_extract(f.value, '$.kind')='file'
        `).iterate()) {
          if (typeof row.src === 'string' && row.src.startsWith('../assets/')) requiredAssets.add(row.src)
        }
        const required = new Set<string>()
        for (const row of this.db.prepare(`
          SELECT id,'pages' AS folder FROM items WHERE kind='page'
          UNION ALL
          SELECT id,CASE WHEN id IN (SELECT id FROM pending_trash UNION SELECT id FROM pending_restore)
            THEN '' ELSE 'trash' END AS folder FROM trash_items WHERE kind='page'
        `).all()) required.add(join(String(row.folder), row.id + '.md'))
        const purged = new Set(this.db.prepare('SELECT id FROM pending_purge').all().map(row => row.id))
        for (const folder of ['', 'pages', join('pages', '.recovery'), 'trash', 'assets']) {
          signal.throwIfAborted()
          const parent = join(this.root, folder)
          if (!(await lstat(parent)).isDirectory()) throw Error(t('Pasta inválida ou link simbólico na biblioteca.'))
          if (folder) await mkdir(join(directory, folder), { mode: 0o700 })
          const names = (await readdir(parent)).filter(name => {
            if (!folder) return settingNames.has(name)
            if (name.startsWith('.') || name.endsWith('.tmp')) return false
            if (folder === 'assets') return true
            if (purged.has(name.split('.')[0])) return false
            return folder === 'pages' || folder === 'trash'
              ? name.endsWith('.md') : /\.(pending|kept|cleared|changed)$/.test(name)
          })
          await captureBatch(names, signal, async name => {
            const source = join(parent, name)
            const destination = join(directory, folder, name)
            const expected = await lstat(source, { bigint: true })
            if (!expected.isFile()) throw Error(t('Arquivo inválido ou link simbólico na biblioteca.'))
            required.delete(join(folder, name))
            // Files in an interrupted trash transfer may be on either side.
            if (folder === 'pages' || folder === 'trash') required.delete(name)
            // Library publishes new inodes by rename. A link keeps the exact
            // version alive if a note is saved or deleted once the queue resumes.
            const asset = folder === 'assets'
            if (asset) requiredAssets.delete('../assets/' + name)
            const pinned = asset ? destination : join(staging, randomUUID())
            try { await link(source, pinned) }
            catch (error) {
              if (!['EXDEV', 'EPERM', 'EOPNOTSUPP', 'ENOTSUP', 'ENOSYS', 'EMLINK'].includes(
                (error as NodeJS.ErrnoException).code ?? '')) throw error
              if (asset) copies.push({ source, destination, expected })
              else await copyCapturedFile({ source, destination, expected }, signal)
              return
            }
            checkCapture(expected, await lstat(pinned, { bigint: true }))
            if (!asset) copies.push({ source: pinned, destination, expected })
          })
        }
        if (required.size) throw Error(t('Faltam arquivos de notas na biblioteca. Não foi possível concluir o backup.'))
        if (requiredAssets.size) throw Error(t('Faltam anexos de documentos na biblioteca. Não foi possível concluir o backup.'))
      })
      // Attachments are immutable within the app. Keep their temporary links
      // only until the independent destination copy has been checked.
      await captureBatch(copies, signal, entry => copyCapturedFile(entry, signal))
      signal.throwIfAborted()
      return { directory, dispose }
    } catch (error) {
      if (activeCaptures.has(staging)) await dispose()
      throw error
    }
  }
  async close(interactive = true) {
    await this.pending
    if (interactive) await this.recovery.finish().catch(error => console.warn('Cópias preservadas ao fechar.', error))
    this.imageOCR?.close()
    this.imageOCR = undefined
    this.db.close()
  }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private pagePath(id: string) {
    if (!isId(id)) throw Error(t('Identificador de nota inválido.'))
    return join(this.root, 'pages', id + '.md')
  }
  private page(id: string) {
    const path = this.pagePath(id)
    const row = this.db.prepare("SELECT name,createdAt FROM items WHERE id=? AND kind='page'").get(id)
    if (!row) throw Error(t('Nota inexistente.'))
    if (typeof row.createdAt !== 'string') throw Error(t('Data de criação da nota indisponível.'))
    return { path, createdAt: row.createdAt, name: String(row.name) }
  }
  pageName(id: string) {
    return this.run(() => this.page(id).name)
  }
  private snapshot() {
    return this.db
      .prepare('SELECT id,parentId,kind,name,position FROM items ORDER BY parentId,position')
      .all() as unknown as TreeItem[]
  }
  list() {
    return this.run(() => this.snapshot())
  }
  headers() {
    return this.run(() => readHeaders(this.db))
  }
  noteTemplates(forNotebook?: string | null) {
    return this.run(() => readNoteTemplates(this.db, forNotebook))
  }
  updateNoteTemplates(revision: number, action: NoteTemplateAction) {
    return this.run(() => this.transaction(() => updateNoteTemplates(this.db, revision, action)))
  }
  // Check at the point of writing, inside the library queue. A batch operation
  // can touch a closed note or have started before its mode was changed.
  private requireEditable(id: string) {
    if (this.prefs.readOnlyPageIds.includes(id)) throw Error(readOnlyWarning())
  }
  updateHeaders(revision: number, action: HeaderAction) {
    return this.run(() => this.transaction(() => {
      if (action?.type === 'page' || action?.type === 'reference') this.requireEditable(action.pageId)
      if (action?.type === 'reference') this.requireEditable(action.id)
      return updateHeaders(this.db, revision, action)
    }))
  }
  tags() {
    return this.run(() => readTags(this.db))
  }
  updateTags(revision: number, action: TagAction) {
    return this.run(() => this.transaction(() => {
      if ((action?.type === 'assign' || action?.type === 'create') && action.pageId) this.requireEditable(action.pageId)
      return updateTags(this.db, revision, action)
    }))
  }

  // The page is already committed. A closing renderer must not turn a
  // failed notification into a failed save or a duplicate creation on retry.
  private notifyTagChanges() {
    try { this.onInlineTagsChanged?.() }
    catch (error) { console.warn('Aviso de atualização das tags pendente.', error) }
  }

  // The Markdown is authoritative. Index errors after a successful file
  // replacement must not make the editor retry a committed save.
  private commitInlineTags(updates: InlineTagUpdate[]) {
    if (!updates.length) return
    try {
      let changed = false
      this.transaction(() => {
        const cache = this.db.prepare('INSERT OR REPLACE INTO indexed_tag_files(pageId,stamp) VALUES(?,?)')
        for (const { id, ids, stamp } of updates) {
          if (indexInlineTags(this.db, id, ids)) changed = true
          if (stamp) cache.run(id, stamp)
        }
      })
      if (changed) this.notifyTagChanges()
    } catch (error) {
      console.warn('Atualização pendente das tags no texto.', error)
    }
  }

  private syncInlineTags(pages: { id: string; markdown: string }[]) {
    const updates: InlineTagUpdate[] = []
    for (const { id, markdown } of pages) {
      try {
        const ids = inlineTagIds(markdown)
        if (ids.size || this.db.prepare('SELECT 1 FROM inline_page_tags WHERE pageId=?').get(id))
          updates.push({ id, ids })
      } catch (error) {
        console.warn('Leitura pendente das tags no texto.', id, error)
      }
    }
    this.commitInlineTags(updates)
  }

  // Reconcile external edits and interrupted saves, including archived notes.
  // Only cache a stable, successful read. Locked or oversized files keep their
  // previous associations and will be indexed when opened in the editor.
  private async refreshInlineTags(restored?: { id: string }[]) {
    if (!this.db.prepare('SELECT 1 FROM tags LIMIT 1').get()) return
    const pages: InlineTagFile[] = restored ?? this.db.prepare(`
      SELECT id,archived,stamp FROM (
        SELECT id,0 AS archived FROM items WHERE kind='page'
        UNION ALL
        SELECT id,id NOT IN (SELECT id FROM pending_trash) AS archived FROM trash_items WHERE kind='page'
      ) LEFT JOIN indexed_tag_files ON pageId=id ORDER BY id
    `).all() as InlineTagFile[]
    const fingerprint = (s: BigIntStats) => [s.ino, s.size, s.ctimeNs, s.mtimeNs].join(':')
    for (let i = 0; i < pages.length; i += 16) {
      const results = await Promise.all(pages.slice(i, i + 16).map(async ({ id, archived, stamp }) => {
        try {
          const path = archived ? this.trashPath(id) : this.pagePath(id)
          const info = await lstat(path, { bigint: true })
          const current = fingerprint(info)
          if (!info.isFile() || current === stamp || info.size > FIND_LIMITS.pageBytes) return
          const bytes = await readSearchFile(path)
          if (current !== fingerprint(await lstat(path, { bigint: true }))) return
          return { id, ids: inlineTagIds(noteBody(utf8.decode(bytes))), stamp: current }
        } catch { /* A later read will retry without dropping existing links. */ }
      }))
      this.commitInlineTags(results.filter(update => update !== undefined))
    }
  }

  private searchTree(scope: SearchScope) {
    // Only the catalog snapshot needs the storage queue. Reading Markdown in
    // the background must allow autosave, renaming and navigation to proceed.
    return this.run(() => ({
      tree: this.db.prepare('SELECT id,parentId,kind,name,position,createdAt FROM items ORDER BY parentId,position')
        .all() as unknown as SearchTreeItem[],
      tags: scope?.tagFilter ? readTags(this.db).tags : undefined,
    }))
  }
  async changedLinkPages(ids?: string[]) {
    return this.linkIndex.changed(await this.list(), ids)
  }
  async indexLinkPages(updates: LinkIndexUpdate[]) {
    this.linkIndex.update(updates)
  }
  async queryLinks(query: LinkQuery) {
    return this.linkIndex.query(await this.list(), query)
  }
  async listSearchCandidates(scope: SearchScope, period: SearchPeriod) {
    const { tree, tags } = await this.searchTree(scope)
    return searchCandidates(tree, scope, period, tags)
  }
  async searchPages(query: PageSearchQuery, signal?: AbortSignal) {
    const { tree, tags } = await this.searchTree(query?.scope)
    const ocr = query?.field === 'images' && this.prefs.enableImageOCR ? this.ocrEngine() : undefined
    return searchPageFiles(tree, query, id => this.searchCache.read(this.pagePath(id), signal), signal,
      ocr && ((src, abort) => ocr.recognize(src, abort)), tags, sources => attachmentLocations(this, sources))
  }
  private ocrEngine() {
    return this.imageOCR ??= new ImageOCR(this.root, undefined, this.prefs.ocrLanguages)
  }
  async imageOcrReview(src: string, action?: OcrReviewAction) {
    const hash = await imageReviewKey(this.root, src)
    return this.run(() => this.transaction(() => reviewAction(this.db, hash, action)))
  }
  async readImageText(src: string, signal?: AbortSignal) {
    const engine = await this.run(() => {
      if (!this.prefs.enableImageOCR)
        throw Error(t('Ative o reconhecimento de texto de imagens nas preferências.'))
      return this.ocrEngine()
    })
    if (this.prefs.ocrPreserveLines) return originalLines(await engine.read(src, signal)).text
    return engine.recognize(src, signal)
  }
  async reviewImageText(src: string, signal: AbortSignal, rescan = false, regions?: OcrRegion[]) {
    const { engine, persist } = await this.run(() => ({
      engine: this.ocrEngine(), persist: this.prefs.enableImageOCR,
    }))
    return engine.read(src, signal, persist, rescan, regions)
  }
  async recognizePdfPage(bytes: Uint8Array, signal: AbortSignal, rescan = false) {
    const engine = await this.run(() => {
      if (!this.prefs.enablePdfOCR || !this.prefs.previewPdf)
        throw Error(t('A leitura deste formato na nota está desativada nas preferências.'))
      return this.ocrEngine()
    })
    return engine.recognizePage(bytes, signal, rescan)
  }
  async noteOcrSources(id: string) {
    const path = await this.run(() => this.page(id).path)
    const { images, pdfs } = await this.searchCache.read(path)
    return [...images, ...(pdfs ?? [])]
  }
  async inspectImageOcr(src: string) {
    if (!isOCRImage(src)) throw Error(t('Anexo de imagem inválido.'))
    const engine = await this.run(() => this.ocrEngine())
    return engine.inspectImage(src)
  }
  async inspectPdfOcrPages(hashes: string[]) {
    validateOcrHashes(hashes)
    const engine = await this.run(() => this.ocrEngine())
    return engine.inspectPages(hashes)
  }
  async clearOcrSources(images: string[], pageHashes: string[]) {
    validateOcrHashes(pageHashes)
    if (!Array.isArray(images) || images.length > 100_000 || !Array.from(images).every(isOCRImage))
      throw Error(t('Anexo de imagem inválido.'))
    // The engine serializes cache changes with recognition. Keep large reads
    // outside the storage queue so that autosaves can still complete.
    const engine = await this.run(() => this.ocrEngine())
    return engine.clearSources(images, pageHashes)
  }
  clearOcrCache() {
    return this.run(async () => {
      const engine = this.ocrEngine()
      this.imageOCR = undefined
      await engine.clear()
    })
  }
  removeOcrModel(code: string, signal: AbortSignal) {
    return this.run(async () => {
      if (this.prefs.ocrLanguages.includes(code))
        throw Error(t('Desmarque o idioma e salve as preferências antes de removê-lo.'))
      return changeOcrModel(this.root, code, false, signal)
    })
  }
  private scheduleImages(markdown: string, previous = '') {
    if (!this.prefs.enableImageOCR || !this.prefs.autoImageOCR || !markdown.includes('assets/') && !markdown.includes('folio-asset:')) return
    const engine = this.ocrEngine()
    // Keep parsing and recognition off the critical path of a committed save.
    setImmediate(() => {
      if (engine !== this.imageOCR) return
      try {
        const images = readSearchDocument(markdown).images
        if (!images.length) return
        const existing = new Set(previous ? readSearchDocument(previous).images : [])
        engine.enqueue(images.filter(src => !existing.has(src)))
      } catch { /* Search can retry attachments independently of an automatic scan. */ }
    })
  }
  private insert(item: TreeItem, createdAt = new Date().toISOString()) {
    this.db
      .prepare('INSERT INTO items(id,parentId,kind,name,position,createdAt) VALUES (?,?,?,?,?,?)')
      .run(item.id, item.parentId, item.kind, item.name, item.position, item.kind === 'page' ? createdAt : null)
  }

  reserveNoteLink(name: string): Promise<{ id: string; name: string }> {
    return this.run(() => this.transaction(() => {
      const title = normalizeName(typeof name === 'string' ? name.normalize() : name)
      // Exact names keep different spellings distinct. Canonically equivalent
      // Unicode forms (e.g. pasted accented characters) share the same link.
      const matches = this.snapshot().filter(item => item.kind === 'page' && item.name.normalize() === title)
      if (matches.length > 1) throw Error(t('Há várias notas com este nome. Escolha um destino pelo caminho.'))
      if (matches.length) return { id: matches[0].id, name: matches[0].name }
      const pending = this.db.prepare('SELECT id FROM pending_note_links WHERE name=?').get(title)
      if (pending) return { id: String(pending.id), name: title }
      const id = randomUUID()
      this.db.prepare('INSERT INTO pending_note_links(id,name) VALUES(?,?)').run(id, title)
      return { id, name: title }
    }))
  }

  createLinkedNote(id: string, sourceId: string, template?: TemplateUse): Promise<TreeItem> {
    return this.run(() => {
      if (!isId(id) || !isId(sourceId)) throw Error(t('Identificador de nota inválido.'))
      const items = this.snapshot()
      const current = items.find(item => item.id === id && item.kind === 'page')
      if (current) return current // A second click can be queued behind the first.
      const pending = this.db.prepare('SELECT name FROM pending_note_links WHERE id=?').get(id)
      if (!pending) throw Error(t('Este link não tem uma criação pendente. Verifique a Lixeira.'))
      const name = String(pending.name)
      if (items.some(item => item.kind === 'page' && item.name.normalize() === name))
        throw Error(t('Já existe uma nota com este nome. Edite o link para escolher o destino.'))
      return this.createNoteAtLink(items, sourceId, name, template, id)
    })
  }

  createReplacementNote(missingId: string, sourceId: string, name: string, template?: TemplateUse): Promise<TreeItem> {
    return this.run(() => {
      // Recheck the original UUID in the write queue. Never reuse it or a
      // reservation belonging to other links that happen to have this title.
      if (this.inspectLinkTarget(missingId).state !== 'missing')
        throw Error(t('O destino mudou. Confira a nota ou a Lixeira antes de criar outra nota.'))
      const title = normalizeName(name)
      if (this.db.prepare('SELECT 1 FROM pending_note_links WHERE name=?').get(title.normalize()))
        throw Error(t('Já há um link pendente com este nome. Escolha outro nome para preservar a reserva.'))
      return this.createNoteAtLink(this.snapshot(), sourceId, title, template)
    })
  }

  private createNoteAtLink(items: TreeItem[], sourceId: string, name: string, use?: TemplateUse, reservedId?: string) {
    const source = items.find(item => item.id === sourceId && item.kind === 'page')
    if (!source) throw Error(t('A nota de origem não está disponível.'))
    const folder = this.prefs.linkNoteFolder
    const parentId = linkNoteParent(source, items, folder)
    if (use && use.parentId !== parentId) throw Error(t('O caderno de destino mudou. Abra o link novamente.'))
    const options = { reservedId, after: folder === 'after' ? source.position : undefined }
    return use ? this.createTemplatePage(name, use, options) : this.createItem('page', parentId, name, '', options)
  }

  private reservedNoteId(name: string) {
    const pending = this.db.prepare('SELECT id FROM pending_note_links WHERE name=?').get(normalizeName(name).normalize())
    return pending ? String(pending.id) : undefined
  }

  private createTemplatePage(name: string, { parentId, id, revision, markdown }: TemplateUse, options: PageCreation) {
    const template = templateForUse(this.db, id, revision)
    if (markdown !== undefined && (typeof markdown !== 'string' || markdown.includes('\0')))
      throw Error(t('Conteúdo do template inválido.'))
    return this.createItem('page', parentId, name, markdown ?? template.markdown, { ...options, template })
  }

  createFromTemplate(parentId: string | null, name: string, id: string, revision: number, markdown?: string) {
    return this.run(() => this.createTemplatePage(name, { parentId, id, revision, markdown },
      { reservedId: this.reservedNoteId(name) }))
  }

  create(kind: TreeItem['kind'], parentId: string | null, name: string, initialMarkdown = '') {
    return this.run(() => {
      const reservedId = kind === 'page' ? this.reservedNoteId(name) : undefined
      return this.createItem(kind, parentId, name, initialMarkdown, reservedId ? { reservedId } : undefined)
    })
  }

  private async createItem(kind: TreeItem['kind'], parentId: string | null, name: string, initialMarkdown: string,
    options?: PageCreation) {
    if (kind !== 'notebook' && kind !== 'page') throw Error(t('Tipo de item inválido.'))
    const items = this.snapshot()
    const item = {
      id: options?.reservedId ?? randomUUID(),
      parentId,
      kind,
      name: normalizeName(name),
      position: options?.after !== undefined ? options.after + 1 : items.filter((node) => node.parentId === parentId).length,
    }
    const invalid = validateMove([...items, item], item.id, parentId)
    if (invalid) throw Error(invalid)
    if (typeof initialMarkdown !== 'string' || (kind === 'notebook' && initialMarkdown !== '')) {
      throw Error(t('Conteúdo inicial inválido.'))
    }
    const createdAt = new Date().toISOString()
    if (kind === 'notebook') this.insert(item, createdAt)
    else {
      const content = withPageDate(withoutPageDate(initialMarkdown), createdAt, this.prefs)
      if (options) await this.writeNewPage(item, createdAt, content, options)
      else {
        await atomicWrite(this.pagePath(item.id), content)
        this.insert(item, createdAt)
      }
      if (!options?.template) this.syncInlineTags([{ id: item.id, markdown: noteBody(content) }])
      this.scheduleImages(content)
    }
    return item
  }

  private async writeNewPage(item: TreeItem, createdAt: string, content: string, options: PageCreation) {
    const version = this.db.prepare('PRAGMA data_version')
    const original = version.get()!.data_version
    const path = this.pagePath(item.id)
    if (this.db.prepare('SELECT 1 FROM trash_items WHERE id=? UNION ALL SELECT 1 FROM pending_purge WHERE id=?')
        .get(item.id, item.id) || await fileExists(this.trashPath(item.id)))
      throw Error(t('Há uma nota com este identificador na Lixeira.'))
    // A reserved UUID has already been visible in a Markdown link.
    // A conflicting file must never be replaced or adopted as the new note.
    try { await writeExclusive(path, content) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST')
        throw Error(t('Já existe um arquivo para este link. O arquivo original foi preservado.'))
      throw error
    }
    let tagsChanged = false
    try {
      await syncDirectory(dirname(path))
      tagsChanged = this.transaction(() => {
        if (version.get()!.data_version !== original ||
            (options.reservedId && !this.db.prepare('DELETE FROM pending_note_links WHERE id=? AND name=?')
              .run(item.id, item.name.normalize()).changes))
          throw Error(t('A biblioteca mudou durante a criação da nota. Repita a operação.'))
        if (options.after !== undefined) this.db.prepare('UPDATE items SET position=position+1 WHERE parentId IS ? AND position>=?')
          .run(item.parentId, item.position)
        this.insert(item, createdAt)
        return options.template ? applyTemplateMetadata(this.db, item.id, options.template, noteBody(content)) : false
      })
    } catch (error) {
      if (!this.db.prepare('SELECT 1 FROM items WHERE id=?').get(item.id) &&
          (await lstat(path)).isFile() && (await readFile(path)).equals(Buffer.from(content))) await unlink(path)
      throw error
    }
    if (tagsChanged) this.notifyTagChanges()
  }

  importTree(input: TreeManifest): Promise<ImportResult> {
    return this.run(async () => {
      const manifest = parseTreeManifest(input)
      const version = this.db.prepare('PRAGMA data_version')
      const originalVersion = version.get()!.data_version
      const { items, additions, newPages, existingPages } = planTreeImport(manifest, this.snapshot())
      for (const { item, markdown } of existingPages) {
        const path = this.pagePath(item.id)
        if (!(await lstat(path)).isFile())
          throw Error(t('O Markdown da nota precisa ser um arquivo regular: {0}', item.name))
        if (markdown !== undefined) {
          const saved = utf8.decode(await readFile(path))
          if (withoutPageDate(saved) !== withoutPageDate(markdown))
            throw Error(t('A nota já existe com conteúdo diferente: {0}', item.name))
        }
      }

      const createdAt = new Date().toISOString()
      await this.commitImport(newPages, () => {
        if (version.get()!.data_version !== originalVersion)
          throw Error(t('A biblioteca mudou durante a importação. Repita a operação.'))
        for (const item of additions) this.insert(item, createdAt)
      }, createdAt)
      this.syncInlineTags(newPages.map(({ item, markdown }) => ({ id: item.id, markdown: noteBody(markdown) })))
      return { created: additions.length, reused: items.length - additions.length, items }
    })
  }

  // The picker and converter stay in Main. Only their final plan can
  // create pages, in one serialized operation with the hierarchy and tags.
  importNotes(entries: ImportedEntry[], name: string) {
    return this.run(async () => {
      const version = this.db.prepare('PRAGMA data_version')
      const original = version.get()!.data_version
      const result = importHierarchy(entries, this.snapshot(), name)
      const now = new Date().toISOString()
      const pages = entries.filter(entry => entry.item.kind === 'page')
      let tagsChanged = false
      await this.commitImport(pages, () => {
        if (version.get()!.data_version !== original)
          throw Error(t('A biblioteca mudou durante a importação. Repita a operação.'))
        for (const { item, createdAt } of entries) this.insert(item, createdAt ?? now)
        tagsChanged = importMetadata(this.db, pages)
      }, now)
      if (tagsChanged) this.notifyTagChanges()
      return result
    })
  }

  private async commitImport(pages: ImportedEntry[], commit: () => void, now: string) {
    const staged: { path: string; revision: string }[] = []
    try {
      for (const { item, markdown, createdAt } of pages) {
        const path = this.pagePath(item.id)
        const content = withPageDate(withoutPageDate(markdown!), createdAt ?? now, this.prefs)
        await writeExclusive(path, content)
        staged.push({ path, revision: hash(content) })
      }
      if (staged.length) await syncDirectory(join(this.root, 'pages'))
      this.transaction(commit)
    } catch (error) {
      const errors: unknown[] = []
      for (const { path, revision } of staged) {
        try {
          if (!(await lstat(path)).isFile() || hash(await readFile(path)) !== revision)
            throw Error(t('O arquivo mudou durante a importação e foi mantido.'))
          await unlink(path)
        } catch (cleanupError) {
          if (!missing(cleanupError)) errors.push(cleanupError)
        }
      }
      if (errors.length)
        throw new AggregateError([error, ...errors], t('Falha na importação e na limpeza dos arquivos criados.'))
      throw error
    }
    for (const page of pages) if (page.markdown) this.scheduleImages(page.markdown)
  }

  rename(id: string, name: string) {
    return this.run(() => {
      this.requireEditable(id)
      if (!this.db.prepare('UPDATE items SET name=? WHERE id=?').run(normalizeName(name), id).changes) {
        throw Error(t('O item não existe.'))
      }
    })
  }

  private reorder(items: TreeItem[], parentId: string | null) {
    const update = this.db.prepare('UPDATE items SET position=?,parentId=? WHERE id=?')
    items.forEach((item, index) => update.run(index, parentId, item.id))
  }

  private updateSiblingPositions(items: TreeItem[]) {
    const update = this.db.prepare('UPDATE items SET position=? WHERE id=?')
    items.forEach((item, index) => {
      if (item.position !== index) update.run(index, item.id)
    })
  }

  stepSiblings(ids: string[], direction: SiblingDirection) {
    return this.run(() => this.transaction(() => {
      if (direction !== 'up' && direction !== 'down') throw Error(t('Direção de movimentação inválida.'))
      const items = this.snapshot()
      const invalid = validateSelection(items, ids)
      if (invalid) throw Error(invalid)
      for (const group of siblingStepOrders(items, ids, direction)) this.updateSiblingPositions(group)
    }))
  }

  sortSiblings(parentId: string | null, options: SortOptions) {
    return this.run(() => {
      validateSortOptions(options)
      if (parentId !== null && !isId(parentId)) throw Error(t('Identificador do caderno inválido.'))
      this.transaction(() => {
        if (
          parentId !== null &&
          !this.db.prepare("SELECT id FROM items WHERE id=? AND kind='notebook'").get(parentId)
        )
          throw Error(t('O caderno de ordenação não existe.'))
        const siblings = this.db
          .prepare('SELECT id,parentId,kind,name,position FROM items WHERE parentId IS ? ORDER BY position,rowid')
          .all(parentId) as unknown as TreeItem[]
        if (siblings.length < 2) return
        this.updateSiblingPositions(sortSiblingItems(siblings, options))
      })
    })
  }

  move(id: string, parentId: string | null, index: number) {
    return this.moveMany([id], parentId, index)
  }

  moveMany(ids: string[], parentId: string | null, index: number) {
    return this.run(() =>
      this.transaction(() => {
        const items = this.snapshot()
        const invalid = validateMoveMany(items, ids, parentId)
        if (invalid) throw Error(invalid)
        const roots = selectionRoots(items, ids)
        const moved = new Set(roots.map((item) => item.id))
        const remaining = items.filter((item) => !moved.has(item.id))
        const destination = remaining.filter((item) => item.parentId === parentId)
        if (!Number.isSafeInteger(index) || index < 0 || index > destination.length)
          throw Error(t('Posição inválida.'))

        const sources = new Set(roots.map((item) => item.parentId))
        sources.delete(parentId)
        for (const source of sources)
          this.reorder(
            remaining.filter((item) => item.parentId === source),
            source,
          )
        this.reorder([...destination.slice(0, index), ...roots, ...destination.slice(index)], parentId)
      }),
    )
  }

  async remove(id: string) {
    await this.removeMany([id], true)
  }

  removeMany(ids: string[], useTrash: boolean) {
    return this.run(() => this.removeBatch(ids, useTrash))
  }

  trashHistory() {
    return this.run(() => this.trashSession.history(this.prefs.useTrash))
  }

  undoTrash(token: string): Promise<TrashHistoryResult> {
    return this.run(async () => {
      const { batch, entries } = this.trashSession.undo(token, id => this.archivedEntry(id))
      const { usedRecovery } = await this.restoreBatch(entries, undefined, batch)
      return { ...batch, ids: [...batch.ids], recovered: usedRecovery, pendingFiles: 0,
        history: this.trashSession.history(this.prefs.useTrash) }
    })
  }

  redoTrash(token: string): Promise<TrashHistoryResult> {
    return this.run(async () => {
      if (!this.prefs.useTrash) throw Error(t('Não é possível refazer uma exclusão com a Lixeira desativada.'))
      const redo = await this.trashSession.redo(token, pageStamps(this.db, id => this.pagePath(id)))
      const pendingFiles = await this.removeBatch(redo.batch.ids, true, redo)
      const history = this.trashSession.history(true)
      return { ...history.undo!, recovered: false, pendingFiles, history }
    })
  }

  private async removeBatch(ids: string[], useTrash: boolean, redo?: Restoration) {
    if (useTrash !== this.prefs.useTrash)
      throw Error(t('A preferência da lixeira mudou. Repita a operação.'))
    const pageIds = new Set<string>()
    const { roots, members, now } = this.transaction(() => {
      const items = this.snapshot()
      const invalid = validateSelection(items, ids)
      if (invalid) throw Error(invalid)
      const roots = selectionRoots(items, ids)
      const removed = new Set(roots.map((item) => item.id))
      const byId = new Map(items.map((item) => [item.id, item]))
      const subtree = this.db.prepare(`WITH RECURSIVE descendants(id) AS (
        SELECT id FROM items WHERE id=? UNION ALL SELECT i.id FROM items i JOIN descendants d ON i.parentId=d.id
      ) SELECT id,parentId,kind,name,position,createdAt FROM items WHERE id IN descendants`)
      const archive = this.db.prepare(
        'INSERT INTO trash_items (id,parentId,kind,name,position,createdAt,entryId,deletedAt,parentPath) VALUES(?,?,?,?,?,?,?,?,?)',
      )
      const queue = useTrash
        ? this.db.prepare('INSERT INTO pending_trash (id) VALUES(?)')
        : this.db.prepare("INSERT INTO pending_purge (id,location) VALUES(?,'pages')")
      const members: TreeItem[] = []
      const now = new Date().toISOString()
      const remove = this.db.prepare('DELETE FROM items WHERE id=?')
      for (const root of roots) {
        const path: string[] = []
        for (let parent = root.parentId; parent; parent = byId.get(parent)!.parentId)
          path.unshift(byId.get(parent)!.name)
        for (const item of subtree.all(root.id)) {
          if (useTrash) {
            members.push(item as unknown as TreeItem)
            archive.run(
              item.id,
              item.parentId,
              item.kind,
              item.name,
              item.position,
              item.createdAt,
              root.id,
              now,
              path.join(' / ') || null,
            )
          }
          if (item.kind === 'page') {
            queue.run(item.id)
            pageIds.add(String(item.id))
          }
        }
        remove.run(root.id)
      }
      if (redo) this.trashSession.checkRedo(redo, members)
      if (!useTrash) pruneTemplateDefaults(this.db)
      for (const parent of new Set(roots.map((item) => item.parentId))) {
        this.reorder(
          items.filter((item) => item.parentId === parent && !removed.has(item.id)),
          parent,
        )
      }
      return { roots, members, now }
    })
    if (useTrash) this.trashSession.deleted(roots.map(root => root.id), members, now, !!redo)
    else this.trashSession.clearRedo()
    if (useTrash) await this.collectTrash()
    else await this.collectPurge()
    return this.pendingFileCount(pageIds, useTrash)
  }

  private trashPath(id: string) {
    if (!isId(id)) throw Error(t('Identificador inválido na lixeira.'))
    return join(this.root, 'trash', id + '.md')
  }

  private async importLegacyTrash() {
    const entries = await readdir(join(this.root, 'trash'), { withFileTypes: true })
    const known = this.db
      .prepare(
        'SELECT id FROM items UNION ALL SELECT id FROM trash_items UNION ALL SELECT id FROM pending_purge',
      )
      .all()
    const ids = new Set(known.map((row) => row.id))
    const insert = this.db.prepare(
      "INSERT INTO trash_items (id,parentId,kind,name,position,entryId) VALUES(?,NULL,'page',?,0,?)",
    )
    const unreserve = this.db.prepare('DELETE FROM pending_note_links WHERE id=?')
    this.transaction(() => {
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue
        const id = entry.name.slice(0, -3)
        if (isId(id) && !ids.has(id)) {
          // Restoring or purging a recovered file must not reactivate the same UUID.
          unreserve.run(id)
          insert.run(id, t('Nota {0}', id), id)
        }
      }
    })
  }

  private async backfillCreationDates() {
    const migrationTime = Date.now()
    for (const table of ['items', 'trash_items'] as const) {
      const archived = table === 'trash_items'
      const pages = this.db.prepare(
        `SELECT id, ${archived ? 'deletedAt' : 'NULL'} AS deletedAt FROM ${table}
         WHERE kind='page' AND createdAt IS NULL`,
      ).all()
      if (!pages.length) continue
      const dates = new Map<string, string>()
      const pendingTrash = this.db.prepare('SELECT id FROM pending_trash WHERE id=?')
      for (const { id, deletedAt } of pages) {
        if (!isId(id)) throw Error(t('Identificador inválido de nota.'))
        const deletedTime = typeof deletedAt === 'string' ? Date.parse(deletedAt) : NaN
        let timestamp = Number.isFinite(deletedTime) ? Math.min(deletedTime, migrationTime) : migrationTime
        // A locked legacy trash transfer may still have its only original under pages.
        const path = archived && !pendingTrash.get(id) ? this.trashPath(id) : this.pagePath(id)
        try {
          const file = await lstat(path)
          if (file.isFile()) {
            for (const time of [file.birthtimeMs, file.mtimeMs]) {
              if (Number.isFinite(time) && time > 0) timestamp = Math.min(timestamp, time)
            }
          }
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code
          if (!missing(error) && code !== 'EACCES' && code !== 'EPERM') throw error
        }
        dates.set(id, new Date(timestamp).toISOString())
      }
      this.transaction(() => {
        const update = this.db.prepare(`UPDATE ${table} SET createdAt=? WHERE id=? AND createdAt IS NULL`)
        for (const [id, createdAt] of dates) update.run(createdAt, id)
      })
    }
  }

  private trashEntries(id?: string): TrashEntry[] {
    const rows = this.db.prepare(`
      SELECT entry.id,entry.kind,entry.name,entry.parentId,entry.parentPath,entry.deletedAt,
        parent.entryId AS parentEntryId, GROUP_CONCAT(member.id) AS memberIds,
        SUM(member.kind='notebook') AS notebookCount, SUM(member.kind='page') AS pageCount
      FROM trash_items AS entry LEFT JOIN trash_items AS parent ON parent.id=entry.parentId
      JOIN trash_items AS member ON member.entryId=entry.id
      WHERE entry.id=entry.entryId ${id ? 'AND entry.id=?' : ''}
      GROUP BY entry.id
      ORDER BY entry.deletedAt DESC, entry.position ASC, entry.rowid DESC`)
      .all(...(id ? [id] : [])) as unknown as (Omit<TrashEntry, 'memberIds'> & { memberIds: string })[]
    return rows.map(row => ({ ...row, memberIds: row.memberIds.split(',') }))
  }

  listTrash() {
    return this.run(() => this.trashEntries())
  }

  linkTargetInfo(id: string): Promise<LinkTargetInfo> {
    return this.run(() => this.inspectLinkTarget(id))
  }

  private inspectLinkTarget(id: string): LinkTargetInfo {
    if (!isId(id)) throw Error(t('Identificador de destino inválido.'))
    id = id.toLowerCase()
    const active = this.db.prepare('SELECT id,parentId,kind,name,position FROM items WHERE id=?')
      .get(id) as unknown as TreeItem | undefined
    if (active) {
      const previousNames = this.db.prepare('SELECT name FROM previous_page_names WHERE pageId=? ORDER BY rowid DESC')
        .all(id).map(row => String(row.name))
      return { state: 'active', item: active, previousNames }
    }
    const archived = this.db.prepare('SELECT entryId FROM trash_items WHERE id=?').get(id)
    if (archived) {
      const [entry] = this.trashEntries(String(archived.entryId))
      if (!entry) throw Error(t('O grupo desta nota na Lixeira não foi encontrado.'))
      // Only walk within this deletion group. A parent removed on another
      // occasion must not become part of the restoration or change its path.
      const get = this.db.prepare('SELECT id,parentId,kind,name,position FROM trash_items WHERE id=? AND entryId=?')
      const item = get.get(id, entry.id) as unknown as TreeItem
      const names = [item.name]
      let current = item
      while (current.id !== entry.id) {
        const parent = get.get(current.parentId, entry.id) as unknown as TreeItem | undefined
        if (!parent || names.length > entry.notebookCount) throw Error(t('Caminho inválido na Lixeira.'))
        names.unshift(parent.name)
        current = parent
      }
      if (entry.parentPath) names.unshift(entry.parentPath)
      return { state: 'trash', item, entry, path: names.join(' / ') }
    }
    const pending = this.db.prepare('SELECT name FROM pending_note_links WHERE id=?').get(id)
    return pending ? { state: 'pending', name: String(pending.name) } : { state: 'missing' }
  }

  private archivedEntry(id: string): ArchivedGroup {
    if (!isId(id)) throw Error(t('Identificador inválido na lixeira.'))
    const rows = this.db
      .prepare(
        'SELECT id,parentId,kind,name,position,deletedAt FROM trash_items WHERE entryId=? ORDER BY position',
      )
      .all(id) as unknown as (TreeItem & Pick<TrashEntry, 'deletedAt'>)[]
    const root = rows.find((item) => item.id === id)
    if (!root) throw Error(t('Essa entrada já saiu da lixeira.'))
    return { root, rows }
  }

  async restore(id: string, destination: string | null) {
    return this.run(async () => {
      const { roots } = await this.restoreBatch([this.archivedEntry(id)], destination)
      const { deletedAt, ...restored } = roots[0]
      return restored
    })
  }

  private async restoreBatch(entries: ArchivedGroup[], destination?: string | null, batch?: TrashBatch) {
    await this.rollbackPendingRestores()
    await this.collectTrash()
    const rows = entries.flatMap(entry => entry.rows)
    const pages = rows.filter(item => item.kind === 'page')
    const { recovered, usedRecovery, changed, roots } = planRestore(this.snapshot(), entries, destination)
    const stamp = batch && pageStamps(this.db, id => this.pagePath(id))
    const stamps = new Map<string, string>()
    for (const page of pages) {
      if (
        this.db.prepare('SELECT id FROM pending_restore WHERE id=?').get(page.id) ||
        this.db.prepare('SELECT id FROM pending_trash WHERE id=?').get(page.id)
      )
        throw Error(t('A transferência de um arquivo está pendente. Tente novamente.'))
      if (!(await fileExists(this.trashPath(page.id))))
        throw Error(t('Arquivo não encontrado na lixeira: {0}', page.name))
      if (await fileExists(this.pagePath(page.id)))
        throw Error(t('Já existe um arquivo com esse identificador em pages.'))
    }

    // Until the hierarchy commit, the journal returns any transferred files to trash.
    const journal = this.db.prepare('INSERT INTO pending_restore VALUES(?)')
    this.transaction(() => {
      for (const page of pages) journal.run(page.id)
    })
    try {
      for (const page of pages) {
        const source = this.trashPath(page.id)
        const target = this.pagePath(page.id)
        if (!(await lstat(source)).isFile())
          throw Error(t('O Markdown arquivado precisa ser um arquivo regular.'))
        try {
          // Link reserves the target without replacing a file created by an outside editor.
          try {
            await link(source, target)
          } catch (error) {
            if (
              !['EXDEV', 'EPERM', 'EOPNOTSUPP', 'ENOTSUP', 'ENOSYS', 'EMLINK'].includes(
                (error as NodeJS.ErrnoException).code ?? '',
              )
            )
              throw error
            await copyFile(source, target, constants.COPYFILE_EXCL)
            const fd = await open(target, 'r+')
            try {
              await fd.sync()
            } finally {
              await fd.close()
            }
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EEXIST')
            this.db.prepare('DELETE FROM pending_restore WHERE id=?').run(page.id)
          throw error
        }
        await syncDirectory(dirname(target))
        await unlink(source)
        if (stamp) stamps.set(page.id, await stamp(page.id))
      }
      if (pages.length) await this.syncPageDirectories()
      this.transaction(() => {
        if (recovered) this.insert(recovered)
        const children = childrenByParent(rows)
        const restoreItem = this.db.prepare(`
          INSERT INTO items(id,parentId,kind,name,position,createdAt)
          SELECT id,?,kind,name,?,createdAt FROM trash_items WHERE id=?
        `)
        const insertTree = (item: TreeItem) => {
          restoreItem.run(item.parentId, item.position, item.id)
          for (const child of children.get(item.id) ?? []) insertTree(child)
        }
        for (const root of roots) insertTree(root)
        for (const [parent, siblings] of changed) this.reorder(siblings, parent)
        const complete = this.db.prepare('DELETE FROM pending_restore WHERE id=?')
        for (const page of pages) complete.run(page.id)
        const erase = this.db.prepare('DELETE FROM trash_items WHERE entryId=?')
        for (const root of roots) erase.run(root.id)
      })
      if (batch) this.trashSession.restored(batch, rows, stamps)
      else this.trashSession.forget(roots[0].id)
    } catch (error) {
      await this.rollbackPendingRestores()
      throw error
    }
    await this.refreshInlineTags(pages)
    return { roots, usedRecovery }
  }

  private async syncPageDirectories() {
    await Promise.all(['pages', 'trash'].map((dir) => syncDirectory(join(this.root, dir))))
  }

  private async rollbackPendingRestores() {
    for (const { id } of this.db.prepare('SELECT id FROM pending_restore').all()) {
      if (!isId(id)) throw Error(t('Identificador inválido de restauração.'))
      try {
        const archived = this.trashPath(id)
        const live = this.pagePath(id)
        if (!(await fileExists(archived))) {
          await rename(live, archived)
          await this.syncPageDirectories()
        } else if (await fileExists(live)) {
          // A crash can leave both names between link/copy and unlink. Preserve differing external content.
          const a = await lstat(archived, { bigint: true })
          const b = await lstat(live, { bigint: true })
          if (
            a.isFile() &&
            b.isFile() &&
            ((a.ino !== 0n && a.dev === b.dev && a.ino === b.ino) ||
              (a.size === b.size && hash(await readFile(archived)) === hash(await readFile(live))))
          ) {
            await unlink(live)
            await syncDirectory(dirname(live))
          }
        }
        this.db.prepare('DELETE FROM pending_restore WHERE id=?').run(id)
      } catch (error) {
        console.warn('Restauração pendente de reversão:', id, error)
      }
    }
  }

  purgeTrash(id: string) {
    return this.run(async () => {
      await this.rollbackPendingRestores()
      const { rows } = this.archivedEntry(id)
      const fileLocations = new Map<string, 'pages' | 'trash'>()
      for (const page of rows.filter((item) => item.kind === 'page')) {
        if (this.db.prepare('SELECT id FROM pending_restore WHERE id=?').get(page.id))
          throw Error(t('Aguarde a reversão da restauração.'))
        const pending = this.db.prepare('SELECT id FROM pending_trash WHERE id=?').get(page.id)
        fileLocations.set(
          page.id,
          pending && (await fileExists(this.pagePath(page.id))) ? 'pages' : 'trash',
        )
      }
      this.transaction(() => {
        const queue = this.db.prepare('INSERT INTO pending_purge(id,location) VALUES(?,?)')
        for (const [pageId, location] of fileLocations) {
          this.db.prepare('DELETE FROM pending_trash WHERE id=?').run(pageId)
          queue.run(pageId, location)
        }
        this.db.prepare('DELETE FROM trash_items WHERE entryId=?').run(id)
        pruneTemplateDefaults(this.db)
      })
      this.trashSession.forget(id)
      await this.collectPurge()
      return this.pendingFileCount(new Set(fileLocations.keys()), false)
    })
  }

  private pendingFileCount(ids: Set<string>, recoverable: boolean) {
    const sql = recoverable ? 'SELECT id FROM pending_trash' : 'SELECT id FROM pending_purge'
    return this.db
      .prepare(sql)
      .all()
      .filter((row) => ids.has(String(row.id))).length
  }

  private async collectPurge() {
    const pending = this.db.prepare('SELECT id,location FROM pending_purge').all()
    if (pending.some(({ id }) => isId(id) && Object.hasOwn(this.prefs.calendarDates, id))) {
      const calendarDates = this.existingItemValues(this.prefs.calendarDates)
      this.prefs.calendarDates = calendarDates
      try {
        await this.writeSettings('calendar-dates', { calendarDates })
        this.commitSettingBackups()
      } catch (error) {
        // A stale date is also filtered at read time. Never block permanent file removal on a preference.
        console.warn('Falha ao limpar datas do calendário.', error)
      }
    }
    if (pending.length && this.prefs.readOnlyPageIds.length) {
      const removed = new Set(pending.map(row => row.id))
      const readOnlyPageIds = this.prefs.readOnlyPageIds.filter(id => !removed.has(id))
      if (readOnlyPageIds.length !== this.prefs.readOnlyPageIds.length) {
        this.prefs.readOnlyPageIds = readOnlyPageIds
        try {
          await this.writeSettings('read-only-pages', { readOnlyPageIds })
          this.commitSettingBackups()
        } catch (error) {
          console.warn('Falha ao limpar o modo somente leitura das notas excluídas.', error)
        }
      }
    }
    for (const { id, location } of pending) {
      if (!isId(id) || (location !== 'pages' && location !== 'trash'))
        throw Error(t('Registro de exclusão inválido.'))
      try {
        try {
          await unlink(join(this.root, location, id + '.md'))
        } catch (error) {
          if (!missing(error)) throw error
        }
        await syncDirectory(join(this.root, location))
        await this.recovery.purge(id)
        this.db.prepare('DELETE FROM pending_purge WHERE id=?').run(id)
      } catch (error) {
        console.warn('Exclusão permanente pendente:', id, error)
      }
    }
  }

  private async collectTrash() {
    for (const { id } of this.db.prepare('SELECT id FROM pending_trash').all()) {
      if (!isId(id)) throw Error(t('Identificador inválido na lixeira.'))
      try {
        if (await fileExists(this.pagePath(id))) {
          if (await fileExists(this.trashPath(id)))
            throw Error(t('O arquivo de destino já existe na lixeira.'))
          await rename(this.pagePath(id), this.trashPath(id))
        }
        await this.syncPageDirectories()
      } catch (error) {
        if (!missing(error)) {
          // The metadata commit already succeeded. Retry locked files on the next open.
          console.warn('Transferência pendente para a lixeira:', id, error)
          continue
        }
      }
      this.db.prepare('DELETE FROM pending_trash WHERE id=?').run(id)
    }
  }

  async readPageForSearch(id: string) {
    const { path, createdAt } = await this.run(() => this.page(id))
    return pageSnapshot(await readSearchFile(path), createdAt)
  }
  async readPageForExport(id: string) {
    const { path, createdAt } = await this.run(() => this.page(id))
    const info = await lstat(path)
    const invalid = t('O arquivo da nota mudou ou não é um arquivo regular.')
    if (!info.isFile()) throw Error(invalid)
    const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
    try {
      const current = await handle.stat()
      if (!current.isFile() || current.ino !== info.ino || current.dev !== info.dev) throw Error(invalid)
      return pageSnapshot(await handle.readFile(), createdAt)
    } finally { await handle.close() }
  }
  readPage(id: string) {
    return this.run(async () => {
      const { path, createdAt } = this.page(id)
      const bytes = await readFile(path)
      const rows = this.db.prepare('SELECT card,seconds FROM youtube_positions WHERE pageId=?').all(id)
      const youtubePositions = rows.length
        ? Object.fromEntries(rows.map(row => [String(row.card), Number(row.seconds)]))
        : undefined
      const snapshot = pageSnapshot(bytes, createdAt)
      this.syncInlineTags([{ id, markdown: snapshot.markdown }])
      const folds = this.db.prepare('SELECT position FROM heading_folds WHERE pageId=? AND revision=? ORDER BY position')
        .all(id, snapshot.revision)
      const headingFolds = folds.length ? folds.map(row => Number(row.position)) : undefined
      return { ...snapshot, youtubePositions, headingFolds }
    })
  }
  saveHeadingFolds(id: string, revision: string, positions: number[]) {
    return this.run(async () => {
      if (!isId(id) || typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision) ||
          !Array.isArray(positions) || !positions.every(pos => Number.isSafeInteger(pos) && pos >= 0))
        throw Error(t('Estado dos títulos recolhidos inválido.'))
      // A closing tab can finish after a deletion or an external change to the Markdown.
      if (!this.db.prepare("SELECT 1 FROM items WHERE id=? AND kind='page'").get(id)) return
      if (hash(await readFile(this.pagePath(id))) !== revision) return
      this.transaction(() => {
        this.db.prepare('DELETE FROM heading_folds WHERE pageId=?').run(id)
        const insert = this.db.prepare('INSERT INTO heading_folds(pageId,revision,position) VALUES(?,?,?)')
        for (const pos of new Set(positions)) insert.run(id, revision, pos)
      })
    })
  }
  saveYoutubePositions(id: string, changes: Record<string, number>) {
    return this.run(() => {
      if (!isId(id) || !changes || typeof changes !== 'object' || Array.isArray(changes))
        throw Error(t('Posição de vídeo inválida.'))
      const entries = Object.entries(changes)
      if (!entries.every(([key, seconds]) => isYoutubeCardKey(key) &&
        Number.isSafeInteger(seconds) && seconds >= 0)) throw Error(t('Posição de vídeo inválida.'))
      // A final player update can arrive immediately after its page was removed.
      const exists = this.db.prepare(`
        SELECT 1 FROM items WHERE id=? AND kind='page'
        UNION ALL SELECT 1 FROM trash_items WHERE id=? AND kind='page' LIMIT 1
      `)
      if (!entries.length || !exists.get(id, id)) return
      this.transaction(() => {
        const save = this.db.prepare(`
          INSERT INTO youtube_positions(pageId,card,seconds) VALUES(?,?,?)
          ON CONFLICT(pageId,card) DO UPDATE SET seconds=excluded.seconds
        `)
        const clear = this.db.prepare('DELETE FROM youtube_positions WHERE pageId=? AND card=?')
        for (const [key, seconds] of entries) {
          if (seconds > 0) save.run(id, key, seconds)
          else clear.run(id, key)
        }
      })
    })
  }
  protectPage(id: string, markdown: string, revision: string, reason?: 'changed') {
    return this.run(async () => {
      this.page(id)
      // A previous write may have finished while the renderer was clearing a
      // newer, still unsaved edit. This snapshot never replaces the original.
      validateDraft(markdown, revision)
      if (reason !== undefined && reason !== 'changed') throw Error(t('Motivo da cópia inválido.'))
      await this.recovery.protect(id, noteBody(markdown), true, reason)
    })
  }

  checkpointPage(id: string, markdown: string, revision: string) {
    return this.run(async () => {
      const { createdAt } = this.page(id)
      validateDraft(markdown, revision)
      if (!emptyBody(markdown)) await this.recovery.stage(id, withPageDate(markdown, createdAt, this.prefs))
    })
  }

  listRecoveries() {
    return this.run(() => this.recovery.list(this.snapshot()))
  }

  rendererGone() {
    return this.run(() => this.recovery.rendererGone())
  }

  private liveRecovery(id: string) {
    const copy = this.recovery.get(id)
    this.page(copy.pageId)
    return copy
  }

  readRecovery(id: string) {
    return this.run(() => this.recovery.read(this.liveRecovery(id)))
  }

  discardRecovery(id: string) {
    return this.run(() => this.recovery.discard(this.liveRecovery(id)))
  }

  restoreRecovery(id: string) {
    return this.run(async () => {
      const copy = this.liveRecovery(id)
      const original = this.snapshot().find(item => item.id === copy.pageId)!
      const body = await this.recovery.read(copy)
      const suffix = t(' (recuperada)')
      const name = original.name.slice(0, 200 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix
      const created = await this.createItem('page', original.parentId, name, body)
      // The copy remains available if writing or indexing the new note failed.
      await this.recovery.discard(copy).catch(error => console.warn('Limpeza de cópia recuperada pendente.', error))
      return created
    })
  }

  listPageVersions(pageId: string) {
    return this.run(() => {
      this.page(pageId)
      return this.versions.list(pageId, this.prefs)
    })
  }

  readPageVersion(pageId: string, versionId: string) {
    return this.run(async () => {
      this.page(pageId)
      return (await this.versions.read(pageId, versionId)).markdown
    })
  }

  savePageVersion(pageId: string, revision: string, label: string) {
    return this.run(async () => {
      const { path, createdAt } = this.page(pageId)
      const snapshot = pageSnapshot(await readFile(path), createdAt)
      if (snapshot.revision !== revision) throw Error(t('O arquivo mudou no disco. Reabra a nota antes de salvar uma versão.'))
      return this.versions.manual(pageId, snapshot.markdown, label, this.prefs)
    })
  }

  restorePageVersion(pageId: string, versionId: string) {
    return this.run(async () => {
      this.page(pageId)
      const copy = await this.versions.read(pageId, versionId)
      const original = this.snapshot().find(item => item.id === pageId)!
      const suffix = t(' (versão {0})', String(copy.label ?? new Date(copy.createdAt).toLocaleString(getLanguage())))
      const name = original.name.slice(0, 200 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix
      return this.createItem('page', original.parentId, name, copy.markdown, { after: original.position })
    })
  }

  deletePageVersion(pageId: string, versionId: string) {
    return this.run(() => {
      this.page(pageId)
      this.versions.delete(pageId, versionId)
    })
  }

  private warnVersionFailure(error: unknown) {
    if (Date.now() < this.nextVersionWarning) return
    this.nextVersionWarning = Date.now() + 60_000
    console.warn('Falha ao guardar uma versão automática.', error)
    try {
      this.onPageVersionWarning?.(t('Nota salva. Não foi possível guardar a versão anterior no histórico. Confira o espaço disponível.'))
    } catch (warningError) { console.warn('Aviso de histórico indisponível.', warningError) }
  }

  savePage(id: string, markdown: string | null, revision: string, protectPrevious = false) {
    return this.run(async () => {
      this.requireEditable(id)
      if ((markdown !== null && typeof markdown !== 'string') || typeof revision !== 'string' || typeof protectPrevious !== 'boolean')
        throw Error(t('Documento inválido.'))
      const { path, createdAt } = this.page(id)
      let before: Buffer, original: string
      try {
        before = await readFile(path)
        original = utf8.decode(before)
      } catch (error) {
        if (markdown !== null && !emptyBody(markdown))
          await this.recovery.stage(id, withPageDate(markdown, createdAt, this.prefs))
        throw error
      }
      const body = markdown === null ? withoutPageDate(original)
        : (original.startsWith('\uFEFF') ? '\uFEFF' : '') + markdown
      const content = withPageDate(body, createdAt, this.prefs)
      const current = hash(before)
      const next = hash(content)
      function checkRevision(actual: string) {
        if (actual !== revision)
          throw Error(t('O arquivo mudou no disco. Copie suas alterações antes de reabrir a nota.'))
      }
      if (markdown === null) {
        checkRevision(current)
        if (current !== next) await atomicWrite(path, content, async () => checkRevision(hash(await readFile(path))))
        this.syncInlineTags([{ id, markdown: noteBody(body) }])
        return next
      }
      if (current !== next) {
        const clearing = emptyBody(markdown)
        if (clearing || protectPrevious) {
          checkRevision(current)
          await this.recovery.protect(id, noteBody(original), false, clearing ? 'cleared' : 'changed')
        }
        // Stage before the revision check: even a rejected edit can be
        // recovered separately. Recheck the original just before replacing it.
        const draft = await this.recovery.stage(id, content, next)
        checkRevision(current)
        checkRevision(hash(await readFile(path)))
        await this.recovery.commit(draft, path)
      }
      const saved = noteBody(body)
      // Only committed edits belong in history. A failed optional snapshot
      // must never make the renderer retry an already successful write.
      if (current !== next && this.prefs.versionHistoryEnabled) {
        try { await this.versions.automatic(id, noteBody(original), saved, this.prefs) }
        catch (error) { this.warnVersionFailure(error) }
      }
      this.syncInlineTags([{ id, markdown: saved }])
      await this.recovery.saved(id, saved, content === saved ? next : hash(saved))
      if (current !== next) this.scheduleImages(saved, original)
      return next
    })
  }

  private validPageHistory(history: Preferences['lastPageByNotebook']) {
    const visits = Object.entries(history)
    if (!visits.length) return {}
    const pages = this.db.prepare("SELECT id,parentId FROM items WHERE kind='page'").all()
    const owners = new Map(pages.map((page) => [page.id, page.parentId]))
    return Object.fromEntries(visits.filter(([notebook, page]) => owners.get(page) === notebook))
  }
  private existingItemValues<T>(overrides: Record<string, T>, scope: 'page' | 'all' = 'page'): Record<string, T> {
    const entries = Object.entries(overrides)
    if (!entries.length) return {}
    const kind = scope === 'page' ? "AND kind = 'page'" : ''
    const exists = this.db.prepare(`
      SELECT 1 FROM items WHERE id = ? ${kind}
      UNION ALL SELECT 1 FROM trash_items WHERE id = ? ${kind} LIMIT 1
    `)
    return Object.fromEntries(entries.filter(([id]) => exists.get(id, id)))
  }

  private validClosedTabs(prefs: Preferences) {
    if (!prefs.recentlyClosedPageIds.length) return []
    const open = new Set(prefs.openPageIds)
    const page = this.db.prepare("SELECT 1 FROM items WHERE id=? AND kind='page'")
    return prefs.recentlyClosedPageIds.filter((id) => !open.has(id) && page.get(id))
  }

  private activePageIds(ids: string[]) {
    if (!ids.length) return []
    const item = this.db.prepare("SELECT 1 FROM items WHERE id=? AND kind='page'")
    return ids.filter(id => item.get(id))
  }

  private existingPageIds(ids: string[]) {
    // Unlike open tabs, reading mode also follows a note through the trash.
    return Object.keys(this.existingItemValues(Object.fromEntries(ids.map(id => [id, true]))))
  }

  private existingFavorites(entries: Preferences['favorites']) {
    // Keep associations through a trip to the trash, just like library icon colors.
    const targets = Object.fromEntries(entries.flatMap(entry => entry.kind === 'shortcut' ? [[entry.targetId, true]] : []))
    const available = this.existingItemValues(targets, 'all')
    return entries.filter(entry => entry.kind === 'folder' || Object.hasOwn(available, entry.targetId))
  }

  beginTabSession(): Promise<TabSession> {
    return this.run(async () => {
      const { openPageIds, lastPageId, restoreTabsOnStartup } = this.prefs
      // Legacy profiles saved only the active page. A fresh profile's default is the example note.
      const legacyTab = this.hasSavedLastPage && lastPageId ? [lastPageId] : []
      const pageIds = this.activePageIds(openPageIds ?? legacyTab)
      const activePageId = lastPageId && pageIds.includes(lastPageId) ? lastPageId : pageIds[0] ?? null
      if (!restoreTabsOnStartup && (openPageIds?.length !== 0 || lastPageId !== null)) {
        const prefs = { ...this.prefs, openPageIds: [], lastPageId: null }
        await this.writeSettings('preferences', preferenceFiles(prefs).preferences)
        this.commitSettingBackups()
        this.prefs = prefs
      }
      return { pageIds, activePageId }
    })
  }

  shouldConfirmExternalLinks() {
    return this.run(() => this.prefs.confirmExternalLinks)
  }
  backupReminderPreferences() {
    return this.run(() => {
      const { backupSetupReminder, backupSetupMonths, backupDriveReminder, backupDriveMonths } = this.prefs
      return { backupSetupReminder, backupSetupMonths, backupDriveReminder, backupDriveMonths }
    })
  }
  registerProject(path: string) {
    return this.commitFileImport([path], {}).then(result => result.ids[0])
  }
  rememberFileAssociations(changes: Record<string, 'copy' | 'link'>) {
    return this.commitFileImport([], changes).then(result => result.fileAssociations)
  }
  commitFileImport(paths: readonly string[], changes: Record<string, 'copy' | 'link'>) {
    // Merge inside the queue so simultaneous imports keep one another's rules.
    return this.run(async () => {
      const fileAssociations = { ...this.prefs.fileAssociations, ...changes }
      let ids: string[] = []
      const register = () => {
        if (!paths.length) return
        ids = this.transaction(() => {
          const insert = this.db.prepare('INSERT OR IGNORE INTO project_links(id,path) VALUES(?,?)')
          const find = this.db.prepare('SELECT id FROM project_links WHERE path=?')
          return paths.map(path => {
            insert.run(randomUUID(), path)
            return find.get(path)!.id as string
          })
        })
      }
      // A failed settings write must not expose paths in the library. If the
      // transaction itself fails, roll the settings file back with the patch.
      if (Object.keys(changes).length) await this.applyPreferences({ fileAssociations }, register)
      else register()
      return { ids, fileAssociations }
    })
  }
  linkedProject(id: string) {
    return this.run(() => this.db.prepare('SELECT path FROM project_links WHERE id=?').get(id)?.path as string | undefined)
  }
  projectPreferences() {
    return this.run(() => {
      const { projectImport, previewAseprite, fileAssociations } = this.prefs
      return { projectImport, previewAseprite, fileAssociations: { ...fileAssociations } }
    })
  }
  preferences() {
    return this.run(() => {
      this.prefs.lastPageByNotebook = this.validPageHistory(this.prefs.lastPageByNotebook)
      this.prefs.treeIconColors = this.existingItemValues(this.prefs.treeIconColors, 'all')
      this.prefs.linkTargetAliases = this.existingItemValues(this.prefs.linkTargetAliases, 'all')
      this.prefs.calendarDates = this.existingItemValues(this.prefs.calendarDates)
      this.prefs.pageZoomOverrides = this.existingItemValues(this.prefs.pageZoomOverrides)
      this.prefs.pageLayoutOverrides = this.existingItemValues(this.prefs.pageLayoutOverrides)
      this.prefs.pageEmbedOverrides = this.existingItemValues(this.prefs.pageEmbedOverrides)
      this.prefs.expandedYoutubeCards = this.existingItemValues(this.prefs.expandedYoutubeCards)
      this.prefs.readingPositions = this.prefs.rememberReadingPosition ? this.existingItemValues(this.prefs.readingPositions) : {}
      this.prefs.recentlyClosedPageIds = this.validClosedTabs(this.prefs)
      this.prefs.recentItemIds = this.activePageIds(this.prefs.recentItemIds)
      this.prefs.footnoteCopyPageIds = this.activePageIds(this.prefs.footnoteCopyPageIds)
      this.prefs.readOnlyPageIds = this.existingPageIds(this.prefs.readOnlyPageIds)
      this.prefs.favorites = this.existingFavorites(this.prefs.favorites)
      const prefs = structuredClone(this.prefs)
      prefs.pendingNoteLinks = Object.fromEntries(this.db.prepare('SELECT id,name FROM pending_note_links').all()
        .map(row => [String(row.id), String(row.name)]))
      return prefs
    })
  }
  setPreferences(patch: Partial<Preferences>) {
    return this.run(() => this.applyPreferences(patch))
  }
  private async applyPreferences(patch: Partial<Preferences>, commit?: () => void) {
    validatePrefs(patch)
    if (patch.ocrLanguages) {
      const available = await ocrModels(this.root)
      if (!patch.ocrLanguages.every(code => available.includes(code))) throw Error(t('Escolha de um a quatro idiomas instalados.'))
      patch = { ...patch, ocrLanguages: [...patch.ocrLanguages] }
    }
    if (patch.projectImport !== undefined && patch.fileAssociations === undefined)
      patch = { ...patch, fileAssociations: { ...this.prefs.fileAssociations, ...projectAssociations(patch.projectImport) } }
    // An explicit width from a caller predating width modes is a fixed width.
    if (patch.pageWidth !== undefined && patch.pageWidthMode === undefined)
      patch = { ...patch, pageWidthMode: 'fixed' }
    // A full preference save can carry stale reservations. Only the database
    // grants permission to materialize a specific UUID in pages/.
    const prefs = { ...this.prefs, ...patch, pendingNoteLinks: {} }
    if (patch.fileAssociations) prefs.fileAssociations = { ...patch.fileAssociations }
    if (patch.listFormat) prefs.listFormat = expandBulletLevels(patch.listFormat)
    if (patch.recentTextColors) prefs.recentTextColors = patch.recentTextColors.map(color => color.toLowerCase())
    if (patch.markdownTyping) prefs.markdownTyping = { ...this.prefs.markdownTyping, ...patch.markdownTyping }
    prefs.lastPageByNotebook = this.validPageHistory(prefs.lastPageByNotebook)
    if (patch.treeIconColors) prefs.treeIconColors = this.existingItemValues(prefs.treeIconColors, 'all')
    if (patch.linkTargetAliases) prefs.linkTargetAliases = this.existingItemValues(prefs.linkTargetAliases, 'all')
    if (patch.calendarDates) prefs.calendarDates = this.existingItemValues(patch.calendarDates)
    prefs.pageZoomOverrides = this.existingItemValues(prefs.pageZoomOverrides)
    prefs.pageLayoutOverrides = this.existingItemValues(prefs.pageLayoutOverrides)
    if (patch.pageEmbedOverrides) prefs.pageEmbedOverrides = this.existingItemValues(patch.pageEmbedOverrides)
    prefs.expandedYoutubeCards = this.existingItemValues(prefs.expandedYoutubeCards)
    prefs.readingPositions = prefs.rememberReadingPosition ? this.existingItemValues(prefs.readingPositions) : {}
    prefs.recentlyClosedPageIds = this.validClosedTabs(prefs)
    if (patch.recentItemIds) prefs.recentItemIds = this.activePageIds(patch.recentItemIds)
    if (patch.footnoteCopyPageIds) prefs.footnoteCopyPageIds = this.activePageIds(patch.footnoteCopyPageIds)
    if (patch.readOnlyPageIds) prefs.readOnlyPageIds = this.existingPageIds(patch.readOnlyPageIds)
    if (patch.favorites) prefs.favorites = this.existingFavorites(patch.favorites)
    const next = preferenceFiles(prefs)
    const keys = Object.keys(patch) as (keyof Preferences)[]
    const written: PreferenceFile[] = []
    try {
      for (const name of [...sidecars, 'preferences'] as const) {
        const changed = keys.some(key => Object.hasOwn(next[name], key) &&
          (name === 'preferences' || prefs[key] !== this.prefs[key]))
        if (!changed) continue
        await this.writeSettings(name, next[name])
        written.push(name)
      }
      if (prefs.versionStorageMB !== this.prefs.versionStorageMB || prefs.versionRetentionDays !== this.prefs.versionRetentionDays)
        this.versions.prune(prefs)
      commit?.()
    } catch (error) {
      const previous = preferenceFiles(this.prefs)
      try {
        for (const name of written.reverse()) await this.writeSettings(name, previous[name])
      } finally {
        this.settingChanges.clear()
      }
      throw error
    }
    if (written.length) this.commitSettingBackups()
    const resetOcr = prefs.enableImageOCR !== this.prefs.enableImageOCR || prefs.enablePdfOCR !== this.prefs.enablePdfOCR ||
      (prefs.enablePdfOCR && prefs.previewPdf !== this.prefs.previewPdf) ||
      prefs.autoImageOCR !== this.prefs.autoImageOCR || prefs.ocrLanguages.join('+') !== this.prefs.ocrLanguages.join('+')
    this.prefs = prefs
    if (patch.lastPageId !== undefined) this.hasSavedLastPage = true
    if (resetOcr && this.imageOCR) {
      this.imageOCR.close()
      this.imageOCR = undefined
    }
  }
  async getBounds(): Promise<WindowBounds> {
    return this.run(async () => {
      let bounds = { width: 1320, height: 840 }
      try {
        await this.readSettings('window', data => {
          const b = JSON.parse(data)
          if (!validBounds(b)) throw Error(t('Posição da janela inválida.'))
          bounds = b
        })
        this.commitSettingBackups()
      } catch (error) { console.warn(t('Falha ao ler a posição da janela.'), error) }
      return bounds
    })
  }
  saveBounds(bounds: WindowBounds) {
    return this.run(async () => {
      if (!validBounds(bounds)) throw Error(t('Posição da janela inválida.'))
      await this.writeSettings('window', bounds)
      this.commitSettingBackups()
    })
  }
  async importImage(source: ImageImportSource, fetchImage?: FetchImage) {
    const { bytes, ext, alt } = await readImageSource(source, fetchImage)
    return { src: await storeAsset(this.root, ext, bytes), alt }
  }
}
