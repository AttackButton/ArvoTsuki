import { t } from '../i18n'
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { Mapping, ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform'
import { isLibraryId } from '../shared/note-link'

export interface OutlineHeading {
  pos: number
  level: number
  label: string
  path: string
  anchorId: string | null
}

/** A nested container such as a table cell can have its own heading hierarchy. */
export function outlineHeadings(doc: PMNode) {
  const result: OutlineHeading[] = []
  function walk(parent: PMNode, start: number, ancestors: OutlineHeading[]) {
    const stack: OutlineHeading[] = []
    parent.forEach((node, offset) => {
      const pos = start + offset
      if (node.type.name === 'heading') {
        const level = node.attrs.level
        while (stack.length && stack.at(-1)!.level >= level) stack.pop()
        const label = node.textContent.trim() || t('Título sem texto')
        const path = [...ancestors, ...stack].map(item => item.label).concat(label).join(' › ')
        const heading = { pos, level, label, path, anchorId: node.attrs.headingId as string | null }
        result.push(heading)
        stack.push(heading)
      } else if (!node.isLeaf && !node.inlineContent) walk(node, pos + 1, [...ancestors, ...stack])
    })
  }
  walk(doc, 0, [])
  return result
}

// Only the original object retains a link target when copied. Keep a cut
// target alive for one paste back into the same editor, including nested tables.
function anchorKey(node: PMNode | null) {
  if (node?.attrs.headingId) return 'heading-' + node.attrs.headingId
  if (node?.attrs.tableId) return 'table-' + node.attrs.tableId
}

export function documentAnchors(doc: PMNode) {
  const keys: string[] = []
  doc.descendants(node => {
    const key = anchorKey(node)
    if (key) keys.push(key)
    return !node.inlineContent
  })
  return keys
}

export const HeadingAnchors = Extension.create({
  name: 'headingAnchors',
  addGlobalAttributes: () => [{
    types: ['heading'],
    attributes: { headingId: {
      default: null, keepOnSplit: false,
      parseHTML: el => isLibraryId(el.dataset.headingId) ? el.dataset.headingId.toLowerCase() : null,
      renderHTML: attrs => attrs.headingId ? { 'data-heading-id': attrs.headingId } : {},
    } },
  }],
  addProseMirrorPlugins() {
    const cut = new Set<string>()
    return [new Plugin({
      view(view) {
        const dom = view.dom
        const clear = (event: ClipboardEvent) => { if (event.target === dom) cut.clear() }
        const rememberCut = (event: ClipboardEvent) => {
          if (event.target !== dom) return
          cut.clear()
          view.state.selection.content().content.descendants(node => {
            const key = anchorKey(node)
            if (key) cut.add(key)
          })
        }
        // Observe the gesture before clipboard handlers serialize selections
        // or the browser removes the selected blocks through beforeinput.
        dom.addEventListener('cut', rememberCut, true)
        dom.addEventListener('copy', clear, true)
        return { destroy() {
          dom.removeEventListener('cut', rememberCut, true)
          dom.removeEventListener('copy', clear, true)
        } }
      },
      appendTransaction(transactions, before, after) {
        // Most keystrokes introduce only inline content and need no outline scan.
        const inserted = new Set<string>()
        for (const tr of transactions) for (const step of tr.steps) {
          if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep)) continue
          step.slice.content.descendants(node => {
            const key = anchorKey(node)
            if (key) inserted.add(key)
          })
        }
        if (!inserted.size) return
        const pasted = transactions.some(tr => tr.getMeta('paste') === true || tr.getMeta('uiEvent') === 'paste')
        const mapping = new Mapping()
        transactions.forEach(tr => mapping.appendMapping(tr.mapping))
        const originals = new Map<string, number>()
        before.doc.descendants((node, pos) => {
          const id = anchorKey(node)
          if (!id || !inserted.has(id)) return
          const mapped = mapping.mapResult(pos, 1)
          if (!mapped.deleted && anchorKey(after.doc.nodeAt(mapped.pos)) === id) originals.set(id, mapped.pos)
        })
        const seen = new Set<string>()
        const tr = after.tr
        after.doc.descendants((node, pos) => {
          const id = anchorKey(node)
          if (!id || !inserted.has(id)) return
          const original = originals.get(id)
          if (original === pos) return
          if (original !== undefined || seen.has(id) || pasted && !cut.has(id)) {
            if (node.attrs.tableId) tr.setNodeAttribute(pos, 'tableId', null)
            else tr.setNodeAttribute(pos, 'headingId', crypto.randomUUID())
          }
          seen.add(id)
        })
        if (pasted) cut.clear()
        if (tr.docChanged) return tr
      },
    })]
  },
})
