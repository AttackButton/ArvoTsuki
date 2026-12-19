import katex from 'katex'
import 'katex/contrib/mhchem'
import 'katex/dist/katex.min.css'

// Use the same local fonts and limits on every surface. Keep macros scoped to
// a single expression, including on a fresh render after a previous error.
export function renderMath(host: HTMLElement, tex: string, block: boolean) {
  try {
    katex.render(tex, host, { displayMode: block, trust: false, strict: 'error',
      maxSize: 12, maxExpand: 500, throwOnError: true, output: 'htmlAndMathml' })
    return true
  } catch {
    host.textContent = tex
    return false
  }
}
