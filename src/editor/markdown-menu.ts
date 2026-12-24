export function markdownMenu(parent: HTMLElement) {
  const menu = parent.appendChild(document.createElement('div'))
  menu.popover = 'auto'
  menu.className = 'markdown-options'
  menu.tabIndex = -1
  menu.setAttribute('role', 'menu')
  function item(label: string, run: () => void, enabled = true) {
    const button = menu.appendChild(document.createElement('button'))
    button.type = 'button'
    button.setAttribute('role', 'menuitem')
    button.textContent = label
    button.disabled = !enabled
    button.onmousedown = event => event.preventDefault()
    button.onclick = () => { menu.hidePopover(); run() }
  }
  function show(x: number, y: number, keyboard: boolean) {
    menu.showPopover()
    const zoom = menu.currentCSSZoom || 1
    const box = menu.getBoundingClientRect()
    menu.style.left = Math.max(4, Math.min(x, innerWidth - box.width - 4)) / zoom + 'px'
    menu.style.top = Math.max(4, Math.min(y, innerHeight - box.height - 4)) / zoom + 'px'
    // With no available destination there is only a disabled explanation.
    // Keep Escape in the popover instead of letting the editor consume it.
    if (keyboard) (menu.querySelector<HTMLButtonElement>('button:enabled') ?? menu).focus({ preventScroll: true })
  }
  menu.onkeydown = event => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      menu.hidePopover()
      return
    }
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button:enabled')]
    const i = buttons.findIndex(button => button === document.activeElement)
    const index = (i + buttons.length + (event.key === 'ArrowUp' ? -1 : 1)) % buttons.length
    buttons[index]?.focus()
  }
  return { menu, item, show }
}
