import { getLanguage, plural, t } from '../i18n'
import { languages, type Language } from '../i18n/languages'
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Keyboard } from 'lucide-react'
import { FootnoteShortcut, ShortcutDialog } from './ShortcutDialog'
import { FONT_FAMILIES, FONT_SIZES } from '../editor/schema'
import { youtubeId } from '../shared/web-media'
import { useYoutubeTitle, type YoutubeTitleApi } from './YoutubeTitleDialog'
import type { PlaybackMode, Preferences, SiblingDirection, TreeItem } from '../shared/api'
import { inlineMarkKeys, markdownKeys, markdownShortcuts } from '../shared/markdown-typing'
import { formatPageDate, pageDateParts, type PageDateFormat } from '../shared/page-date'
import { namesakeLabels, selectionRoots, validateMoveMany } from '../shared/tree'
import { versionOptions } from '../shared/version-preferences'
import { describeItems, itemPathLabel, notebookPath, trail, type DropMode } from './Library'
import { Dialog } from './Controls'
import { ReadingSlider } from './ReadingLayout'
import { PageWidthOptions } from './PageLayoutPanel'
import { ListFormatFields } from './ListFormatting'
import { taskShapes } from './TaskCheckboxAction'
import { TagChip } from './TagChip'
import { TAG_COLORS } from '../shared/tags'
import { PluginFields, type PluginManager } from './PluginPreferences'
import { PreferenceSearch } from './PreferenceSearch'
import { SettingsFile, type SettingsApi } from './SettingsFile'
import type { PortableSettings, SettingsImport } from '../shared/settings-file'
import { FileAssociations } from './FileAssociations'
import { OcrPreferences, type OcrApi, type OcrOptions } from './OcrPreferences'
import { leadingSpaceOptions, nightOptions, nightScopeLabels, nightScopes, preferenceFields as fields, tagStyleOptions } from './palette-preferences'
import { tabCountOptions, type TabCountChoice } from './tab-count'
import './page-date-preferences.css'
import { defaultLinkColors } from '../shared/link-colors'
import { defaultSplitColor } from '../shared/split-preferences'
import { defaultPdfColors } from '../shared/pdf-preferences'
import { linkModifier } from '../editor/link-availability'

export type Form =
  | { type: 'createNotebook'; parent: string | null }
  | { type: 'rename'; item: TreeItem }
  | { type: 'delete'; targets: TreeItem[]; useTrash: boolean }
  | { type: 'move'; targets: TreeItem[] }
  | { type: 'confirmStep'; direction: SiblingDirection; targets: TreeItem[]; coveredCount: number }
  | {
      type: 'confirmMove'
      dropMode?: DropMode
      targets: TreeItem[]
      parent: string | null
      index: number
      coveredCount: number
      reorder: boolean
    }
  | { type: 'video' | 'webImage' }
  | { type: 'preferences'; pluginsOpen?: boolean; initialQuery?: string; backupSettings?: SettingsImport }
type DeletionPreferences = Pick<
  Preferences,
  'useTrash' | 'confirmTrashNotebooks' | 'confirmTrashMultiplePages' | 'confirmTrashSinglePage'
>
export interface DialogValues {
  term: string
  videoTitle: string
  videoTitleRequested: boolean
  preferences: DeletionPreferences & Pick<
    Preferences,
    | 'language' | 'plugins' | 'fontSize' | 'fontFamily' | 'confirmMoveMultiple' | 'showActionNotices' | 'pageAlignment'
    | 'versionHistoryEnabled' | 'versionIntervalMinutes' | 'versionRetentionDays' | 'versionStorageMB'
    | 'backupSetupReminder' | 'backupSetupMonths' | 'backupDriveReminder' | 'backupDriveMonths'
    | 'highlightCurrentPage' | 'showCurrentPageIcon' | 'treeIconStyle' | 'showPageOutline' | 'showHeadingFoldControls'
    | 'foldControlsOnHover'
    | 'autoHideLibraryScrollbars' | 'autoHideHorizontalScrollbars'
    | 'showPagePath' | 'markdownTyping' | 'markdownTrimSpaces'
    | 'openLinksOnClick' | 'autoLinkWebUrls' | 'confirmExternalLinks' | 'includeImageSourceLink' | 'pasteYoutubeCards' | 'fetchYoutubeTitleOnInsert'
    | 'includeYoutubeSourceLink' | 'resumeYoutubeOnReturn' | 'rememberMediaSpeed' | 'mediaFrameKeys' | 'mediaFrameWheel'
    | 'linkSuggestionsExplicit' | 'linkSuggestionsProse' | 'reviewLinksOnRename' | 'showLinkCounts' | 'showTagCounts' | 'typedTags' | 'tagStyle' | 'linkCountMode' | 'linkColors'
    | 'linkNoteFolder' | 'confirmPendingNoteCreation'
    | 'localAnimationMode' | 'webAnimationMode' | 'localMediaMode' | 'webMediaMode'
    | 'keepPdfOpen' | 'keepWebsiteOpen' | 'keepVideoPlaying' | 'keepYoutubePlaying' | 'keepAnimationPlaying' | 'playAnimationsOnOpen'
    | 'showLocalVideoThumbnails' | 'showWebVideoThumbnails' | 'showOpenMediaInDefaultApp' | 'showSelectedImageInfo'
    | 'showImageOccurrences' | 'showVideoOccurrences' | 'showAudioOccurrences'
    | 'previewPdf' | 'previewMarkdown' | 'previewText' | 'pasteWebsiteCards' | 'pastePdfCards'
    | 'markdownAutoEdit' | 'markdownAutoSaveLinked'
    | 'pdfColors' | 'pdfConfirmDelete' | 'pdfResume' | 'pdfExpand' | 'pdfSelectionLinks' | 'showPdfOccurrences'
    | 'previewAseprite' | 'fileAssociations' | 'storageIndicators'
    | 'enableConversationImport' | 'downloadConversationImages' | keyof OcrOptions
    | 'lineHeight' | 'pageWidth' | 'pageWidthMode' | 'rememberReadingPosition' | 'restoreTabsOnStartup' | 'showTabCount' | 'tabCountMode'
    | 'splitColors' | 'splitGlyphs' | 'splitFirstColor'
    | 'nightMode' | 'nightPreserveImages' | 'nightMonochrome' | 'nightScope'
    | 'showSelectionIndicator' | 'showMoveHandles'
    | 'enableFootnotes' | 'enableMath' | 'shortcuts' | 'confirmTableDeletion' | 'showTableExpandButtons' | 'confirmMediaDeletion'
    | 'confirmSingleMediaDeletion'
    | 'pageDateFormat' | 'includePageDateInMarkdown'
    | 'listFormat' | 'listMarkersByLevel' | 'autoRenumberFollowing' | 'taskCheckboxPosition' | 'taskCheckboxShape' | 'taskMarkerReplacement'
    | 'preventHeadingLeadingSpaces' | 'preventBulletLeadingSpaces' | 'preventNumberLeadingSpaces'
  >
}
const confirmationChoices = [
  ['confirmTrashNotebooks', t('Cadernos')],
  ['confirmTrashMultiplePages', t('Várias notas')],
  ['confirmTrashSinglePage', t('Uma nota')],
] as const

const datePartLabels = {
  weekday: t('Dia da semana'),
  day: t('Dia do mês'),
  month: t('Mês'),
  year: t('Ano'),
  time: t('Hora'),
}
// Local calendar date keeps this example identical in every system time zone.
const previewDate = new Date(2024, 6, 30, 16, 28)

function PageDateFields({ format, change, includeInMarkdown, setIncludeInMarkdown }: {
  format: PageDateFormat
  change: (next: PageDateFormat) => void
  includeInMarkdown: boolean
  setIncludeInMarkdown: (next: boolean) => void
}) {
  const preview = formatPageDate(previewDate, format)
  const enabledParts = pageDateParts.filter((part) => format[part]).length
  return (
    <details className="page-date-preferences">
      <summary>{fields.pageDateFormat.label}</summary>
      <div className="date-selects">
        <label>
          {t('Formato regional')}
          <select
            value={format.locale}
            onChange={(e) => change({ ...format, locale: e.target.value as PageDateFormat['locale'] })}
          >
            <option value="pt-BR">{t('Brasil (português)')}</option>
            <option value="en-US">{t('Estados Unidos (inglês)')}</option>
            <option value="en-GB">{t('Reino Unido (inglês)')}</option>
            <option value="es-ES">{t('Espanha (espanhol)')}</option>
            <option value="zh-CN">{t('China (chinês simplificado)')}</option>
            <option value="hi-IN">{t('Índia (hindi)')}</option>
            <option value="ja-JP">{t('Japão (japonês)')}</option>
          </select>
        </label>
        <label data-preference-parent="pref-date-time">
          {t('Relógio')}
          <select
            value={format.hourCycle}
            disabled={!format.time}
            onChange={(e) => change({ ...format, hourCycle: e.target.value as PageDateFormat['hourCycle'] })}
          >
            <option value="h23">{t('24 horas')}</option>
            <option value="h12">{t('12 horas')}</option>
          </select>
        </label>
      </div>
      <fieldset>
        <legend>{t('Partes da data e da hora')}</legend>
        {pageDateParts.map((part) => (
          <label className="pref-check" key={part}>
            <input
              type="checkbox"
              id={part === 'time' ? 'pref-date-time' : undefined}
              checked={format[part]}
              disabled={format[part] && enabledParts === 1}
              onChange={(e) => change({ ...format, [part]: e.target.checked })}
            />
            {datePartLabels[part]}
          </label>
        ))}
      </fieldset>
      <div className="date-preview" data-preference-context="">
        <span>{t('Prévia')}</span>
        <output aria-label={t('Prévia da data da nota')}>
          {preview.date && <span>{preview.date}</span>}
          {preview.date && preview.time && ' '}
          {preview.time && <span>{preview.time}</span>}
        </output>
      </div>
      <label className="pref-check">
        <input
          type="checkbox"
          checked={includeInMarkdown}
          aria-describedby="date-markdown-hint"
          onChange={(e) => setIncludeInMarkdown(e.target.checked)}
        />
        {fields.includePageDateInMarkdown.label}
      </label>
      <p className="pref-note" id="date-markdown-hint">
        {t('A opção se aplica a cada nota no próximo salvamento automático ou manual.')}
      </p>
    </details>
  )
}

