import { baseLanguage, isLanguage, t } from '../src/i18n'
import { validPluginPreferences } from '../src/shared/plugins'
import { MAX_RECENT_ITEMS, MAX_RECENTLY_CLOSED_TABS, type Preferences } from '../src/shared/api'
import { expanded, firstPage } from './example'
import { readingLayout } from '../src/shared/reading-layout'
import { versionOptions } from '../src/shared/version-preferences'
import { defaultMarkdownTrimSpaces, defaultMarkdownTyping, inlineMarkKeys } from '../src/shared/markdown-typing'
import { STANDARD_LIST_FORMAT, isListFormat } from '../src/shared/list-format'
import { defaultPageDateFormat, isPageDateFormat } from '../src/shared/page-date'
import { DEFAULT_TABLE_PALETTE, isTableColorPalette } from '../src/shared/table-colors'
import { validRecentTextColors } from '../src/shared/text-colors'
import { isLibraryId as isId } from '../src/shared/note-link'
import { validFavorites } from '../src/shared/favorites'
import { defaultFileAssociations, normalizeExtension } from '../src/shared/file-associations'
import { defaultLinkColors, validLinkColors } from '../src/shared/link-colors'
import { defaultSplitColor } from '../src/shared/split-preferences'
import { defaultPdfColors } from '../src/shared/pdf-preferences'
import { defaultOcrLanguages, isOcrLanguageList } from '../src/shared/ocr-models'
import { isItemName } from '../src/shared/tree'
import { isYoutubeCardKey } from '../src/shared/web-media'
export { isId }

export interface WindowBounds {
  x?: number
  y?: number
  width: number
  height: number
  maximized?: boolean
}

