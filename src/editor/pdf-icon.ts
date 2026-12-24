import * as AlignJustify from 'lucide-react/icons/text-align-justify'
import * as ArrowRightLeft from 'lucide-react/icons/arrow-right-left'
import * as BookOpen from 'lucide-react/icons/book-open'
import * as Bookmark from 'lucide-react/icons/bookmark'
import * as BookmarkCheck from 'lucide-react/icons/bookmark-check'
import * as BookmarkPlus from 'lucide-react/icons/bookmark-plus'
import * as BookmarkX from 'lucide-react/icons/bookmark-x'
import * as Check from 'lucide-react/icons/check'
import * as CircleCheck from 'lucide-react/icons/circle-check'
import * as ChevronDown from 'lucide-react/icons/chevron-down'
import * as ChevronLeft from 'lucide-react/icons/chevron-left'
import * as ChevronRight from 'lucide-react/icons/chevron-right'
import * as ChevronUp from 'lucide-react/icons/chevron-up'
import * as ChevronsDownUp from 'lucide-react/icons/chevrons-down-up'
import * as ChevronsUpDown from 'lucide-react/icons/chevrons-up-down'
import * as Clipboard from 'lucide-react/icons/clipboard'
import * as ClipboardCopy from 'lucide-react/icons/clipboard-copy'
import * as Copy from 'lucide-react/icons/copy'
import * as CopyCheck from 'lucide-react/icons/copy-check'
import * as Crop from 'lucide-react/icons/crop'
import * as Download from 'lucide-react/icons/download'
import * as Ellipsis from 'lucide-react/icons/ellipsis'
import * as ExternalLink from 'lucide-react/icons/external-link'
import * as File from 'lucide-react/icons/file'
import * as FileOutput from 'lucide-react/icons/file-output'
import * as FilePlus from 'lucide-react/icons/file-plus'
import * as FileText from 'lucide-react/icons/file-text'
import * as FolderInput from 'lucide-react/icons/folder-input'
import * as Fullscreen from 'lucide-react/icons/fullscreen'
import * as GalleryVertical from 'lucide-react/icons/gallery-vertical'
import * as GalleryVerticalEnd from 'lucide-react/icons/gallery-vertical-end'
import * as Hand from 'lucide-react/icons/hand'
import * as Highlighter from 'lucide-react/icons/highlighter'
import * as Link2 from 'lucide-react/icons/link-horizontal'
import * as List from 'lucide-react/icons/list'
import * as ListFilter from 'lucide-react/icons/list-filter'
import * as Maximize2 from 'lucide-react/icons/maximize-2'
import * as MessageSquare from 'lucide-react/icons/message-square'
import * as MessageSquarePlus from 'lucide-react/icons/message-square-plus'
import * as Minimize from 'lucide-react/icons/minimize'
import * as Minimize2 from 'lucide-react/icons/minimize-2'
import * as Minus from 'lucide-react/icons/minus'
import * as Moon from 'lucide-react/icons/moon'
import * as MousePointer from 'lucide-react/icons/mouse-pointer'
import * as MousePointer2 from 'lucide-react/icons/mouse-pointer-2'
import * as Palette from 'lucide-react/icons/palette'
import * as Pencil from 'lucide-react/icons/pencil'
import * as Pin from 'lucide-react/icons/pin'
import * as Plus from 'lucide-react/icons/plus'
import * as RefreshCw from 'lucide-react/icons/refresh-cw'
import * as ScanText from 'lucide-react/icons/scan-text'
import * as Scissors from 'lucide-react/icons/scissors'
import * as Search from 'lucide-react/icons/search'
import * as Send from 'lucide-react/icons/send'
import * as Settings2 from 'lucide-react/icons/settings-2'
import * as SquareMousePointer from 'lucide-react/icons/square-mouse-pointer'
import * as StickyNote from 'lucide-react/icons/sticky-note'
import * as Sun from 'lucide-react/icons/sun'
import * as TextSelect from 'lucide-react/icons/square-dashed-text'
import * as Trash2 from 'lucide-react/icons/trash'
import * as Undo2 from 'lucide-react/icons/undo-2'
import * as Unlink from 'lucide-react/icons/link-broken'
import * as X from 'lucide-react/icons/x'
import * as ZoomIn from 'lucide-react/icons/zoom-in'
import * as ZoomOut from 'lucide-react/icons/zoom-out'

// Use the same Lucide paths as the React toolbar, without mounting React in
// each PDF, annotation or context menu managed by the editor's node views.
const icons = {
  AlignJustify, ArrowRightLeft, BookOpen, Bookmark, BookmarkCheck, BookmarkPlus, BookmarkX,
  Check, CircleCheck, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsDownUp, ChevronsUpDown,
  Clipboard, ClipboardCopy, Copy, CopyCheck, Crop, Download, Ellipsis,
  ExternalLink, File, FileOutput, FilePlus, FileText, FolderInput, Fullscreen,
  GalleryVertical, GalleryVerticalEnd, Hand, Highlighter, Link2, List, ListFilter,
  Maximize2, MessageSquare, MessageSquarePlus, Minimize, Minimize2, Minus, Moon,
  MousePointer, MousePointer2, Palette, Pencil, Pin, Plus, RefreshCw, ScanText, Scissors,
  Search, Send, Settings2, SquareMousePointer, StickyNote, Sun, TextSelect,
  Trash2, Undo2, Unlink, X, ZoomIn, ZoomOut,
} as unknown as Record<string, { __iconData: { size: number; node: [string, Record<string, string>][] } }>

export function pdfIcon(name: string): SVGSVGElement {
  const { node, size } = (icons[name] ?? icons.File).__iconData
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  for (const [key, value] of Object.entries({
    width: '16', height: '16', viewBox: `0 0 ${size} ${size}`, fill: 'none',
    stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round',
    'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
  })) svg.setAttribute(key, value)
  for (const [tag, attrs] of node) {
    const child = svg.appendChild(document.createElementNS(ns, tag))
    for (const [key, value] of Object.entries(attrs)) if (key !== 'key') child.setAttribute(key, value)
  }
  return svg
}

export function pdfButton(icon: string, label: string, action?: () => void) {
  const button = document.createElement('button')
  button.type = 'button'
  button.title = label
  button.setAttribute('aria-label', label)
  button.append(pdfIcon(icon))
  if (action) button.onclick = action
  return button
}
