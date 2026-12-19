import { File, FileText, Film, Globe, Headphones, Image, Link, ListFilter, Music, Play, Sigma, Table2, Text, X } from 'lucide-react'
import { t } from '../i18n'
import { searchKinds, type SearchKind } from '../shared/search-content'

const icons = { text: Text, table: Table2, formula: Sigma, note: Link, web: Globe, image: Image,
  video: Film, youtube: Play, audio: Headphones, spotify: Music, pdf: FileText, file: File }

export function typeLabels() {
  return {
    text: t('Texto'), table: t('Tabelas'), formula: t('Fórmulas'), note: t('Links internos'), web: t('Links da web'),
    image: t('Imagens'), video: t('Vídeos'), youtube: 'YouTube', audio: t('Áudios'), spotify: 'Spotify',
    pdf: t('PDFs'), file: t('Arquivos'),
  }
}

export function SearchTypes({ selected, change }: { selected: SearchKind[]; change: (types: SearchKind[]) => void }) {
  const labels = typeLabels()
  return <div className="search-types" role="group" aria-label={t('Tipos de conteúdo')}>
    <button type="button" aria-pressed={!selected.length} onClick={() => change([])}>{t('Todos')}</button>
    {searchKinds.map(kind => {
      const Icon = icons[kind]
      const checked = selected.includes(kind)
      return <label key={kind}>
        <input type="checkbox" checked={checked} onChange={() =>
          change(checked ? selected.filter(type => type !== kind) : [...selected, kind])} />
        <Icon aria-hidden="true" />{labels[kind]}
      </label>
    })}
  </div>
}

export function FiltersButton({ open, summary, toggle, clear }: {
  open: boolean; summary: string[]; toggle(): void; clear(): void
}) {
  const text = summary.join(' · ')
  return <div className="search-filter-buttons">
    <button type="button" aria-expanded={open} aria-label={t('Filtros')} title={text || t('Filtros')} onClick={toggle}>
      <ListFilter aria-hidden="true" />{t('Filtros')}
      {!!summary.length && <span>{summary.length}</span>}
    </button>
    {!!summary.length && <button type="button" aria-label={t('Limpar filtros')} title={t('Limpar filtros')} onClick={clear}>
      <X aria-hidden="true" />
    </button>}
  </div>
}

export function SearchTypeIcon({ kind }: { kind: SearchKind }) {
  const Icon = icons[kind]
  return <span className="search-result-type"><Icon aria-hidden="true" />{typeLabels()[kind]}</span>
}
