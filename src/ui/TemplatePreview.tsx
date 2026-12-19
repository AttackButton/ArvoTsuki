import { t } from '../i18n'
import { Fragment, type ReactNode } from 'react'
import type { JSONContent } from '@tiptap/core'
import type { NoteTemplate } from '../shared/note-templates'
import { headerFieldLabels } from '../shared/headers'
import { tagPath, type Tag } from '../shared/tags'
import { templateContent } from '../editor/template-content'

// No editor, active links, file access or media players in the gallery.
export function previewDocument(node: JSONContent): ReactNode {
  const attrs = node.attrs ?? {}
  const children = node.content?.map((n, i) => <Fragment key={i}>{previewDocument(n)}</Fragment>)
  switch (node.type) {
    case 'doc': return children
    case 'heading': return <div className="sample-heading" data-level={attrs.level}>{children}</div>
    case 'paragraph': return <p>{children || <br />}</p>
    case 'hardBreak': return <br />
    case 'horizontalRule': return <hr />
    case 'blockquote': return <blockquote>{children}</blockquote>
    case 'orderedList': return <ol start={attrs.start}>{children}</ol>
    case 'bulletList': case 'taskList': return <ul>{children}</ul>
    case 'listItem': case 'taskItem': case 'unmarkedItem': {
      const task = attrs.taskChecked ?? attrs.checked
      const plain = task != null || node.type === 'unmarkedItem'
      return <li className={plain ? 'sample-plain' : ''}>{task != null && (task ? '☑ ' : '☐ ')}{children}</li>
    }
    case 'table': return <table><tbody>{children}</tbody></table>
    case 'tableRow': return <tr>{children}</tr>
    case 'tableCell': case 'tableHeader': {
      const Cell = node.type === 'tableCell' ? 'td' : 'th'
      return <Cell rowSpan={attrs.rowspan} colSpan={attrs.colspan}>{children}</Cell>
    }
    case 'codeBlock': return <pre>{children}</pre>
    case 'inlineMath': return <code>{attrs.tex}</code>
    case 'blockMath': return <pre>{attrs.tex}</pre>
    case 'inlineTag': return <span className="sample-reference">#{attrs.path}</span>
    case 'footnoteReference': return <sup title={attrs.text}>[{attrs.id}]</sup>
    case 'rawMarkdown': return <pre>{attrs.source}</pre>
    case 'text': {
      let text: ReactNode = node.text
      for (const mark of node.marks ?? []) {
        switch (mark.type) {
          case 'bold': text = <strong>{text}</strong>; break
          case 'italic': text = <em>{text}</em>; break
          case 'underline': text = <u>{text}</u>; break
          case 'strike': text = <s>{text}</s>; break
          case 'code': text = <code>{text}</code>; break
          case 'highlight': text = <mark>{text}</mark>; break
          case 'link': text = <span className="sample-reference">{text}</span>; break
        }
      }
      return text
    }
    default: return <span className="sample-media">{attrs.title || attrs.alt || attrs.name ||
      (node.type === 'image' ? t('Imagem') : t('Mídia'))}</span>
  }
}

export function TemplatePreview({ template, notebook, tags, bodyOnly }: {
  template: NoteTemplate; notebook: string; tags: Tag[]; bodyOnly?: boolean
}) {
  const fields = bodyOnly ? undefined : template.header?.fields
  const paths = bodyOnly ? [] : [...new Set(template.tagIds.map(id => tagPath(tags, id)).filter(Boolean))]
  let body: ReactNode
  try { body = previewDocument(templateContent(template.markdown, notebook).doc) }
  catch { return <p role="alert">{t('Não foi possível exibir a prévia deste conteúdo.')}</p> }
  return <div className="template-preview" tabIndex={0} role="region" aria-label={t('Prévia')}>
    {!!fields?.length && <div className="sample-fields">{fields.map((f, i) =>
      <span key={i}>{'name' in f ? f.name : headerFieldLabels[f.kind]}
        {'value' in f && f.value && ['text', 'number', 'date'].includes(f.kind) && <b> · {f.value}</b>}
      </span>)}</div>}
    {!!paths.length && <div className="sample-tags">{paths.map(path => <span key={path}>#{path}</span>)}</div>}
    {body}
  </div>
}
