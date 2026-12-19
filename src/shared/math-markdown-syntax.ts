import type { Literal, Nodes } from 'mdast'
import type { Extension } from 'mdast-util-from-markdown'
import type { Code, Construct, State } from 'micromark-util-types'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import { parseMathSize, validMathAlign, validMathBackground, validMathGraph, type MathAlign } from './markdown-math'

interface InlineMath extends Literal { type: 'inlineMath' }
interface BlockMath extends Literal {
  type: 'blockMath'
  graph?: string
  size?: number
  align?: MathAlign
  background?: string
}
declare module 'mdast' {
  interface PhrasingContentMap { inlineMath: InlineMath }
  interface BlockContentMap { blockMath: BlockMath }
  interface RootContentMap { inlineMath: InlineMath; blockMath: BlockMath }
}
declare module 'micromark-util-types' {
  interface TokenTypeMap { inlineMath: 'inlineMath'; blockMath: 'blockMath'; mathLine: 'mathLine' }
}

// Tokenize TeX before emphasis, links, tags and HTML. Using the Markdown
// parser's own contexts also excludes fenced code, code spans, URLs and
// escaped opening dollars without rewriting any source offsets.
const dollar = 36
const newline = (code: Code) => code !== null && code < -2
const space = (code: Code) => code === 32 || code === -1 || code === -2
const inline: Construct = {
  previous(code) {
    return code === null || code < 0 || !/[\p{L}\p{N}_$/@]/u.test(String.fromCharCode(code))
  },
  tokenize(effects, ok, nok) {
    let escaped = false
    const end: State = code => {
      if (code !== null && (code === dollar || code >= 48 && code <= 57)) return nok(code)
      effects.exit('inlineMath')
      return ok(code)
    }
    const body: State = code => {
      if (code === null || newline(code) || code === 96 && !escaped) return nok(code)
      if (code === dollar && !escaped) {
        if (space(this.previous)) return nok(code)
        effects.consume(code)
        return end
      }
      escaped = !escaped && code === 92
      effects.consume(code)
      return body
    }
    return code => {
      effects.enter('inlineMath')
      effects.consume(code)
      return first => first === dollar || space(first) ? nok(first) : body(first)
    }
  },
}

const block: Construct = {
  concrete: true,
  tokenize(effects, ok, nok) {
    let multi = false
    let margin = true
    let escaped = false
    const end: State = code => {
      if (space(code)) {
        effects.consume(code)
        return end
      }
      if (code !== null && !newline(code)) return nok(code)
      effects.exit('mathLine')
      effects.exit('blockMath')
      return ok(code)
    }
    const body: State = code => {
      if (code === null) return nok(code)
      if (newline(code)) {
        if (!multi && !margin) return nok(code)
        multi = true
        margin = true
        escaped = false
        if (this.interrupt) return ok(code)
        // Micromark needs one token ending at each line break to interleave
        // the prefixes of a surrounding list or block quote.
        effects.consume(code)
        effects.exit('mathLine')
        effects.enter('mathLine')
        return body
      } else if (code === dollar && !escaped && (margin || !multi)) {
        effects.consume(code)
        margin = false
        return next => {
          if (next !== dollar) return body(next)
          effects.consume(next)
          return end
        }
      } else {
        if (!space(code)) margin = false
        escaped = !escaped && code === 92
      }
      effects.consume(code)
      return body
    }
    return code => {
      effects.enter('blockMath')
      effects.enter('mathLine')
      effects.consume(code)
      return second => {
        if (second !== dollar) return nok(second)
        effects.consume(second)
        return body
      }
    }
  },
}

// Only consume adjacent, valid options, once per kind. Unknown or repeated
// comments remain recoverable Markdown blocks.
function attachMathOptions(node: Nodes) {
  if (!('children' in node)) return
  const { children } = node
  for (let i = 0; i < children.length; ++i) {
    const formula = children[i]
    if (formula.type !== 'blockMath') {
      attachMathOptions(formula)
      continue
    }
    while (i + 1 < children.length) {
      const next = children[i + 1]
      if (next?.type !== 'html' || next.position!.start.line !== formula.position!.end.line + 1) break
      const match = /^<!-- notarium:(graph|math-size|math-align|math-background)=(\S+) -->$/.exec(next.value)
      if (!match) break
      if (match[1] === 'graph' && formula.graph === undefined) {
        let data: string
        try { data = decodeURIComponent(match[2]) } catch { break }
        if (!validMathGraph(data)) break
        formula.graph = data
      } else if (match[1] === 'math-size' && formula.size === undefined) {
        const size = parseMathSize(match[2])
        if (size === undefined) break
        formula.size = size
      } else if (match[1] === 'math-align' && formula.align === undefined && validMathAlign(match[2])) {
        formula.align = match[2]
      } else if (match[1] === 'math-background' && formula.background === undefined && validMathBackground(match[2])) {
        formula.background = match[2]
      } else break
      formula.position!.end = next.position!.end
      children.splice(i + 1, 1)
    }
  }
}

export function graphComment(graph: string) {
  return '<!-- notarium:graph=' + encodeURIComponent(graph).replaceAll('-', '%2D') + ' -->'
}

const math: Extension = {
  enter: {
    inlineMath(token) {
      const source = this.sliceSerialize(token)
      // Image descriptions and the editor's footnotes are plain strings.
      // Keep their literal delimiters when the label is flattened.
      if (this.stack.some(node => node.type === 'image' || node.type === 'footnoteDefinition'))
        this.enter({ type: 'text', value: source }, token)
      else this.enter({ type: 'inlineMath', value: source.slice(1, -1) }, token)
    },
    blockMath(token) {
      const value = this.sliceSerialize(token).trimEnd().slice(2, -2)
        .replace(/^[ \t]*\r?\n/, '').replace(/\r?\n[ \t]*$/, '')
      this.enter({ type: 'blockMath', value }, token)
    },
  },
  exit: {
    inlineMath(token) { this.exit(token) },
    blockMath(token) { this.exit(token) },
  },
  transforms: [attachMathOptions],
}

export function markdownSyntax(preservePositions = false) {
  const extensions = gfmFromMarkdown()
  return {
    extensions: [gfm(), { text: { [dollar]: inline }, flow: { [dollar]: block } }],
    mdastExtensions: [preservePositions ? extensions.map(({ transforms, ...handlers }) => handlers) : extensions, math],
  }
}
