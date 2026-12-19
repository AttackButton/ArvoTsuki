import { it, expect, vi } from 'vitest'
import { installPdfWorkspace, type PdfWorkspace } from '../src/editor/pdf-workspace'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/schema'
import { LinkAvailability, setLinkTargets } from '../src/editor/link-availability'
import { LinkCountBadges, setLinkCount } from '../src/editor/link-occurrences'
import { PdfCitationDecoration } from '../src/editor/pdf-citation-decoration'
import { pdfHref } from '../src/shared/pdf-link'

const id = crypto.randomUUID()
function makeEditor(panel = true) {
  const href = pdfHref({ reading:id, mark:id, origin:id, file:id, occurrence:id, page:2, format:panel?'panel':'dots', color:'f3a133' })
  const editor = new Editor({
    element:document.body.appendChild(document.createElement('div')),
    extensions:[...editorExtensions(), LinkAvailability, PdfCitationDecoration, LinkCountBadges],
    content:'<p><a href="'+href+'">'+(panel ? 'Citação longa '.repeat(200) : '…')+'</a></p>',
  })
  setLinkTargets(editor.view,{items:new Map(), pending:{}, location:''})
  setLinkCount(editor.view,2)
  return editor
}

it('keeps the panel toggle separate from the link, citation count and note content', () => {
  const editor = makeEditor()
  try {
    const doc = editor.state.doc
    const button = editor.view.dom.querySelector<HTMLButtonElement>('.pdf-citation-fold')!
    expect(button.previousElementSibling?.matches('a:has(.pdf-citation-panel)')).toBe(true)
    button.click()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    button.click()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(editor.state.doc).toBe(doc)
  } finally { editor.destroy() }
})

it('lazily looks up the compact citation on focus and dismisses the preview on blur', async () => {
  const editor = makeEditor(false)
  const attachmentDocument = vi.fn().mockResolvedValue({name:'Fonte',marks:[{id,page:2,label:'Texto original'}]})
  const clear = installPdfWorkspace({api:{attachmentDocument}} as unknown as PdfWorkspace)
  vi.useFakeTimers()
  try {
    const anchor = editor.view.dom.querySelector('a')!
    vi.spyOn(anchor,'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList)
    anchor.dispatchEvent(new FocusEvent('focusin',{bubbles:true}))
    expect(attachmentDocument).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(310)
    expect(document.body.querySelector('.pdf-citation-preview')?.textContent).toContain('Texto original')
    anchor.dispatchEvent(new FocusEvent('focusout',{bubbles:true}))
    expect(document.body.querySelector('.pdf-citation-preview')).toBeNull()
  } finally { editor.destroy(); clear(); vi.useRealTimers() }
})

it('cancels a crop read when the pointer leaves and never stores a bitmap in the note', async () => {
  const editor = makeEditor(false)
  let resolve!: (file: {format: string}) => void
  const readDocument = vi.fn(() => new Promise<{format: string}>(done => { resolve = done }))
  const cancelDocumentRead = vi.fn().mockResolvedValue(undefined)
  const attachmentDocument = vi.fn().mockResolvedValue({
    name:'Fonte', marks:[{id, kind:'crop', boxes:[[0,0,.3,.2]], page:2, label:'Recorte'}],
  })
  const clear = installPdfWorkspace({
    api:{attachmentDocument, readDocument, cancelDocumentRead}, preferences: () => ({previewPdf:true}),
  } as unknown as PdfWorkspace)
  vi.useFakeTimers()
  try {
    const anchor = editor.view.dom.querySelector('a')!
    anchor.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))
    await vi.advanceTimersByTimeAsync(310)
    expect(readDocument).toHaveBeenCalledWith('../assets/' + id + '.pdf', expect.any(String))
    const [, token] = readDocument.mock.calls[0] as unknown as [string, string]
    anchor.dispatchEvent(new MouseEvent('mouseout',{bubbles:true}))
    expect(cancelDocumentRead).toHaveBeenCalledWith(token)
    resolve({format:'pdf'})
    await vi.advanceTimersByTimeAsync(10)
    expect(document.body.querySelector('.pdf-citation-preview')).toBeNull()
    expect(editor.view.dom.querySelector('canvas')).toBeNull()
  } finally { editor.destroy(); clear(); vi.useRealTimers() }
})
