import { searchMatches } from '../shared/search-text'
import { registerDocumentSearch, setInternalSearch } from './document-search'
import { markdownSearch, type MarkdownSearchTarget } from './markdown-search'
import './markdown-reader.css'

export function markdownCardSearch(preview: HTMLElement, controls: HTMLElement, row: HTMLElement, target: MarkdownSearchTarget) {
  const local = markdownSearch(() => target, () => setInternalSearch(preview, !local.panel.hidden))
  controls.append(local.button)
  row.append(local.panel)
  const card = preview.closest<HTMLElement>('.markdown-card') ?? preview
  function keyDown(event: KeyboardEvent) {
    if (!(event.target instanceof Element) || event.target.closest('[popover], dialog') ||
      !preview.contains(event.target) && document.fullscreenElement !== card && !card.hasAttribute('data-preview-expanded')) return
    local.keyDown(event)
  }
  card.addEventListener('keydown', keyDown, true)
  let active = false
  const registration = registerDocumentSearch(preview, {
    kind: 'markdown',
    closeLocal() { local.close(false) },
    clearActive() {
      if (active && local.panel.hidden) target.show(-1, false)
      active = false
    },
    search(term, signal) {
      if (!local.panel.hidden) return []
      const count = target.find(term)
      target.show(-1, false)
      signal.addEventListener('abort', () => {
        active = false
        if (local.panel.hidden) target.clear()
      }, { once: true })
      return Array.from({ length: count }, (_, index) => ({
        show(jump) {
          if (signal.aborted || !local.panel.hidden) return
          active = true
          target.show(index, jump)
        },
      }))
    },
  })
  return {
    refresh() {
      if (local.panel.hidden) registration.changed()
      else local.refresh()
    },
    destroy() {
      card.removeEventListener('keydown', keyDown, true)
      registration.destroy()
      local.destroy()
    },
  }
}

// A web preview has no editor state. Map the rendered text back to DOM
// ranges, keeping inline formatting and link handlers intact.
function previewRanges(body: HTMLElement, term: string) {
  const ranges: Range[] = []
  for (const block of body.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre,td,th')) {
    const nodes = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    let current = nodes.nextNode(), offset = 0
    function point(pos: number) {
      while (current && offset + current.nodeValue!.length < pos) {
        offset += current.nodeValue!.length
        current = nodes.nextNode()
      }
      return [current!, pos - offset] as const
    }
    for (const { from, to } of searchMatches(block.textContent ?? '', term)) {
      const range = document.createRange()
      range.setStart(...point(from))
      range.setEnd(...point(to))
      ranges.push(range)
    }
  }
  return ranges
}

export function previewSearch(preview: HTMLElement, controls: HTMLElement, body: HTMLElement) {
  const row = document.createElement('div')
  row.className = 'markdown-reading-bar'
  preview.prepend(row)
  let ranges: Range[] = [], current: Range | undefined
  function clear() {
    if (!ranges.length) return
    const hits = CSS.highlights.get('markdown-results')
    for (const range of ranges) hits?.delete(range)
    if (current) CSS.highlights.get('markdown-current')?.delete(current)
    ranges = []
    current = undefined
  }
  const search = markdownCardSearch(preview, controls, row, {
    selection() {
      const selection = document.getSelection()
      return selection && body.contains(selection.anchorNode) && body.contains(selection.focusNode)
        ? selection.toString().slice(0, 256) : ''
    },
    find(term) {
      clear()
      ranges = previewRanges(body, term)
      const hits = CSS.highlights.get('markdown-results') ?? new Highlight()
      for (const range of ranges) hits.add(range)
      CSS.highlights.set('markdown-results', hits)
      return ranges.length
    },
    show(index, jump) {
      const active = CSS.highlights.get('markdown-current') ?? new Highlight()
      active.priority = 1
      if (current) active.delete(current)
      current = ranges[index]
      if (current) active.add(current)
      CSS.highlights.set('markdown-current', active)
      if (!current || !jump) return
      const box = current.getBoundingClientRect()
      preview.scrollTop += (box.top - preview.getBoundingClientRect().top + box.height / 2) /
        (preview.currentCSSZoom || 1) - preview.clientHeight / 2
    },
    clear,
    focus() { preview.focus({ preventScroll: true }) },
  })
  return () => { clear(); search.destroy() }
}
