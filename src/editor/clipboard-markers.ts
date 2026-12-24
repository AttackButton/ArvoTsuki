import { DOMSerializer, Fragment, type Attrs, type Node as PMNode, type Schema } from '@tiptap/pm/model'

export function listRun(list: PMNode, index: number, items: readonly PMNode[]) {
  const attrs = list.type.name === 'orderedList' ? { ...list.attrs, start: list.attrs.start + index } : list.attrs
  return list.type.create(attrs, items)
}

// The slice itself is also used by native drags and note templates. Keep its
// resolved styles intact. Only the clipboard HTML needs the distinction between
// an automatic marker and a manual choice of the very same symbol. Relocation
// rebuilds items but preserves the copied list's attributes.
const copiedMarkers = new WeakMap<Attrs, string>()
export function copiedRun(list: PMNode, index: number, items: readonly PMNode[]) {
  const run = listRun(list, index, items)
  if (list.type.name !== 'taskList') {
    copiedMarkers.set(run.attrs, items.map((_, i) => {
      const attrs = list.child(index + i).attrs
      if (attrs.markerStyle || attrs.numberPrefix) return 'm'
      // Keep an independent restart. A high number produced by copying
      // from the middle of a list is just a continuation.
      return list.type.name === 'orderedList' && (index + i > 0 || list.attrs.start === 1) ? 'n' : 'a'
    }).join(''))
  }
  return run
}

class OutlineSerializer extends DOMSerializer {
  override serializeFragment(content: Fragment, options?: { document?: Document }, target?: HTMLElement | DocumentFragment) {
    const dom = super.serializeFragment(content, options, target)
    if (target) return dom
    const markers: string[] = []
    content.descendants(node => {
      if (node.type.spec.tableRole === 'table' || node.isTextblock) return false
      if (node.type.name === 'orderedList' || node.type.name === 'bulletList')
        markers.push(copiedMarkers.get(node.attrs) ?? 'm'.repeat(node.childCount))
    })
    if (markers.some(run => /[an]/.test(run)))
      dom.firstElementChild?.setAttribute('data-outline-markers', markers.join('.'))
    return dom
  }
}

export function outlineSerializer(schema: Schema) {
  const serializer = DOMSerializer.fromSchema(schema)
  return new OutlineSerializer(serializer.nodes, serializer.marks)
}

// Read just the two outline hints from the original clipboard. The actual
// nodes and their content always come from the sanitized ProseMirror slice.
export function outlineHints(html: string) {
  if (!html.includes('data-outline-')) return
  const template = document.createElement('template')
  template.innerHTML = html
  const source = template.content.querySelector('[data-pm-slice]')
  if (source) return { markers: source.getAttribute('data-outline-markers'), folds: source.getAttribute('data-outline-folds') }
}

// Each list has one flag per item in document order. Old or mismatched
// payloads keep their literal styles, including all manual choices.
export function restoreAutomaticMarkers(content: Fragment, flags?: string | null) {
  if (!flags || !/^[amn.]+$/.test(flags)) return
  const runs = flags.split('.')
  const numbers = new Map<Attrs, string>()
  let next = 0
  let valid = true
  function restore(node: PMNode, automatic = false): PMNode {
    if (!valid || node.type.spec.tableRole === 'table' || node.isTextblock || node.isLeaf) return node
    let run: string | undefined
    if (node.type.name === 'orderedList' || node.type.name === 'bulletList') {
      run = runs[next++]
      if (run?.length !== node.childCount) {
        valid = false
        return node
      }
      if (node.type.name === 'orderedList' && /[an]/.test(run)) numbers.set(node.attrs, run)
    }
    const children = Fragment.fromArray(node.content.content.map((child, i) => restore(child, !!run && run[i] !== 'm')))
    return automatic ? node.type.create({ ...node.attrs, markerStyle: null }, children, node.marks) : node.copy(children)
  }
  const restored = Fragment.fromArray(content.content.map(node => restore(node)))
  if (!valid || next !== runs.length) return
  const automaticNumber = (list: PMNode, index: number, previous?: PMNode) => {
    const flag = numbers.get(list.attrs)?.[index]
    return flag === 'n' || (flag === 'a' && !!previous && numbers.has(previous.attrs))
  }
  return { content: restored, automaticNumber: numbers.size ? automaticNumber : undefined }
}
