import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { documentLinks } from '../editor/link-occurrences'
import { destinationKey } from '../shared/link-occurrences'
import type { PageSession } from './PageSession'
import type { RepairSource } from './link-repair'

export function linkSource(tab: PageSession | null, href: string, pos: number): (RepairSource & { isMedia?: boolean }) | undefined {
  if (!tab || tab.editor.isDestroyed) return
  const links = documentLinks(tab.editor.state.doc)
  const link = links.find(candidate => candidate.href === href && candidate.from <= pos && pos <= candidate.to)
    ?? links.find(candidate => candidate.from <= pos && pos <= candidate.to && destinationKey(candidate.href) === destinationKey(href))
  if (link) return { pageId: tab.id, href: link.href, pos: link.from, label: link.label, isMedia: link.isMedia }
}

export function unlinkOccurrence(editor: Editor, source: RepairSource) {
  if (editor.isDestroyed || !editor.isEditable) return false
  const { state, view } = editor
  const link = documentLinks(state.doc).find(candidate => candidate.from === source.pos &&
    candidate.href === source.href && candidate.label === source.label)
  if (!link) return false
  const tr = closeHistory(state.tr).removeMark(link.from, link.to, state.schema.marks.link)
  if (!tr.docChanged) return false
  view.dispatch(tr)
  view.dispatch(closeHistory(editor.state.tr))
  view.focus()
  return true
}