function MoveSummary({
  form,
  items,
}: {
  form: Extract<Form, { type: 'confirmMove' | 'confirmStep' }>
  items: TreeItem[]
}) {
  const sources = new Map<string | null, TreeItem[]>()
  const reorder = form.type === 'confirmStep' || form.reorder
  for (const item of form.targets) {
    const siblings = sources.get(item.parentId) ?? []
    siblings.push(item)
    sources.set(item.parentId, siblings)
  }
  return (
    <>
      {form.type === 'confirmStep' ? (
        <p>{form.direction === 'up' ? t('Subir') : t('Descer')} {t('a seleção uma posição dentro de cada grupo de irmãos?')}</p>
      ) : (
        <p>{reorder ? t('Reordenar') : t('Mover')} <strong>{describeItems(form.targets)}</strong>?</p>
      )}
      {form.coveredCount > 0 && (
        <p className="pref-note">
          {form.coveredCount === 1
            ? t('Outro item selecionado já acompanha seu caderno.')
            : t('Outros {0} itens selecionados já acompanham seus cadernos.', form.coveredCount)}
        </p>
      )}
      <dl className="move-summary">
        <dt>{reorder ? t('Origem e destino') : sources.size === 1 ? t('Origem') : t('Origens')}</dt>
        {Array.from(sources, ([id, nodes]) => (
          <dd key={id ?? 'library'}>
            <strong>{notebookPath(items, trail(items, id))}</strong>
            <span>{nodes.map((node) => node.name).join(', ')}</span>
          </dd>
        ))}
        {form.type === 'confirmMove' && !form.reorder && (
          <>
            <dt>{t('Destino')}</dt>
            <dd>
              <strong>{notebookPath(items, trail(items, form.parent))}</strong>
            </dd>
          </>
        )}
        {form.type === 'confirmMove' && <>
          <dt>{t('Posição do primeiro item no destino')}</dt>
          <dd>{t('{0}ª', form.index + 1)}</dd>
        </>}
      </dl>
    </>
  )
}

function TrashSummary({
  targets,
  items,
  useTrash,
}: {
  targets: TreeItem[]
  items: TreeItem[]
  useTrash: boolean
}) {
  const selected = new Set(targets.map((item) => item.id))
  const nodes = new Map(items.map((node) => [node.id, node]))
  let notebooks = 0,
    pages = 0
  for (const item of items) {
    let node: TreeItem | undefined = item
    while (node && !selected.has(node.id)) node = node.parentId ? nodes.get(node.parentId) : undefined
    if (node) {
      if (item.kind === 'notebook') notebooks++
      else pages++
    }
  }
  return (
    <>
      <ul className="operation-targets">
        {targets.map((item) => (
          <li key={item.id}>
            {trail(items, item.id)
              .map((node) => node.name)
              .join(' / ')}
          </li>
        ))}
      </ul>
      <p>
        {notebooks > 0 ? notebooks + (notebooks === 1 ? ' ' + t('caderno e') + ' ' : ' ' + t('cadernos e') + ' ') : ''}
        {plural(pages, '{0} nota', '{0} notas')}.{' '}
        {useTrash ? t('Você poderá restaurar os itens na Lixeira.') : t('A exclusão é permanente.')}
      </p>
    </>
  )
}
function dialogLabels(form: Form): [title: string, action: string] {
  switch (form.type) {
    case 'createNotebook':
      return [t('Novo caderno'), t('Criar')]
    case 'rename':
      return [t('Renomear'), t('Salvar')]
    case 'delete': {
      const label = form.useTrash ? t('Enviar para a lixeira') : t('Excluir permanentemente')
      return [label, label]
    }
    case 'move':
      return [t('Mover para'), t('Mover')]
    case 'confirmMove':
      return form.reorder ? [t('Confirmar reordenação'), t('Reordenar')] : [t('Confirmar movimentação'), t('Mover')]
    case 'confirmStep':
      return [t('Confirmar reordenação'), t('Reordenar')]
    case 'video':
      return [t('Cartão do YouTube'), t('Inserir')]
    case 'webImage':
      return [t('Imagem por endereço'), t('Inserir')]
    case 'preferences':
      return [t('Preferências'), t('Salvar')]
  }
}
function PlaybackSetting({ label, value, onChange, remote = false, hint }: {
  label: string
  value: PlaybackMode
  onChange: (mode: PlaybackMode) => void
  remote?: boolean
  hint?: string
}) {
  return <label>
    {label}
    <select value={value} aria-describedby={hint} onChange={event => onChange(event.target.value as PlaybackMode)}>
      <option value="click">{remote ? t('Carregar ao clicar') : t('Reproduzir ao clicar')}</option>
      <option value="auto">{remote ? t('Carregar automaticamente') : t('Reproduzir automaticamente')}</option>
      <option value="file">{remote ? t('Mostrar como link') : t('Mostrar como arquivo')}</option>
    </select>
  </label>
}

interface WorkspaceProps {
  settingsApi: SettingsApi
  youtubeApi: YoutubeTitleApi
  removalReferences?: React.ReactNode
  backupSettings?: React.ReactNode
  form: Form
  pluginManager: PluginManager
  ocrApi: OcrApi
  prefs: Preferences
  items: TreeItem[]
  busy: boolean
  formError: string
  submit: (form: Form, values: DialogValues) => Promise<void>
  close: () => void
}

export function WorkspaceDialog(props: WorkspaceProps) {
  // Rebuild only the draft when importing. The original preferences remain
  // active until the usual Save action succeeds, including during a second import.
  const [draft, setDraft] = useState<{ revision: number; patch: PortableSettings }>({ revision: 0, patch: {} })
  return <Dialog title={dialogLabels(props.form)[0]} close={props.close}>
    <WorkspaceFields {...props} key={draft.revision} imported={draft.patch}
      prefs={draft.revision ? { ...props.prefs, ...draft.patch } : props.prefs}
      savedLanguages={props.prefs.ocrLanguages}
      review={patch => setDraft({ revision: draft.revision + 1, patch })} />
  </Dialog>
}

