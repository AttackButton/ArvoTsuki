import { t } from '../../i18n'
import { useRef, useState, type DragEvent } from 'react'
import { GripVertical } from 'lucide-react'
import { headerLabel } from '../../shared/header-index'
import type { HeaderField } from '../../shared/headers'

export function useFieldDrag(move: (from: number, to: number) => void) {
  const dragging = useRef<number | null>(null)
  const [over, setOver] = useState<number>()
  const end = () => { dragging.current = null; setOver(undefined) }
  function destination(e: DragEvent<HTMLElement>) {
    const from = dragging.current
    if (from === null) return
    e.preventDefault()
    e.stopPropagation()
    // A gap is after the preceding row when moving down, before the next one
    // when moving up. Hidden fields have no grip but still occupy layout indices.
    let previous: number | undefined
    for (const grip of e.currentTarget.querySelectorAll<HTMLElement>('[data-header-grip]')) {
      const index = Number(grip.dataset.headerGrip)
      const { top, bottom } = grip.parentElement!.getBoundingClientRect()
      if (e.clientY < top && from < index) return previous
      if (e.clientY < bottom) return index
      previous = index
    }
    return previous
  }
  return {
    container: {
      onDragOverCapture(e: DragEvent<HTMLElement>) { setOver(destination(e)) },
      onDragLeave(e: DragEvent<HTMLElement>) {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setOver(undefined)
      },
      onDropCapture(e: DragEvent<HTMLElement>) {
        const target = destination(e)
        if (dragging.current !== null && target !== undefined && dragging.current !== target)
          move(dragging.current, target)
        end()
      },
      onDragEnd: end,
    },
    grip(field: HeaderField, index: number) {
      const label = t('Arrastar {0}', headerLabel(field))
      const from = dragging.current
      return <span className="header-grip" title={label} aria-label={label} role="img" draggable
        data-header-grip={index} data-over={over === index && from !== null && from !== index
          ? (from > index ? 'before' : 'after') : undefined}
        onDragStart={e => {
          dragging.current = index
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('application/x-folio-header', String(index))
          e.stopPropagation()
        }}><GripVertical size={14} aria-hidden="true" /></span>
    },
  }
}