export const defaults: Preferences = {
  language: baseLanguage,
  plugins: {},
  calendarDates: {},
  tableColorPalette: DEFAULT_TABLE_PALETTE,
  confirmTableDeletion: true,
  showTableExpandButtons: true,
  showMoveHandles: true,
  confirmMediaDeletion: true,
  confirmSingleMediaDeletion: true,
  recentTextColors: [],
  hidePageHeader: false,
  showPageName: true,
  showPageDate: true,
  showPagePath: false,
  showPageTags: true,
  openLinksOnClick: false,
  autoLinkWebUrls: true,
  confirmExternalLinks: false,
  linkSuggestionsExplicit: true,
  linkSuggestionsProse: false,
  reviewLinksOnRename: true,
  showLinkCounts: true,
  showTagCounts: true,
  tagStyle: 'neutral',
  searchScope: 'page',
  typedTags: 'inline',
  linkCountMode: 'destination',
  linkColors: defaultLinkColors,
  linkTargetAliases: {},
  linkNoteFolder: 'current',
  confirmPendingNoteCreation: true,
  pendingNoteLinks: {},
  enableConversationImport: false,
  enableImageOCR: false,
  enablePdfOCR: false,
  autoImageOCR: false,
  highlightOcrTitles: false,
  highlightOcrParagraphs: true,
  ocrTableHighlight: 'cell',
  ocrReadingOrder: 'columns',
  ocrCompactTable: false,
  ocrBulletPerParagraph: true,
  ocrBlankLine: true,
  ocrPreserveLines: false,
  ocrListMode: 'literal',
  ocrLanguages: defaultOcrLanguages,
  downloadConversationImages: false,
  includeImageSourceLink: false,
  localAnimationMode: 'auto',
  webAnimationMode: 'click',
  localMediaMode: 'click',
  webMediaMode: 'click',
  rememberMediaSpeed: false,
  mediaFrameKeys: 'brackets',
  mediaFrameWheel: 'off',
  showLocalVideoThumbnails: true,
  showWebVideoThumbnails: false,
  showOpenMediaInDefaultApp: true,
  showSelectedImageInfo: false,
  showImageOccurrences: true,
  showVideoOccurrences: true,
  showAudioOccurrences: true,
  previewPdf: true,
  pdfColors: defaultPdfColors,
  pdfConfirmDelete: false,
  pdfSelectionLinks: false,
  showPdfOccurrences: true,
  pdfResume: true,
  pdfExpand: false,
  previewMarkdown: true,
  markdownAutoEdit: true,
  markdownAutoSaveLinked: false,
  previewText: true,
  previewAseprite: true,
  projectImport: 'ask',
  fileAssociations: defaultFileAssociations(),
  storageIndicators: 'external',
  pasteWebsiteCards: false,
  pastePdfCards: true,
  pageEmbedOverrides: {},
  pasteYoutubeCards: true,
  fetchYoutubeTitleOnInsert: true,
  includeYoutubeSourceLink: false,
  resumeYoutubeOnReturn: false,
  keepPdfOpen: true,
  keepWebsiteOpen: true,
  keepVideoPlaying: true,
  keepYoutubePlaying: true,
  keepAnimationPlaying: true,
  playAnimationsOnOpen: false,
  expandedYoutubeCards: {},
  readOnlyPageIds: [],
  nightMode: false,
  nightPreserveImages: true,
  nightMonochrome: false,
  nightScope: 'all',
  rememberReadingPosition: true,
  readingPositions: {},
  includePageDateInMarkdown: false,
  pageDateFormat: defaultPageDateFormat,
  markdownTyping: defaultMarkdownTyping,
  markdownTrimSpaces: defaultMarkdownTrimSpaces,
  pageAlignment: 'center',
  lineHeight: readingLayout.lineHeight.initial,
  pageWidth: readingLayout.pageWidth.initial,
  pageWidthMode: 'fixed',
  pageLayoutOverrides: {},
  pageZoom: readingLayout.pageZoom.initial,
  pageZoomOverrides: {},
  highlightCurrentPage: true,
  showCurrentPageIcon: true,
  autoHideLibraryScrollbars: true,
  autoHideHorizontalScrollbars: true,
  treeIconStyle: 'classic',
  treeIconColors: {},
  showPageOutline: true,
  showHeadingFoldControls: true,
  foldControlsOnHover: true,
  enableFootnotes: true,
  enableMath: true,
  footnoteCopyPageIds: [],
  restoreTabsOnStartup: true,
  showTabCount: true,
  tabCountMode: 'auto',
  splitColors: true,
  splitGlyphs: true,
  splitFirstColor: defaultSplitColor,
  showSelectionIndicator: true,
  openPageIds: null,
  colorTabGroups: false,
  tabGroupBasis: 'parent',
  recentlyClosedPageIds: [],
  recentItemIds: [],
  showRecentItemPaths: false,
  favorites: [],
  includeListDescendants: true,
  listMarkersByLevel: true,
  autoRenumberFollowing: true,
  preventHeadingLeadingSpaces: false,
  preventBulletLeadingSpaces: false,
  preventNumberLeadingSpaces: false,
  applyNumericMarkerFormatToFollowing: false,
  listFormat: STANDARD_LIST_FORMAT,
  taskCheckboxPosition: 'after',
  taskCheckboxShape: 'square',
  taskMarkerReplacement: 'bullets',
  leafPagesCollapsed: false,
  confirmMoveMultiple: true,
  showActionNotices: true,
  versionHistoryEnabled: true,
  versionIntervalMinutes: 5,
  versionRetentionDays: 90,
  versionStorageMB: 256,
  backupSetupReminder: true,
  backupSetupMonths: 'auto',
  backupDriveReminder: true,
  backupDriveMonths: 12,
  useTrash: true,
  confirmTrashNotebooks: true,
  confirmTrashMultiplePages: true,
  confirmTrashSinglePage: false,
  theme: 'dark',
  panelWidth: 268,
  panelCollapsed: false,
  expanded,
  collapsedNotebooks: [],
  lastPageId: firstPage,
  previousPageId: null,
  lastPageByNotebook: {},
  lastHighlight: '#ffe082',
  fontFamily: 'Inter',
  fontSize: 12,
  shortcuts: {},
}