function WorkspaceFields({
  removalReferences, backupSettings, pluginManager, ocrApi, settingsApi, youtubeApi, form, prefs, items,
  busy, formError, submit, close, imported, savedLanguages, review,
}: WorkspaceProps & {
  imported: PortableSettings
  savedLanguages: string[]
  review: (patch: PortableSettings) => void
}) {
  const reviewing = Object.keys(imported).length > 0
  const reviewNotice = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => { reviewNotice.current?.focus() }, [])
  const moveRoots =
    form.type === 'move' ? selectionRoots(items, form.targets.map((item) => item.id)) : []
  const cancelButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if ((form.type === 'confirmMove' || form.type === 'confirmStep') && !busy) cancelButton.current?.focus()
  }, [form.type, busy])
  const [term, setTerm] = useState<string>(
    form.type === 'rename'
      ? form.item.name
      : form.type === 'move'
        ? moveRoots.every((node) => node.parentId === moveRoots[0]?.parentId)
          ? (moveRoots[0]?.parentId ?? '')
          : 'choose'
        : form.type === 'preferences'
          ? prefs.fontFamily
          : '',
  )
  const videoTitle = useYoutubeTitle(youtubeApi, form.type === 'video' ? youtubeId(term.trim()) : null)
  const [language, setLanguage] = useState(prefs.language)
  const [plugins, setPlugins] = useState(prefs.plugins)
  const [draftSize, setDraftSize] = useState(String(prefs.fontSize))
  const [pageAlignment, setPageAlignment] = useState(prefs.pageAlignment)
  const [lineHeight, setLineHeight] = useState(prefs.lineHeight)
  const [width, setWidth] = useState({ pageWidth: prefs.pageWidth, pageWidthMode: prefs.pageWidthMode })
  const [rememberReadingPosition, setRememberReadingPosition] = useState(prefs.rememberReadingPosition)
  const [night, setNight] = useState({
    nightMode: prefs.nightMode, nightPreserveImages: prefs.nightPreserveImages,
    nightMonochrome: prefs.nightMonochrome, nightScope: prefs.nightScope,
  })
  const [restoreTabsOnStartup, setRestoreTabsOnStartup] = useState(prefs.restoreTabsOnStartup)
  const [showTabCount, setShowTabCount] = useState(prefs.showTabCount)
  const [tabCountMode, setTabCountMode] = useState(prefs.tabCountMode)
  const [splits, setSplits] = useState({
    splitColors: prefs.splitColors, splitGlyphs: prefs.splitGlyphs, splitFirstColor: prefs.splitFirstColor,
  })
  const [showSelectionIndicator, setShowSelectionIndicator] = useState(prefs.showSelectionIndicator)
  const [showMoveHandles, setShowMoveHandles] = useState(prefs.showMoveHandles)
  const [highlightCurrentPage, setHighlightCurrentPage] = useState(prefs.highlightCurrentPage)
  const [showCurrentPageIcon, setShowCurrentPageIcon] = useState(prefs.showCurrentPageIcon)
  const [autoHideLibraryScrollbars, setAutoHideLibraryScrollbars] = useState(prefs.autoHideLibraryScrollbars)
  const [autoHideHorizontalScrollbars, setAutoHideHorizontalScrollbars] = useState(prefs.autoHideHorizontalScrollbars)
  const [treeIconStyle, setTreeIconStyle] = useState(prefs.treeIconStyle)
  const [showPageOutline, setShowPageOutline] = useState(prefs.showPageOutline)
  const [showHeadingFoldControls, setShowHeadingFoldControls] = useState(prefs.showHeadingFoldControls)
  const [foldControlsOnHover, setFoldControlsOnHover] = useState(prefs.foldControlsOnHover)
  const [showTableExpandButtons, setShowTableExpandButtons] = useState(prefs.showTableExpandButtons)
  const [confirmTableDeletion, setConfirmTableDeletion] = useState(prefs.confirmTableDeletion)
  const [confirmMediaDeletion, setConfirmMediaDeletion] = useState(prefs.confirmMediaDeletion)
  const [confirmSingleMediaDeletion, setConfirmSingleMediaDeletion] = useState(prefs.confirmSingleMediaDeletion)
  const [enableFootnotes, setEnableFootnotes] = useState(prefs.enableFootnotes)
  const [enableMath, setEnableMath] = useState(prefs.enableMath)
  const [shortcuts, setShortcuts] = useState(prefs.shortcuts)
  const [editingShortcuts, editShortcuts] = useState(false)
  const [showPagePath, setShowPagePath] = useState(prefs.showPagePath)
  const [openLinksOnClick, setOpenLinksOnClick] = useState(prefs.openLinksOnClick)
  const [autoLinkWebUrls, setAutoLinkWebUrls] = useState(prefs.autoLinkWebUrls)
  const [linkNoteFolder, setLinkNoteFolder] = useState(prefs.linkNoteFolder)
  const [confirmPendingNoteCreation, setConfirmPendingNoteCreation] = useState(prefs.confirmPendingNoteCreation)
  const linkFolders = useMemo(() => {
    if (form.type !== 'preferences') return []
    const nodes = new Map(items.map(item => [item.id, item]))
    const labels = namesakeLabels(items)
    return items.filter(item => item.kind === 'notebook')
      .map(item => ({ id: item.id, path: itemPathLabel(item, nodes, labels, ' › ') }))
      .sort((a, b) => a.path.localeCompare(b.path, getLanguage(), { numeric: true }))
  }, [items, form.type])
  const [confirmExternalLinks, setConfirmExternalLinks] = useState(prefs.confirmExternalLinks)
  const [linkSuggestionsExplicit, setLinkSuggestionsExplicit] = useState(prefs.linkSuggestionsExplicit)
  const [linkSuggestionsProse, setLinkSuggestionsProse] = useState(prefs.linkSuggestionsProse)
  const [reviewLinksOnRename, setReviewLinksOnRename] = useState(prefs.reviewLinksOnRename)
  const [showLinkCounts, setShowLinkCounts] = useState(prefs.showLinkCounts)
  const [showTagCounts, setShowTagCounts] = useState(prefs.showTagCounts)
  const [tagStyle, setTagStyle] = useState(prefs.tagStyle)
  const [typedTags, setTypedTags] = useState(prefs.typedTags)
  const [linkCountMode, setLinkCountMode] = useState(prefs.linkCountMode)
  const [linkColors, setLinkColors] = useState(prefs.linkColors)
  const [includeImageSourceLink, setImageSourceLink] = useState(prefs.includeImageSourceLink)
  const [showSelectedImageInfo, setShowSelectedImageInfo] = useState(prefs.showSelectedImageInfo)
  const [mediaOccurrences, setMediaOccurrences] = useState({
    showImageOccurrences: prefs.showImageOccurrences !== false,
    showVideoOccurrences: prefs.showVideoOccurrences !== false,
    showAudioOccurrences: prefs.showAudioOccurrences !== false,
  })
  const [localAnimationMode, setLocalAnimationMode] = useState(prefs.localAnimationMode)
  const [webAnimationMode, setWebAnimationMode] = useState(prefs.webAnimationMode)
  const [localMediaMode, setLocalMediaMode] = useState(prefs.localMediaMode)
  const [webMediaMode, setWebMediaMode] = useState(prefs.webMediaMode)
  const [showLocalVideoThumbnails, setShowLocalVideoThumbnails] = useState(prefs.showLocalVideoThumbnails)
  const [showWebVideoThumbnails, setShowWebVideoThumbnails] = useState(prefs.showWebVideoThumbnails)
  const [showOpenMediaInDefaultApp, setShowOpenMediaInDefaultApp] = useState(prefs.showOpenMediaInDefaultApp)
  const [documentPreviews, setDocumentPreviews] = useState({
    previewPdf: prefs.previewPdf, previewMarkdown: prefs.previewMarkdown, previewText: prefs.previewText,
    markdownAutoEdit: prefs.markdownAutoEdit, markdownAutoSaveLinked: prefs.markdownAutoSaveLinked,
    pdfColors: prefs.pdfColors, pdfConfirmDelete: prefs.pdfConfirmDelete, pdfResume: prefs.pdfResume, pdfExpand: prefs.pdfExpand,
    pdfSelectionLinks: prefs.pdfSelectionLinks,
    showPdfOccurrences: prefs.showPdfOccurrences !== false,
    previewAseprite: prefs.previewAseprite,
  })
  const [fileAssociations, setFileAssociations] = useState(prefs.fileAssociations)
  const [storageIndicators, setStorageIndicators] = useState(prefs.storageIndicators)
  const [pasteWebsiteCards, setPasteWebsiteCards] = useState(prefs.pasteWebsiteCards)
  const [pastePdfCards, setPastePdfCards] = useState(prefs.pastePdfCards)
  const [ocr, setOcr] = useState<OcrOptions>({
    enableImageOCR: prefs.enableImageOCR, enablePdfOCR: prefs.enablePdfOCR,
    autoImageOCR: prefs.autoImageOCR, ocrLanguages: prefs.ocrLanguages,
  })
  const [enableConversationImport, setEnableConversationImport] = useState(prefs.enableConversationImport)
  const [downloadConversationImages, setDownloadConversationImages] = useState(prefs.downloadConversationImages)
  const [pasteYoutubeCards, setPasteYoutubeCards] = useState(prefs.pasteYoutubeCards)
  const [fetchYoutubeTitleOnInsert, setFetchYoutubeTitleOnInsert] = useState(prefs.fetchYoutubeTitleOnInsert)
  const [includeYoutubeSourceLink, setYoutubeSourceLink] = useState(prefs.includeYoutubeSourceLink)
  const [rememberMediaSpeed, setRememberMediaSpeed] = useState(prefs.rememberMediaSpeed)
  const [mediaFrameKeys, setMediaFrameKeys] = useState(prefs.mediaFrameKeys)
  const [mediaFrameWheel, setMediaFrameWheel] = useState(prefs.mediaFrameWheel)
  const [resumeYoutubeOnReturn, setResumeYoutubeOnReturn] = useState(prefs.resumeYoutubeOnReturn)
  const [continuity, setContinuity] = useState({
    keepPdfOpen: prefs.keepPdfOpen, keepWebsiteOpen: prefs.keepWebsiteOpen,
    keepVideoPlaying: prefs.keepVideoPlaying, keepYoutubePlaying: prefs.keepYoutubePlaying,
    keepAnimationPlaying: prefs.keepAnimationPlaying, playAnimationsOnOpen: prefs.playAnimationsOnOpen,
  })
  const [pageDateFormat, setPageDateFormat] = useState(prefs.pageDateFormat)
  const [includePageDateInMarkdown, setIncludePageDateInMarkdown] = useState(prefs.includePageDateInMarkdown)
  const [markdownTyping, setMarkdownTyping] = useState(prefs.markdownTyping)
  const [markdownTrimSpaces, setMarkdownTrimSpaces] = useState(prefs.markdownTrimSpaces)
  const [listFormat, setListFormat] = useState(prefs.listFormat)
  const [listMarkersByLevel, setListMarkersByLevel] = useState(prefs.listMarkersByLevel)
  const [autoRenumberFollowing, setAutoRenumberFollowing] = useState(prefs.autoRenumberFollowing)
  const [leadingSpaces, setLeadingSpaces] = useState({
    preventHeadingLeadingSpaces: prefs.preventHeadingLeadingSpaces,
    preventBulletLeadingSpaces: prefs.preventBulletLeadingSpaces,
    preventNumberLeadingSpaces: prefs.preventNumberLeadingSpaces,
  })
  const [taskCheckboxPosition, setTaskCheckboxPosition] = useState(prefs.taskCheckboxPosition)
  const [taskCheckboxShape, setTaskCheckboxShape] = useState(prefs.taskCheckboxShape)
  const [taskMarkerReplacement, setTaskMarkerReplacement] = useState(prefs.taskMarkerReplacement)
  const [confirmMove, setConfirmMove] = useState(prefs.confirmMoveMultiple)
  const [showActionNotices, setShowActionNotices] = useState(prefs.showActionNotices)
  const [versions, setVersions] = useState({
    versionHistoryEnabled: prefs.versionHistoryEnabled,
    versionIntervalMinutes: prefs.versionIntervalMinutes,
    versionRetentionDays: prefs.versionRetentionDays,
    versionStorageMB: prefs.versionStorageMB,
  })
  const [backupSetupReminder, setBackupSetupReminder] = useState(prefs.backupSetupReminder)
  const [backupSetupMonths, setBackupSetupMonths] = useState(prefs.backupSetupMonths)
  const [backupDriveReminder, setBackupDriveReminder] = useState(prefs.backupDriveReminder)
  const [backupDriveMonths, setBackupDriveMonths] = useState(prefs.backupDriveMonths)
  const [deletion, setDeletion] = useState<DeletionPreferences>(() => ({
    useTrash: prefs.useTrash,
    confirmTrashNotebooks: prefs.confirmTrashNotebooks,
    confirmTrashSinglePage: prefs.confirmTrashSinglePage,
    confirmTrashMultiplePages: prefs.confirmTrashMultiplePages,
  }))
  const [, action] = dialogLabels(form)
  const addressField = form.type === 'video' || form.type === 'webImage'
  function draft(): DialogValues['preferences'] {
    return {
      ...imported,
      language,
      plugins,
      fontFamily: term,
      fontSize: Number(draftSize),
      pageAlignment,
      lineHeight,
      ...width,
      rememberReadingPosition,
      ...night,
      restoreTabsOnStartup,
      showTabCount,
      tabCountMode,
      ...splits,
      showSelectionIndicator,
      showMoveHandles,
      highlightCurrentPage,
      showCurrentPageIcon,
      autoHideLibraryScrollbars,
      autoHideHorizontalScrollbars,
      treeIconStyle,
      showPageOutline,
      showHeadingFoldControls,
      foldControlsOnHover,
      showTableExpandButtons,
      enableFootnotes,
      enableMath,
      shortcuts,
      showPagePath,
      openLinksOnClick,
      autoLinkWebUrls,
      linkNoteFolder,
      confirmPendingNoteCreation,
      confirmExternalLinks,
      linkSuggestionsExplicit,
      linkSuggestionsProse,
      reviewLinksOnRename,
      showLinkCounts,
      showTagCounts,
      tagStyle,
      typedTags,
      linkCountMode,
      linkColors,
      includeImageSourceLink,
      showSelectedImageInfo,
      ...mediaOccurrences,
      localAnimationMode,
      webAnimationMode,
      localMediaMode,
      webMediaMode,
      showLocalVideoThumbnails,
      showWebVideoThumbnails,
      showOpenMediaInDefaultApp,
      ...documentPreviews,
      fileAssociations, storageIndicators,
      pasteWebsiteCards,
      pastePdfCards,
      ...ocr,
      enableConversationImport,
      downloadConversationImages,
      pasteYoutubeCards,
      fetchYoutubeTitleOnInsert,
      includeYoutubeSourceLink,
      rememberMediaSpeed, mediaFrameKeys, mediaFrameWheel,
      resumeYoutubeOnReturn,
      ...continuity,
      confirmTableDeletion,
      confirmMediaDeletion,
      confirmSingleMediaDeletion,
      pageDateFormat,
      includePageDateInMarkdown,
      markdownTyping,
      markdownTrimSpaces,
      listFormat,
      listMarkersByLevel,
      autoRenumberFollowing,
      ...leadingSpaces,
      taskCheckboxPosition,
      taskCheckboxShape,
      taskMarkerReplacement,
      confirmMoveMultiple: confirmMove,
      showActionNotices,
      ...versions,
      backupSetupReminder,
      backupSetupMonths,
      backupDriveReminder,
      backupDriveMonths,
      ...deletion,
    }
  }
  return (
    <>
        <form
          className={form.type === 'preferences' ? 'preferences-form' : undefined}
          onSubmit={(e) => {
            e.preventDefault()
            if (!videoTitle.pending) void submit(form, {
              term, videoTitle: videoTitle.value, videoTitleRequested: videoTitle.requested, preferences: draft(),
            })
          }}
        >
          {form.type === 'delete' ? (
            <><TrashSummary targets={form.targets} items={items} useTrash={form.useTrash} />{removalReferences}</>
          ) : form.type === 'confirmMove' || form.type === 'confirmStep' ? (
            <MoveSummary form={form} items={items} />
          ) : form.type === 'move' ? (
            <label>
              {t('Caderno de destino')}
              <select value={term} onChange={(e) => setTerm(e.target.value)}>
                <option disabled value="choose">
                  {t('Escolher destino…')}
                </option>
                <option value="">{t('Raiz da biblioteca')}</option>
                {items
                  .filter(
                    (i) =>
                      i.kind === 'notebook' &&
                      !validateMoveMany(
                        items,
                        form.targets.map((node) => node.id),
                        i.id,
                      ),
                  )
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {notebookPath(items, trail(items, i.id))}
                    </option>
                  ))}
              </select>
            </label>
          ) : form.type === 'preferences' ? (
            <PreferenceSearch initialQuery={reviewing ? undefined : form.initialQuery}>
              <label data-preference-keywords={fields.language.keywords}>
                {fields.language.label}
                <select aria-describedby="language-hint" value={language}
                  onChange={event => setLanguage(event.target.value as Language)}>
                  {Object.entries(languages).map(([code, name]) =>
                    <option key={code} value={code} lang={code}>{name}</option>)}
                </select>
              </label>
              <p id="language-hint" className="pref-note">
                {t('O idioma muda ao reabrir o {app}. As notas, o formato das datas e o reconhecimento de texto são preservados.')}
              </p>
              <label data-preference-keywords="atalhos teclado combinações comandos shortcuts">
                <button type="button" className="preferences-shortcuts" aria-label={t('Atalhos de teclado')}
                  onClick={() => editShortcuts(true)}>
                  <Keyboard /> {t('Atalhos de teclado')}
                </button>
              </label>
              <SettingsFile api={settingsApi} busy={busy} current={() => ({ ...prefs, ...draft() })}
                initial={reviewing ? undefined : form.backupSettings}
                review={patch => review({ ...draft(), ...patch })} />
              <PluginFields manager={pluginManager} preferences={plugins} change={setPlugins} expanded={form.pluginsOpen} />
              <label data-preference-keywords={fields.pageAlignment.keywords}>
                {fields.pageAlignment.label}
                <select
                  value={pageAlignment}
                  onChange={(e) => setPageAlignment(e.target.value as Preferences['pageAlignment'])}
                >
                  <option value="left">{t('Mais à esquerda')}</option>
                  <option value="center">{t('Centralizada')}</option>
                  <option value="right">{t('Mais à direita')}</option>
                </select>
              </label>
              <PageWidthOptions value={width} fontSize={Number(draftSize) || prefs.fontSize} change={setWidth} />
              <label className="pref-check">
                <input
                  type="checkbox"
                  checked={showPageOutline}
                  onChange={(e) => setShowPageOutline(e.target.checked)}
                />
                {fields.showPageOutline.label}
              </label>
              <label className="pref-check" data-preference-keywords={fields.showHeadingFoldControls.keywords}>
                <input type="checkbox" checked={showHeadingFoldControls} aria-describedby="heading-fold-hint"
                  onChange={event => setShowHeadingFoldControls(event.target.checked)} />
                {fields.showHeadingFoldControls.label}
              </label>
              <p className="pref-note" id="heading-fold-hint">
                {t('Desative para mostrar todas as seções. Ao reativar, os títulos voltam ao estado anterior.')}
              </p>
              <label className="pref-check" data-preference-keywords={fields.foldControlsOnHover.keywords}>
                <input type="checkbox" checked={foldControlsOnHover} aria-describedby="fold-hover-hint"
                  onChange={event => setFoldControlsOnHover(event.target.checked)} />
                {fields.foldControlsOnHover.label}
              </label>
              <p className="pref-note" id="fold-hover-hint">
                {t('As setas dos blocos recolhidos e as que recebem foco pelo teclado ficam visíveis.')}
              </p>
              <label className="pref-check" data-preference-keywords={fields.showMoveHandles.keywords}>
                <input type="checkbox" checked={showMoveHandles} aria-describedby="move-handles-hint"
                  onChange={event => setShowMoveHandles(event.target.checked)} />
                {fields.showMoveHandles.label}
              </label>
              <p className="pref-note" id="move-handles-hint">
                {t('Passe o ponteiro sobre um objeto ou uma seleção de várias linhas. Arraste a alça para cima ou para baixo para mover o bloco, ou para os lados para ajustar o recuo.')}
              </p>
              <label className="pref-check" data-preference-keywords={fields.showTableExpandButtons.keywords}>
                <input type="checkbox" checked={showTableExpandButtons} aria-describedby="table-expand-hint"
                  onChange={event => setShowTableExpandButtons(event.target.checked)} />
                {fields.showTableExpandButtons.label}
              </label>
              <p className="pref-note" id="table-expand-hint">
                {t('Os botões + aparecem ao passar o ponteiro sobre a tabela ou ao editar uma célula. Clique com o botão direito sobre um deles para escolher onde inserir.')}
              </p>
              <fieldset className="confirm-options">
                <legend data-preference-keywords="apagar excluir remover exclusão">{t('Confirmação de exclusões')}</legend>
                <label className="pref-check pref-switch" data-preference-keywords={fields.confirmMediaDeletion.keywords}>
                  <input type="checkbox" role="switch" id="pref-confirm-media" checked={confirmMediaDeletion}
                    onChange={event => setConfirmMediaDeletion(event.target.checked)} />
                  {fields.confirmMediaDeletion.label}
                </label>
                <label className="pref-check pref-switch" data-preference-parent="pref-confirm-media"
                  data-preference-keywords={fields.confirmSingleMediaDeletion.keywords}>
                  <input type="checkbox" role="switch" disabled={!confirmMediaDeletion}
                    checked={confirmMediaDeletion && confirmSingleMediaDeletion}
                    onChange={event => setConfirmSingleMediaDeletion(event.target.checked)} />
                  {fields.confirmSingleMediaDeletion.label}
                </label>
                <label className="pref-check pref-switch" data-preference-keywords={fields.confirmTableDeletion.keywords}>
                  <input type="checkbox" role="switch" checked={confirmTableDeletion}
                    onChange={event => setConfirmTableDeletion(event.target.checked)} />
                  {fields.confirmTableDeletion.label}
                </label>
              </fieldset>
              <label className="pref-check" data-preference-keywords={fields.enableMath.keywords}>
                <input type="checkbox" checked={enableMath} aria-describedby="pref-math-hint"
                  onChange={event => setEnableMath(event.target.checked)} />
                {fields.enableMath.label}
              </label>
              <p className="pref-note" id="pref-math-hint">
                {t('Use $x^2$ no texto ou $$ em uma linha própria para um bloco. Ao desativar, a nota mostra o código TeX.')}
              </p>
              <label className="pref-check" data-preference-keywords={fields.enableFootnotes.keywords}>
                <input id="pref-footnotes" type="checkbox" checked={enableFootnotes}
                  onChange={event => setEnableFootnotes(event.target.checked)} />
                {fields.enableFootnotes.label}
              </label>
              <FootnoteShortcut bindings={shortcuts} change={setShortcuts} enabled={enableFootnotes} />
              <ReadingSlider setting="lineHeight" value={lineHeight} change={setLineHeight} />
              <label className="pref-check">
                <input type="checkbox" checked={rememberReadingPosition}
                  onChange={event => setRememberReadingPosition(event.target.checked)} />
                {fields.rememberReadingPosition.label}
              </label>
              <fieldset className="confirm-options">
                <legend data-preference-keywords={fields.nightMode.keywords}>{t('Modo noturno')}</legend>
                <label className="pref-check pref-switch">
                  <input type="checkbox" role="switch" id="pref-night-mode" aria-describedby="night-mode-hint"
                    checked={night.nightMode} onChange={event => setNight({ ...night, nightMode: event.target.checked })} />
                  {fields.nightMode.label}
                </label>
                <p className="pref-note" id="night-mode-hint">
                  {t('Escurece a área de leitura sem mudar o tema da interface ou as cores salvas.')}
                </p>
                <label data-preference-keywords={fields.nightScope.keywords} data-preference-parent="pref-night-mode">
                  {fields.nightScope.label}
                  <select value={night.nightScope}
                    onChange={event => setNight({ ...night, nightScope: event.target.value as Preferences['nightScope'] })}>
                    {nightScopes.map(scope => <option key={scope} value={scope}>{nightScopeLabels[scope]}</option>)}
                  </select>
                </label>
                {nightOptions.map(({ key, label, hint }) => <Fragment key={key}>
                  <label className="pref-check" data-preference-keywords={fields[key].keywords} data-preference-parent="pref-night-mode">
                    <input type="checkbox" checked={night[key]} aria-describedby={key + '-hint'}
                      onChange={event => setNight({ ...night, [key]: event.target.checked })} />
                    {label}
                  </label>
                  <p className="pref-note" id={key + '-hint'}>{hint}</p>
                </Fragment>)}
              </fieldset>
              <fieldset className="confirm-options">
                <legend>{t('Abas')}</legend>
                <label className="pref-check" data-preference-keywords={fields.restoreTabsOnStartup.keywords}>
                  <input type="checkbox" checked={restoreTabsOnStartup} aria-describedby="restore-tabs-hint"
                    onChange={event => setRestoreTabsOnStartup(event.target.checked)} />
                  {fields.restoreTabsOnStartup.label}
                </label>
                <p className="pref-note" id="restore-tabs-hint">
                  {t('Ao desativar, o {app} inicia sem abas. Para reabri-las, use “Abrir notas da última sessão” em Recentes. A opção “Lembrar posição de leitura” controla onde a leitura é retomada.')}
                </p>
                <label data-preference-keywords={fields.showTabCount.keywords}>
                  {fields.showTabCount.label}
                  <select value={showTabCount ? tabCountMode : 'hidden'} aria-describedby="tab-count-hint"
                    onChange={event => {
                      const mode = event.target.value as TabCountChoice
                      setShowTabCount(mode !== 'hidden')
                      if (mode !== 'hidden') setTabCountMode(mode)
                    }}>
                    {tabCountOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <p className="pref-note" id="tab-count-hint">
                  {t('No modo Automático, o total aparece quando as abas não cabem na barra. No Temporário, aparece por 2 segundos ao abrir ou fechar abas. Nos dois modos, também aparece ao passar o ponteiro sobre uma aba ou focá-la pelo teclado. Você também pode escolher o modo em Menu de abas → Mostrar quantidade de abas.')}
                </p>
                <label className="pref-check pref-switch" data-preference-keywords={fields.showSelectionIndicator.keywords}>
                  <input type="checkbox" role="switch" checked={showSelectionIndicator} aria-describedby="selection-indicator-hint"
                    onChange={event => setShowSelectionIndicator(event.target.checked)} />
                  {fields.showSelectionIndicator.label}
                </label>
                <p className="pref-note" id="selection-indicator-hint">
                  {t('A barra de abas mostra quantos objetos ou linhas você selecionou na nota. Use a seta para ver as ações da seleção.')}
                </p>
              </fieldset>
              <fieldset className="confirm-options">
                <legend data-preference-keywords={fields.splitColors.keywords}>{t('Divisões de notas')}</legend>
                <p className="pref-note" data-preference-context>
                  {t('Clique com o botão direito em uma aba e escolha “Dividir aba”.')}
                </p>
                <label className="pref-check">
                  <input type="checkbox" id="pref-split-colors" checked={splits.splitColors}
                    onChange={event => setSplits({ ...splits, splitColors: event.target.checked })} />
                  {fields.splitColors.label}
                </label>
                <div className="pref-split-color">
                  <label data-preference-parent="pref-split-colors">
                    {fields.splitFirstColor.label}
                    <input type="color" value={splits.splitFirstColor} disabled={!splits.splitColors}
                      aria-describedby="split-color-hint"
                      onChange={event => setSplits({ ...splits, splitFirstColor: event.target.value })} />
                  </label>
                  <button type="button" className="secondary" disabled={!splits.splitColors || splits.splitFirstColor === defaultSplitColor}
                    onClick={() => setSplits({ ...splits, splitFirstColor: defaultSplitColor })}>
                    {t('Usar cor padrão')}
                  </button>
                </div>
                <p className="pref-note" id="split-color-hint">
                  {t('As demais divisões recebem cores automaticamente.')}
                </p>
                <label className="pref-check">
                  <input type="checkbox" checked={splits.splitGlyphs}
                    onChange={event => setSplits({ ...splits, splitGlyphs: event.target.checked })} />
                  {fields.splitGlyphs.label}
                </label>
              </fieldset>
              <fieldset className="confirm-options">
                <legend data-preference-keywords="scrollbar scroll fade animação">{t('Barras de rolagem')}</legend>
                <label className="pref-check" data-preference-keywords={fields.autoHideLibraryScrollbars.keywords}>
                  <input type="checkbox" checked={autoHideLibraryScrollbars}
                    onChange={event => setAutoHideLibraryScrollbars(event.target.checked)} />
                  {fields.autoHideLibraryScrollbars.label}
                </label>
                <label className="pref-check">
                  <input type="checkbox" checked={autoHideHorizontalScrollbars} aria-describedby="horizontal-scrollbars-hint"
                    onChange={event => setAutoHideHorizontalScrollbars(event.target.checked)} />
                  {fields.autoHideHorizontalScrollbars.label}
                </label>
                <p className="pref-note" id="horizontal-scrollbars-hint">
                  {t('Vale para as abas, a barra de ferramentas e a nota. A barra vertical da nota permanece visível quando há mais texto para ler.')}
                </p>
              </fieldset>
              <fieldset className="confirm-options">
                <legend>{t('Tags')}</legend>
                <label data-preference-keywords={fields.typedTags.keywords}>
                  {fields.typedTags.label}
                  <select value={typedTags} onChange={e => setTypedTags(e.target.value as Preferences['typedTags'])}>
                    <option value="inline">{t('Inserir no texto e no cabeçalho')}</option>
                    <option value="header">{t('Adicionar só ao cabeçalho')}</option>
                    <option value="off">{t('Manter como texto comum')}</option>
                  </select>
                </label>
                <p className="pref-note">{t('Espaço ou Enter confirma a tag. Esc mantém o texto digitado.')}</p>
                <label className="pref-check" data-preference-keywords={fields.showTagCounts.keywords}>
                  <input type="checkbox" checked={showTagCounts} onChange={event => setShowTagCounts(event.target.checked)} />
                  {fields.showTagCounts.label}
                </label>
              </fieldset>
              <fieldset className="confirm-options">
                <legend>{t('Aparência')}</legend>
                <fieldset className="tag-style-options" role="radiogroup" aria-labelledby="tag-style-label"
                  data-preference-field="" data-preference-keywords={fields.tagStyle.keywords}>
                  <legend id="tag-style-label">{fields.tagStyle.label}</legend>
                  {tagStyleOptions.map(([style, label]) =>
                    <label key={style} className="pref-check">
                      <input type="radio" name="tag-style" value={style} checked={tagStyle === style}
                        onChange={() => setTagStyle(style)} />
                      {label}
                      <span className="tag-style-preview" aria-hidden="true">
                        <TagChip preview tagStyle={style} color={TAG_COLORS[0]} label={t('Ideias')}>{showTagCounts && <sup>5</sup>}</TagChip>
                        <TagChip preview tagStyle={style} color={TAG_COLORS[2]} label={t('Revisar')}>{showTagCounts && <sup>2</sup>}</TagChip>
                      </span>
                    </label>)}
                </fieldset>
              </fieldset>
              <fieldset className="link-preferences">
                <legend>{t('Links')}</legend>
                <label data-preference-keywords={fields.linkNoteFolder.keywords}>
                  {fields.linkNoteFolder.label}
                  <select value={linkNoteFolder} aria-label={fields.linkNoteFolder.label}
                    aria-describedby="pending-link-help" onChange={event => setLinkNoteFolder(event.target.value)}>
                    <option value="current">{t('Fim do caderno de origem')}</option>
                    <option value="after">{t('Logo abaixo da nota de origem')}</option>
                    <option value="root">{t('Raiz da biblioteca')}</option>
                    {!['current', 'after', 'root'].includes(linkNoteFolder) && !linkFolders.some(folder => folder.id === linkNoteFolder) &&
                      <option value={linkNoteFolder} disabled>{t('Caderno indisponível · usando o caderno de origem')}</option>}
                    {!!linkFolders.length && <optgroup label={t('Caderno fixo')}>
                      {linkFolders.map(folder => <option key={folder.id} value={folder.id}>{folder.path}</option>)}
                    </optgroup>}
                  </select>
                </label>
                <p id="pending-link-help" className="pref-note">
                  {t('Em um link pendente, use')} {linkModifier}{t('+clique no texto ou clique no botão com elos separados para criar e abrir a nota. Um clique simples no texto permite editá-lo, mesmo com a abertura por um clique ativada.')}
                </p>
                <label className="pref-check" data-preference-keywords={fields.confirmPendingNoteCreation.keywords}>
                  <input type="checkbox" checked={confirmPendingNoteCreation}
                    onChange={event => setConfirmPendingNoteCreation(event.target.checked)} />
                  {fields.confirmPendingNoteCreation.label}
                </label>
                <label className="pref-check" data-preference-keywords={fields.linkSuggestionsExplicit.keywords}>
                  <input type="checkbox" checked={linkSuggestionsExplicit}
                    onChange={event => setLinkSuggestionsExplicit(event.target.checked)} />
                  {fields.linkSuggestionsExplicit.label}
                </label>
                <label className="pref-check" data-preference-keywords={fields.linkSuggestionsProse.keywords}>
                  <input type="checkbox" checked={linkSuggestionsProse}
                    onChange={event => setLinkSuggestionsProse(event.target.checked)} />
                  {fields.linkSuggestionsProse.label}
                </label>
                <label className="pref-check" data-preference-keywords={fields.reviewLinksOnRename.keywords}>
                  <input type="checkbox" checked={reviewLinksOnRename} aria-describedby="link-rename-review-hint"
                    onChange={event => setReviewLinksOnRename(event.target.checked)} />
                  {fields.reviewLinksOnRename.label}
                </label>
                <p className="pref-note" id="link-rename-review-hint">
                  {t('Ao renomear uma nota, o {app} pergunta se você quer revisar os links que apontam para ela e exibem um texto diferente do novo título.')}
                </p>
                <label className="pref-check">
                  <input id="show-link-counts" type="checkbox" checked={showLinkCounts} aria-describedby="link-count-menu-hint"
                    onChange={event => setShowLinkCounts(event.target.checked)} />
                  {fields.showLinkCounts.label}
                </label>
                <label data-preference-parent="show-link-counts" data-preference-keywords={fields.linkCountMode.keywords}>
                  {fields.linkCountMode.label}
                  <select value={linkCountMode} disabled={!showLinkCounts} onChange={event =>
                    setLinkCountMode(event.target.value === 'library' ? 'library' : 'destination')}>
                    <option value="destination">{t('Citações deste destino')}</option>
                    <option value="library">{t('Todos os links da biblioteca')}</option>
                  </select>
                </label>
                <p className="pref-note" id="link-count-menu-hint">
                  {t('Na contagem por destino, links pendentes ou indisponíveis só mostram o número a partir de duas citações. Mesmo com o número oculto, o botão direito no link abre o menu com “Explorar na biblioteca…”.')}
                </p>
                <label className="pref-check" data-preference-keywords={fields.autoLinkWebUrls.keywords}>
                  <input type="checkbox" checked={autoLinkWebUrls} aria-describedby="web-url-linking-hint"
                    onChange={event => setAutoLinkWebUrls(event.target.checked)} />
                  {fields.autoLinkWebUrls.label}
                </label>
                <p className="pref-note" id="web-url-linking-hint">
                  {t('Ao digitar, só endereços com http:// ou https:// viram links. Ao colar texto, o prefixo www. também vale. Links já formatados continuam ativos.')}
                </p>
                <label className="pref-check">
                  <input type="checkbox" checked={openLinksOnClick}
                    onChange={event => setOpenLinksOnClick(event.target.checked)} />
                  {fields.openLinksOnClick.label}
                </label>
                <label className="pref-check" data-preference-keywords={fields.confirmExternalLinks.keywords}>
                  <input type="checkbox" checked={confirmExternalLinks}
                    onChange={event => setConfirmExternalLinks(event.target.checked)} />
                  {fields.confirmExternalLinks.label}
                </label>
                <fieldset>
                  <legend>{prefs.theme === 'dark' ? t('Cores no tema escuro') : t('Cores no tema claro')}</legend>
                  {(['internal', 'external'] as const).map(kind =>
                    <label key={kind} className="link-color-option">
                      {kind === 'internal' ? t('Links internos') : t('Links externos')}
                      <input type="color" value={linkColors[prefs.theme][kind]} onChange={event => setLinkColors({
                        ...linkColors, [prefs.theme]: { ...linkColors[prefs.theme], [kind]: event.target.value },
                      })} />
                    </label>)}
                  <button type="button" data-preference-context className="secondary"
                    onClick={() => setLinkColors({ ...linkColors, [prefs.theme]: defaultLinkColors[prefs.theme] })}>
                    {t('Restaurar cores padrão')}
                  </button>
                </fieldset>
              </fieldset>
              <label className="pref-check">
                <input
                  type="checkbox"
                  id="pref-highlight-page"
                  checked={highlightCurrentPage}
                  onChange={(e) => setHighlightCurrentPage(e.target.checked)}
                />
                {fields.highlightCurrentPage.label}
              </label>
              <label className="pref-check" data-preference-parent="pref-highlight-page"
                data-preference-keywords={fields.showCurrentPageIcon.keywords}>
                <input type="checkbox" disabled={!highlightCurrentPage} checked={showCurrentPageIcon}
                  onChange={event => setShowCurrentPageIcon(event.target.checked)} />
                {fields.showCurrentPageIcon.label}
              </label>
              <label>
                {fields.treeIconStyle.label}
                <select value={treeIconStyle} onChange={event =>
                  setTreeIconStyle(event.target.value === 'folders' ? 'folders' : 'classic')}>
                  <option value="classic">{t('Cadernos e pastas (padrão)')}</option>
                  <option value="folders">{t('Mostrar todos os cadernos como pastas')}</option>
                </select>
              </label>
              <label className="pref-check">
                <input
                  type="checkbox"
                  checked={showPagePath}
                  onChange={(e) => setShowPagePath(e.target.checked)}
                />
                {fields.showPagePath.label}
              </label>
              <PageDateFields
                format={pageDateFormat}
                change={setPageDateFormat}
                includeInMarkdown={includePageDateInMarkdown}
                setIncludeInMarkdown={setIncludePageDateInMarkdown}
              />
              <ListFormatFields format={listFormat} change={setListFormat}
                listMarkersByLevel={listMarkersByLevel} setListMarkersByLevel={setListMarkersByLevel}
                autoRenumberFollowing={autoRenumberFollowing} setAutoRenumberFollowing={setAutoRenumberFollowing} />
              <fieldset className="confirm-options">
                <legend>{fields.leadingSpaces.label}</legend>
                {leadingSpaceOptions.map(([key, label]) => (
                  <label key={key} className="pref-check">
                    <input type="checkbox" checked={leadingSpaces[key]} aria-describedby="leading-spaces-hint"
                      onChange={event => setLeadingSpaces({ ...leadingSpaces, [key]: event.target.checked })} />
                    {label}
                  </label>
                ))}
                <p className="pref-note" id="leading-spaces-hint">
                  {t('O editor só remove espaços iniciais nas linhas que você criar ou editar. Em títulos com marcador, basta ativar a opção do título ou a do marcador.')}
                </p>
              </fieldset>
              <label>
                {fields.taskMarkerReplacement.label}
                <select id="pref-task-marker" value={taskMarkerReplacement} aria-describedby="task-marker-hint"
                  onChange={event => setTaskMarkerReplacement(event.target.value as Preferences['taskMarkerReplacement'])}>
                  <option value="bullets">{t('Somente bullets')}</option>
                  <option value="all">{t('Bullets e numerais')}</option>
                  <option value="none">{t('Nenhum')}</option>
                </select>
              </label>
              <p className="pref-note" id="task-marker-hint">
                {t('Nas listas numeradas, as tarefas continuam contando na sequência.')}
              </p>
              <label data-preference-parent="pref-task-marker">
                {fields.taskCheckboxPosition.label}
                <select value={taskCheckboxPosition} disabled={taskMarkerReplacement === 'all'} onChange={event =>
                  setTaskCheckboxPosition(event.target.value === 'before' ? 'before' : 'after')}>
                  <option value="after">{t('Depois do marcador')}</option>
                  <option value="before">{t('Antes do marcador')}</option>
                </select>
              </label>
              <fieldset className="confirm-options task-shapes">
                <legend data-preference-keywords={fields.taskCheckboxShape.keywords}>{fields.taskCheckboxShape.label}</legend>
                {taskShapes.map(({ value, label, Icon }) => (
                  <label className="pref-check" key={value}>
                    <input type="radio" name="task-checkbox-shape" value={value} checked={taskCheckboxShape === value}
                      onChange={() => setTaskCheckboxShape(value)} />
                    {label}{value === 'square' && ' ' + t('(padrão)')}
                    <Icon aria-hidden="true" />
                  </label>
                ))}
              </fieldset>
              <OcrPreferences api={ocrApi} options={ocr} change={setOcr} saved={savedLanguages} previewPdf={documentPreviews.previewPdf} />
              <fieldset className="confirm-options">
                <legend>{t('Imagens, vídeos e áudios')}</legend>
                <label className="pref-check pref-switch" data-preference-keywords={fields.showSelectedImageInfo.keywords}>
                  <input type="checkbox" role="switch" checked={showSelectedImageInfo} aria-describedby="selected-image-info-hint"
                    onChange={event => setShowSelectedImageInfo(event.target.checked)} />
                  {fields.showSelectedImageInfo.label}
                </label>
                <p className="pref-note" id="selected-image-info-hint">
                  {t('Exibe o formato e as dimensões originais abaixo da imagem, por exemplo, PNG · 1920 × 1080 px.')}
                </p>
                {(['showImageOccurrences', 'showVideoOccurrences', 'showAudioOccurrences'] as const).map(key => (
                  <label key={key} className="pref-check" data-preference-keywords={fields[key].keywords}>
                    <input type="checkbox" checked={mediaOccurrences[key]} onChange={event =>
                      setMediaOccurrences({ ...mediaOccurrences, [key]: event.target.checked })} />
                    {fields[key].label}
                  </label>
                ))}
                <label className="pref-check">
                  <input type="checkbox" checked={showOpenMediaInDefaultApp} aria-describedby="default-media-hint"
                    onChange={event => setShowOpenMediaInDefaultApp(event.target.checked)} />
                  {fields.showOpenMediaInDefaultApp.label}
                </label>
                <p className="pref-note" id="default-media-hint">{t('Abre o arquivo com o aplicativo associado a ele no sistema. Para links, o comando baixa uma cópia temporária ao ser escolhido.')}</p>
                <PlaybackSetting label={fields.localAnimationMode.label} value={localAnimationMode} onChange={setLocalAnimationMode} />
                <PlaybackSetting label={fields.webAnimationMode.label} value={webAnimationMode} onChange={setWebAnimationMode} remote hint="animation-web-hint" />
                <p className="pref-note" id="animation-web-hint">
                  {t('GIF, WebP, PNG e JPEG. O modo automático carrega a imagem do site ao abrir a nota.')}
                </p>
                <label className="pref-check">
                  <input type="checkbox" checked={includeImageSourceLink}
                    onChange={event => setImageSourceLink(event.target.checked)} />
                  {fields.includeImageSourceLink.label}
                </label>
                <label className="pref-check">
                  <input type="checkbox" checked={pasteYoutubeCards}
                    onChange={event => setPasteYoutubeCards(event.target.checked)} />
                  {fields.pasteYoutubeCards.label}
                </label>
                <label className="pref-check" data-preference-keywords={fields.fetchYoutubeTitleOnInsert.keywords}>
                  <input type="checkbox" checked={fetchYoutubeTitleOnInsert} aria-describedby="youtube-title-lookup-hint"
                    onChange={event => setFetchYoutubeTitleOnInsert(event.target.checked)} />
                  {fields.fetchYoutubeTitleOnInsert.label}
                </label>
                <p className="pref-note" id="youtube-title-lookup-hint">
                  {t('Para cartões sem título, o app envia o ID de cada vídeo ao YouTube uma vez por inserção, mesmo ao colar vários links. Os títulos encontrados ficam salvos na nota.')}
                </p>
                <label className="pref-check">
                  <input type="checkbox" checked={includeYoutubeSourceLink}
                    onChange={event => setYoutubeSourceLink(event.target.checked)} />
                  {fields.includeYoutubeSourceLink.label}
                </label>
              </fieldset>
              <fieldset className="confirm-options">
                <legend data-preference-keywords="continuidade execução reprodução fundo aba">{t('Ao mudar de aba')}</legend>
                {(['keepPdfOpen', 'keepWebsiteOpen', 'keepVideoPlaying', 'keepYoutubePlaying', 'keepAnimationPlaying'] as const).map(key => (
                  <label key={key} className="pref-check pref-switch">
                    <input type="checkbox" role="switch" checked={continuity[key]}
                      disabled={key === 'keepAnimationPlaying' && continuity.playAnimationsOnOpen}
                      aria-describedby={key === 'keepAnimationPlaying' ? 'continuity-hint play-animations-hint' : 'continuity-hint'}
                      onChange={event => setContinuity({ ...continuity, [key]: event.target.checked })} />
                    {fields[key].label}
                  </label>
                ))}
                <p className="pref-note" id="continuity-hint">
                  {t('Válido enquanto a aba da nota estiver aberta. Ao minimizar o {app}, o YouTube pausa.')}
                </p>
                <label className="pref-check pref-switch">
                  <input type="checkbox" role="switch" checked={continuity.playAnimationsOnOpen}
                    aria-describedby="play-animations-hint"
                    onChange={event => setContinuity({ ...continuity, playAnimationsOnOpen: event.target.checked })} />
                  {fields.playAnimationsOnOpen.label}
                </label>
                <p className="pref-note" id="play-animations-hint">
                  {t('Ao entrar ou voltar à nota, inicia GIFs e WebPs animados, inclusive os da web que exigiam um clique. Itens sem prévia continuam fechados. A escolha de continuidade fica guardada.')}
                </p>
                <label className="pref-check pref-switch" data-preference-keywords={fields.resumeYoutubeOnReturn.keywords}>
                  <input type="checkbox" role="switch" checked={resumeYoutubeOnReturn}
                    aria-describedby="resume-youtube-hint" onChange={event => setResumeYoutubeOnReturn(event.target.checked)} />
                  {fields.resumeYoutubeOnReturn.label}
                </label>
                <p className="pref-note" id="resume-youtube-hint">
                  {t('Para o YouTube, quando o player flutuante estiver desativado ou a janela tiver sido minimizada.')}
                </p>
              </fieldset>
              <fieldset className="confirm-options">
                <legend>{t('Velocidade e quadros')}</legend>
                <label className="pref-check pref-switch" data-preference-keywords={fields.rememberMediaSpeed.keywords}>
                  <input type="checkbox" role="switch" checked={rememberMediaSpeed}
                    onChange={event => setRememberMediaSpeed(event.target.checked)} />
                  {fields.rememberMediaSpeed.label}
                </label>
                <label className="pref-select">{fields.mediaFrameKeys.label}
                  <select value={mediaFrameKeys} onChange={event => setMediaFrameKeys(event.target.value as typeof mediaFrameKeys)}>
                    <option value="brackets">{t('Colchetes [ e ]')}</option>
                    <option value="auto">{t('Setas em pausa, Shift + setas e vírgula ou ponto')}</option>
                    <option value="shift">Shift + ← / →</option>
                    <option value="punctuation">{t('Vírgula e ponto')}</option>
                    <option value="off">{t('Desativado')}</option>
                  </select>
                </label>
                <label className="pref-select">{fields.mediaFrameWheel.label}
                  <select value={mediaFrameWheel} onChange={event => setMediaFrameWheel(event.target.value as typeof mediaFrameWheel)}>
                    <option value="off">{t('Desativado')}</option>
                    <option value="normal">{t('Rolar para baixo avança')}</option>
                    <option value="inverted">{t('Rolar para cima avança')}</option>
                  </select>
                </label>
                <p className="pref-note">{mediaFrameKeys === 'brackets' ? t('Clique no vídeo ou na animação para usar [ e ]. A roda funciona sobre a mídia em foco.') : t('Os comandos pausam a mídia em foco. A roda funciona sobre vídeos e animações do {app}.')}</p>
              </fieldset>
              <fieldset className="confirm-options">
                <legend>{t('Arquivos de áudio e vídeo')}</legend>
                <PlaybackSetting label={fields.localMediaMode.label} value={localMediaMode} onChange={setLocalMediaMode} hint="av-playback-hint" />
                <PlaybackSetting label={fields.webMediaMode.label} value={webMediaMode} onChange={setWebMediaMode} remote hint="av-playback-hint" />
                <p className="pref-note" id="av-playback-hint">{t('Ao abrir a nota, só o primeiro arquivo marcado para reprodução automática começa a tocar. Se for um link, o {app} acessa o site de origem.')}</p>
                <label className="pref-check">
                  <input type="checkbox" checked={showLocalVideoThumbnails}
                    onChange={event => setShowLocalVideoThumbnails(event.target.checked)} />
                  {fields.showLocalVideoThumbnails.label}
                </label>
                <label className="pref-check">
                  <input type="checkbox" checked={showWebVideoThumbnails} aria-describedby="web-video-thumb-hint"
                    onChange={event => setShowWebVideoThumbnails(event.target.checked)} />
                  {fields.showWebVideoThumbnails.label}
                </label>
                <p className="pref-note" id="web-video-thumb-hint">{t('A miniatura carrega um quadro do vídeo do site quando o cartão aparece na nota.')}</p>
              </fieldset>
              <fieldset className="confirm-options">
                <legend data-preference-keywords="embed automático">{t('Incorporação ao colar links')}</legend>
                <label className="pref-check" data-preference-keywords={fields.pasteWebsiteCards.keywords}>
                  <input type="checkbox" checked={pasteWebsiteCards} aria-describedby="website-paste-hint embed-paste-hint"
                    onChange={event => setPasteWebsiteCards(event.target.checked)} />
                  {fields.pasteWebsiteCards.label}
                </label>
                <p className="pref-note" id="website-paste-hint">{t('Ao colar um endereço sozinho, o {app} acessa o site e abre a página na nota.')}</p>
                <label className="pref-check">
                  <input type="checkbox" checked={pastePdfCards} aria-describedby="embed-paste-hint"
                    onChange={event => setPastePdfCards(event.target.checked)} />
                  {fields.pastePdfCards.label}
                </label>
                <p className="pref-note" id="embed-paste-hint">
                  {t('Para mudar o padrão em uma única nota, use Opções da nota. Você também pode clicar com o botão direito em um link para incorporá-lo.')}
                </p>
              </fieldset>
              <fieldset className="confirm-options">
                <legend>{t('Documentos na nota')}</legend>
                {(['previewPdf', 'previewText', 'previewMarkdown'] as const).map(key => (
                  <label key={key} className="pref-check">
                    <input type="checkbox" id={key === 'previewMarkdown' ? 'pref-preview-markdown' : undefined}
                      checked={documentPreviews[key]} aria-describedby="document-preview-hint" onChange={event =>
                      setDocumentPreviews({ ...documentPreviews, [key]: event.target.checked })} />
                    {fields[key].label}
                  </label>
                ))}
                <p className="pref-note" id="document-preview-hint">{t('Clique no cartão para ler o documento. Se for um link, o conteúdo é carregado ao abrir a prévia.')}</p>
                <div className="pref-markdown-editing" data-preference-parent="pref-preview-markdown">
                  <label className="pref-check" data-preference-keywords={fields.markdownAutoEdit.keywords}>
                    <input type="checkbox" disabled={!documentPreviews.previewMarkdown} checked={documentPreviews.markdownAutoEdit}
                      aria-describedby="markdown-auto-edit-hint" onChange={event =>
                        setDocumentPreviews({ ...documentPreviews, markdownAutoEdit: event.target.checked })} />
                    {fields.markdownAutoEdit.label}
                  </label>
                  <p className="pref-note" id="markdown-auto-edit-hint">
                    {t('Ao abrir um arquivo local no cartão, você já pode escrever. Desmarque para começar pela leitura e liberar a edição pelo menu ⋯.')}
                  </p>
                  <label className="pref-check" data-preference-keywords={fields.markdownAutoSaveLinked.keywords}>
                    <input type="checkbox" disabled={!documentPreviews.previewMarkdown} checked={documentPreviews.markdownAutoSaveLinked}
                      aria-describedby="markdown-auto-save-hint" onChange={event =>
                        setDocumentPreviews({ ...documentPreviews, markdownAutoSaveLinked: event.target.checked })} />
                    {fields.markdownAutoSaveLinked.label}
                  </label>
                  <p className="pref-note" id="markdown-auto-save-hint">
                    {t('Vale apenas para os vínculos desta biblioteca. As alterações são gravadas diretamente no arquivo original.')}
                  </p>
                </div>
                <label className="pref-check" data-preference-keywords={fields.previewAseprite.keywords}>
                  <input type="checkbox" checked={documentPreviews.previewAseprite} onChange={event =>
                    setDocumentPreviews({ ...documentPreviews, previewAseprite: event.target.checked })} />
                  {fields.previewAseprite.label}
                </label>
              </fieldset>
              <fieldset className="confirm-options">
                <legend>{t('Leitor de PDF')}</legend>
                {(['pdfResume', 'pdfExpand', 'pdfConfirmDelete', 'pdfSelectionLinks', 'showPdfOccurrences'] as const).map(key => (
                  <label key={key} className="pref-check" data-preference-keywords={fields[key].keywords}>
                    <input type="checkbox" checked={documentPreviews[key]} onChange={event =>
                      setDocumentPreviews({ ...documentPreviews, [key]: event.target.checked })} />
                    {fields[key].label}
                  </label>
                ))}
                <div className="pref-pdf-colors" data-preference-field>
                  <label htmlFor="pref-pdf-color-0">{fields.pdfColors.label}</label>
                  {documentPreviews.pdfColors.map((color, index) => (
                    <input key={index} id={'pref-pdf-color-' + index} type="color" value={color} aria-label={t('Cor {0} do marca-texto de PDF', index + 1)}
                      onChange={event => setDocumentPreviews({ ...documentPreviews,
                        pdfColors: documentPreviews.pdfColors.with(index, event.target.value) })} />
                  ))}
                  <button type="button" className="secondary"
                    onClick={() => setDocumentPreviews({ ...documentPreviews, pdfColors: defaultPdfColors })}>
                    {t('Restaurar cores padrão')}
                  </button>
                </div>
              </fieldset>
              <FileAssociations rules={fileAssociations} change={setFileAssociations}
                indicators={storageIndicators} setIndicators={setStorageIndicators} />
              <fieldset className="confirm-options">
                <legend>{t('Importação de conversas')}</legend>
                <label className="pref-check">
                  <input id="pref-import-conversations" type="checkbox" checked={enableConversationImport} aria-describedby="conversation-import-hint"
                    onChange={event => setEnableConversationImport(event.target.checked)} />
                  {fields.enableConversationImport.label}
                </label>
                <p className="pref-note" id="conversation-import-hint">{t('O menu Arquivo permite escolher o HTML salvo no computador e importar as imagens da pasta que o acompanha.')}</p>
                <label className="pref-check" data-preference-parent="pref-import-conversations">
                  <input type="checkbox" checked={downloadConversationImages} disabled={!enableConversationImport}
                    onChange={event => setDownloadConversationImages(event.target.checked)} />
                  {fields.downloadConversationImages.label}
                </label>
              </fieldset>
              <details className="typing-preferences">
                <summary>{fields.markdownTyping.label}</summary>
                <label className="pref-check">
                  <input id="pref-markdown-typing" type="checkbox" checked={markdownTyping.enabled}
                    onChange={(e) => setMarkdownTyping({ ...markdownTyping, enabled: e.target.checked })} />
                  {t('Converter Markdown durante a digitação')}
                </label>
                <fieldset data-preference-parent="pref-markdown-typing" disabled={!markdownTyping.enabled}>
                  <legend>{t('Conversões')}</legend>
                  {markdownKeys.map((key) => (
                    <label key={key} className="pref-check">
                      <input id={'pref-markdown-' + key} type="checkbox" aria-label={markdownShortcuts[key][0]} checked={markdownTyping[key]}
                        onChange={(e) => setMarkdownTyping({ ...markdownTyping, [key]: e.target.checked })} />
                      <span>{markdownShortcuts[key][0]}<code>{markdownShortcuts[key][1]}</code></span>
                    </label>
                  ))}
                </fieldset>
                <fieldset data-preference-parent="pref-markdown-typing" disabled={!markdownTyping.enabled}>
                  <legend>{t('Deixar espaços das extremidades sem formatação')}</legend>
                  <p className="pref-note" id="markdown-spaces-hint">{t('Os espaços junto aos delimitadores continuam no texto. Pela barra de ferramentas, a formatação cobre toda a seleção.')}</p>
                  {inlineMarkKeys.map(key => (
                    <label key={key} className="pref-check" data-preference-parent={'pref-markdown-' + key}>
                      <input type="checkbox" checked={markdownTrimSpaces[key]} disabled={!markdownTyping[key]}
                        aria-label={t('Ignorar espaços nas bordas em') + ' ' + markdownShortcuts[key][0].toLowerCase()}
                        aria-describedby="markdown-spaces-hint"
                        onChange={event => setMarkdownTrimSpaces({ ...markdownTrimSpaces, [key]: event.target.checked })} />
                      {markdownShortcuts[key][0]}
                    </label>
                  ))}
                </fieldset>
              </details>
              <label>
                {fields.fontFamily.label}
                <select value={term} onChange={(e) => setTerm(e.target.value)}>
                  {FONT_FAMILIES.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                {fields.fontSize.label}
                <select value={draftSize} onChange={(e) => setDraftSize(e.target.value)}>
                  {FONT_SIZES.map((v) => (
                    <option key={v} value={v}>
                      {v} pt
                    </option>
                  ))}
                </select>
              </label>
              <label className="pref-check">
                <input
                  type="checkbox"
                  checked={showActionNotices}
                  onChange={(e) => setShowActionNotices(e.target.checked)}
                />
                {fields.showActionNotices.label}
              </label>
              <fieldset className="confirm-options">
                <legend>{t('Histórico de versões por nota')}</legend>
                <label className="pref-check" data-preference-keywords={fields.versionHistoryEnabled.keywords}>
                  <input id="pref-version-history" type="checkbox" checked={versions.versionHistoryEnabled}
                    aria-describedby="version-history-hint"
                    onChange={event => setVersions({ ...versions, versionHistoryEnabled: event.target.checked })} />
                  {fields.versionHistoryEnabled.label}
                </label>
                <p className="pref-note" id="version-history-hint">
                  {t('Só as notas alteradas geram versões automáticas. Desativar a opção mantém as versões existentes.')}
                </p>
                <label className="pref-limit" data-preference-parent="pref-version-history" data-preference-keywords={fields.versionIntervalMinutes.keywords}>
                  {fields.versionIntervalMinutes.label}
                  <select value={versions.versionIntervalMinutes} disabled={!versions.versionHistoryEnabled}
                    onChange={event => setVersions({ ...versions, versionIntervalMinutes: Number(event.target.value) })}>
                    {versionOptions.versionIntervalMinutes.map(n => <option key={n} value={n}>{plural(n, '{0} minuto', '{0} minutos')}</option>)}
                  </select>
                </label>
                <label className="pref-limit" data-preference-keywords={fields.versionRetentionDays.keywords}>
                  {fields.versionRetentionDays.label}
                  <select value={versions.versionRetentionDays} aria-describedby="version-limits-hint"
                    onChange={event => setVersions({ ...versions, versionRetentionDays: Number(event.target.value) })}>
                    {versionOptions.versionRetentionDays.map(n => <option key={n} value={n}>{n} {t('dias')}</option>)}
                  </select>
                </label>
                <label className="pref-limit" data-preference-keywords={fields.versionStorageMB.keywords}>
                  {fields.versionStorageMB.label}
                  <select value={versions.versionStorageMB} aria-describedby="version-limits-hint"
                    onChange={event => setVersions({ ...versions, versionStorageMB: Number(event.target.value) })}>
                    {versionOptions.versionStorageMB.map(n => <option key={n} value={n}>{n} MB</option>)}
                  </select>
                </label>
                <p className="pref-note" id="version-limits-hint" data-preference-context>
                  {t('As versões manuais não expiram e contam no limite da biblioteca. Reduzir o prazo ou o espaço pode apagar as versões automáticas mais antigas.')}
                </p>
              </fieldset>
              <div data-preference-field data-preference-keywords={[fields.backupSetupReminder.keywords, t('Lembretes de backup'),
                t('Ativar backup'), t('Desativar backups automáticos?'), t('Alterar pasta…'), t('Pastas recentes'), t('Limpar histórico')].join(' ')}>
                {backupSettings}
              </div>
              <fieldset className="confirm-options">
                <legend data-preference-keywords="cópia de segurança cópias avisos frequência">{t('Lembretes de backup')}</legend>
                <label className="pref-check" data-preference-keywords={fields.backupSetupReminder.keywords}>
                  <input id="pref-backup-setup" type="checkbox" checked={backupSetupReminder}
                    aria-describedby="backup-setup-hint" onChange={event => setBackupSetupReminder(event.target.checked)} />
                  {fields.backupSetupReminder.label}
                </label>
                <label data-preference-parent="pref-backup-setup">
                  {fields.backupSetupMonths.label}
                  <select disabled={!backupSetupReminder} value={backupSetupMonths} aria-describedby="backup-setup-hint"
                    onChange={event => {
                      const value = event.target.value
                      setBackupSetupMonths(value === 'auto' ? 'auto' : Number(value) as 2 | 6 | 12)
                    }}>
                    <option value="auto">{t('Automático')}</option>
                    <option value="2">{t('2 meses')}</option>
                    <option value="6">{t('6 meses')}</option>
                    <option value="12">{t('12 meses')}</option>
                  </select>
                </label>
                <p className="pref-note" id="backup-setup-hint">
                  {t('Sem pasta definida, o modo automático exibe um lembrete a cada 2 meses. Após dois adiamentos, o intervalo passa para 6 meses.')}
                </p>
                <label className="pref-check" data-preference-keywords={fields.backupDriveReminder.keywords}>
                  <input id="pref-backup-drive" type="checkbox" checked={backupDriveReminder}
                    aria-describedby="backup-drive-hint" onChange={event => setBackupDriveReminder(event.target.checked)} />
                  {fields.backupDriveReminder.label}
                </label>
                <label data-preference-parent="pref-backup-drive">
                  {fields.backupDriveMonths.label}
                  <select disabled={!backupDriveReminder} value={backupDriveMonths} aria-describedby="backup-drive-hint"
                    onChange={event => setBackupDriveMonths(event.target.value === '6' ? 6 : 12)}>
                    <option value="6">{t('6 meses')}</option>
                    <option value="12">{t('12 meses')}</option>
                  </select>
                </label>
                <p className="pref-note" id="backup-drive-hint">
                  {t('O lembrete aparece quando a biblioteca e o backup estão no mesmo volume ou disco físico.')}
                </p>
                <p className="pref-note" data-preference-context>
                  {t('Essas opções não alteram a frequência dos backups nem os avisos de falha.')}
                </p>
              </fieldset>
              <label className="pref-check">
                <input
                  type="checkbox"
                  checked={confirmMove}
                  onChange={(e) => setConfirmMove(e.target.checked)}
                />
                {fields.confirmMoveMultiple.label}
              </label>
              <label className="pref-check">
                <input
                  type="checkbox"
                  id="pref-use-trash"
                  checked={deletion.useTrash}
                  aria-describedby={deletion.useTrash ? undefined : 'permanent-deletion-hint'}
                  onChange={(e) => setDeletion({ ...deletion, useTrash: e.target.checked })}
                />
                {fields.useTrash.label}
              </label>
              <fieldset className="confirm-options" data-preference-parent="pref-use-trash" disabled={!deletion.useTrash}>
                <legend>{fields.confirmTrash.label}</legend>
                {confirmationChoices.map(([key, label]) => (
                  <label key={key} className="pref-check">
                    <input
                      type="checkbox"
                      checked={deletion[key]}
                      onChange={(e) => setDeletion({ ...deletion, [key]: e.target.checked })}
                    />
                    {label}
                  </label>
                ))}
              </fieldset>
              {!deletion.useTrash && (
                <p className="pref-note" id="permanent-deletion-hint">{t('A exclusão permanente sempre pede confirmação.')}</p>
              )}
            </PreferenceSearch>
          ) : (
            <>
              <label>
                {addressField ? t('Endereço') : t('Nome')}
                <input
                  required
                  value={term}
                  maxLength={form.type === 'createNotebook' || form.type === 'rename' ? 180 : 4096}
                  placeholder={addressField ? 'https://…' : ''}
                  onChange={(e) => setTerm(e.target.value)}
                />
              </label>
              {form.type === 'video' && videoTitle.field}
            </>
          )}
          {reviewing && <p className="settings-review-notice" role="status" ref={reviewNotice} tabIndex={-1}>
            {t('Configurações importadas. Clique em Salvar para aplicar ou em Cancelar para descartar.')}
          </p>}
          {formError && (
            <p role="alert" className="danger">
              {formError}
            </p>
          )}
          <div className="dialog-actions">
            <button ref={cancelButton} type="button" className="cancel" disabled={busy} onClick={() => close()}>
              {t('Cancelar')}
            </button>
            <button
              disabled={busy || videoTitle.pending || (form.type === 'move' && term === 'choose')}
              className={form.type === 'delete' ? 'destructive' : 'primary'}
            >
              {action}
            </button>
          </div>
        </form>
        {editingShortcuts && createPortal(<ShortcutDialog initial={shortcuts} busy={busy} inPreferences
          close={() => editShortcuts(false)} save={next => {
            setShortcuts(next)
            editShortcuts(false)
          }} />, document.body)}
    </>
  )
}
