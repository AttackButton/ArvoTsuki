import { getLanguage, t } from '../i18n'
import { graphFunction, type GraphFunction } from './math-function'
import './math-graph.css'

type Bounds = { xmin: number; xmax: number; ymin: number; ymax: number }
type State = {
  bounds: Bounds
  x: number
  comparison: number | null
  params: Record<string, number>
  target: string
  speed: number
  trail: boolean
}

const rates = [0.25, 0.5, 1, 2, 4]
// A complete pair of periods keeps sin(x − t) continuous across the loop.
const extent = (key: string) => key === 't' ? 2 * Math.PI : 10
const precision = new Intl.NumberFormat(getLanguage(), { maximumSignificantDigits: 6, useGrouping: false })
const decimal = precision.formatToParts(1.1).find(part => part.type === 'decimal')?.value ?? '.'
function number(value: number) {
  if (!Number.isFinite(value)) return t('indefinido')
  if (Math.abs(value) < 1e-12) return '0'
  if (Math.abs(value) >= 1e6 || Math.abs(value) < 1e-4) return value.toExponential(2).replace('.', decimal)
  return precision.format(value)
}
function between(n: number, min: number, max: number) {
  return Number.isFinite(n) && n >= min && n <= max
}
function validBounds(b?: Bounds) {
  return b && [b.xmin, b.xmax, b.ymin, b.ymax].every(n => between(n, -1e6, 1e6))
    && b.xmax - b.xmin >= .0001 && b.ymax - b.ymin >= .0001
}
function initialBounds(fn: GraphFunction, params: State['params']): Bounds {
  // Ignore the far tails of poles when fitting a new graph.
  const samples = Array.from({ length: 101 }, (_, i) => fn.evaluate((i - 50) / 10, params))
    .filter(n => between(n, -9e5, 9e5)).sort((a, b) => a - b)
  const skip = Math.floor(samples.length * .05)
  const low = samples[skip] ?? -2, high = samples[samples.length - skip - 1] ?? 2
  const gap = Math.max(.5, (high - low) * .12)
  return { xmin: -5, xmax: 5, ymin: Math.max(-1e6, Math.floor(low - gap)), ymax: Math.min(1e6, Math.ceil(high + gap)) }
}
function load(fn: GraphFunction, saved: string): State {
  let data: Partial<State> = {}
  try { if (saved.length <= 4096) data = JSON.parse(saved) ?? {} } catch { /* use defaults */ }
  const params: State['params'] = {}
  for (const key of fn.parameters) {
    const value = data.params?.[key]
    params[key] = value != null && between(value, -extent(key), extent(key)) ? value : key === 't' ? 0 : 1
  }
  const bounds = validBounds(data.bounds) ? data.bounds! : initialBounds(fn, params)
  const includes = (n?: number | null): n is number => n != null && between(n, bounds.xmin, bounds.xmax)
  const target = data.target && (data.target === 'x' || fn.parameters.includes(data.target)) ? data.target :
    fn.parameters.includes('t') ? 't' : 'x'
  return {
    bounds, params, target,
    x: includes(data.x) ? data.x : (bounds.xmin + bounds.xmax) / 2,
    comparison: data.comparison != null && between(data.comparison, -1e6, 1e6) ? data.comparison : null,
    speed: data.speed && rates.includes(data.speed) ? data.speed : 1,
    trail: data.trail === true,
  }
}

function svg<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attrs: Record<string, string | number>) {
  const el = parent.appendChild(document.createElementNS('http://www.w3.org/2000/svg', tag))
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value))
  return el
}
function ticks(min: number, max: number, n: number) {
  const step = (max - min) / n
  const scale = 10 ** Math.floor(Math.log10(step))
  const unit = [1, 2, 5, 10].find(t => t * scale >= step)! * scale
  const values: number[] = []
  for (let i = Math.ceil(min / unit); i <= Math.floor(max / unit); i++) values.push(i * unit)
  return values
}

