import { t } from '../i18n'
import { Node, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, Plugin } from '@tiptap/pm/state'
import { delimitedTex, readMathElement, validMathAlign, validMathBackground, validMathGraph, validMathSize, validTex } from '../shared/markdown-math'
import { cellTextTone } from '../shared/cell-color'
import { keepMathSplit } from './math-commands'
import { focusSelection } from './selection-focus'

export type MathAction = 'toggle' | 'edit' | { x: number; y: number; keyboard: boolean }

interface MathView {
  enabled: boolean
  readOnly: boolean
  open?: (pos: number, action: MathAction) => void
  refresh: Set<() => void>
}
const views = new WeakMap<Editor, MathView>()
export function pauseMathGraphs(editor: Editor) {
  if (editor.isDestroyed || !views.has(editor)) return
  for (const plot of editor.view.dom.querySelectorAll('.math-plot')) plot.dispatchEvent(new Event('pause-graph'))
}
function viewFor(editor: Editor) {
  let view = views.get(editor)
  if (!view) {
    view = { enabled: true, readOnly: !editor.isEditable, refresh: new Set() }
    views.set(editor, view)
  }
  return view
}

function openMath(editor: Editor, pos: number, action: MathAction) {
  const root = editor.view.nodeDOM(pos)
  if (root instanceof Element) root.querySelector('.math-plot')?.dispatchEvent(new Event('pause-graph'))
  viewFor(editor).open?.(pos, action)
}

// Toggling the preference must never rewrite a formula, touch its history or
// turn it into ordinary text that the Markdown parser could reinterpret.
export function configureMath(editor: Editor, enabled: boolean, readOnly: boolean, open: MathView['open']) {
  const view = viewFor(editor)
  view.open = open
  if (enabled === view.enabled && readOnly === view.readOnly) return
  view.enabled = enabled
  view.readOnly = readOnly
  for (const render of view.refresh) render()
}

