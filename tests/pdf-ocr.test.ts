import { createHash, webcrypto } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { OcrResult } from '../src/shared/ocr'
import { inspectPdfOcr, readPdfPageText, scanPdfOcr, withPdfDocument } from '../src/editor/pdf-ocr'
import { pdfOcrPanel } from '../src/editor/pdf-ocr-panel'
import { notifyOcrCleared, onOcrRescan } from '../src/editor/ocr-events'
import { installPdfWorkspace, type PdfWorkspace } from '../src/editor/pdf-workspace'
import { pdfMatchRange, pdfSearch } from '../src/editor/pdf-search'

const loader = vi.hoisted(() => ({ destroy: vi.fn(async () => {}), promise: Promise.resolve({ numPages: 7 }) }))
vi.mock('../src/editor/pdf-loader', () => ({ loadPdfDocument: () => loader }))
vi.mock('pdfjs-dist', () => ({ OPS: {
  showText: 44, showSpacedText: 45, nextLineShowText: 46, nextLineSetSpacingShowText: 47,
  paintImageXObject: 85, paintInlineImageXObject: 86,
} }))

const word = { from: 0, to: 4, x: .2, y: .3, width: .1, height: .05, confidence: .91 }
const result = { text: 'Café', words: [word] }
const api = () => ({
  recognizePdfPage: vi.fn(async (_bytes: Uint8Array, _requestId: string, _rescan?: boolean): Promise<OcrResult> => result),
  cancelPdfOcr: vi.fn(async () => {}),
})

function scan(text = '', y = 400) {
  const canvasSizes: number[] = []
  const page = {
    cleanup: vi.fn(),
    getTextContent: vi.fn(async () => ({ items: text ? [{ str: text, transform: [1, 0, 0, 1, 0, y] }] : [] })),
    getViewport: ({ scale }: { scale: number }) => ({
      width: 10000 * scale, height: 1000 * scale,
      convertToViewportPoint: (x: number, y: number) => [x, y],
    }),
    imageCoordinates: [0,0,1,0,0,1],
    render: vi.fn(({ canvas }: { canvas: HTMLCanvasElement }) => {
      canvasSizes.push(canvas.width, canvas.height)
      return { promise: Promise.resolve(), cancel: vi.fn() }
    }),
  }
  return { page: page as unknown as PDFPageProxy, render: page.render, canvasSizes }
}

