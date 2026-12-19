import { Editor } from '@tiptap/core'
import { EditorState, NodeSelection } from '@tiptap/pm/state'
import { expect, it, vi } from 'vitest'
import { ImageResize, imagePageSize, sharedImageWidth } from '../src/editor/image-resize'
import { mediaRows } from '../src/editor/page-media-sizes'
import { layoutPageImage } from '../src/editor/sized-image-view'
import { editorExtensions } from '../src/editor/schema'
import { measurePageMedia, waitForImageSizes } from '../src/ui/measure-page-media'
import { defaults } from '../electron/preferences'
import { parseDocument } from '../src/editor/codec'

it('mede notas fechadas sem carregar animações de sites externos', async () => {
  const state = EditorState.create({ doc: parseDocument('![Animação](https://example.com/test.webp)') })
  const createElement = vi.spyOn(document, 'createElement')
  const readAnimation = vi.fn()
  try {
    expect(await measurePageMedia(state, 'image', 'maxWidth', document.body, defaults, 'nota', readAnimation)).toBeUndefined()
    expect(readAnimation).not.toHaveBeenCalled()
    expect(createElement.mock.calls.some(([tag]) => String(tag) === 'img')).toBe(false)
  } finally {
    createElement.mockRestore()
  }
})

it.each([['width', 84, false], ['height', 42, true]] as const)(
  'mede uma imagem com %s=%i assim que as dimensões são conhecidas, antes do evento load', async (axis, size, complete) => {
    const editor = new Editor({ extensions: editorExtensions(),
      content: '<p><img src="../assets/11111111-1111-1111-1111-111111111111.png" ' + axis + '="' + size + '"></p>' })
    try {
      const img = editor.view.nodeDOM(1) as HTMLImageElement
      Object.defineProperties(img, {
        complete: { value: complete }, naturalWidth: { value: 240 }, naturalHeight: { value: 120 },
        decode: { value: () => Promise.resolve() },
      })
      await waitForImageSizes(editor.view)
      expect(img.style.getPropertyValue('--image-preferred-width')).toBe('84px')
      expect(img.style.getPropertyValue('--image-width-at-height-limit')).toBe('150vh')
    } finally {
      editor.destroy()
    }
  })

it('encaminha o clique direito na alça para o menu da imagem selecionada de 2 × 1 pixels', () => {
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({ element, extensions: [...editorExtensions(), ImageResize],
    content: '<p><img src="../assets/11111111-1111-1111-1111-111111111111.png"></p>' })
  try {
    const image = editor.view.nodeDOM(1) as HTMLImageElement
    vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 2, 1))
    editor.commands.setNodeSelection(1)
    const menu = vi.fn((event: MouseEvent) => event.preventDefault())
    editor.view.dom.addEventListener('contextmenu', menu)
    const handle = document.querySelector<HTMLButtonElement>('.image-resize-handle')!
    const event = new MouseEvent('contextmenu', { button: 2, clientX: 12, clientY: 21, bubbles: true, cancelable: true })
    expect(handle.dispatchEvent(event)).toBe(false)
    expect(menu).toHaveBeenCalledOnce()
    expect(menu.mock.calls[0][0]).toMatchObject({ target: image, clientX: 12, clientY: 21, button: 2 })
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    expect(editor.can().undo()).toBe(false)
  } finally {
    editor.destroy()
    element.remove()
  }
})

it.each([
  [320, 180, 64, 36], [180, 320, 36, 64], [256, 32, 64, 8], [32, 256, 8, 64], [16, 8, 16, 8],
])('recupera a imagem %i × %i salva com 1 px e respeita seu limite pelo teclado', (w, h, minW, minH) => {
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({ element, extensions: [...editorExtensions(), ImageResize],
    content: '<p><img src="../assets/11111111-1111-1111-1111-111111111111.png" width="1"></p>' })
  try {
    const image = editor.view.nodeDOM(1) as HTMLImageElement
    Object.defineProperties(image, { naturalWidth: { value: w }, naturalHeight: { value: h } })
    vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, minW, minH))
    const original = editor.state.doc
    layoutPageImage(image)
    expect(image.style.getPropertyValue('--image-preferred-width')).toBe(minW + 'px')
    expect(image.getAttribute('width')).toBe('1')
    expect(editor.state.doc).toBe(original)
    editor.commands.setNodeSelection(1)
    const width = document.querySelector<HTMLButtonElement>('.image-resize-handle.resize-width')!
    const height = document.querySelector<HTMLButtonElement>('.image-resize-handle.resize-height')!
    expect(width.getAttribute('aria-valuemin')).toBe(String(minW))
    expect(height.getAttribute('aria-valuemin')).toBe(String(minH))
    height.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }))
    expect(editor.state.doc.nodeAt(1)?.attrs).toMatchObject({ width: null, height: minH })
    width.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true }))
    expect(editor.state.doc.nodeAt(1)?.attrs).toMatchObject({ width: minW, height: null })
    expect(editor.commands.undo()).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(original)).toBe(true)
  } finally { editor.destroy(); element.remove() }
})

