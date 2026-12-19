import { retainedView } from './retained-views'
import { Node } from '@tiptap/core'
import { webAddress } from '../shared/web-links'
import { websiteView } from './website-view'
import { figureSizeAttributes, mediaSizeHTML, readMediaSize } from './media-size-attributes'

export interface WebsiteViewOptions {
  openLink(url: string): void
  editLink?(pos: number, visitedUrl?: string): void
}

export function readWebsiteFigure(figure: Element) {
  if (!figure.matches('figure[data-notarium="website"]') || figure.childNodes.length !== 1) return
  const link = figure.firstElementChild
  if (link?.tagName !== 'A' || link.childNodes.length !== 1 || link.firstChild?.nodeType !== 3) return
  const src = link.getAttribute('href') ?? ''
  const name = link.textContent ?? ''
  const halfSize = figure.getAttribute('data-half-size')
  if (halfSize !== null && halfSize !== 'true') return
  const size = readMediaSize(figure, halfSize ? 'none' : 'viewport')
  if (size && webAddress(src) && name.trim()) return { src, name, halfSize: halfSize === 'true', ...size }
}

export const WebsiteCard = Node.create<{ websites?: WebsiteViewOptions }>({
  name: 'websiteCard', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({
    src: { default: '', rendered: false },
    name: { default: '', rendered: false },
    halfSize: { default: false, rendered: false },
    ...figureSizeAttributes,
  }),
  parseHTML: () => [{ tag: 'figure[data-notarium="website"]', getAttrs: el => readWebsiteFigure(el) ?? false }],
  renderHTML: ({ node }) => {
    const { src, name } = node.attrs
    if (!webAddress(src)) return ['figure', String(name)]
    return ['figure', { 'data-notarium': 'website',
      ...(node.attrs.halfSize === true ? { 'data-half-size': 'true' } : mediaSizeHTML(node.attrs, 'viewport')) },
      ['a', { href: src }, name]]
  },
  renderText: ({ node }) => node.attrs.name,
  addNodeView() {
    return ({ node, view, getPos }) => retainedView(view, node, getPos, pos => websiteView(node, view, pos, this.options.websites))
  },
})
