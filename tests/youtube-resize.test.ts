import { Editor } from '@tiptap/core'
import { expect, it, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'

it('cancela o arraste com Escape e preserva o cartão durante ajuste, desfazer e refazer', () => {
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({ element, extensions: editorExtensions(), content: { type: 'doc', content: [
    { type: 'youtubeCard', attrs: { videoId: 'M7lc1UVf-VE', title: 'Aula' } },
  ] } })
  try {
    const figure = editor.view.nodeDOM(0) as HTMLElement
    const grip = figure.querySelector<HTMLButtonElement>('[role=slider].resize-corner')!
    const original = editor.state.doc
    vi.spyOn(figure, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 960, 630))
    Object.defineProperty(figure, 'currentCSSZoom', { value: 1.5 })
    Object.defineProperty(figure.parentElement!, 'clientWidth', { value: 780 })
    grip.setPointerCapture = vi.fn()
    function pointer(type: string, y: number, buttons = type === 'pointerup' ? 0 : 1) {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.assign(event, { pointerId: 1, button: 0, buttons, isPrimary: true, clientX: 0, clientY: y })
      grip.dispatchEvent(event)
    }
    function key(key: string, shiftKey = false) {
      grip.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, shiftKey }))
    }
    pointer('pointerdown', 10)
    pointer('pointermove', 64)
    expect(figure.style.getPropertyValue('--youtube-width')).toBe('704px')
    expect(editor.state.doc.eq(original)).toBe(true)
    key('Escape')
    pointer('pointerup', 64)
    expect(figure.style.getPropertyValue('--youtube-width')).toBe('')
    expect(editor.state.doc.eq(original)).toBe(true)

    // A release outside the window may leave only a move with no buttons.
    pointer('pointerdown', 10)
    pointer('pointermove', 64)
    expect(figure.querySelector('[data-resizing]')).not.toBeNull()
    pointer('pointermove', 65, 0)
    expect(figure.querySelector('[data-resizing]')).toBeNull()
    expect(figure.style.getPropertyValue('--youtube-width')).toBe('')
    expect(editor.state.doc.eq(original)).toBe(true)

    key('ArrowRight', true)
    expect(editor.state.doc.nodeAt(0)!.attrs.width).toBe(650)
    expect(editor.view.nodeDOM(0)).toBe(figure)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    expect(editor.view.nodeDOM(0)).toBe(figure)
    expect(figure.style.getPropertyValue('--youtube-width')).toBe('650px')
  } finally {
    editor.destroy()
    element.remove()
  }
})