it('preserva porcentagens existentes e mantém a largura das células independente', () => {
  const src = '../assets/11111111-1111-1111-1111-111111111111.png'
  const editor = new Editor({ extensions: editorExtensions(), content:
    '<p><img src="' + src + '" data-width-percent="50"></p><p><img src="' + src + '" data-width-percent="40"></p>' +
    '<table><tbody><tr><td><p><img src="' + src + '"></p></td></tr></tbody></table>' })
  try {
    const cards = mediaRows(editor.state.doc, 'image')
    expect(cards).toHaveLength(3)
    for (const [index, { pos }] of cards.entries()) {
      const img = editor.view.nodeDOM(pos) as HTMLImageElement
      Object.defineProperties(img, { naturalWidth: { value: 640 }, naturalHeight: { value: 320 } })
      Object.defineProperty(img.parentElement!, 'clientWidth', { value: [400, 500, 250][index] })
      vi.spyOn(img, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100))
    }
    const lines = sharedImageWidth(editor.view, cards.slice(0, 2))!
    expect(lines.keepEqual).toBe(false)
    expect(lines.forPercent(75)).toBe(375)
    expect(lines.forPercent(100)).toBe(400)
    expect(lines.forPercent(1)).toBe(64)
    expect(sharedImageWidth(editor.view, cards)).toBeUndefined()
  } finally { editor.destroy() }
})

it('aplica a porcentagem à coluna da animação e dispensa a largura relativa ao escolher pixels', () => {
  const card = document.createElement('span')
  card.className = 'animation-card'
  const image = card.appendChild(document.createElement('img'))
  Object.defineProperties(image, { naturalWidth: { value: 640 }, naturalHeight: { value: 320 } })
  image.dataset.widthPercent = '75'
  layoutPageImage(image)
  expect(card.style.getPropertyValue('--animation-width')).toBe('max(64px, 75%)')
  expect(image.style.getPropertyValue('--image-preferred-width')).toBe('100%')
  delete image.dataset.widthPercent
  image.width = 160
  layoutPageImage(image)
  expect(card.style.getPropertyValue('--animation-width')).toBe('')
  expect(image.style.getPropertyValue('--image-preferred-width')).toBe('160px')
})

it('faz uma única alteração proporcional no histórico por gesto e cancela a prévia com Escape', () => {
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({ element, extensions: [...editorExtensions(), ImageResize],
    content: '<p><img src="../assets/11111111-1111-1111-1111-111111111111.png"></p>' })
  try {
    const img = editor.view.nodeDOM(1) as HTMLImageElement
    const rect = new DOMRect(10, 20, 240, 120)
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue(rect)
    Object.defineProperty(img, 'currentCSSZoom', { value: 2 })
    Object.defineProperty(img.parentElement!, 'clientWidth', { value: 170 })
    expect(imagePageSize(img)).toEqual({ width: 120, height: 60 })
    editor.commands.setNodeSelection(1)
    const width = document.querySelector<HTMLButtonElement>('[role=slider][aria-label="Largura da imagem"]')!
    const height = document.querySelector<HTMLButtonElement>('[role=slider][aria-label="Altura da imagem"]')!
    const corner = document.querySelector<HTMLButtonElement>('[role=slider][aria-label="Tamanho da imagem"]')!
    const label = document.querySelector<HTMLElement>('.image-resize-controls .resize-measure')!
    function pointer(handle: HTMLButtonElement, event: string, coordinate: number) {
      handle.setPointerCapture ??= vi.fn()
      const e = new Event(event, { bubbles: true, cancelable: true })
      Object.assign(e, { clientX: coordinate, clientY: coordinate, pointerId: 1, button: 0 })
      handle.dispatchEvent(e)
    }
    const original = editor.state.doc
    pointer(width, 'pointerdown', 10)
    pointer(width, 'pointermove', 34)
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(img.style.width).toBe('132px')
    expect(label.hidden).toBe(false)
    expect(label.textContent).toBe('132 × 66 px')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(img.style.width).toBe('')
    expect(label.hidden).toBe(true)
    pointer(width, 'pointerup', 34)
    expect(editor.state.doc.eq(original)).toBe(true)

    pointer(height, 'pointerdown', 20)
    pointer(height, 'pointermove', 50)
    expect(img.style.width).toBe('150px')
    // Increasing past 85px in height would make the image wider than its column.
    pointer(height, 'pointerup', 200)
    const node = editor.state.doc.nodeAt(1)!
    expect(node.attrs).toMatchObject({ height: 85, width: null })
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.commands.undo()).toBe(false)

    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'widthPercent', 75))
    pointer(corner, 'pointerdown', 250)
    pointer(corner, 'pointermove', 1)
    expect(label.textContent).toBe('64 × 32 px')
    expect(editor.state.doc.nodeAt(1)?.attrs.widthPercent).toBe(75)
    pointer(corner, 'pointerup', 1)
    expect(label.hidden).toBe(true)
    expect(editor.state.doc.nodeAt(1)?.attrs).toMatchObject({ width: 64, height: null, widthPercent: null })
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.nodeAt(1)?.attrs.widthPercent).toBe(75)
  } finally {
    editor.destroy()
    element.remove()
  }
})