function makePlot(parent: HTMLElement, fn: GraphFunction, state: State) {
  const canvas = svg(parent, 'svg', {
    class: 'graph-canvas', role: 'slider', tabindex: '0', 'aria-label': t('Ponto da curva'),
    'aria-description': t('Arraste o ponto ou use as setas para percorrer o eixo x.'),
  })
  const grid = svg(canvas, 'g', { class: 'graph-grid' })
  const clipId = 'curve-' + crypto.randomUUID()
  const clip = svg(svg(canvas, 'clipPath', { id: clipId }), 'rect', { y: 14 })
  const curve = svg(canvas, 'path', { class: 'graph-curve', 'clip-path': 'url(#' + clipId + ')' })
  const trail = svg(canvas, 'path', { class: 'graph-trail' })
  const guides = svg(canvas, 'path', { class: 'graph-guides' })
  const fixed = svg(canvas, 'circle', { class: 'graph-fixed', r: 5 })
  const pin = svg(canvas, 'circle', { class: 'graph-point', r: 6 })
  const empty = svg(canvas, 'text', { class: 'graph-empty', x: '50%', y: '50%', 'text-anchor': 'middle' })
  const points: string[] = []
  let width: number, height: number, left: number, bottom: number
  const X = (x: number) => left + (x - state.bounds.xmin) / (state.bounds.xmax - state.bounds.xmin) * (width - left - 14)
  const Y = (y: number) => bottom - (y - state.bounds.ymin) / (state.bounds.ymax - state.bounds.ymin) * (bottom - 15)
  function fromScreen(clientX: number) {
    const box = canvas.getBoundingClientRect()
    if (!box.width) return state.x
    const ratio = ((clientX - box.left) * width / box.width - left) / (width - left - 14)
    return state.bounds.xmin + Math.max(0, Math.min(1, ratio)) * (state.bounds.xmax - state.bounds.xmin)
  }
  function resize() {
    width = Math.max(260, canvas.clientWidth || 540)
    height = Math.round(Math.max(172, Math.min(width * .4, 280)))
    bottom = height - 24
    const { xmin, xmax, ymin, ymax } = state.bounds
    const ys = ticks(ymin, ymax, (bottom - 15) / 28)
    left = Math.max(32, ...ys.map(v => number(v).length * 7 + 12))
    canvas.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
    clip.setAttribute('width', String(width))
    clip.setAttribute('height', String(bottom - 13))
    canvas.setAttribute('aria-valuemin', String(xmin))
    canvas.setAttribute('aria-valuemax', String(xmax))
    grid.replaceChildren()
    for (const x of ticks(xmin, xmax, (width - left - 14) / 60)) {
      const px = X(x)
      svg(grid, 'line', { x1: px, x2: px, y1: 10, y2: bottom, class: x === 0 ? 'graph-origin' : '' })
      svg(grid, 'text', { x: px, y: height - 7, 'text-anchor': 'middle' }).textContent = number(x)
    }
    for (const y of ys) {
      const py = Y(y)
      svg(grid, 'line', { y1: py, y2: py, x1: left, x2: width - 9, class: y === 0 ? 'graph-origin' : '' })
      svg(grid, 'text', { x: left - 6, y: py + 4, 'text-anchor': 'end' }).textContent = number(y)
    }
    points.length = 0
  }
  function sample() {
    const { xmin, xmax, ymin, ymax } = state.bounds
    const steps = Math.min(960, width - left)
    let previous = NaN, path = '', visible = false
    for (let i = 0; i <= steps; i++) {
      const x = xmin + i * (xmax - xmin) / steps
      const y = fn.evaluate(x, state.params)
      // Split the curve at non-real values, poles and jumps across the viewport.
      if (between(y, ymin, ymax)) visible = true
      const py = Y(y)
      if (between(py, -height, height * 2)) {
        const move = !Number.isFinite(previous) || Math.abs(py - previous) > height
        path += (move ? 'M' : 'L') + X(x).toFixed(1) + ' ' + py.toFixed(1)
        previous = py
      } else previous = NaN
    }
    curve.setAttribute('d', path)
    empty.textContent = visible ? '' : t('Ajuste os eixos para ver a curva.')
  }
  function place(dot: SVGCircleElement, x: number) {
    const y = fn.evaluate(x, state.params)
    const visible = between(x, state.bounds.xmin, state.bounds.xmax) && between(y, state.bounds.ymin, state.bounds.ymax)
    dot.style.display = visible ? '' : 'none'
    const px = X(x), py = Y(y)
    if (visible) {
      dot.setAttribute('cx', String(px))
      dot.setAttribute('cy', String(py))
    }
    if (dot === pin) {
      const point = px.toFixed(1) + ' ' + py.toFixed(1)
      guides.setAttribute('d', visible ? 'M' + left + ' ' + py + 'H' + px + 'V' + bottom : 'M' + px + ' 15V' + bottom)
      if (state.trail && visible) {
        points.push(point)
        if (points.length > 120) points.shift()
      } else points.length = 0
      trail.setAttribute('d', points.length ? 'M' + points.join('L') : '')
    }
    return 'f(' + number(x) + ') = ' + number(y) + (visible || !Number.isFinite(y) ? '' : ' ' + t('(fora da área)'))
  }
  function draw(replot: boolean) {
    if (replot) sample()
    const label = place(pin, state.x)
    canvas.setAttribute('aria-valuenow', String(state.x))
    canvas.setAttribute('aria-valuetext', label)
    const other = state.comparison === null ? '' : place(fixed, state.comparison)
    if (!other) fixed.style.display = 'none'
    return { label, other }
  }
  return { canvas, resize, draw, fromScreen, clearTrail: () => { points.length = 0 } }
}

