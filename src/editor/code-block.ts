import type { NodeViewRenderer } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { t } from '../i18n'
import { copyGlyphs } from './table-copy-button'
import { runClipboardCopy } from './write-editor-clipboard'
import './code-block.css'

// Keep the selector available even before the highlighter loads. Existing
// aliases and custom language tags stay verbatim until the user changes them.
const languages = new Map(Object.entries({
  arduino: 'Arduino', bash: 'Bash', c: 'C', csharp: 'C#', cpp: 'C++', css: 'CSS',
  diff: 'Diff', go: 'Go', graphql: 'GraphQL', html: 'HTML', ini: 'INI', java: 'Java',
  javascript: 'JavaScript', json: 'JSON', kotlin: 'Kotlin', less: 'Less', lua: 'Lua',
  makefile: 'Makefile', markdown: 'Markdown', objectivec: 'Objective-C', perl: 'Perl',
  php: 'PHP', python: 'Python', r: 'R', ruby: 'Ruby', rust: 'Rust', scss: 'SCSS',
  shell: 'Shell', sql: 'SQL', swift: 'Swift', typescript: 'TypeScript', vbnet: 'VB.NET',
  wasm: 'WebAssembly', xml: 'XML', yaml: 'YAML',
}))

export const codeBlockView: NodeViewRenderer = ({ editor, node, getPos, view }) => {
  const doc = view.dom.ownerDocument
  const dom = doc.createElement('div')
  dom.className = 'code-block'
  const pre = dom.appendChild(doc.createElement('pre'))
  const code = pre.appendChild(doc.createElement('code'))
  code.spellcheck = false
  const footer = dom.appendChild(doc.createElement('div'))
  footer.className = 'code-actions'
  footer.contentEditable = 'false'
  const select = footer.appendChild(doc.createElement('select'))
  select.title = t('Linguagem do código')
  select.setAttribute('aria-label', select.title)
  const label = footer.appendChild(doc.createElement('span'))
  const copy = footer.appendChild(doc.createElement('button'))
  copy.type = 'button'
  copy.setAttribute('aria-label', t('Copiar código'))
  const svg = copy.appendChild(doc.createElementNS('http://www.w3.org/2000/svg', 'svg'))
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = svg.appendChild(doc.createElementNS('http://www.w3.org/2000/svg', 'path'))
  const feedback = copy.appendChild(doc.createElement('span'))
  feedback.setAttribute('aria-live', 'polite')
  let timer: ReturnType<typeof setTimeout> | undefined

  function copyState(state: keyof typeof copyGlyphs) {
    copy.dataset.copyState = state
    path.setAttribute('d', copyGlyphs[state])
    feedback.textContent = state === 'copied' ? t('Copiado') : state === 'failed' ? t('Não foi possível copiar o texto.') : t('Copiar')
    copy.title = state === 'copy' ? t('Copiar código') : feedback.textContent
  }
  copyState('copy')
  copy.onmousedown = event => event.preventDefault()
  copy.onclick = () => {
    const text = node.textContent
    let copied = false
    try { copied = runClipboardCopy(doc, event => event.clipboardData!.setData('text/plain', text)) }
    catch { /* Show the failure on the same button. */ }
    clearTimeout(timer)
    copyState(copied ? 'copied' : 'failed')
    timer = setTimeout(() => copyState('copy'), 1600)
  }

  function renderLanguage() {
    const language = node.attrs.language || ''
    code.className = /^[\w+#.-]+$/.test(language) ? 'language-' + language : ''
    select.replaceChildren(new Option(t('Texto simples'), ''))
    if (language && !languages.has(language)) select.add(new Option(language, language))
    for (const [value, name] of languages) select.add(new Option(name, value))
    select.value = language
    label.textContent = select.selectedOptions[0]?.textContent ?? language
  }
  renderLanguage()
  copy.disabled = !node.content.size
  select.onchange = () => {
    const pos = getPos()
    if (!editor.isEditable || pos === undefined || view.state.doc.nodeAt(pos) !== node) return renderLanguage()
    const language = select.value || null
    if (language === node.attrs.language) return
    view.dispatch(closeHistory(view.state.tr).setNodeAttribute(pos, 'language', language))
    view.dispatch(closeHistory(view.state.tr))
  }
  return {
    dom, contentDOM: code,
    update(next) {
      if (next.type !== node.type) return false
      const changed = node.attrs.language !== next.attrs.language
      node = next
      if (changed) renderLanguage()
      copy.disabled = !node.content.size
      return true
    },
    stopEvent: event => footer.contains(event.target as globalThis.Node),
    ignoreMutation: mutation => footer.contains(mutation.target) || mutation.type === 'attributes' && mutation.target === code,
    destroy: () => clearTimeout(timer),
  }
}
