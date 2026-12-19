import { t } from '../i18n'
import { createContext, useContext } from 'react'
import { BookOpen, Circle, FileText, Folder, FolderOpen, type LucideIcon } from 'lucide-react'
import type { Preferences, TreeItem } from '../shared/api'

export type IconAppearance = Pick<Preferences, 'treeIconStyle' | 'treeIconColors'>
type Appearance = IconAppearance & Pick<Preferences, 'highlightCurrentPage' | 'showCurrentPageIcon'>
export const LibraryAppearance = createContext<Appearance | undefined>(undefined)

export function CurrentPageIcon() {
  const prefs = useContext(LibraryAppearance)
  if (!prefs?.highlightCurrentPage || !prefs.showCurrentPageIcon) return null
  return <span className="tree-current-icon" title={t('Nota atualmente aberta')} aria-hidden="true">
    <Circle>
      <circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none" />
    </Circle>
  </span>
}

export function LibraryIcon({ item, appearance, open, standard, className, label }: {
  item: Pick<TreeItem, 'id' | 'kind' | 'parentId'>
  appearance?: IconAppearance
  open?: boolean
  standard?: LucideIcon
  className?: string
  label?: string
}) {
  const inherited = useContext(LibraryAppearance)
  const prefs = appearance ?? inherited
  const notebook = item.kind === 'notebook'
  let Icon = FileText
  if (notebook) Icon = prefs?.treeIconStyle === 'folders' ? Folder :
    standard ?? (item.parentId === null ? BookOpen : open ? FolderOpen : Folder)
  return <Icon className={className} style={{ color: prefs?.treeIconColors[item.id] }}
    role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
}