const finiteInRange = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const isPageAlignment = (value: unknown) => value === 'left' || value === 'center' || value === 'right'
const isPageWidth = (value: unknown) =>
  Number.isInteger(value) && finiteInRange(value, readingLayout.pageWidth.min, readingLayout.pageWidth.max)
const isPageWidthMode = (value: unknown) => value === 'fixed' || value === 'full' || value === 'auto'
function isPageLayout(value: unknown) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 3 &&
    'pageAlignment' in value && isPageAlignment(value.pageAlignment) &&
    'pageWidth' in value && isPageWidth(value.pageWidth) &&
    'pageWidthMode' in value && isPageWidthMode(value.pageWidthMode)
}
const isPageZoom = (value: unknown) =>
  typeof value === 'number' && value >= readingLayout.pageZoom.min && value <= readingLayout.pageZoom.max &&
  (value - readingLayout.pageZoom.min) % readingLayout.pageZoom.step === 0
const shortString = (v: unknown) => typeof v === 'string' && v.length <= 128
const isPlaybackMode = (v: unknown) => v === 'auto' || v === 'click' || v === 'file'
const isImportMode = (v: unknown) => v === 'ask' || v === 'link' || v === 'copy'
const uniqueIds = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(isId) && new Set(v).size === v.length
function itemMap(value: unknown, valid: (entry: unknown) => boolean) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([id, entry]) => isId(id) && valid(entry))
}
function validCalendarDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  // UTC round-trip rejects normalized dates such as 2026-02-29 without shifting the local day.
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
function validReadingPosition(value: unknown) {
  if (!value || typeof value !== 'object' || !('top' in value) || !('left' in value) ||
      !finiteInRange(value.top, 0, Number.MAX_SAFE_INTEGER) || !finiteInRange(value.left, 0, Number.MAX_SAFE_INTEGER)) return false
  if (!('anchor' in value)) return true
  const anchor = value.anchor
  return !!anchor && typeof anchor === 'object' &&
    'pos' in anchor && Number.isSafeInteger(anchor.pos) && Number(anchor.pos) >= 0 &&
    'offset' in anchor && typeof anchor.offset === 'number' && Number.isFinite(anchor.offset) &&
    'revision' in anchor && typeof anchor.revision === 'string' && /^[a-f0-9]{64}$/.test(anchor.revision)
}

// Only migrate saved data. New IPC requests and malformed values must still fail validation.
export function removeLegacyListFoldControl(saved: Partial<Preferences> & { showListFoldControls?: unknown }) {
  if (typeof saved.showListFoldControls !== 'boolean') return false
  delete saved.showListFoldControls
  return true
}