function element<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className = '', text = '') {
  const el = parent.appendChild(document.createElement(tag))
  el.className = className
  el.textContent = text
  return el
}
function button(parent: HTMLElement, name: string, action: () => void, text = name) {
  const el = element(parent, 'button', '', text)
  el.type = 'button'
  el.title = name
  el.setAttribute('aria-label', name)
  el.onclick = action
  return el
}

export const canGraph = (tex: string) => !!graphFunction(tex)

export function mountGraph(host: HTMLElement, tex: string, saved: string,
  change: (saved: string | null) => void, readOnly: boolean): () => void {
  const root = element(host, 'div', 'math-graph')
  root.contentEditable = 'false'
  root.setAttribute('role', 'group')
  root.setAttribute('aria-label', t('Gráfico da fórmula'))
  root.onkeydown = event => event.stopPropagation()
  const head = element(root, 'div', 'graph-head')
  const fn = graphFunction(tex)
  if (!fn) {
    element(head, 'span', '', t('Esta expressão não admite gráfico de uma variável.'))
    if (!readOnly) button(head, t('Ocultar gráfico'), () => change(null))
    return () => root.remove()
  }
  const state = load(fn, saved)
  const live = element(head, 'span', 'graph-value')
  const comparison = element(head, 'span', 'graph-value graph-comparison')
  const tools = element(head, 'div', 'graph-tools')
  const axes = element(root, 'div', 'graph-axes')
  axes.hidden = true
  const plot = makePlot(root, fn, state)
  const controls = element(root, 'div', 'graph-controls')
  const parameters = element(root, 'div', 'graph-parameters')
  let frame = 0, previous = 0
  let committed = JSON.stringify(state)
  function save() {
    if (readOnly) return
    const next = JSON.stringify(state)
    if (next !== committed) {
      committed = next
      change(next)
    }
  }
  function render(replot = false) {
    const { label, other } = plot.draw(replot)
    live.textContent = label
    comparison.textContent = other
    for (const [name, { slider, output }] of sliders) {
      const value = state.params[name]
      slider.value = String(value)
      output.textContent = number(value)
    }
  }
  function resize() {
    plot.resize()
    render(true)
  }
  function setBounds(bounds: Bounds) {
    if (!validBounds(bounds)) return
    pause()
    state.bounds = bounds
    state.x = Math.max(bounds.xmin, Math.min(bounds.xmax, state.x))
    resize()
    fillAxes()
    save()
  }
  function zoom(factor: number) {
    const { xmin, xmax, ymin, ymax } = state.bounds
    const dx = (xmax - xmin) * (factor - 1) / 2, dy = (ymax - ymin) * (factor - 1) / 2
    setBounds({ xmin: xmin - dx, xmax: xmax + dx, ymin: ymin - dy, ymax: ymax + dy })
  }
  function fix() {
    pause()
    state.comparison = state.comparison === null ? state.x : null
    updateCompare()
    render()
    save()
  }
  const compare = button(tools, t('Fixar segundo ponto'), fix)
  function updateCompare() {
    const active = state.comparison !== null
    compare.textContent = active ? t('Soltar ponto') : t('Fixar ponto')
    compare.setAttribute('aria-pressed', String(active))
    compare.title = active ? t('Remover o segundo ponto') : t('Fixar o ponto atual e mover o outro para comparar')
  }
  updateCompare()
  button(tools, t('Diminuir zoom do gráfico'), () => zoom(2), '−')
  button(tools, t('Aumentar zoom do gráfico'), () => zoom(.5), '+')
  const axisButton = button(tools, t('Eixos'), () => {
    axes.hidden = !axes.hidden
    axisButton.setAttribute('aria-expanded', String(!axes.hidden))
    fillAxes()
  })
  axisButton.setAttribute('aria-expanded', 'false')
  if (!readOnly) button(tools, t('Ocultar gráfico'), () => { pause(); change(null) }, '×')

  const fields = (['xmin', 'xmax', 'ymin', 'ymax'] as const).map(key => {
    const name = key[0] + (key.endsWith('min') ? ' ' + t('mínimo') : ' ' + t('máximo'))
    const input = element(element(axes, 'label', '', name), 'input')
    input.type = 'number'
    input.step = 'any'
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); apply() } }
    return { key, input }
  })
  const error = element(axes, 'span', 'graph-error')
  error.setAttribute('role', 'alert')
  function fillAxes() {
    error.textContent = ''
    fields.forEach(({ key, input }) => { input.value = String(state.bounds[key]) })
  }
  function apply() {
    const bounds = { ...state.bounds }
    fields.forEach(({ key, input }) => { bounds[key] = input.valueAsNumber })
    if (!validBounds(bounds)) {
      error.textContent = t('Use limites entre −1.000.000 e 1.000.000 e intervalos de pelo menos 0,0001.')
      return
    }
    setBounds(bounds)
  }
  button(axes, t('Aplicar eixos'), apply, t('Aplicar'))
  button(axes, t('Redefinir eixos'), () => setBounds(initialBounds(fn, state.params)), t('Redefinir'))

  const sliders = new Map<string, { slider: HTMLInputElement; output: HTMLSpanElement }>()
  for (const name of fn.parameters) {
    const row = element(parameters, 'label', '', name)
    const slider = element(row, 'input')
    slider.type = 'range'
    slider.setAttribute('aria-label', t('Parâmetro') + ' ' + name)
    slider.min = String(-extent(name))
    slider.max = String(extent(name))
    slider.step = String(extent(name) / 1000)
    slider.oninput = () => {
      pause()
      state.params[name] = slider.valueAsNumber
      render(true)
    }
    slider.onchange = save
    sliders.set(name, { slider, output: element(row, 'span') })
  }

  const play = button(controls, t('Reproduzir'), () => {
    if (frame) { pause(); save(); return }
    play.textContent = t('Ⅱ Pausar')
    play.setAttribute('aria-label', play.title = t('Pausar'))
    previous = performance.now()
    frame = requestAnimationFrame(tick)
  }, t('▶ Reproduzir'))
  play.className = 'graph-play'
  function pause() {
    if (!frame) return
    cancelAnimationFrame(frame)
    frame = 0
    play.textContent = t('▶ Reproduzir')
    play.setAttribute('aria-label', play.title = t('Reproduzir'))
  }
  function checkpoint() {
    if (frame) { pause(); save() }
  }
  host.addEventListener('pause-graph', checkpoint)
  function advance(steps: number) {
    const { target, bounds, params } = state
    const moving = target === 'x'
    const start = moving ? bounds.xmin : -extent(target)
    const range = moving ? bounds.xmax - bounds.xmin : 2 * extent(target)
    const value = (moving ? state.x : params[target]) + range * steps
    if (value > start + range) plot.clearTrail()
    const next = value > start + range ? value - range : value
    if (moving) state.x = next
    else params[target] = next
    render(!moving)
  }
  function tick(time: number) {
    if (!frame) return
    const delta = Math.max(0, Math.min(100, time - previous))
    previous = time
    advance(delta * state.speed / 10000)
    frame = requestAnimationFrame(tick)
  }
  button(controls, t('Reiniciar'), () => {
    pause()
    plot.clearTrail()
    if (state.target === 'x') state.x = state.bounds.xmin
    else state.params[state.target] = state.target === 't' ? 0 : 1
    render(true)
    save()
  }, '↺')
  button(controls, t('Avançar um passo'), () => { pause(); advance(.01); save() }, '▸│')
  if (fn.parameters.length) {
    const target = element(element(controls, 'label', '', t('Animar')), 'select')
    for (const name of ['x', ...fn.parameters]) target.add(new Option(name === 'x' ? t('Ponto') : name, name))
    target.value = state.target
    target.onchange = () => {
      pause()
      state.target = target.value
      plot.clearTrail()
      render()
      save()
    }
  }
  const speed = element(controls, 'select')
  speed.setAttribute('aria-label', t('Velocidade da animação'))
  for (const rate of rates) speed.add(new Option(number(rate) + '×', String(rate)))
  speed.value = String(state.speed)
  speed.onchange = () => { state.speed = Number(speed.value); save() }
  const trace = element(element(controls, 'label', '', t('Rastro')), 'input')
  trace.type = 'checkbox'
  trace.checked = state.trail
  trace.onchange = () => { state.trail = trace.checked; render(); save() }

  const { canvas } = plot
  canvas.onkeydown = e => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    const { xmin, xmax } = state.bounds
    const delta = (xmax - xmin) / (e.shiftKey ? 10 : 100)
    let x = state.x
    switch (e.key) {
      case 'ArrowLeft': case 'ArrowDown': x -= delta; break
      case 'ArrowRight': case 'ArrowUp': x += delta; break
      case 'Home': x = xmin; break
      case 'End': x = xmax; break
      default: return
    }
    e.preventDefault()
    pause()
    state.x = Math.max(xmin, Math.min(xmax, x))
    render()
    save()
  }
  function drag(event: PointerEvent) {
    state.x = plot.fromScreen(event.clientX)
    render()
  }
  canvas.onpointerdown = event => {
    if (event.button || !event.isPrimary) return
    event.preventDefault()
    pause()
    canvas.setPointerCapture(event.pointerId)
    canvas.focus({ preventScroll: true })
    drag(event)
  }
  canvas.onpointermove = event => { if (canvas.hasPointerCapture(event.pointerId)) drag(event) }
  canvas.onlostpointercapture = save
  resize()
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : undefined
  observer?.observe(canvas)
  const visibility = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    if (frame && !entries.at(-1)?.isIntersecting && root.isConnected) { pause(); save() }
  }) : undefined
  visibility?.observe(canvas)
  return () => {
    host.removeEventListener('pause-graph', checkpoint)
    pause()
    observer?.disconnect()
    visibility?.disconnect()
    root.remove()
  }
}
