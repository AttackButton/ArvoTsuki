import { t } from '../i18n'
import { allObjectKinds, objectLabels, type MediaKind } from '../editor/page-media-sizes'
import type { ObjectKind } from '../editor/object-size'
import './object-type-filters.css'

export function sizeMenuTitle(kind: MediaKind) {
  return kind === 'image' ? t('Tamanho das imagens') : kind === 'videos' ? t('Tamanho dos vídeos') : t('Tamanho dos objetos')
}

export function ObjectTypeFilters({ selected, change }: {
  selected: readonly ObjectKind[]
  change(selected: readonly ObjectKind[]): void
}) {
  return <div role="group" aria-label={t('Tipos de objeto')} className="object-type-filters">
    {allObjectKinds.map(kind => <label key={kind} className="toolbar-checkbox">
      <input type="checkbox" checked={selected.includes(kind)}
        onChange={event => change(event.target.checked ? [...selected, kind] : selected.filter(key => key !== kind))} />
      {objectLabels[kind]}
    </label>)}
  </div>
}