function mathNode(block: boolean) {
  const element = block ? 'div' : 'span'
  const kind = block ? 'block' : 'inline'
  return Node.create({
    name: block ? 'blockMath' : 'inlineMath',
    group: kind,
    inline: !block,
    atom: true,
    addAttributes: () => ({
      tex: { default: null, rendered: false, parseHTML: () => null,
        validate(tex: unknown) { if (!validTex(tex, block)) throw Error(t('Código TeX inválido.')) } },
      graph: { default: null, rendered: false, parseHTML: () => null,
        validate(value: unknown) {
          if (value !== null && !validMathGraph(value)) throw Error(t('Dados de gráfico inválidos.'))
        } },
      size: { default: null, rendered: false, parseHTML: () => null,
        validate(value: unknown) {
          if (value !== null && !validMathSize(value)) throw Error(t('Tamanho de fórmula inválido.'))
        } },
      align: { default: null, rendered: false, parseHTML: () => null,
        validate(value: unknown) {
          if (value !== null && !validMathAlign(value)) throw Error(t('Alinhamento de fórmula inválido.'))
        } },
      background: { default: null, rendered: false, parseHTML: () => null,
        validate(value: unknown) {
          if (value !== null && !validMathBackground(value)) throw Error(t('Cor de fundo inválida.'))
        } },
    }),
    parseHTML: () => [{
      tag: element + '[data-notarium-math="' + kind + '"]', priority: 110,
      getAttrs: el => readMathElement(el) ?? false,
    }],
    renderHTML: ({ node }) => [element, {
      'data-notarium-math': kind, 'data-tex': node.attrs.tex, 'data-graph': node.attrs.graph,
      'data-math-size': node.attrs.size, 'data-math-align': node.attrs.align,
      'data-math-background': node.attrs.background,
    }, node.attrs.tex],
    renderText: ({ node }) => delimitedTex(node.attrs.tex, block),
    addProseMirrorPlugins() {
      // Handle selected atoms before Enter can split a list item or Space
      // can replace the expression. Graph controls keep their own keys.
      return [new Plugin({ props: { handleDOMEvents: {
        keydown: (view, event) => {
          if (event.target !== view.dom || (event.key !== 'Enter' && event.key !== ' ') ||
              event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing || view.composing) return false
          const { selection } = view.state
          if (!(selection instanceof NodeSelection) || selection.node.type !== this.type) return false
          event.preventDefault()
          if (!event.repeat) openMath(this.editor, selection.from, 'edit')
          return true
        },
      } } })]
    },
    addNodeView() {
      return ({ editor, node, getPos }) => {
        const view = viewFor(editor)
        const dom = document.createElement(element)
        dom.className = 'note-math math-' + kind
        dom.contentEditable = 'false'
        const source = document.createElement('span')
        source.className = 'math-expression'
        source.tabIndex = 0
        source.setAttribute('role', 'button')
        const result = document.createElement('span')
        source.append(result)
        dom.append(source)
        const graph = block ? document.createElement('div') : null
        if (graph) { graph.className = 'math-plot'; dom.append(graph) }
        let cleanup: (() => void) | undefined
        let epoch = 0
        let publishing: string | null = null
        function activate(action: MathAction) {
          const pos = getPos()
          if (pos !== undefined && !editor.isDestroyed) openMath(editor, pos, action)
        }
        source.onmousedown = event => { if (event.button === 0 && !source.closest('a[href]')) event.preventDefault() }
        source.onclick = event => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || source.closest('a[href]')) return
          event.stopPropagation()
          if (view.readOnly || !view.enabled || source.dataset.invalid || event.detail === 2) return activate('edit')
          const pos = getPos()
          if (pos === undefined || editor.isDestroyed || !editor.isEditable) return
          const { state } = editor
          const selection = NodeSelection.create(state.doc, pos)
          if (!selection.eq(state.selection)) editor.view.dispatch(state.tr.setSelection(selection).setMeta('pointer', true))
          focusSelection(editor.view)
        }
        source.onkeydown = event => {
          const menu = event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10'
          if (!menu && event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          event.stopPropagation()
          if (event.repeat) return
          if (menu) {
            const rect = source.getBoundingClientRect()
            activate({ x: rect.left, y: rect.bottom, keyboard: true })
          } else activate('edit')
        }
        function saveGraph(saved: string | null) {
          const pos = getPos()
          if (pos === undefined || !editor.isEditable || view.readOnly || saved === node.attrs.graph ||
              (saved !== null && !validMathGraph(saved)) || !editor.state.doc.nodeAt(pos)?.eq(node)) return
          publishing = saved
          try {
            const tr = closeHistory(editor.state.tr).setNodeMarkup(pos, undefined, { ...node.attrs, graph: saved })
            keepMathSplit(node, tr.doc.nodeAt(pos)!)
            editor.view.dispatch(tr)
            editor.view.dispatch(closeHistory(editor.state.tr))
          } finally { publishing = null }
        }
        function applyFormat() {
          source.style.fontSize = block && view.enabled && node.attrs.size ? node.attrs.size + '%' : ''
          if (block && view.enabled && node.attrs.align) source.dataset.mathAlign = node.attrs.align
          else delete source.dataset.mathAlign
          const fill = view.enabled && node.attrs.background
          source.style.backgroundColor = fill || ''
          source.style.color = fill ? cellTextTone(fill) === 'light' ? 'white' : 'black' : ''
          if (fill) source.dataset.nightFill = fill
          else delete source.dataset.nightFill
        }
        function render() {
          const generation = ++epoch
          const { tex, graph: saved } = node.attrs
          cleanup?.()
          cleanup = undefined
          graph?.replaceChildren()
          delete source.dataset.invalid
          applyFormat()
          const action = view.readOnly || !view.enabled ? t('Ver fórmula') : t('Fórmula')
          source.setAttribute('aria-label', action + ' ' + tex)
          source.title = action + (view.readOnly || !view.enabled ? '' : ' ' + t('· Enter para editar · Botão direito para opções')) + ' · ' + tex
          result.textContent = delimitedTex(tex, block)
          if (!view.enabled) return
          void import('./math-render').then(({ renderMath }) => {
            if (epoch === generation && !renderMath(result, tex, block)) {
              source.dataset.invalid = 'true'
              source.title = t('Confira o TeX ·') + ' ' + tex
              source.setAttribute('aria-label', (view.readOnly ? t('Ver fórmula') + ' ' : t('Editar fórmula') + ' ') + tex)
            }
          }).catch(() => { if (epoch === generation) source.dataset.invalid = 'true' })
          if (!graph) return
          void import('./math-graph').then(({ mountGraph, canGraph }) => {
            if (epoch !== generation) return
            if (saved !== null) {
              cleanup = mountGraph(graph, tex, saved, saveGraph, view.readOnly)
            } else if (!view.readOnly && canGraph(tex)) {
              const button = document.createElement('button')
              button.type = 'button'
              button.textContent = t('Mostrar gráfico')
              button.className = 'math-show-graph'
              button.onclick = () => saveGraph('{}')
              graph.append(button)
            }
          }).catch(() => { if (epoch === generation) graph.textContent = t('Não foi possível abrir o gráfico.') })
        }
        view.refresh.add(render)
        render()
        return {
          dom, ignoreMutation: () => true,
          stopEvent: event => event.target instanceof globalThis.Node && !!graph?.contains(event.target),
          update(next) {
            if (next.type !== node.type) return false
            const local = next.attrs.tex === node.attrs.tex && (next.attrs.graph === node.attrs.graph ||
              (node.attrs.graph !== null && publishing !== null && publishing === next.attrs.graph))
            node = next
            if (local) applyFormat()
            else render()
            return true
          },
          destroy() { epoch++; view.refresh.delete(render); cleanup?.() },
        }
      }
    },
  })
}

export const InlineMath = mathNode(false)
export const BlockMath = mathNode(true)
