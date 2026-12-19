import type { PDFDocumentProxy } from 'pdfjs-dist'
import { t } from '../i18n'
import { notifyOcrRescan, onOcrCleared } from './ocr-events'
import { pdfButton } from './pdf-icon'
import { readPdfPageText } from './pdf-ocr'
import { originalLines } from '../shared/ocr-line-breaks'
import { scannedReviewLines } from './pdf-text-lines'
import { pdfWorkspace } from './pdf-workspace'

/** Review only the requested page. Scrolling the reader never starts OCR. */
export function pdfOcrPanel(root: HTMLElement, tools: HTMLElement, src: string,
  documentFile: () => PDFDocumentProxy | undefined, signal: AbortSignal) {
  const title = t('Texto desta página')
  const panel = document.createElement('section')
  panel.className = 'pdf-ocr-panel'
  panel.id = 'pdf-ocr-' + crypto.randomUUID()
  panel.hidden = true
  panel.setAttribute('aria-label', title)
  const toggle = pdfButton('ScanText', title, () => {
    if (!panel.hidden) return close()
    panel.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    void read(false)
  })
  toggle.setAttribute('aria-expanded', 'false')
  toggle.setAttribute('aria-controls', panel.id)
  tools.append(toggle)

  const number = document.createElement('strong')
  const status = document.createElement('span')
  status.setAttribute('role', 'status')
  const text = document.createElement('textarea')
  text.readOnly = true
  text.setAttribute('aria-label', title)
  const wrapping = document.createElement('label')
  const preserve = document.createElement('input')
  preserve.type = 'checkbox'
  wrapping.append(preserve, t('Preservar quebras de linha originais'))
  wrapping.hidden = true
  let joined = '', physical = ''
  preserve.addEventListener('change', () => {
    text.value = preserve.checked ? physical : joined
    status.textContent = t('Texto reconhecido')
    pdfWorkspace()?.preserveOcrLines?.(preserve.checked)
  })
  const copy = pdfButton('Copy', t('Copiar texto'), async () => {
    const api = pdfWorkspace()?.api
    if (!api) return
    const request = active
    try {
      await api.copyDraft(text.value)
      if (active === request) status.textContent = t('Texto copiado.')
    } catch {
      if (active === request) status.textContent = t('Não foi possível copiar o texto.')
    }
  })
  const create = pdfButton('FilePlus', t('Criar nota com o texto extraído'), async () => {
    const workspace = pdfWorkspace()
    if (!workspace?.createFromText || !text.value.trim() || !number.textContent) return
    const request = active
    create.disabled = true
    try {
      await workspace.createFromText(text.value, number.textContent)
      if (active === request) close()
    } catch (error) {
      if (active === request) {
        status.textContent = error instanceof Error ? error.message : String(error)
        create.disabled = false
      }
    }
  })
  const refresh = pdfButton('RefreshCw', t('Escanear novamente'), () => void read(true))
  refresh.append(t('Escanear novamente'))
  const dismiss = pdfButton('X', t('Fechar'), () => { close(); toggle.focus({ preventScroll: true }) })
  panel.append(number, status, wrapping, copy, create, refresh, dismiss, text)

  let current = 0, languages = ''
  let active: AbortController | undefined
  function close() {
    if (panel.hidden) return false
    active?.abort()
    active = undefined
    panel.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    text.value = joined = physical = ''
    wrapping.hidden = true
    return true
  }
  function update(page: number) {
    const prefs = pdfWorkspace()?.preferences()
    const key = prefs?.enablePdfOCR ? prefs.ocrLanguages.join('+') : ''
    if (current !== page || key !== languages) close()
    languages = key
    current = page
    toggle.hidden = !key
    toggle.disabled = !current
  }
  async function read(rescan: boolean) {
    const file = documentFile(), api = pdfWorkspace()?.api
    if (!current || !file || !api || !languages || signal.aborted) return
    const page = current
    active?.abort()
    const request = active = new AbortController()
    number.textContent = t('Página {0} de {1}', page, file.numPages)
    status.textContent = t('Reconhecendo o texto neste computador…')
    refresh.hidden = !rescan
    refresh.disabled = true
    preserve.disabled = true
    text.hidden = copy.hidden = create.hidden = !text.value
    copy.disabled = create.disabled = true
    function failure(message: string) {
      status.textContent = rescan && text.value ? message + ' ' + t('A leitura anterior foi mantida.') : message
      refresh.hidden = false
    }
    try {
      const source = await file.getPage(page)
      if (request.signal.aborted) return
      const result = await readPdfPageText(source, api, request.signal, undefined, rescan, true)
      if (request.signal.aborted) return
      // Keep intentional indentation at the beginning of a stanza.
      const value = result.words ? scannedReviewLines({ text: result.text, words: result.words }).trimEnd() : result.text.trim()
      if (!rescan || (value && !result.partial && !result.emptyOcr)) {
        joined = value
        physical = result.words?.some(word => word.breakBefore) ? originalLines({ text: result.text, words: result.words }).text.trimEnd() : value
        wrapping.hidden = joined === physical
        preserve.checked = !!pdfWorkspace()?.preferences()?.ocrPreserveLines
        text.value = preserve.checked ? physical : joined
      }
      if (result.partial) failure(t('Não foi possível reconhecer o texto desta página.'))
      else if (!value || result.emptyOcr) failure(t('Nenhum texto legível nesta página.'))
      else {
        // Native text stays authoritative and is never replaced by a scan.
        refresh.hidden = !result.words
        status.textContent = !result.words ? t('Texto original do PDF') :
          result.cached ? t('Leitura anterior') : t('Texto reconhecido')
        if (rescan && result.words) notifyOcrRescan({ src, page })
      }
    } catch {
      if (!request.signal.aborted) failure(t('Não foi possível reconhecer o texto desta página.'))
    } finally {
      if (!request.signal.aborted) {
        text.hidden = copy.hidden = !text.value
        create.hidden = !text.value || !pdfWorkspace()?.createFromText
        preserve.disabled = refresh.disabled = copy.disabled = create.disabled = false
      }
    }
  }
  update(0)
  root.closest('figure')?.addEventListener('document-preferences', () => update(current), { signal })
  onOcrCleared(pdfs => { if (pdfs) close() }, signal)
  signal.addEventListener('abort', close)
  return { panel, close, update }
}
