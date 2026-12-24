import { t } from '../i18n'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { fadeOut, finishFloatingExits, useFloatingRef } from './motion'

export function Tool({
  label,
  hint,
  active,
  expanded,
  controls,
  children,
  onClick,
  disabled,
  className = '',
}: {
  label: string
  hint?: string
  active?: boolean
  expanded?: boolean
  controls?: string
  children: ReactNode
  disabled?: boolean
  className?: string
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <button
      type="button"
      className={`tool ${active ? 'active' : ''} ${className}`}
      title={hint ?? label}
      aria-label={label}
      aria-description={hint}
      aria-pressed={active}
      aria-expanded={expanded}
      aria-controls={controls}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

export type Anchor = { x: number; y: number }
export function anchorAt(element: HTMLElement): Anchor {
  const box = element.getBoundingClientRect()
  return { x: box.left, y: box.bottom + 5 }
}

const popupActions = 'button:not(:disabled), input[type=checkbox]:not(:disabled)'

export function Popup({
  at,
  close,
  children,
  label,
  id,
  above = false,
  focusFirst = false,
  focusVisible,
  trigger,
  focusSlider = false,
  keepMarkerSelection = false,
}: {
  at: Anchor
  close: () => void
  children: ReactNode
  label: string
  id?: string
  above?: boolean
  focusFirst?: boolean
  focusVisible?: boolean
  trigger?: HTMLElement
  focusSlider?: boolean
  keepMarkerSelection?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const attachPopup = useFloatingRef(ref)
  const [pos, setPos] = useState({ ...at, above: false })
  useLayoutEffect(() => {
    if (!focusFirst && !focusSlider) return
    const popup = ref.current!
    const invoker = document.activeElement
    popup.querySelector<HTMLElement>(focusSlider ? 'input[type=range]' : popupActions)?.focus({ focusVisible })
    return () => {
      if (invoker instanceof HTMLElement && popup.contains(document.activeElement))
        invoker.focus({ preventScroll: true })
    }
  }, [focusFirst, focusSlider, focusVisible])
  useLayoutEffect(() => {
    const box = ref.current!.getBoundingClientRect()
    const y = Math.max(4, Math.min(above ? at.y - box.height : at.y, innerHeight - box.height - 6))
    setPos({
      x: Math.max(4, Math.min(at.x, innerWidth - box.width - 6)),
      y, above: at.y > y + box.height / 2,
    })
  }, [at, above])
  useEffect(() => {
    const click = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !trigger?.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', click, true)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', click, true)
      document.removeEventListener('keydown', key)
    }
  }, [close, trigger])
  return createPortal(
    <div
      id={id}
      role="group"
      aria-label={label}
      data-editor-toolbar-popup={keepMarkerSelection || trigger?.closest('[role=toolbar]') ? '' : undefined}
      className="popup"
      data-above={pos.above ? '' : undefined}
      ref={attachPopup}
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={(event) => {
        if (!focusFirst || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
            (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
        // A closing submenu can still contain buttons during its exit animation.
        const actions = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(popupActions))
          .filter(action => action.closest('.popup') === event.currentTarget)
        const current = actions.findIndex((action) => action === document.activeElement)
        event.preventDefault()
        actions[(current + (event.key === 'ArrowDown' ? 1 : -1) + actions.length) % actions.length]?.focus()
      }}
    >
      {children}
    </div>,
    // A popup attached to the body would be behind a fullscreen reader.
    document.fullscreenElement?.contains(trigger ?? null) ? document.fullscreenElement : document.body,
  )
}

export function MenuItem({
  icon,
  label,
  title,
  hint,
  shortcut,
  onClick,
  disabled,
  danger,
  pressed,
}: {
  icon?: ReactNode
  label: string
  title?: string
  hint?: string
  shortcut?: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean | 'soft'
  pressed?: boolean
}) {
  return (
    <button
      type="button"
      className={'menu-item' + (danger === 'soft' ? ' soft-danger' : danger ? ' danger' : '')}
      title={title}
      aria-label={shortcut || pressed !== undefined ? label : undefined}
      aria-pressed={pressed}
      aria-keyshortcuts={shortcut?.replace(/^Ctrl\+/i, 'Control+').replace(/Espaço$/, 'Space')
        .replace('←', 'ArrowLeft').replace('→', 'ArrowRight').replace('↑', 'ArrowUp').replace('↓', 'ArrowDown')
        .replace(/\bEsc$/, 'Escape') || undefined}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon}
      {label}
      {(shortcut || hint) && <kbd>{shortcut || hint}</kbd>}
    </button>
  )
}

export function Dialog({
  title,
  close,
  children,
  keepMarkerSelection = false,
  dismissOnBackdrop,
}: {
  title: string
  close: () => void
  children: ReactNode
  keepMarkerSelection?: boolean
  dismissOnBackdrop?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dlg = ref.current!
    finishFloatingExits()
    dlg.showModal()
    const field = dlg.querySelector<HTMLElement>('[data-initial-focus]:enabled') ??
      dlg.querySelector<HTMLElement>('input:enabled,select:enabled,textarea:enabled')
    field?.focus()
    if (field instanceof HTMLInputElement) field.select()
    return () => {
      fadeOut(dlg)
      dlg.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      closedby={dismissOnBackdrop ? 'any' : undefined}
      data-editor-toolbar-popup={keepMarkerSelection ? '' : undefined}
      onCancel={(e) => {
        e.preventDefault()
        // A confirmation opened through a portal can have a parent dialog.
        e.stopPropagation()
        close()
      }}
      aria-label={title}
    >
      <div className="dialog-heading">
        <h2>{title}</h2>
        <Tool label={t('Fechar')} onClick={close}>
          <X />
        </Tool>
      </div>
      {children}
    </dialog>
  )
}