function mockPng() {
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => {
    callback({ arrayBuffer: async () => new Uint8Array([1,2,3]).buffer } as Blob)
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

function localPdf() {
  mockPng()
  vi.stubGlobal('crypto', webcrypto)
  const src = '../assets/' + crypto.randomUUID() + '.pdf'
  const body = scan('Texto digital')
  const footerOnly = scan('2', 980)
  Object.assign(footerOnly.page, { imageCoordinates: [] })
  const image = scan()
  const mixed = scan('4', 980)
  const pages = [body, footerOnly, image, mixed]
  const getPage = vi.fn(async (i: number) => {
    const source = pages[i - 1]
    if (!source) throw Error('página danificada')
    return source.page
  })
  loader.promise = Promise.resolve({ numPages: 5, getPage })
  const engine = {
    ...api(),
    readDocument: vi.fn(async (_src: string, _id?: string) =>
      ({ format: 'pdf' as const, bytes: new Uint8Array([42]) })),
    cancelDocumentRead: vi.fn(async (_id: string) => {}),
  }
  return { src, body, footerOnly, pages, getPage, engine, abort: new AbortController() }
}

it('identifica o PNG de cada página digitalizada sem OCR e ignora texto nativo e rodapés sem imagem', async () => {
  const { src, body, pages, engine, abort } = localPdf()
  const progress = vi.fn()
  const report = await inspectPdfOcr(engine, src, abort.signal, progress)
  const hash = createHash('sha256').update(new Uint8Array([1, 2, 3])).digest('hex')
  expect(report).toEqual({ total: 5, failed: 1, pages: [{ page: 3, hash }, { page: 4, hash }] })
  expect(progress).toHaveBeenLastCalledWith(5, 5)
  expect(body.render).not.toHaveBeenCalled()
  expect(engine.recognizePdfPage).not.toHaveBeenCalled()
  for (const { page } of pages) expect(page.cleanup).toHaveBeenCalledOnce()
  expect(loader.destroy).toHaveBeenCalledOnce()
})

it('lê só as páginas escolhidas, continua após erro e reaproveita o cache sem forçar outra leitura', async () => {
  const { src, getPage, engine, abort } = localPdf()
  engine.recognizePdfPage.mockRejectedValueOnce(Error('falha no OCR'))
  const progress = vi.fn()
  const report = await scanPdfOcr(engine, src, abort.signal, [4, 5, 3, 3], progress)
  expect(report).toEqual({ done: 1, failed: 2 })
  expect(getPage.mock.calls).toEqual([[4], [5], [3]])
  expect(progress.mock.calls).toEqual([[1, 3], [2, 3], [3, 3]])
  expect(engine.recognizePdfPage.mock.calls.map(args => args[2])).toEqual([false, false])
  expect(loader.destroy).toHaveBeenCalledOnce()
})

it('limita a inspeção às páginas encontradas pela busca', async () => {
  const { src, getPage, engine, abort } = localPdf()
  const report = await inspectPdfOcr(engine, src, abort.signal, undefined, new Set([1, 4]))
  expect(report).toMatchObject({ total: 2, failed: 0, pages: [{ page: 4 }] })
  expect(getPage.mock.calls).toEqual([[1], [4]])
  expect(engine.recognizePdfPage).not.toHaveBeenCalled()
})

it('recusa PDF remoto e cancela a inspeção enquanto o anexo local está sendo lido', async () => {
  const { src, getPage, engine, abort } = localPdf()
  await expect(inspectPdfOcr(engine, 'https://example.org/arquivo.pdf', abort.signal)).rejects.toThrow()
  expect(engine.readDocument).not.toHaveBeenCalled()
  const inspecting = inspectPdfOcr(engine, src, abort.signal)
  abort.abort()
  await expect(inspecting).rejects.toHaveProperty('name', 'AbortError')
  expect(engine.cancelDocumentRead).toHaveBeenCalledWith(engine.readDocument.mock.calls[0][1])
  expect(getPage).not.toHaveBeenCalled()
})

it('cancela a fila de OCR e libera o documento ao interromper entre páginas', async () => {
  const { src, getPage, engine, abort } = localPdf()
  const scanning = scanPdfOcr(engine, src, abort.signal, [3, 4], index => { if (index === 2) abort.abort() })
  await expect(scanning).rejects.toHaveProperty('name', 'AbortError')
  expect(getPage.mock.calls).toEqual([[3]])
  expect(engine.recognizePdfPage).toHaveBeenCalledOnce()
  expect(loader.destroy).toHaveBeenCalledOnce()
})

it('prefere a camada textual e nunca renderiza para OCR desabilitado', async () => {
  const signal = new AbortController().signal
  const engine = api()
  const { page, render } = scan('Parágrafo')
  expect(await readPdfPageText(page, engine, signal)).toEqual({ text: 'Parágrafo' })
  expect(render).not.toHaveBeenCalled()
  const blank = scan()
  expect(await readPdfPageText(blank.page, undefined, signal)).toEqual({ text: '' })
  expect(blank.render).not.toHaveBeenCalled()
  expect(engine.recognizePdfPage).not.toHaveBeenCalled()
})

function hybrid(printed = true) {
  mockPng()
  const { page, render } = scan()
  const item = (str: string, y: number) => ({ str, transform: [18, 0, 0, 18, 2000, y], width: 6800, height: 18, hasEOL: true })
  const title = 'Parágrafo selecionável '.repeat(5)
  const getOperatorList = vi.fn(async () => ({ fnArray: [85], argsArray: [['imagem', 850, 350]] }))
  Object.assign(page, {
    getTextContent: async () => ({ items: [item(title, 120), item('Legenda', 750)] }),
    getOperatorList,
    imageCoordinates: [.2, .2, .2, .7, .88, .2],
  })
  const pixels = new Uint8ClampedArray(160 * 80 * 4).fill(255)
  if (printed) {
    for (let y = 20; y < 30; y++) for (let x = 20; x < 70; x += 6) {
      const i = (y * 160 + x) * 4
      pixels.fill(0, i, i + 3)
    }
  }
  const ctx = {
    save: vi.fn(), restore: vi.fn(), resetTransform: vi.fn(), beginPath: vi.fn(),
    fill: vi.fn(), rect: vi.fn(), fillRect: vi.fn(),
    getImageData: () => ({ width: 160, height: 80, data: pixels }),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  return { page, render, ctx, item, title, getOperatorList }
}

it('recupera a imagem entre o texto selecionável longo e a legenda sem perder os offsets da busca', async () => {
  const { page, ctx, title } = hybrid()
  const engine = api()
  const output = await readPdfPageText(page, engine, new AbortController().signal)
  expect(output.text).toBe(title + '\nCafé\nLegenda\n')
  expect(output.words).toEqual([{ ...word, from: title.length + 1, to: title.length + 5 }])
  expect(ctx.rect).toHaveBeenCalledOnce()
  expect(ctx.fillRect).toHaveBeenCalledTimes(3)
  const layer = document.createElement('div')
  layer.textContent = title + 'Legenda'
  const from = output.text.indexOf('Legenda')
  expect(pdfMatchRange(layer, output.text, { from, to: from + 7 }, output.inserted)?.toString()).toBe('Legenda')
  expect(engine.recognizePdfPage).toHaveBeenCalledOnce()
})

it('inspeciona e escaneia o mesmo PNG da página híbrida, usando a mesma chave na releitura', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const { page } = hybrid()
  const signal = new AbortController().signal
  const src = '../assets/' + crypto.randomUUID() + '.pdf'
  const engine = {
    ...api(),
    readDocument: async () => ({ format: 'pdf' as const, bytes: new Uint8Array([42]) }),
    cancelDocumentRead: vi.fn(async () => {}),
  }
  loader.promise = Promise.resolve({ numPages: 1, getPage: async () => page })
  const inspection = await inspectPdfOcr(engine, src, signal)
  expect(inspection.pages).toHaveLength(1)
  expect(await scanPdfOcr(engine, src, signal, [1])).toEqual({ done: 1, failed: 0 })
  await readPdfPageText(page, engine, signal, undefined, true)
  expect(engine.recognizePdfPage.mock.calls.map(([input, , rescan]) =>
    [createHash('sha256').update(input).digest('hex'), rescan])).toEqual([
    [inspection.pages[0].hash, false], [inspection.pages[0].hash, true],
  ])
})

it('evita o OCR de uma imagem sem texto, um logotipo pequeno e uma camada já coberta', async () => {
  const { page, render, getOperatorList, item } = hybrid(false)
  const engine = api(), progress = vi.fn(), signal = new AbortController().signal
  await readPdfPageText(page, engine, signal, progress)
  Object.assign(page, { imageCoordinates: [0, 0, .04, 0, 0, .04] })
  await readPdfPageText(page, engine, signal, progress)
  const items = Array.from({ length: 10 }, (_, i) => item('Linha selecionável', 130 + i * 80))
  Object.assign(page, { getTextContent: async () => ({ items }) })
  await readPdfPageText(page, engine, signal, progress)
  expect(getOperatorList).toHaveBeenCalledTimes(2)
  expect(render).toHaveBeenCalledTimes(2)
  expect(engine.recognizePdfPage).not.toHaveBeenCalled()
  expect(progress).not.toHaveBeenCalled()
})

it('usa a pintura completa quando há glifos danificados e conserva o texto se a leitura perder conteúdo', async () => {
  mockPng()
  const engine = api(), signal = new AbortController().signal
  const { page, render } = scan('�'.repeat(110))
  expect(await readPdfPageText(page, engine, signal)).toEqual(result)
  expect(render.mock.calls[0][0]).toMatchObject({ operationsFilter: undefined })
  const text = 'Texto recuperável ' + '�'.repeat(9)
  expect(await readPdfPageText(scan(text).page, engine, signal)).toEqual({ text, partial: true })
  expect(await readPdfPageText(page, undefined, signal)).toEqual({ text: '�'.repeat(110) })
  expect(render).toHaveBeenCalledOnce()
})

it('mantém o rodapé selecionável, filtra sua pintura e desloca as caixas da transcrição', async () => {
  mockPng()
  const { page, canvasSizes, render } = scan('12', 980)
  const engine = api()
  const output = await readPdfPageText(page, engine, new AbortController().signal)
  expect(output).toEqual({ text: '12\nCafé', words: [{ ...word, from: 3, to: 7 }] })
  expect(canvasSizes).toEqual([4096, 409])
  const renderOptions = render.mock.calls[0][0] as unknown as { operationsFilter(index: number, list: {fnArray:number[]}): boolean }
  expect(renderOptions.operationsFilter(0, { fnArray: [44] })).toBe(false)
  expect(renderOptions.operationsFilter(0, { fnArray: [90] })).toBe(true)
  expect(engine.recognizePdfPage).toHaveBeenCalledWith(new Uint8Array([1,2,3]), expect.any(String), false)
})

it('reutiliza a transcrição com rodapé, conserva o texto em falhas e anuncia apenas a releitura bem-sucedida', async () => {
  mockPng()
  const engine = { ...api(), copyDraft: vi.fn(async () => {}) }
  const prefs = { enablePdfOCR: true, ocrLanguages: ['por'] }
  const uninstall = installPdfWorkspace({ api: engine, preferences: () => prefs } as unknown as PdfWorkspace)
  const controller = new AbortController()
  try {
    const updated = vi.fn()
    onOcrRescan(updated, controller.signal)
    const card = document.body.appendChild(document.createElement('figure'))
    const tools = card.appendChild(document.createElement('div'))
    const source = scan('12', 980)
    const file = { numPages: 2, getPage: async (page: number) =>
      page === 2 ? source.page : scan('Camada digital').page } as unknown as PDFDocumentProxy
    const review = pdfOcrPanel(card, tools, 'arquivo.pdf', () => file, controller.signal)
    card.append(review.panel)
    const toggle = tools.querySelector('button')!
    const status = review.panel.querySelector('[role=status]')!
    const text = review.panel.querySelector('textarea')!
    const refresh = review.panel.querySelector<HTMLButtonElement>('[aria-label="Escanear novamente"]')!
    review.update(1)
    toggle.click()
    await vi.waitFor(() => expect(text.value).toBe('Camada digital'))
    expect(refresh.hidden).toBe(true)
    expect(engine.recognizePdfPage).not.toHaveBeenCalled()
    review.update(2)
    expect(review.panel.hidden).toBe(true)
    expect(text.value).toBe('')
    engine.recognizePdfPage.mockResolvedValueOnce({ ...result, cached: true })
    toggle.click()
    await vi.waitFor(() => expect(status.textContent).toBe('Leitura anterior'))
    expect(text.value).toBe('12\nCafé')
    expect(refresh.hidden).toBe(false)
    engine.recognizePdfPage.mockRejectedValueOnce(Error('falhou')).mockResolvedValueOnce({ text: '', words: [] })
    for (let i = 0; i < 2; i++) {
      refresh.click()
      await vi.waitFor(() => expect(status.textContent).toContain('A leitura anterior foi mantida.'))
      expect(text.value).toBe('12\nCafé')
      expect(updated).not.toHaveBeenCalled()
    }
    engine.recognizePdfPage.mockResolvedValueOnce({ text: 'Café novo', words: [word] })
    refresh.click()
    await vi.waitFor(() => expect(text.value).toBe('12\nCafé novo'))
    expect(engine.recognizePdfPage.mock.calls.map(args => args[2])).toEqual([false, true, true, true])
    expect(updated).toHaveBeenCalledExactlyOnceWith({ src: 'arquivo.pdf', page: 2 })
    review.panel.querySelector<HTMLButtonElement>('[aria-label="Copiar texto"]')!.click()
    expect(engine.copyDraft).toHaveBeenCalledWith(text.value)
    prefs.enablePdfOCR = false
    card.dispatchEvent(new Event('document-preferences'))
    expect(review.panel.hidden).toBe(true)
    expect(toggle.hidden).toBe(true)
    expect(text.value).toBe('')
  } finally {
    controller.abort()
    uninstall()
  }
})

it('cancela o OCR pendente ao mudar de página e ignora a resposta da anterior', async () => {
  mockPng()
  const engine = api()
  const prefs = { enablePdfOCR: true, ocrLanguages: ['por'] }
  const uninstall = installPdfWorkspace({ api: engine, preferences: () => prefs } as unknown as PdfWorkspace)
  const controller = new AbortController()
  try {
    let finish!: (value: OcrResult) => void
    engine.recognizePdfPage.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const root = document.body.appendChild(document.createElement('section'))
    const file = { numPages: 2, getPage: async () => scan().page } as unknown as PDFDocumentProxy
    const review = pdfOcrPanel(root, root, 'arquivo.pdf', () => file, controller.signal)
    review.update(1)
    root.querySelector('button')!.click()
    await vi.waitFor(() => expect(engine.recognizePdfPage).toHaveBeenCalledOnce())
    review.update(2)
    expect(engine.cancelPdfOcr).toHaveBeenCalledWith(engine.recognizePdfPage.mock.calls[0][1])
    finish(result)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(review.panel.hidden).toBe(true)
    expect(review.panel.querySelector('textarea')!.value).toBe('')
  } finally {
    controller.abort()
    uninstall()
  }
})

it('limpar os PDFs invalida a revisão e a busca sem reiniciar o OCR nem roubar o foco', async () => {
  mockPng()
  const engine = api()
  const prefs = { enablePdfOCR: true, ocrLanguages: ['por'] }
  const uninstall = installPdfWorkspace({ api: engine, preferences: () => prefs } as unknown as PdfWorkspace)
  const controller = new AbortController()
  try {
    const root = document.body.appendChild(document.createElement('section'))
    root.tabIndex = 0
    const pages = root.appendChild(document.createElement('div'))
    const nav = root.appendChild(document.createElement('div'))
    const file = { numPages: 1, getPage: async () => scan().page } as unknown as PDFDocumentProxy
    const review = pdfOcrPanel(root, nav, 'arquivo.pdf', () => file, controller.signal)
    const search = pdfSearch(root, pages, nav, () => file, vi.fn(), controller.signal, true)
    root.append(review.panel, search.panel)
    review.update(1)
    nav.querySelector('button')!.click()
    search.find('cafe', 1)
    const text = review.panel.querySelector('textarea')!
    await vi.waitFor(() => expect(text.value).toBe('Café'))
    await vi.waitFor(() => expect(search.panel.querySelector('[role=status]')?.textContent).toBe('1 de 1'))
    const confirm = document.body.appendChild(document.createElement('button'))
    confirm.focus()
    notifyOcrCleared(false)
    expect(review.panel.hidden || search.panel.hidden).toBe(false)
    notifyOcrCleared()
    expect(review.panel.hidden && search.panel.hidden).toBe(true)
    expect(text.value).toBe('')
    expect(document.activeElement).toBe(confirm)
    expect(engine.recognizePdfPage).toHaveBeenCalledTimes(2)
    engine.recognizePdfPage.mockResolvedValueOnce({ text: 'Outro', words: [] })
    search.find('cafe', 1)
    await vi.waitFor(() => expect(search.panel.querySelector('[role=status]')?.textContent).toBe('Nenhum resultado.'))
    expect(engine.recognizePdfPage).toHaveBeenCalledTimes(3)
  } finally {
    controller.abort()
    uninstall()
  }
})

it('preserva os trechos legíveis mesmo se uma das camadas falhar', async () => {
  mockPng()
  const engine = api()
  const signal = new AbortController().signal
  engine.recognizePdfPage.mockRejectedValueOnce(Error('erro no OCR'))
  expect(await readPdfPageText(scan('12', 980).page, engine, signal)).toEqual({ text: '12', partial: true })
  const { page } = scan()
  vi.mocked(page.getTextContent).mockRejectedValueOnce(Error('erro no texto'))
  expect(await readPdfPageText(page, engine, signal)).toEqual(result)
})

it('interrompe a pintura antes de entregar bytes de uma página cancelada', async () => {
  const { page, render } = scan()
  const controller = new AbortController()
  const cancel = vi.fn()
  render.mockImplementationOnce(() => {
    const promise = new Promise<void>((_, reject) => {
      cancel.mockImplementation(() => reject(controller.signal.reason))
    })
    queueMicrotask(() => controller.abort())
    return { promise, cancel }
  })
  const engine = api()
  await expect(readPdfPageText(page, engine, controller.signal)).rejects.toHaveProperty('name', 'AbortError')
  expect(cancel).toHaveBeenCalledOnce()
  expect(engine.recognizePdfPage).not.toHaveBeenCalled()
})

it('abortar o leitor cancela somente o pedido em curso e descarta a resposta atrasada', async () => {
  mockPng()
  const controller = new AbortController()
  const engine = api()
  engine.recognizePdfPage.mockImplementationOnce(async () => {
    controller.abort()
    return result
  })
  await expect(readPdfPageText(scan().page, engine, controller.signal)).rejects.toHaveProperty('name', 'AbortError')
  expect(engine.cancelPdfOcr).toHaveBeenCalledWith(engine.recognizePdfPage.mock.calls[0][1])
})

it('fecha o documento de busca mesmo quando uma página falha', async () => {
  const read = vi.fn(async () => { throw Error('página inválida') })
  await expect(withPdfDocument(new Uint8Array(), new AbortController().signal, read)).rejects.toThrow('página inválida')
  expect(loader.destroy).toHaveBeenCalledOnce()
})

it('libera o documento se o cancelamento interromper uma página ainda pendente', async () => {
  const controller = new AbortController()
  const task = withPdfDocument(new Uint8Array(), controller.signal, async () => {
    controller.abort()
    return new Promise<void>(() => {})
  })
  await expect(task).rejects.toHaveProperty('name', 'AbortError')
  expect(loader.destroy).toHaveBeenCalledOnce()
})

it('pinta caixas normalizadas na página indicada e invalida o cache ao mudar a preferência', async () => {
  mockPng()
  const engine = api()
  const prefs = { enablePdfOCR: true, ocrLanguages: ['por'] }
  const uninstall = installPdfWorkspace({ api: engine, preferences: () => prefs } as unknown as PdfWorkspace)
  const controller = new AbortController()
  try {
    const card = document.body.appendChild(document.createElement('figure'))
    const root = card.appendChild(document.createElement('section'))
    const nav = root.appendChild(document.createElement('div'))
    const pages = root.appendChild(document.createElement('div'))
    pages.innerHTML = '<div class="document-pdf-page" data-page="2" data-rendered><div class="pdf-text-layer"></div></div>'
    const frame = pages.firstElementChild!
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 800))
    const getPage = vi.fn(async (page: number) => scan(page === 2 ? '' : 'Introdução').page)
    const file = { numPages: 2, getPage } as unknown as import('pdfjs-dist').PDFDocumentProxy
    const show = vi.fn()
    const search = pdfSearch(root, pages, nav, () => file, show, controller.signal, true)
    nav.append(search.panel)
    search.find('cafe', 2)
    await vi.waitFor(() => expect(search.panel.querySelector('[role=status]')?.textContent).toBe('1 de 1'))
    expect(getPage.mock.calls[0][0]).toBe(2)
    const hit = frame.querySelector<HTMLElement>('.pdf-search-hit')!
    expect(hit.style.left).toBe('20%')
    expect(hit.style.top).toBe('30%')
    expect(hit.style.width).toBe('10%')
    expect(hit.style.height).toBe('5%')
    search.find('caf', 2)
    expect(engine.recognizePdfPage).toHaveBeenCalledOnce()
    engine.recognizePdfPage.mockResolvedValueOnce({ text: 'Novo texto', words: [] })
    search.refresh(2)
    await vi.waitFor(() => expect(search.panel.querySelector('[role=status]')?.textContent).toBe('Nenhum resultado.'))
    expect(engine.recognizePdfPage).toHaveBeenCalledTimes(2)
    expect(frame.querySelector('.pdf-search-hit')).toBeNull()
    prefs.enablePdfOCR = false
    card.dispatchEvent(new Event('document-preferences'))
    await vi.waitFor(() => expect(search.panel.querySelector('[role=status]')?.textContent).toBe('Nenhum resultado.'))
    expect(frame.querySelector('.pdf-search-hit')).toBeNull()
    expect(engine.recognizePdfPage).toHaveBeenCalledTimes(2)
  } finally {
    controller.abort()
    uninstall()
  }
})

it('recupera verso sem hasEOL e a divisão entre estrofes sem mudar os offsets do texto usado pela busca', async () => {
  const { page, render } = scan()
  const line = (str: string, y: number, hasEOL: boolean, height = 10) =>
    ({ str, width: 130, height, transform: [height, 0, 0, height, 30, y], hasEOL })
  const items = [line('Primeiro verso', 500, false), line('outro verso', 487, true),
    line('segunda estrofe', 468, false), line('', 455, true, 0), line('no fim', 455, false)]
  Object.assign(page, { getTextContent: async () => ({ items }), getOperatorList: async () => ({ fnArray: [] }) })
  const engine = api(), signal = new AbortController().signal
  const preview = await readPdfPageText(page, engine, signal, undefined, false, true)
  expect(preview.text).toBe('Primeiro verso\noutro verso\n\nsegunda estrofe\nno fim')
  const search = await readPdfPageText(page, engine, signal)
  expect(search.text).toBe('Primeiro versooutro verso\nsegunda estrofe\nno fim')
  expect(render).not.toHaveBeenCalled()
  expect(engine.recognizePdfPage).not.toHaveBeenCalled()
})
