const floor = '--fold-scroll-top'

// The paper is zoomed, but the pane and the button's client rectangle use
// viewport pixels. Only a manual toggle should hold this point on screen.
export function anchorFoldButton(button: HTMLElement) {
  const pane = button.closest<HTMLElement>('.paper-scroll')
  const paper = button.closest<HTMLElement>('.paper')
  if (!pane || !paper) return
  const top = button.getBoundingClientRect().top
  return (replacement: HTMLElement) => {
    const delta = replacement.getBoundingClientRect().top - top
    if (!delta) return
    const target = pane.scrollTop + delta
    if (target > pane.scrollHeight - pane.clientHeight) {
      // The shortened note can no longer support the old scroll position.
      // Extend just the scroll range, never the editable document.
      if (!pane.style.getPropertyValue(floor)) watchFoldSpace(pane, paper)
      pane.style.setProperty(floor, target + 'px')
    }
    pane.scrollTop = target
  }
}

function watchFoldSpace(pane: HTMLElement, paper: HTMLElement) {
  const resize = new ResizeObserver(trim)
  const body = paper.querySelector('.reading-body') ?? paper
  function trim() {
    // A group collapse can hide the anchored arrow and leave the whole
    // note above the viewport. Its bottom padding is not readable content.
    const viewport = pane.getBoundingClientRect()
    if (!pane.scrollTop || !pane.clientHeight || body.getBoundingClientRect().bottom <= viewport.top ||
        paper.getBoundingClientRect().bottom >= viewport.bottom - 0.5) {
      pane.style.removeProperty(floor)
      pane.removeEventListener('scroll', trim)
      resize.disconnect()
    } else {
      pane.style.setProperty(floor, pane.scrollTop + 'px')
    }
  }
  pane.addEventListener('scroll', trim)
  resize.observe(paper)
  resize.observe(pane)
}
