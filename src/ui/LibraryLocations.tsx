import { t } from '../i18n'
import { useMemo } from 'react'
import { Folder } from 'lucide-react'
import type { TreeItem } from '../shared/api'
import { namesakeLabels } from '../shared/tree'
import { LibraryIcon, type IconAppearance } from './LibraryIcon'

export function LibraryLocations({ items, selected, change, label, appearance }: {
  label: string
  appearance?: IconAppearance
  items: TreeItem[]
  selected: string[]
  change: (ids: string[]) => void
}) {
  const groups = useMemo(() => {
    const groups = new Map<string | null, TreeItem[]>()
    for (const item of items) {
      const children = groups.get(item.parentId)
      if (children) children.push(item)
      else groups.set(item.parentId, [item])
    }
    for (const children of groups.values()) children.sort((a, b) => a.position - b.position)
    return groups
  }, [items])
  const labels = useMemo(() => namesakeLabels(items), [items])
  const picked = new Set(selected)
  function rows(parent: string | null, prefix: string, level: number, inherited: boolean): React.ReactNode {
    return groups.get(parent)?.map(item => {
      const name = labels.get(item.id) ?? item.name
      const path = prefix + '/' + name
      const checked = inherited || picked.has(item.id)
      const notebook = item.kind === 'notebook'
      return <div key={item.id}>
        <label title={path} style={{ paddingInlineStart: 7 + level * 16 }}>
          <input type="checkbox" aria-label={path} disabled={inherited} checked={checked}
            onChange={event => change(event.target.checked
              ? [...selected, item.id] : selected.filter(id => id !== item.id))} />
          <LibraryIcon item={item} appearance={appearance} standard={Folder} /> <span>{name}</span>
        </label>
        {notebook && rows(item.id, path, level + 1, checked)}
      </div>
    })
  }
  return <details className="search-locations" open>
    <summary>{label}</summary>
    <div className="search-location-list" role="group" aria-label={label}>
      {items.length ? rows(null, '', 0, false) : t('A biblioteca está vazia.')}
    </div>
  </details>
}
