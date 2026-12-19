import { common, createLowlight } from 'lowlight'
import type { RootContent } from 'hast'

const parser = createLowlight(common)
parser.registerAlias({ python: ['python3'], bash: ['zsh'], objectivec: ['objective-c'] })

export type CodeToken = { from: number; to: number; style: string }

// Only offsets and token classes reach ProseMirror. The source text, including
// whitespace and anything that looks like HTML, stays in the original node.
export function codeTokens(language: string, text: string): CodeToken[] {
  if (!parser.registered(language)) return []
  const result: CodeToken[] = []
  let offset = 0
  function visit(children: RootContent[], inherited = '') {
    for (const child of children) {
      if (child.type === 'text') {
        const end = offset + child.value.length
        if (inherited && end > offset) result.push({ from: offset, to: end, style: inherited })
        offset = end
      } else if (child.type === 'element') {
        const classes = child.properties.className
        visit(child.children, Array.isArray(classes) ? classes.join(' ') : inherited)
      }
    }
  }
  visit(parser.highlight(language, text).children)
  return offset === text.length && result.length <= 2000 ? result : []
}
