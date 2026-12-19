import { Children, cloneElement, isValidElement, useLayoutEffect, useRef, useState,
  type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { t } from '../i18n'
import { MenuItem, Popup, type Anchor } from './Controls'
import { orientations } from './SplitHeader'
import { leafIds, resizeSplit, rotateSplit, splitGeometry, type Divider, type SplitLayout } from './split-layout'
import './split-workspace.css'

type Props = {
  layout: SplitLayout
  onLayout(layout: SplitLayout): void
  children: ReactNode
}
type PaneProps = { 'data-pane'?: number; style?: CSSProperties }
type Drag = { layout: SplitLayout; bar: Divider; pointer: number; start: number; delta: number }

function moved(layout: SplitLayout, bar: Divider, delta: number) {
  const value = Math.min(bar.max, Math.max(bar.min, bar.value + delta))
  return value === bar.value ? layout : resizeSplit(layout, bar.branch, value / bar.available)
}

export function SplitWorkspace({ layout, onLayout, children }: Props) {
  const surface = useRef<HTMLDivElement>(null)
  const previous = useRef([0])
  const split = !('pane' in layout)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const [menu, setMenu] = useState<{ branch: Divider['branch']; at: Anchor }>()
  useLayoutEffect(() => {
    if (!split) return
    const node = surface.current!
    const measure = () => setSize({ width: node.clientWidth, height: node.clientHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [split])

  // With many columns or rows the minimum sizes can exceed the viewport.
  // Reveal the new panel only once, leaving its own reading position alone.
  useLayoutEffect(() => {
    const node = surface.current!
    if (split && (node.clientWidth !== size.width || node.clientHeight !== size.height)) return
    const ids = leafIds(layout)
    const added = ids.find(id => !previous.current.includes(id))
    previous.current = ids
    if (added !== undefined) node.querySelector(':scope > [data-pane="' + added + '"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [layout, split, size])

  // Only commit the final size to App when the pointer is released.
  const activeDrag = drag?.layout === layout ? drag : null
  const preview = activeDrag ? moved(layout, activeDrag.bar, activeDrag.delta) : layout
  const rects = split ? splitGeometry(preview, size.width, size.height) : null
  const orientation = menu && orientations[menu.branch.axis]
  function separator(bar: Divider) {
    const vertical = bar.branch.axis === 'x'
    const position = (e: PointerEvent) => vertical ? e.clientX : e.clientY
    const percent = (n: number) => Math.round(n * 100 / bar.available)
    const reset = () => onLayout(resizeSplit(layout, bar.branch, 0.5))
    const label = t('Redimensionar divisão')
    return <div key={bar.path} className="split-separator" style={bar.box}
      role="separator" title={label} aria-label={label} tabIndex={0}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={percent(bar.min)} aria-valuemax={percent(bar.max)} aria-valuenow={percent(bar.value)}
      data-drag={activeDrag?.bar.path === bar.path || undefined}
      onContextMenu={e => {
        e.preventDefault()
        e.stopPropagation()
        setMenu({ branch: bar.branch, at: { x: e.clientX, y: e.clientY } })
      }}
      onDoubleClick={reset}
      onKeyDown={e => {
        const step = e.shiftKey ? 48 : 12
        const delta = e.key === (vertical ? 'ArrowLeft' : 'ArrowUp') ? -step
          : e.key === (vertical ? 'ArrowRight' : 'ArrowDown') ? step
          : e.key === 'Home' ? bar.min - bar.value : e.key === 'End' ? bar.max - bar.value : undefined
        if (delta === undefined && e.key !== 'Enter') return
        e.preventDefault()
        if (delta === undefined) reset()
        else onLayout(moved(layout, bar, delta))
      }}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag({ layout, bar, pointer: e.pointerId, start: position(e), delta: 0 })
      }}
      onPointerMove={e => {
        if (activeDrag?.pointer !== e.pointerId) return
        setDrag({ ...activeDrag, delta: position(e) - activeDrag.start })
      }}
      onPointerUp={e => {
        if (activeDrag?.pointer !== e.pointerId) return
        const next = moved(layout, activeDrag.bar, position(e) - activeDrag.start)
        setDrag(null)
        if (next !== layout) onLayout(next)
      }}
      onLostPointerCapture={() => setDrag(null)} />
  }

  // Keep the same DOM parent and React keys even in a single-pane workspace.
  // Remounting the editor would discard live webviews and media playback.
  return <div className="split-workspace" data-split={split || undefined}>
    <div ref={surface} className="split-surface" style={rects ? { minWidth: rects.minWidth, minHeight: rects.minHeight } : undefined}>
      {Children.map(children, child => {
        if (!rects || !isValidElement<PaneProps>(child)) return child
        const id = child.props['data-pane']
        const box = id === undefined ? null : rects.panes.get(id)
        return box ? cloneElement(child, { style: { ...child.props.style, ...box } }) : child
      })}
      {rects?.dividers.map(separator)}
      {menu && orientation && rects?.dividers.some(bar => bar.branch === menu.branch) &&
        <Popup at={menu.at} label={t('Redimensionar divisão')} close={() => setMenu(undefined)} focusFirst>
          <MenuItem icon={<orientation.Icon />} label={orientation.label} onClick={() => {
            setMenu(undefined)
            onLayout(rotateSplit(layout, menu.branch))
          }} />
        </Popup>}
    </div>
  </div>
}
