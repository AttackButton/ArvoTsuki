import { t } from '../i18n'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'lucide-react'
import type { Editor } from '@tiptap/core'
import { outlineHeadings, type OutlineHeading } from '../editor/heading-anchors'
import { jumpToHeading } from './heading-links'
import { Dialog, Tool } from './Controls'
import './heading-outline.css'

export function HeadingOutline({ editor, close, copy }: {
  editor: Editor
  close: () => void
  copy: (heading: OutlineHeading) => void
}) {
  const [doc, setDoc] = useState(editor.state.doc)
  useEffect(() => {
    const update = () => setDoc(editor.state.doc)
    editor.on('update', update)
    return () => { editor.off('update', update) }
  }, [editor])
  const headings = useMemo(() => outlineHeadings(doc), [doc])
  return <Dialog title={t('Sumário da nota')} close={close}>
    {headings.length ? <ol className="heading-outline">
      {headings.map((heading, i) => <li key={heading.anchorId ?? heading.pos}>
        <button type="button" className="menu-item" title={heading.path}
          style={{ paddingInlineStart: (heading.level - 1) * 12 + 6 }}
          onClick={() => { close(); requestAnimationFrame(() => { if (!editor.isDestroyed) jumpToHeading(editor.view, heading.pos) }) }}>
          <small>{i + 1}</small> {heading.label}
        </button>
        {(editor.isEditable || heading.anchorId) && <Tool label={t('Copiar link para este título ·') + ' ' + heading.path}
          onClick={() => copy(heading)}><Link /></Tool>}
      </li>)}
    </ol> : <p>{t('A nota ainda não tem títulos.')}</p>}
  </Dialog>
}
