import { fromMarkdown } from 'mdast-util-from-markdown'
import { markdownSyntax } from '../shared/math-markdown-syntax'
import { frontMatterEnd } from '../shared/markdown-frontmatter'

// Parse long sources away from the text input. Only the renderer creates DOM
// elements, using the same safe projection as the read-only document card.
const syntax = markdownSyntax()
self.onmessage = ({ data }: MessageEvent<string>) => {
  self.postMessage(fromMarkdown(data.slice(frontMatterEnd(data)), syntax).children)
}
