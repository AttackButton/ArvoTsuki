import type { JSONContent } from '@tiptap/core'
import { parseMarkdown, serializeMarkdown } from './codec'

// Substitute only ordinary text. In particular a notebook name must never
// become Markdown syntax, an HTML attribute, an attachment path or a URL.
export function templateContent(markdown: string, notebook: string, now = new Date()) {
  const doc = parseMarkdown(markdown)
  const values = {
    caderno: notebook,
    data: now.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    hora: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  }
  let changed = false
  function expand(node: JSONContent) {
    if (node.type === 'codeBlock' || node.marks?.some(mark => mark.type === 'code')) return
    if (node.type === 'text' && node.text)
      node.text = node.text.replace(/{{(caderno|data|hora)}}/g, (_, key: keyof typeof values) => {
        changed = true
        return values[key]
      })
    node.content?.forEach(expand)
  }
  expand(doc)
  return { doc, markdown: changed ? serializeMarkdown(doc) : markdown }
}
