import { expect, it, vi } from 'vitest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { extractedParagraph } from '../src/editor/image-text'
import { pdfOcrPanel } from '../src/editor/pdf-ocr-panel'
import { installPdfWorkspace, type PdfWorkspace } from '../src/editor/pdf-workspace'
import { OCR_HIGHLIGHTS } from '../src/shared/highlights'

it('abre o texto revisado como nota independente, mantendo estilos e tratando HTML e Markdown como texto', () => {
  const schema = parseDocument('').type.schema
  const text = '# Título\n\n<img src="x"> **literal**\n[link](https://example.org)'
  for (const shade of [false, true]) {
    const block = extractedParagraph(schema, text, shade ? new Map([[0, 1]]) : undefined, shade)
    const doc = schema.topNodeType.create(null, block)
    const restored = parseDocument(serializeMarkdown(doc))
    expect(restored.eq(doc)).toBe(true)
    const paragraph = restored.firstChild!
    expect(paragraph.textBetween(0, paragraph.content.size, '', '\n')).toBe(text)
    expect(paragraph.child(1).type.name).toBe('hardBreak')
    expect(paragraph.child(2).type.name).toBe('hardBreak')
    if (shade) {
      expect(schema.marks.textStyle.isInSet(paragraph.child(0).marks)?.attrs.fontSize).toBe('18pt')
      expect(schema.marks.highlight.isInSet(paragraph.child(0).marks)?.attrs.color).toBe(OCR_HIGHLIGHTS[0])
      expect(schema.marks.highlight.isInSet(paragraph.child(3).marks)?.attrs.color).toBe(OCR_HIGHLIGHTS[1])
    } else expect(paragraph.content.content.every(node => !node.marks.length)).toBe(true)
  }
})

it('mantém o texto do PDF disponível para nova tentativa se não for possível criar a nota', async () => {
  const createFromText = vi.fn().mockRejectedValueOnce(new Error('Sem espaço')).mockResolvedValueOnce(undefined)
  const controller = new AbortController()
  const uninstall = installPdfWorkspace({
    api: {}, preferences: () => ({ enablePdfOCR: true, ocrLanguages: ['por'] }), createFromText,
  } as unknown as PdfWorkspace)
  try {
    const root = document.createElement('figure')
    const tools = root.appendChild(document.createElement('div'))
    const body = 'Trecho do material de estudo '.repeat(4).trim()
    const file = { numPages: 4, getPage: async () => ({
      getTextContent: async () => ({ items: [{ str: body, transform: [12, 0, 0, 12, 10, 50], width: 600, height: 12 }] }),
      getViewport: () => ({ width: 720, height: 100, convertToViewportPoint: (x: number, y: number) => [x, y] }),
      getOperatorList: async () => ({ fnArray: [] }),
    }) } as unknown as PDFDocumentProxy
    const review = pdfOcrPanel(root, tools, 'a.pdf', () => file, controller.signal)
    const create = review.panel.querySelector<HTMLButtonElement>('[aria-label="Criar nota com o texto extraído"]')!
    review.update(2)
    tools.querySelector('button')!.click()
    await vi.waitFor(() => expect(create.hidden).toBe(false))
    create.click()
    expect(create.disabled).toBe(true)
    await vi.waitFor(() => expect(review.panel.querySelector('[role=status]')?.textContent).toBe('Sem espaço'))
    expect(review.panel.querySelector('textarea')?.value).toBe(body)
    expect(create.disabled).toBe(false)
    create.click()
    await vi.waitFor(() => expect(review.panel.hidden).toBe(true))
    expect(createFromText).toHaveBeenLastCalledWith(body, 'Página 2 de 4')
    expect(createFromText).toHaveBeenCalledTimes(2)
  } finally {
    controller.abort()
    uninstall()
  }
})
