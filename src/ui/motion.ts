import { useCallback, type RefObject } from 'react'

// A newly opened menu should never overlap the text of a fading menu or form.
export function finishFloatingExits() {
  for (const layer of document.querySelectorAll('.surface-exit:has(> :is(.popup, dialog, .link-completion))'))
    layer.remove()
}

// React removes a conditional surface in the same commit that closes it.
// Reuse the detached element just for painting the exit. Its component,
// listeners and focus are released immediately, even on a quick reopen.
export function fadeOut(element: HTMLElement) {
  if (!window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return
  const { left, top, width, height } = element.getBoundingClientRect()
  const { opacity, display } = getComputedStyle(element)
  if (!width || !height || !Number(opacity)) return

  queueMicrotask(() => {
    // A ref can detach without an unmount. Nested surfaces, such as the
    // favorites panel, can also leave together with their parent.
    if (element.parentNode) return
    element.inert = true
    element.setAttribute('aria-hidden', 'true')
    element.removeAttribute('id')
    for (const field of element.querySelectorAll('[id]')) field.removeAttribute('id')
    element.dataset.leaving = ''
    Object.assign(element.style, {
      position: 'fixed', margin: '0', inset: 'auto', left: left + 'px', top: top + 'px',
      width: width + 'px', height: height + 'px', display, opacity,
    })
    const layer = document.createElement('div')
    layer.className = 'surface-exit'
    if (element instanceof HTMLDialogElement) layer.style.setProperty('--backdrop-opacity', opacity)
    layer.append(element)
    document.body.append(layer)
    const exit = element.getAnimations().find(animation =>
      animation instanceof CSSAnimation && animation.animationName === 'surface-out')
    const remove = () => layer.remove()
    if (exit) void exit.finished.then(remove, remove)
    else remove()
  })
}

export function surfaceRef(element: HTMLElement | null) {
  if (element) return () => fadeOut(element)
}

export function useFloatingRef<T extends HTMLElement>(ref: RefObject<T | null>) {
  return useCallback((element: T | null) => {
    ref.current = element
    if (!element) return
    finishFloatingExits()
    return () => {
      fadeOut(element)
      ref.current = null
    }
  }, [ref])
}
