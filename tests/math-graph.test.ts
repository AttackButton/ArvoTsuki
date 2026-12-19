import { afterEach, expect, it, vi } from 'vitest'
import { canGraph, mountGraph } from '../src/editor/math-graph'
import { graphFunction } from '../src/editor/math-function'

const wave = 'y = A \\sin\\left(x - t\\right)'
const host = document.createElement('div')
let dispose: (() => void) | undefined
function open(tex: string, saved = '{}', readOnly = false) {
  dispose?.()
  document.body.append(host)
  const change = vi.fn<(next: string | null) => void>()
  dispose = mountGraph(host, tex, saved, change, readOnly)
  return change
}
afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})
function query<T extends Element = HTMLElement>(selector: string) {
  return host.querySelector<T>(selector)!
}
function click(name: string) { query('button[aria-label="' + name + '"]').click() }
const path = () => query('.graph-curve').getAttribute('d')
const point = () => query('[role=slider]')
const position = () => Number(point().getAttribute('aria-valuenow'))
function move(key: string) {
  point().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

it('interpreta operações explícitas, potências, produtos implícitos e funções TeX no domínio real', () => {
  const f = (tex: string, x = 2) => graphFunction(tex)!.evaluate(x, { A: 2, t: 0.4 })
  expect(f('f(x)=-x^2+3x+2')).toBe(4)
  expect(graphFunction('f(x)=ax^2+bx+c')?.evaluate(2, { a: 2, b: 3, c: 4 })).toBe(18)
  expect(f('x^{-2}')).toBe(.25)
  expect(f('x^2^3')).toBe(256)
  expect(f('\\frac{2x}{\\sqrt{x+2}}')).toBe(2)
  expect(f('\\sin^2(x)+\\cos^2(x)')).toBeCloseTo(1)
  expect(f('(x+1)(x-2)')).toBe(0)
  expect(f('\\sqrt{x}', -2)).toBeNaN()
  expect(f('y = A sen(x − t)')).toBeCloseTo(f(wave))
  expect(f(wave)).toBeCloseTo(2 * Math.sin(1.6))
  expect(graphFunction(wave)?.parameters).toEqual(['A', 't'])
  expect(f('x \\cdot \\pi')).toBeCloseTo(2 * Math.PI)
  expect(f('y = 7')).toBe(7)
})

it('recusa notação desconhecida, expressões incompletas, entradas grandes e qualquer forma de código', () => {
  for (const tex of ['', 'a + b', '1+', 'x=', 'x=2', 'x() +', 'y = x /', '(x', 'x)', 'x.2.3', 'z(x,y)=x+y',
    'x = x = 1', 'Math.sin(x)', 'alert(x)', 'window[x]', 'x.constructor', '\\href{a}{x}', '\\frac{x}',
    'x+a+b+c+d+f', 'sin 2x', 'x' + '^2'.repeat(80), ' '.repeat(600) + 'x']) {
    expect(canGraph(tex), tex).toBe(false)
  }
})

it('interrompe a curva nas descontinuidades e identifica o ponto sem valor definido', () => {
  open('1/x')
  expect(path()?.match(/M/g)).toHaveLength(2)
  expect(path()).not.toMatch(/Infinity|NaN/)
  expect(point().getAttribute('aria-valuetext')).toContain('indefinido')
  expect(query('.graph-point').style.display).toBe('none')
  move('End')
  expect(query('.graph-point').style.display).toBe('')
})

it('restaura os intervalos, ponto móvel, comparação, rastro e parâmetros com reprodução pausada', () => {
  const change = open(wave)
  const initial = path()
  const a = query<HTMLInputElement>('input[aria-label="Parâmetro A"]')
  a.value = '1.5'
  a.dispatchEvent(new Event('input'))
  expect(path()).not.toBe(initial)
  expect(change).not.toHaveBeenCalled()
  a.dispatchEvent(new Event('change'))
  expect(change).toHaveBeenCalledTimes(1)
  click('Eixos')
  const min = query<HTMLInputElement>('.graph-axes input')
  min.value = '9'
  click('Aplicar eixos')
  expect(query('.graph-error').textContent).not.toBe('')
  min.value = '-7'
  click('Aplicar eixos')
  expect(query('.graph-error').textContent).toBe('')
  expect(point().getAttribute('aria-valuemin')).toBe('-7')
  click('Fixar segundo ponto')
  query<HTMLInputElement>('input[type=checkbox]').click()
  move('ArrowRight')
  expect(query('.graph-comparison').textContent).not.toEqual(query('.graph-value').textContent)
  const x = position()
  click('Avançar um passo')
  expect(position()).toBe(x)
  const curve = path()
  const last = change.mock.calls.at(-1)![0]!
  expect(last.length).toBeLessThanOrEqual(4096)
  expect(JSON.parse(last)).toMatchObject({ comparison: 0, x, target: 't', params: { A: 1.5 }, trail: true })
  const after = open(wave, last)
  expect(position()).toEqual(x)
  expect(path()).toBe(curve)
  expect(query('.graph-comparison').textContent).toContain('f(0)')
  expect(query('button[aria-label=Reproduzir]')).not.toBeNull()
  click('Ocultar gráfico')
  expect(after).toHaveBeenCalledWith(null)
})

it('só grava o avanço automático ao pausar, desconecta o quadro pendente ao desmontar', () => {
  let tick!: FrameRequestCallback
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { tick = run; return 1 })
  const cancel = vi.fn()
  vi.stubGlobal('cancelAnimationFrame', cancel)
  const change = open('x^2')
  click('Reproduzir')
  const start = performance.now()
  tick(start + 20)
  tick(start + 40)
  expect(position()).toBeGreaterThan(0)
  expect(change).not.toHaveBeenCalled()
  click('Pausar')
  expect(change).toHaveBeenCalledTimes(1)
  click('Reiniciar')
  expect(position()).toBe(-5)
  click('Reproduzir')
  dispose!()
  expect(cancel).toHaveBeenCalledTimes(2)
  expect(host.childElementCount).toBe(0)
})

it('em modo de leitura a exploração é temporária e dados inválidos são ignorados sem executar comandos', () => {
  const change = open('x', '{"x":"<b>1</b>","speed":-10,"bounds":{"xmin":9,"xmax":2}}', true)
  expect(position()).toBe(0)
  click('Aumentar zoom do gráfico')
  expect(point().getAttribute('aria-valuemin')).toBe('-2.5')
  move('End')
  expect(position()).toBe(2.5)
  click('Fixar segundo ponto')
  expect(query('button[aria-label="Ocultar gráfico"]')).toBeNull()
  expect(host.querySelector('b')).toBeNull()
  expect(change).not.toHaveBeenCalled()
})
