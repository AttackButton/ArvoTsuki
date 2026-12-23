import { t } from '../i18n'
import { Extension } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { TreeItem } from '../shared/api'
import { libraryDestination, type LibraryDestination } from '../shared/note-link'
import { documentLinks } from './link-occurrences'
import { pdfDestination } from '../shared/pdf-link'

export interface LinkTargets {
  items: Map<string, TreeItem>
  pending: Record<string, string>
  location: string
  unavailablePdfs?: Map<string, string>
}

export const linkModifier = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl'

export function linkFeedback(targets: LinkTargets | undefined, href: string) {
  if (!targets) return
  const target = libraryDestination(href)
  if (!target) return
  const notebook = target.kind === 'notebook'
  if (targets.items.get(target.id)?.kind === (notebook ? 'notebook' : 'page')) return
  const name = target.kind === 'note' && targets.pending[target.id]
  if (name) {
    return {
      state: 'pending' as const, target, name,
      title: t('Nota pendente. {0}+clique ou use o botão com elos separados para criar “{1}” {2} e abrir em nova aba.', linkModifier, name, targets.location),
      buttonTitle: t('Clique para criar “{0}” {1} e abrir em nova aba.', name, targets.location),
    }
  }
  return {
    state: 'unavailable' as const,
    title: notebook ? t('Caderno indisponível. Verifique a Lixeira ou a biblioteca de origem.') :
      t('Nota indisponível. Use {0}+clique ou o botão direito para consultar as opções de recuperação.', linkModifier),
  }
}

interface Availability { targets?: LinkTargets; decorations: DecorationSet }
type OpenDestination = (target: LibraryDestination, pos: number) => void
const key = new PluginKey<Availability>('linkAvailability')

export function editorLinkFeedback(state: EditorState, href: string) {
  return linkFeedback(key.getState(state)?.targets, href)
}

function decorate(doc: Node, targets: LinkTargets, open?: OpenDestination) {
  const decorations: Decoration[] = []
  for (const link of documentLinks(doc)) {
    const pdf = pdfDestination(link.href)
    if (pdf) {
      const reason = targets.unavailablePdfs?.get(link.href)
      decorations.push(Decoration.inline(link.from, link.to, {
        class: 'pdf-citation pdf-citation-' + pdf.format,
        style: '--pdf-color:' + (pdf.color === 'none' ? 'var(--line)' : '#' + pdf.color),
        'aria-label': reason ?? t('Ir à marcação no PDF') + ' · ' + t('Página') + ' ' + pdf.page,
        ...(reason && { 'data-link-state': 'unavailable', title: reason }),
      }))
      continue
    }
    const info = linkFeedback(targets, link.href)
    if (!info) continue
    decorations.push(Decoration.inline(link.from, link.to, {
      'data-link-state': info.state, title: info.title, 'aria-description': info.title,
    }))
    if (info.state !== 'pending' || !open) continue
    // Keep the button outside the link mark and out of the Markdown. Like
    // the citation badge, it must not move the caret on pointer activation.
    decorations.push(Decoration.widget(link.from, (view, getPos) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'pending-link-create'
      button.setAttribute('aria-label', t('Criar e abrir nota ·') + ' ' + info.name)
      button.title = info.buttonTitle
      button.addEventListener('mousedown', event => event.preventDefault())
      button.addEventListener('click', event => {
        event.preventDefault()
        event.stopPropagation()
        const pos = getPos()
        if (pos !== undefined && editorLinkFeedback(view.state, link.href)?.state === 'pending')
          open(info.target, pos)
      })
      return button
    }, { side: 1, marks: [], ignoreSelection: true, stopEvent: () => true,
      key: JSON.stringify([link.href, link.from, info.buttonTitle]) }))
  }
  return DecorationSet.create(doc, decorations)
}

// A link keeps its canonical UUID throughout. Only the presentation changes
// when the note is created, removed or restored; the source stays untouched.
export function setLinkTargets(view: EditorView, targets: LinkTargets) {
  if (key.getState(view.state)?.targets !== targets)
    view.dispatch(view.state.tr.setMeta(key, targets).setMeta('addToHistory', false))
}

export const LinkAvailability = Extension.create<{ openDestination?: OpenDestination }>({
  name: 'linkAvailability',
  addProseMirrorPlugins() {
    const { openDestination } = this.options
    return [new Plugin<Availability>({
      key,
      state: {
        init: () => ({ decorations: DecorationSet.empty }),
        apply(tr, old) {
          const targets = tr.getMeta(key) ?? old.targets
          if (!targets || (!tr.docChanged && targets === old.targets)) return old
          return { targets, decorations: decorate(tr.doc, targets, openDestination) }
        },
      },
      props: { decorations: state => key.getState(state)?.decorations },
    })]
  },
})
