import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { CodeToken } from './code-syntax'

const cache = new WeakMap<Node, CodeToken[]>()

function scan(doc: Node) {
  const pending: Node[] = []
  const spans: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') return !node.isTextblock
    // Very large pastes remain editable and copyable without generating
    // thousands of DOM spans or running a grammar on a minified file.
    if (!node.attrs.language || !node.content.size || node.content.size > 32000) return false
    const tokens = cache.get(node)
    if (!tokens) pending.push(node)
    else for (const { from, to, style } of tokens) {
      spans.push(Decoration.inline(pos + 1 + from, pos + 1 + to, { class: style }))
    }
    return false
  })
  return { decorations: DecorationSet.create(doc, spans), pending }
}

const syntax = new PluginKey<ReturnType<typeof scan>>('codeSyntax')

export function codeHighlighting() {
  return new Plugin({
    key: syntax,
    state: {
      init: (_, state) => scan(state.doc),
      apply(tr, previous) {
        if (tr.getMeta(syntax)) return scan(tr.doc)
        if (!tr.docChanged) return previous
        // Typing outside a code block only shifts the existing ranges.
        if (tr.steps.every((step, i) => {
          if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd ||
              !step.slice.content.content.every(n => n.isInline)) return false
          const at = tr.docs[i].resolve(step.from)
          return at.parent.inlineContent && !at.parent.type.spec.code && at.sameParent(tr.docs[i].resolve(step.to))
        })) return { decorations: previous.decorations.map(tr.mapping, tr.doc), pending: previous.pending }
        return scan(tr.doc)
      },
    },
    props: { decorations: state => syntax.getState(state)?.decorations },
    view(view) {
      let timer: ReturnType<typeof setTimeout> | undefined
      let current: Node[] | undefined
      function schedule() {
        const pending = syntax.getState(view.state)?.pending
        if (pending === current) return
        current = pending
        clearTimeout(timer)
        if (!pending?.length) return
        timer = setTimeout(async () => {
          const parser = await import('./code-syntax').catch(() => null)
          if (!parser || view.isDestroyed || current !== pending) return
          for (const node of pending) {
            try { cache.set(node, parser.codeTokens(node.attrs.language.toLowerCase(), node.textContent)) }
            catch { cache.set(node, []) }
          }
          view.dispatch(view.state.tr.setMeta(syntax, true).setMeta('addToHistory', false))
        }, 100)
      }
      schedule()
      return { update: schedule, destroy() { current = undefined; clearTimeout(timer) } }
    },
  })
}
