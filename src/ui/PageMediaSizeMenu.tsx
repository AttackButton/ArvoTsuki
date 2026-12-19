import { t } from '../i18n'
import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { ChevronLeft, Folders } from 'lucide-react'
import {
  measureMedia, mediaKinds, mediaRows, referenceSize, sizeChoices, sizeCurrentPage, type MediaKind, type SizeChoice,
} from '../editor/page-media-sizes'
import { hasObjectSize } from '../editor/object-size'
import { MenuItem } from './Controls'
import { ObjectTypeFilters, sizeMenuTitle } from './ObjectTypeFilters'

export function PageMediaSizeMenu({ editor, kind, close, back, otherPages }: {
  editor: Editor; kind: MediaKind; close(): void; back(): void; otherPages(filter: MediaKind): void
}) {
  const [selected, setSelected] = useState(mediaKinds(kind))
  const [, redraw] = useState(0)
  useEffect(() => {
    const dom = editor.view.dom
    const loaded = () => redraw(value => value + 1)
    const observer = new MutationObserver(loaded)
    observer.observe(dom, { childList: true, subtree: true })
    dom.addEventListener('load', loaded, true)
    dom.addEventListener('loadedmetadata', loaded, true)
    return () => {
      observer.disconnect()
      dom.removeEventListener('load', loaded, true)
      dom.removeEventListener('loadedmetadata', loaded, true)
    }
  }, [editor])
  const filter = typeof kind === 'string' ? kind : selected
  const rows = mediaRows(editor.state.doc, filter)
  const custom = rows.some(({ node }) => hasObjectSize(node.attrs))
  const sizes = measureMedia(editor.view, filter)
  function apply(choice: SizeChoice) {
    sizeCurrentPage(editor, filter, choice)
    close()
    editor.view.focus()
  }
  return <>
    <h3>{sizeMenuTitle(kind)} {t('da nota')}</h3>
    {typeof kind !== 'string' && <>
      <ObjectTypeFilters selected={selected} change={setSelected} />
      <hr />
    </>}
    {(Object.keys(sizeChoices) as SizeChoice[]).map(choice => <MenuItem key={choice} label={sizeChoices[choice]}
      disabled={choice === 'auto' ? !custom : rows.length < 2 || !referenceSize(sizes, choice)}
      onClick={() => apply(choice)} />)}
    {rows.some(row => row.kind === 'documentFile' || row.kind === 'websiteCard') &&
      <p className="object-type-hint">{t('PDFs e sites recolhidos recebem o ajuste ao abrir. Só os abertos servem de referência nesta nota.')}</p>}
    <hr />
    <MenuItem label={t('Aplicar em outras notas…')} disabled={!selected.length} icon={<Folders />} onClick={() => { close(); otherPages(filter) }} />
    <MenuItem label={t('Voltar')} icon={<ChevronLeft />} onClick={back} />
  </>
}