export function validatePrefs(patch: Partial<Preferences>) {
  if (!patch || Array.isArray(patch) || typeof patch !== 'object') throw Error(t('Preferências inválidas.'))
  const checks: Record<keyof Preferences, (value: unknown) => boolean> = {
    language: isLanguage,
    plugins: validPluginPreferences,
    calendarDates: v => itemMap(v, validCalendarDate),
    tableColorPalette: isTableColorPalette,
    confirmTableDeletion: v => typeof v === 'boolean',
    showTableExpandButtons: v => typeof v === 'boolean',
    showMoveHandles: v => typeof v === 'boolean',
    confirmMediaDeletion: v => typeof v === 'boolean',
    confirmSingleMediaDeletion: v => typeof v === 'boolean',
    recentTextColors: validRecentTextColors,
    hidePageHeader: (v) => typeof v === 'boolean',
    showPageName: (v) => typeof v === 'boolean',
    showPageDate: (v) => typeof v === 'boolean',
    showPagePath: (v) => typeof v === 'boolean',
    showPageTags: (v) => typeof v === 'boolean',
    openLinksOnClick: (v) => typeof v === 'boolean',
    autoLinkWebUrls: v => typeof v === 'boolean',
    confirmExternalLinks: v => typeof v === 'boolean',
    linkSuggestionsExplicit: v => typeof v === 'boolean',
    linkSuggestionsProse: v => typeof v === 'boolean',
    reviewLinksOnRename: v => typeof v === 'boolean',
    showLinkCounts: v => typeof v === 'boolean',
    showTagCounts: v => typeof v === 'boolean',
    tagStyle: v => v === 'neutral' || v === 'colored' || v === 'outlined',
    searchScope: v => v === 'page' || v === 'library',
    typedTags: v => v === 'inline' || v === 'header' || v === 'off',
    linkCountMode: v => v === 'destination' || v === 'library',
    linkColors: validLinkColors,
    linkNoteFolder: v => v === 'current' || v === 'after' || v === 'root' || isId(v),
    confirmPendingNoteCreation: v => typeof v === 'boolean',
    pendingNoteLinks: v => itemMap(v, isItemName),
    linkTargetAliases: v => itemMap(v, names => Array.isArray(names) &&
      names.every(name => typeof name === 'string' && !!name.trim()) && new Set(names).size === names.length),
    enableConversationImport: (v) => typeof v === 'boolean',
    enableImageOCR: (v) => typeof v === 'boolean',
    enablePdfOCR: (v) => typeof v === 'boolean',
    autoImageOCR: (v) => typeof v === 'boolean',
    highlightOcrTitles: (v) => typeof v === 'boolean',
    highlightOcrParagraphs: (v) => typeof v === 'boolean',
    ocrTableHighlight: v => v === 'cell' || v === 'text' || v === 'both',
    ocrReadingOrder: v => v === 'columns' || v === 'rows' || v === 'table',
    ocrCompactTable: v => typeof v === 'boolean',
    ocrBulletPerParagraph: v => typeof v === 'boolean',
    ocrBlankLine: v => typeof v === 'boolean',
    ocrPreserveLines: v => typeof v === 'boolean',
    ocrListMode: v => v === 'literal' || v === 'native' || v === 'remove',
    ocrLanguages: isOcrLanguageList,
    downloadConversationImages: (v) => typeof v === 'boolean',
    includeImageSourceLink: (v) => typeof v === 'boolean',
    localAnimationMode: isPlaybackMode,
    webAnimationMode: isPlaybackMode,
    localMediaMode: isPlaybackMode,
    webMediaMode: isPlaybackMode,
    rememberMediaSpeed: v => typeof v === 'boolean',
    mediaFrameKeys: v => v === 'brackets' || v === 'auto' || v === 'shift' || v === 'punctuation' || v === 'off',
    mediaFrameWheel: v => v === 'off' || v === 'normal' || v === 'inverted',
    showLocalVideoThumbnails: (v) => typeof v === 'boolean',
    showWebVideoThumbnails: (v) => typeof v === 'boolean',
    showOpenMediaInDefaultApp: (v) => typeof v === 'boolean',
    showSelectedImageInfo: (v) => typeof v === 'boolean',
    showImageOccurrences: v => typeof v === 'boolean',
    showVideoOccurrences: v => typeof v === 'boolean',
    showAudioOccurrences: v => typeof v === 'boolean',
    previewPdf: (v) => typeof v === 'boolean',
    pdfColors: v => Array.isArray(v) && v.length === defaultPdfColors.length &&
      [...v].every(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)),
    pdfConfirmDelete: v => typeof v === 'boolean',
    pdfSelectionLinks: v => typeof v === 'boolean',
    showPdfOccurrences: v => typeof v === 'boolean',
    pdfResume: v => typeof v === 'boolean',
    pdfExpand: v => typeof v === 'boolean',
    previewMarkdown: (v) => typeof v === 'boolean',
    markdownAutoEdit: v => typeof v === 'boolean',
    markdownAutoSaveLinked: v => typeof v === 'boolean',
    previewText: (v) => typeof v === 'boolean',
    previewAseprite: v => typeof v === 'boolean',
    projectImport: isImportMode,
    fileAssociations: v => !!v && typeof v === 'object' && Object.prototype.toString.call(v) === '[object Object]' &&
      Object.entries(v).every(([ext, mode]) => normalizeExtension(ext) === ext && isImportMode(mode)),
    storageIndicators: v => v === 'always' || v === 'external' || v === 'hover' || v === 'hidden',
    pasteWebsiteCards: v => typeof v === 'boolean',
    pastePdfCards: v => typeof v === 'boolean',
    pageEmbedOverrides: v => itemMap(v, entry => !!entry && typeof entry === 'object' && !Array.isArray(entry) &&
      Object.entries(entry).every(([key, flag]) =>
        (key === 'pasteWebsiteCards' || key === 'pastePdfCards') && typeof flag === 'boolean')),
    pasteYoutubeCards: (v) => typeof v === 'boolean',
    fetchYoutubeTitleOnInsert: v => typeof v === 'boolean',
    includeYoutubeSourceLink: (v) => typeof v === 'boolean',
    resumeYoutubeOnReturn: (v) => typeof v === 'boolean',
    keepPdfOpen: v => typeof v === 'boolean',
    keepWebsiteOpen: v => typeof v === 'boolean',
    keepVideoPlaying: v => typeof v === 'boolean',
    keepYoutubePlaying: v => typeof v === 'boolean',
    keepAnimationPlaying: v => typeof v === 'boolean',
    playAnimationsOnOpen: v => typeof v === 'boolean',
    expandedYoutubeCards: v => itemMap(v, isYoutubeCardKey),
    readOnlyPageIds: uniqueIds,
    nightMode: v => typeof v === 'boolean',
    nightPreserveImages: v => typeof v === 'boolean',
    nightMonochrome: v => typeof v === 'boolean',
    nightScope: v => v === 'all' || v === 'pdf' || v === 'notes',
    rememberReadingPosition: v => typeof v === 'boolean',
    readingPositions: v => itemMap(v, validReadingPosition),
    includePageDateInMarkdown: (v) => typeof v === 'boolean',
    pageDateFormat: isPageDateFormat,
    markdownTyping: (v) =>
      v !== null && typeof v === 'object' && !Array.isArray(v) &&
      Object.entries(v).every(([key, flag]) => Object.hasOwn(defaultMarkdownTyping, key) && typeof flag === 'boolean'),
    markdownTrimSpaces: v => v !== null && typeof v === 'object' && !Array.isArray(v) &&
      Object.keys(v).length === inlineMarkKeys.length && inlineMarkKeys.every(key =>
        Object.hasOwn(v, key) && typeof (v as Record<string, unknown>)[key] === 'boolean'),
    pageAlignment: isPageAlignment,
    lineHeight: (v) => finiteInRange(v, readingLayout.lineHeight.min, readingLayout.lineHeight.max),
    pageWidth: isPageWidth,
    pageWidthMode: isPageWidthMode,
    pageLayoutOverrides: v => Object.prototype.toString.call(v) === '[object Object]' && itemMap(v, isPageLayout),
    pageZoom: isPageZoom,
    pageZoomOverrides: v => itemMap(v, isPageZoom),
    highlightCurrentPage: (v) => typeof v === 'boolean',
    showCurrentPageIcon: (v) => typeof v === 'boolean',
    autoHideLibraryScrollbars: (v) => typeof v === 'boolean',
    autoHideHorizontalScrollbars: (v) => typeof v === 'boolean',
    treeIconStyle: (v) => v === 'classic' || v === 'folders',
    treeIconColors: (v) => itemMap(v, color => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)),
    showPageOutline: (v) => typeof v === 'boolean',
    showHeadingFoldControls: (v) => typeof v === 'boolean',
    foldControlsOnHover: (v) => typeof v === 'boolean',
    enableFootnotes: (v) => typeof v === 'boolean',
    enableMath: (v) => typeof v === 'boolean',
    footnoteCopyPageIds: uniqueIds,
    restoreTabsOnStartup: (v) => typeof v === 'boolean',
    showTabCount: (v) => typeof v === 'boolean',
    tabCountMode: (v) => v === 'always' || v === 'auto' || v === 'temporary',
    splitColors: (v) => typeof v === 'boolean',
    splitGlyphs: (v) => typeof v === 'boolean',
    splitFirstColor: (v) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v),
    showSelectionIndicator: (v) => typeof v === 'boolean',
    openPageIds: (v) => v === null || uniqueIds(v),
    colorTabGroups: (v) => typeof v === 'boolean',
    tabGroupBasis: (v) => v === 'parent' || v === 'root',
    recentlyClosedPageIds: (v) => uniqueIds(v) && v.length <= MAX_RECENTLY_CLOSED_TABS,
    recentItemIds: (v) => uniqueIds(v) && v.length <= MAX_RECENT_ITEMS,
    favorites: validFavorites,
    showRecentItemPaths: (v) => typeof v === 'boolean',
    includeListDescendants: (v) => typeof v === 'boolean',
    listMarkersByLevel: (v) => typeof v === 'boolean',
    autoRenumberFollowing: (v) => typeof v === 'boolean',
    preventHeadingLeadingSpaces: (v) => typeof v === 'boolean',
    preventBulletLeadingSpaces: (v) => typeof v === 'boolean',
    preventNumberLeadingSpaces: (v) => typeof v === 'boolean',
    applyNumericMarkerFormatToFollowing: (v) => typeof v === 'boolean',
    listFormat: isListFormat,
    taskCheckboxPosition: (v) => v === 'after' || v === 'before',
    taskCheckboxShape: (v) => v === 'square' || v === 'circle',
    taskMarkerReplacement: (v) => v === 'bullets' || v === 'all' || v === 'none',
    leafPagesCollapsed: (v) => typeof v === 'boolean',
    confirmMoveMultiple: (v) => typeof v === 'boolean',
    showActionNotices: (v) => typeof v === 'boolean',
    versionHistoryEnabled: v => typeof v === 'boolean',
    versionIntervalMinutes: v => versionOptions.versionIntervalMinutes.some(option => option === v),
    versionRetentionDays: v => versionOptions.versionRetentionDays.some(option => option === v),
    versionStorageMB: v => versionOptions.versionStorageMB.some(option => option === v),
    backupSetupReminder: v => typeof v === 'boolean',
    backupSetupMonths: v => v === 'auto' || v === 2 || v === 6 || v === 12,
    backupDriveReminder: v => typeof v === 'boolean',
    backupDriveMonths: v => v === 6 || v === 12,
    useTrash: (v) => typeof v === 'boolean',
    confirmTrashNotebooks: (v) => typeof v === 'boolean',
    confirmTrashMultiplePages: (v) => typeof v === 'boolean',
    confirmTrashSinglePage: (v) => typeof v === 'boolean',
    theme: (v) => v === 'dark' || v === 'light',
    panelWidth: (v) => finiteInRange(v, 120, 1500),
    panelCollapsed: (v) => typeof v === 'boolean',
    expanded: (v) => Array.isArray(v) && v.every(isId),
    collapsedNotebooks: (v) => Array.isArray(v) && v.every(isId),
    lastPageId: (v) => v === null || isId(v),
    previousPageId: (v) => v === null || isId(v),
    lastPageByNotebook: (v) =>
      !!v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      Object.entries(v).every(([notebook, page]) => isId(notebook) && isId(page)),
    lastHighlight: (v) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v),
    fontFamily: shortString,
    fontSize: (v) => finiteInRange(v, 8, 72),
    shortcuts: (v) =>
      !!v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      Object.entries(v).every(
        ([key, val]) => /^[A-Za-z][A-Za-z0-9.-]{0,63}$/.test(key) && shortString(val),
      ),
  }
  for (const [key, val] of Object.entries(patch)) {
    if (!Object.hasOwn(checks, key) || !checks[key as keyof Preferences](val)) {
      throw Error(t('Preferência inválida: {0}', key))
    }
  }
}
