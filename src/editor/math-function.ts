import { t } from '../i18n'
/** A bounded numeric subset of TeX. Compile only the operations listed here.
 * No TeX macro expansion, dynamic code or property access from the input. */
type Curve = (x: number, values: Record<string, number>) => number
export interface GraphFunction {
  evaluate: Curve
  parameters: string[]
}

const functions = new Map<string, (n: number) => number>([
  ['sin', Math.sin], ['sen', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['tg', Math.tan],
  ['arcsin', Math.asin], ['arccos', Math.acos], ['arctan', Math.atan],
  ['sinh', Math.sinh], ['cosh', Math.cosh], ['tanh', Math.tanh],
  ['sqrt', Math.sqrt], ['exp', Math.exp], ['ln', Math.log], ['log', Math.log10], ['abs', Math.abs],
])

export function graphFunction(tex: string): GraphFunction | undefined {
  if (tex.length > 512) return
  const source = tex.trim()
    .replace(/\\(?:left|right)\b/g, '')
    .replace(/\\(?:,|!|;|:| |quad\b)/g, ' ')
    .replace(/\\(?:operatorname|mathrm)\{([a-z]+)\}/g, '\\$1')
    .replace(/\\(?:cdot|times)\b|[×·]/g, '*').replace(/[−–]/g, '-').replace(/÷/g, '/')
  const equation = /^(?:y|[a-zA-Z]\s*\(\s*x\s*\))\s*=/.exec(source)
  const body = source.slice(equation?.[0].length ?? 0)
  // Split bare coefficients like ax or Ax, but reject unknown words and
  // commands instead of turning arbitrary text into a product of sliders.
  const tokens = body.match(/(?:\d+(?:\.\d*)?|\.\d+)|\\?[A-Za-z]+|\S/g)
    ?.flatMap(word => /^[a-zA-Z]x$/.test(word) ? [...word] : [word]) ?? []
  if (!tokens.length || tokens.length > 128) return
  const parameters = new Set<string>()
  let i = 0, usesX = false
  function take(token: string) {
    if (tokens[i] !== token) return false
    ++i
    return true
  }
  function invalid(): never { throw Error(t('Expressão incompatível com o gráfico.')) }
  function atom(): Curve {
    const token = tokens[i++]
    if (!token) invalid()
    if (token === '(' || token === '{') {
      const inner = sum()
      if (!take(token === '(' ? ')' : '}')) invalid()
      return inner
    }
    if (/^[.\d]/.test(token)) {
      const value = Number(token)
      if (!Number.isFinite(value)) invalid()
      return () => value
    }
    if (token === 'π' || token === '\\pi' || token === 'pi') return () => Math.PI
    if (token === 'e') return () => Math.E
    if (token === 'x') {
      usesX = true
      return x => x
    }
    if (token === '\\frac' || token === '\\dfrac' || token === '\\tfrac') {
      if (tokens[i] !== '{') invalid()
      const numerator = atom()
      if (tokens[i] !== '{') invalid()
      const denominator = atom()
      return (x, p) => numerator(x, p) / denominator(x, p)
    }
    const fn = functions.get(token.replace(/^\\/, ''))
    if (fn) {
      const exponent = take('^') ? atom() : undefined
      const grouped = tokens[i] === '(' || tokens[i] === '{'
      const argument = grouped ? atom() : power()
      // Do not mistake sin 2x for (sin 2)·x. Require groups for a
      // multi-factor argument instead of guessing the function boundary.
      if (!grouped && i < tokens.length && !['+', '-', ')', '}', '*', '/'].includes(tokens[i])) invalid()
      return exponent
        ? (x, p) => fn(argument(x, p)) ** exponent(x, p)
        : (x, p) => fn(argument(x, p))
    }
    if (/^[a-zA-Z]$/.test(token) && token !== 'y') {
      parameters.add(token)
      if (parameters.size > 4) invalid()
      return (_, p) => p[token]
    }
    invalid()
  }
  function power(): Curve {
    if (take('-')) {
      const value = power()
      return (x, p) => -value(x, p)
    }
    if (take('+')) return power()
    const base = atom()
    if (!take('^')) return base
    const exponent = power()
    return (x, p) => base(x, p) ** exponent(x, p)
  }
  function product(): Curve {
    let result = power()
    while (i < tokens.length && !['+', '-', ')', '}'].includes(tokens[i])) {
      const divide = take('/')
      // Allow implicit multiplication (2x, A sin(x), (x+1)(x-1)).
      if (!divide && !take('*') && /^[.\d]/.test(tokens[i])) invalid()
      const left = result, right = power()
      result = divide ? (x, p) => left(x, p) / right(x, p) : (x, p) => left(x, p) * right(x, p)
    }
    return result
  }
  function sum(): Curve {
    let result = product()
    while (tokens[i] === '+' || tokens[i] === '-') {
      const subtract = tokens[i++] === '-'
      const left = result, right = product()
      result = subtract ? (x, p) => left(x, p) - right(x, p) : (x, p) => left(x, p) + right(x, p)
    }
    return result
  }
  try {
    const evaluate = sum()
    if (i === tokens.length && (usesX || equation)) return { evaluate, parameters: [...parameters] }
  } catch { /* Keep the original formula available even when it cannot be plotted. */ }
}
