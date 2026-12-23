import { t } from '../i18n'
import { DOMParser as ModelParser, Fragment, Slice } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { structuredTextSlice } from './clipboard-structured-text'
import { linkPastedWebAddresses } from './pasted-web-links'
import { webAutoLinkEnabled } from './plain-web-links'
import { sanitizeClipboardHTML } from './schema'
import { pending } from './pending-list'

// Read the native event only after an explicit request. No attachment import,
// editor transaction or clipboard write is needed to display a preview.
export function pastePreview(view: EditorView, data: DataTransfer) {
  const { doc, schema, selection } = view.state
  const suggestion = pending.getState(view.state)
  const html = data.getData('text/html')
  const text = data.getData('text/plain')
  const markdown = data.getData('text/markdown') || data.getData('text/x-markdown')
  const matches = (next: DataTransfer) => next.getData('text/html') === html &&
    next.getData('text/plain') === text &&
    (next.getData('text/markdown') || next.getData('text/x-markdown')) === markdown
  const autoLinkWebUrls = webAutoLinkEnabled(view.state)
  let slice = structuredTextSlice(data, selection.$from, null, undefined, autoLinkWebUrls)
  if (!slice && html) {
    const template = view.dom.ownerDocument.createElement('template')
    template.innerHTML = sanitizeClipboardHTML(html)
    const internal = template.content.querySelector('[data-pm-slice]')
    const parsed = ModelParser.fromSchema(schema).parseSlice(template.content,
      { preserveWhitespace: !!internal, context: selection.$from })
    if (parsed.content.size) slice = internal?.getAttribute('data-pm-slice') === '0 0 []'
      ? new Slice(parsed.content, 0, 0) : parsed
  }
  if (!slice && (text || markdown)) {
    const blocks = (text || markdown).split(/\r\n?|\n/).map(line =>
      schema.nodes.paragraph.create(null, line ? schema.text(line) : null))
    slice = new Slice(Fragment.fromArray(blocks), 1, 1)
  }
  if (!slice?.content.size) throw Error(t('Para inserir arquivos da área de transferência, use Colar.'))
  if (!html) slice = linkPastedWebAddresses(slice, schema.marks.link, false, autoLinkWebUrls)
  return { slice, matches, doc, selection, suggestion }
}

export type PastePreview = ReturnType<typeof pastePreview>
