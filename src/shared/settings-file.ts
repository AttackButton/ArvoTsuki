import type { Preferences } from './api'
import { executableName } from './branding'

export const settingsFileName = executableName + '-settings.json'

// Explicit opt-in. A new preference may contain note IDs, paths, text or
// permissions. Keep those in the full library backup, never in a portable file.
export const settingsGroups = {
  appearance: [
    'language', 'theme', 'nightMode', 'nightPreserveImages', 'nightMonochrome', 'nightScope',
    'panelWidth', 'panelCollapsed', 'pageAlignment', 'pageWidth', 'pageWidthMode', 'lineHeight',
    'pageZoom', 'fontFamily', 'fontSize', 'hidePageHeader', 'showPageName', 'showPageDate',
    'showPagePath', 'showPageTags', 'pageDateFormat', 'highlightCurrentPage', 'showCurrentPageIcon',
    'autoHideLibraryScrollbars', 'autoHideHorizontalScrollbars', 'treeIconStyle', 'showPageOutline',
    'showHeadingFoldControls', 'foldControlsOnHover',
    'restoreTabsOnStartup', 'showTabCount', 'tabCountMode', 'splitColors',
    'splitGlyphs', 'splitFirstColor', 'showSelectionIndicator', 'colorTabGroups', 'tabGroupBasis',
    'showRecentItemPaths', 'leafPagesCollapsed', 'showActionNotices', 'showLinkCounts', 'showTagCounts',
    'tagStyle', 'linkCountMode', 'linkColors', 'searchScope',
  ],
  editing: [
    'tableColorPalette', 'showTableExpandButtons', 'showMoveHandles', 'autoLinkWebUrls',
    'linkSuggestionsExplicit', 'linkSuggestionsProse', 'reviewLinksOnRename', 'typedTags', 'linkNoteFolder',
    'confirmPendingNoteCreation',
    'includePageDateInMarkdown', 'markdownTyping', 'markdownTrimSpaces', 'enableFootnotes', 'enableMath',
    'includeListDescendants', 'listMarkersByLevel', 'autoRenumberFollowing', 'applyNumericMarkerFormatToFollowing',
    'preventHeadingLeadingSpaces', 'preventBulletLeadingSpaces', 'preventNumberLeadingSpaces',
    'listFormat', 'taskCheckboxPosition', 'taskCheckboxShape', 'taskMarkerReplacement', 'lastHighlight',
  ],
  shortcuts: ['shortcuts'],
  media: [
    'enableConversationImport', 'includeImageSourceLink', 'showSelectedImageInfo',
    'showImageOccurrences', 'showVideoOccurrences', 'showAudioOccurrences',
    'localAnimationMode', 'localMediaMode', 'rememberMediaSpeed', 'mediaFrameKeys', 'mediaFrameWheel', 'showLocalVideoThumbnails',
    'showOpenMediaInDefaultApp', 'previewPdf', 'pdfColors', 'pdfResume', 'pdfExpand', 'pdfSelectionLinks',
    'showPdfOccurrences', 'previewMarkdown',
    // Permission to auto-save linked originals stays in its library.
    'markdownAutoEdit', 'previewText', 'previewAseprite', 'projectImport', 'fileAssociations', 'storageIndicators', 'pastePdfCards',
    'includeYoutubeSourceLink', 'keepPdfOpen', 'keepVideoPlaying', 'keepAnimationPlaying',
  ],
  ocr: [
    'enableImageOCR', 'enablePdfOCR', 'autoImageOCR', 'ocrLanguages', 'ocrReadingOrder', 'ocrCompactTable',
    'ocrBulletPerParagraph', 'ocrBlankLine', 'ocrPreserveLines', 'ocrListMode', 'highlightOcrTitles',
    'highlightOcrParagraphs', 'ocrTableHighlight',
  ],
  plugins: ['plugins'],
  reminders: ['backupSetupReminder', 'backupSetupMonths', 'backupDriveReminder', 'backupDriveMonths'],
  external: [
    'webAnimationMode', 'webMediaMode', 'showWebVideoThumbnails', 'openLinksOnClick', 'confirmExternalLinks',
    'downloadConversationImages', 'pasteWebsiteCards', 'pasteYoutubeCards', 'fetchYoutubeTitleOnInsert', 'resumeYoutubeOnReturn',
    'keepWebsiteOpen', 'keepYoutubePlaying', 'playAnimationsOnOpen',
  ],
  history: [
    'useTrash', 'confirmTrashNotebooks', 'confirmTrashMultiplePages', 'confirmTrashSinglePage',
    'confirmTableDeletion', 'confirmMediaDeletion', 'confirmSingleMediaDeletion', 'confirmMoveMultiple',
    'pdfConfirmDelete', 'rememberReadingPosition', 'versionHistoryEnabled', 'versionIntervalMinutes',
    'versionRetentionDays', 'versionStorageMB',
  ],
} as const satisfies Record<string, readonly (keyof Preferences)[]>

export type SettingsGroup = keyof typeof settingsGroups
type SettingsKey = (typeof settingsGroups)[SettingsGroup][number]
export type PortableSettings = Partial<Pick<Preferences, SettingsKey>>
export interface SettingsImport {
  settings: PortableSettings
  missingOcrLanguages: boolean
}

export function portableSettings(prefs: Partial<Preferences>): PortableSettings {
  const result: PortableSettings = {}
  for (const keys of Object.values(settingsGroups)) {
    for (const key of keys) {
      if (!Object.hasOwn(prefs, key)) continue
      if (key === 'plugins') {
        result.plugins = Object.fromEntries(Object.entries(prefs.plugins!).filter(([, p]) => p.fingerprint === 'builtin'))
      } else if (key !== 'linkNoteFolder' || ['current', 'after', 'root'].includes(prefs.linkNoteFolder!)) {
        Object.assign(result, { [key]: prefs[key] })
      }
    }
  }
  return result
}
