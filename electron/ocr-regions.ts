/** One byte of BT.709 luminance per pixel, in reading orientation. */
export type Raster = { width: number; height: number; data: Uint8Array }

type Box = { left: number; top: number; right: number; bottom: number }
/** Half-open bounds, typical glyph height, number of lines and component count. */
export type Region = Box & { height: number; length: number; light: boolean; n: number }
type Glyph = Box & { height: number; ink: number }
export type Checkbox = Box & { checked: boolean }

// Very dense textures and documents are better handled by whole-image OCR.
// Stop the detector early instead of producing an unbounded list of crops.
const maxGlyphs = 8192
const maxLines = 1024
const maxGroups = 256
const maxSide = 4096
const maxPixels = 3_000_000

function valid({ width, height, data }: Raster) {
  return Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0 &&
    width * height <= 16_000_000 && data.length === width * height
}

// Flood-fill horizontal runs, joining strokes that touch diagonally. Store
// only a seed for each adjacent run, even on a large uniform background.
function glyphs(src: Raster, light: boolean, level: number, mask: Uint8Array, seeds: Uint32Array) {
  const { width, height, data } = src
  const parts: Glyph[] = []
  const maxHeight = Math.max(24, Math.min(width, height) * .19)
  for (let i = 0; i < data.length; i++) mask[i] = +(light ? data[i] > level : data[i] < level)
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    let left = width, right = 0, top = height, bottom = 0, ink = 0
    let pending = 1
    seeds[0] = i
    while (pending) {
      const seed = seeds[--pending]
      if (!mask[seed]) continue
      const y = Math.floor(seed / width)
      const row = y * width
      let x0 = seed - row, x1 = x0 + 1
      while (x0 && mask[row + x0 - 1]) x0--
      while (x1 < width && mask[row + x1]) x1++
      mask.fill(0, row + x0, row + x1)
      ink += x1 - x0
      left = Math.min(left, x0)
      right = Math.max(right, x1)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + 1)
      for (let next = row - width; next <= row + width; next += 2 * width) {
        if (next < 0 || next >= mask.length) continue
        const end = next + Math.min(width, x1 + 1)
        for (let j = next + Math.max(0, x0 - 1); j < end; j++) {
          if (!mask[j]) continue
          if (pending === seeds.length) return
          seeds[pending++] = j
          while (j + 1 < end && mask[j + 1]) j++
        }
      }
    }
    const w = right - left, h = bottom - top
    if (h < 4 || h > maxHeight || w > 6 * h || w * 9 < h || ink < 5) continue
    if (w > 4 && ink > .97 * w * h) continue
    if (parts.length === maxGlyphs) return
    parts.push({ left, right, top, bottom, height: h, ink })
  }
  return parts
}

function groupLines(parts: Glyph[], light: boolean, rows?: Map<Region, Region[]>) {
  // Join nearby glyphs with a common baseline. Large horizontal gaps
  // separate controls even when they share their baseline.
  const lines: (Region & { ink: number })[] = []
  for (const part of parts.sort((a, b) => a.left - b.left)) {
    const line = lines.find(l => l.right + Math.max(5, l.height * 1.5) >= part.left &&
      Math.abs(l.bottom - part.bottom) <= Math.max(2, l.height * .52) &&
      Math.abs(l.height - part.height) <= Math.max(3, l.height * .52))
    if (line) {
      line.right = Math.max(line.right, part.right)
      line.top = Math.min(line.top, part.top)
      line.bottom = Math.max(line.bottom, part.bottom)
      line.n++
      line.height += (part.height - line.height) / line.n
    } else {
      if (lines.length === maxLines) return
      lines.push({ ...part, n: 1, length: 1, light })
    }
  }
  const groups: Region[] = []
  for (const { ink, ...line } of lines.sort((a, b) => a.top - b.top)) {
    // Keep short labels like OK when the components are closely aligned.
    // A connected cursive word can also be a single wide component.
    const width = line.right - line.left
    const pair = line.n === 2 && line.bottom - line.top <= (line.height >= 7 ? 1.15 : 1.1) * line.height &&
      width >= .6 * line.height && width <= 3 * line.height
    const joined = line.n === 1 && line.height >= 8 && width >= line.height * 2.5 && ink < width * line.height * .55
    if (line.n < 3 && !pair && !joined) continue
    const group = groups.find(g => Math.abs(g.height - line.height) < .4 * g.height &&
      line.top >= g.bottom - 1 && line.top - g.bottom < 1.55 * g.height &&
      Math.abs(g.left - line.left) < 1.9 * g.height)
    if (group) {
      // Save the visual baselines before grouping them into a paragraph.
      // These are independent of the lines Tesseract will actually return.
      if (rows) {
        if (!rows.has(group)) rows.set(group, [{ ...group }])
        rows.get(group)!.push(line)
      }
      group.left = Math.min(group.left, line.left)
      group.right = Math.max(group.right, line.right)
      group.bottom = line.bottom
      group.n += line.n
      group.length++
    } else {
      if (groups.length === maxGroups) return
      groups.push(line)
    }
  }
  return groups
}

// Secondary masks can find text on gray panels, but also produce many
// fragments in photos. Look for a dominant backdrop immediately outside.
export function uniformBackground(src: Raster, box: Box) {
  const bins = new Uint32Array(17)
  let count = 0
  for (const y of [box.top - 2, box.bottom + 1]) {
    if (y < 0 || y >= src.height) continue
    for (let x = box.left; x < box.right; x++) {
      bins[src.data[y * src.width + x] >> 4]++
      count++
    }
  }
  return count > 0 && bins.some((n, i) => n + bins[i + 1] >= count * .7)
}

// Tesseract often reads ☐ as O and drops ☑ entirely. Reuse the connected
// components from the text pass. Require four straight borders and either
// empty paper or a check/X inside. A letter O, an icon or a solid bullet
// must not be enough to infer that a task is complete.
function checkbox(src: Raster, g: Glyph, light: boolean, level: number): Checkbox | undefined {
  const { left, right, top, bottom, height: h } = g
  const w = right - left
  if (h < 10 || h > 96 || Math.abs(w - h) > h * .12 || g.ink > .55 * h * w) return
  const ink = (x: number, y: number) => {
    const gray = src.data[(top + y) * src.width + left + x]
    return light ? gray > level : gray < level
  }
  function border(length: number, pixel: (i: number, depth: number) => boolean) {
    for (let d = 0; d < h * .1; d++) {
      let n = 0
      for (let i = 0; i < length; i++) if (pixel(i, d)) n++
      if (n >= length * .90) return true
    }
    return false
  }
  if (!border(w, ink) || !border(w, (x, d) => ink(x, h - d - 1)) ||
      !border(h, (y, d) => ink(d, y)) || !border(h, (y, d) => ink(w - d - 1, y))) return

  const pad = Math.round(h * .18)
  let n = 0, up = false, down = false, arm = false, cross = false, outside = 0
  for (let y = pad; y < h - pad; y++) for (let x = pad; x < w - pad; x++) {
    if (!ink(x, y)) continue
    n++
    const u = (x + .5) / w, v = (y + .5) / h
    up ||= u > .56 && v < .4
    down ||= u < .48 && v > .64
    arm ||= u < .34 && v >= .45 && v < .72
    cross ||= u < .38 && v < .38
    if (Math.abs(u + v - 1) > .23 && Math.abs(u - v) > .14) outside++
  }
  if (n && (!up || !down || !(arm || cross) || n < h * .5 || n > .22 * h * w || outside > n * .1)) return
  return { left, right, top, bottom, checked: !!n }
}

// Dim, antialiased text can leave many isolated syllables at a high cutoff.
// Reuse the second light pass closer to the backdrop on dark, flat panels.
// Keep the change only when it restores coverage and reduces fragmentation.
function dimCutoff(src: Raster, groups: Region[], high: number) {
  if (groups.length > 40 || groups.filter(g => g.light && g.length === 1 && g.height < 12 && g.n < 8).length < 8) return
  const shades = new Uint32Array(256)
  const step = Math.max(1, Math.floor(src.data.length / 4096))
  for (let i = 0; i < src.data.length; i += step) shades[src.data[i]]++
  for (let i = 0; i < 65; i++) {
    if (shades[i] * step > src.data.length * .55 && high - i >= 100) return Math.round(i + (high - i) * .24)
  }
}

export function detectRegions(src: Raster, checkboxes?: Checkbox[], visualRows?: Region[]): Region[] {
  if (!valid(src)) return []
  let low = 255, high = 0
  for (let i = 0; i < src.data.length; i++) {
    low = Math.min(low, src.data[i])
    high = Math.max(high, src.data[i])
  }
  if (high - low < 8) return []
  // Overlapping thresholds retain antialiased edges in both polarities.
  // In muted captures keep both levels inside the actual luminance range.
  const inset = .15 * (high - low)
  const mask = new Uint8Array(src.data.length)
  const seeds = new Uint32Array(Math.min(mask.length, 131072))
  const groups: Region[] = []
  const rows = visualRows && new Map<Region, Region[]>()
  for (const light of [false, true]) {
    const level = Math.max(low + inset, Math.min(high - inset, light ? 165 : 211))
    const parts = glyphs(src, light, level, mask, seeds)
    const pass = parts && groupLines(parts, light, rows)
    if (!pass) return []
    if (checkboxes && parts) {
      const boxes: Checkbox[] = []
      for (const part of parts) {
        const box = checkbox(src, part, light, level)
        if (box) boxes.push(box)
        if (boxes.length > maxGroups) break
      }
      // A single square is too ambiguous. Look for a vertical sequence
      // with matching size; only the line prefix can consume a candidate.
      if (boxes.length <= maxGroups) for (const box of boxes) {
        const h = box.bottom - box.top
        if (boxes.some(other => Math.abs(other.left - box.left) <= .3 * h &&
            Math.abs(other.bottom - other.top - h) <= .2 * h &&
            Math.abs(other.top - box.top) >= h && Math.abs(other.top - box.top) <= 4 * h))
          checkboxes.push(box)
      }
    }
    groups.push(...pass)
  }
  const dim = dimCutoff(src, groups, high)
  for (const [light, level] of [[false, 128], [true, 127], [true, dim ?? 211]] as const) {
    if (level <= low || level >= high) continue
    const parts = glyphs(src, light, level, mask, seeds)
    const pass = parts && groupLines(parts, light, rows)
    if (!pass) continue
    if (light && level === dim) {
      const previous = groups.filter(g => g.light)
      const count = (regions: Region[]) => regions.reduce((n, r) => n + r.n, 0)
      if (pass.length < previous.length && count(pass) > count(previous) * 1.2 &&
          previous.every(g => pass.some(p => p.left <= g.left + 2 && p.right >= g.right - 2 &&
            p.top <= g.top + 2 && p.bottom >= g.bottom - 2)) &&
          pass.every(p => uniformBackground(src, p))) {
        groups.splice(0, groups.length, ...groups.filter(g => !g.light), ...pass)
      }
      continue
    }
    for (const g of pass) {
      if (g.n < 3 || groups.some(p => p.left < g.right && p.right > g.left &&
          p.top < g.bottom && p.bottom > g.top)) continue
      if (uniformBackground(src, g)) groups.push(g)
    }
  }
  // A small fragment of a line can also be detected inside a complete
  // paragraph. Prefer the containing region, including across polarities.
  groups.sort((a, b) => a.top - b.top || a.left - b.left || b.bottom - a.bottom || b.right - a.right)
  const kept = groups.filter((g, i) => !groups.some((p, j) => j < i && p.left <= g.left &&
    p.right >= g.right && p.bottom >= g.bottom))
  if (visualRows && rows) for (const g of kept) visualRows.push(...(rows.get(g) ?? [g]))
  return kept
}

function cubic(a: number, b: number, c: number, d: number, t: number) {
  return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

function preferredScale(g: Region) {
  if (g.height >= 15) return 1
  if (g.height >= 9) return 2
  if (g.length > 1 || g.light) return 2.5
  return g.right - g.left > 20 * g.height ? 3.5 : 3
}

// Catmull-Rom interpolation is separable. Only four source rows are needed
// for each output row, and adjacent rows can reuse their horizontal pass.
function horizontalRows(src: Raster, left: number, top: number, width: number, height: number, scaledWidth: number) {
  const rows = Array.from({ length: 4 }, () => ({ y: -1, values: new Float64Array(scaledWidth) }))
  return (y: number) => {
    y = Math.max(0, Math.min(height - 1, y))
    const row = rows[y % 4]
    if (row.y === y) return row.values
    row.y = y
    const start = (top + y) * src.width + left
    const line = src.data.subarray(start, start + width)
    if (width === scaledWidth) row.values.set(line)
    else for (let x = 0; x < scaledWidth; x++) {
      const fx = (x + .5) * width / scaledWidth - .5
      const ix = Math.floor(fx)
      row.values[x] = cubic(line[Math.max(0, ix - 1)], line[Math.max(0, ix)],
        line[Math.min(width - 1, ix + 1)], line[Math.min(width - 1, ix + 2)], fx - ix)
    }
    return row.values
  }
}

// Ignore isolated bright/dark pixels and margins when measuring local contrast.
// Cap the gain to keep faint background texture from becoming solid strokes.
function contrast(src: Raster, g: Region) {
  const histogram = new Uint32Array(256)
  for (let y = g.top; y < g.bottom; y++) {
    const start = y * src.width
    for (let x = g.left; x < g.right; x++) histogram[src.data[start + x]]++
  }
  const trim = (g.right - g.left) * (g.bottom - g.top) * .01
  let low = 0, high = 255
  for (let seen = 0; seen + histogram[low] <= trim; low++) seen += histogram[low]
  for (let seen = 0; seen + histogram[high] <= trim; high--) seen += histogram[high]
  const range = high - low
  if (range < 8 || range >= 150) return
  return { center: (high + low) / 2, gain: Math.min(4, 230 / range) }
}

// Bullets often fall below the minimum glyph height. Include the gutter
// only if it contains repeated short strokes, not a rule or another column.
function leftEdge(src: Raster, g: Region, margin: number) {
  const edge = Math.max(0, g.left - margin)
  if (g.length < 2 || !edge) return edge
  const outer = Math.max(0, g.left - Math.ceil(g.height * 1.7))
  let marks = 0, run = 0
  for (let y = g.top; y < g.bottom; y++) {
    const start = y * src.width
    let low = 255, high = 0
    for (let x = outer; x < edge; x++) {
      const value = src.data[start + x]
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
    if (high - low < 60) run = 0
    else if (++run > .75 * g.height) return edge
    else if (run === 2) marks++
  }
  return marks >= 2 && marks <= g.length ? outer : edge
}

// A component touching the crop edge may be a clipped glyph or an unrelated
// mark in the gutter. Trace only ink connected back to the text. Stop at the
// first clear row/column. A texture or long rule must not grow the crop.
function extension(src: Raster, g: Region, edge: number, step: number, stride: number, span: number,
  padding: number, space: number) {
  if (space <= 0 || !padding || span > 2048 || g.height > 96) return 0
  const ink = (p: number) => g.light ? src.data[p] > 90 : src.data[p] < 165
  let start = 0
  while (start < span && !ink(edge + start * stride)) start++
  if (start === span) return 0
  let previous = new Uint8Array(span + 2), current = new Uint8Array(span + 2)
  previous.fill(1)
  const limit = Math.min(space, Math.ceil(g.height))
  for (let d = -padding - 1; d < limit; d++) {
    const offset = edge + d * step
    let total = 0, linked = 0
    for (let i = 1; i <= span; i++) {
      const on = ink(offset + (i - 1) * stride)
      if (on) total++
      current[i] = on ? previous[i - 1] | previous[i] | previous[i + 1] : 0
      linked += current[i]
    }
    if (!total) return d > 0 ? d + 1 : 0
    if (!linked || total > span * .85) return 0
    ;[previous, current] = [current, previous]
  }
  return limit === space ? limit : 0
}

export function prepareRegion(src: Raster, g: Region, scaleOverride?: number, alternate = false) {
  const requested = scaleOverride ?? preferredScale(g)
  if (!valid(src) || !Number.isFinite(requested) || requested <= 0 || !Number.isFinite(g.height) || g.height <= 0 ||
      ![g.left, g.right, g.top, g.bottom].every(Number.isInteger) || g.left < 0 || g.top < 0 ||
      g.right > src.width || g.bottom > src.height || g.right <= g.left || g.bottom <= g.top)
    throw RangeError('Invalid OCR region')
  const margin = Math.max(4, Math.ceil(g.height * .55))
  let left = leftEdge(src, g, margin), top = Math.max(0, g.top - margin)
  let right = Math.min(src.width, g.right + margin), bottom = Math.min(src.height, g.bottom + margin)
  const w = src.width
  left -= extension(src, g, g.top * w + left - 1, -1, w, g.bottom - g.top, g.left - left, left)
  right += extension(src, g, g.top * w + right, 1, w, g.bottom - g.top, right - g.right, w - right)
  top -= extension(src, g, (top - 1) * w + g.left, -w, 1, g.right - g.left, g.top - top, top)
  bottom += extension(src, g, bottom * w + g.left, w, 1, g.right - g.left, bottom - g.bottom, src.height - bottom)
  const width = right - left, height = bottom - top
  const border = g.length === 1 ? 10 : 0
  // Reserve room for the white border and half-pixel rounding on both axes.
  const overhead = 2 * border + .5
  const scale = Math.min(requested, (maxSide - overhead) / Math.max(width, height),
    Math.sqrt((maxPixels - overhead * 2 * maxSide) / (width * height)))
  const scaledWidth = Math.max(1, Math.round(width * scale))
  const scaledHeight = Math.max(1, Math.round(height * scale))
  const stride = scaledWidth + 2 * border
  const rows = scaledHeight + 2 * border
  // Leptonica reads PGM directly, avoiding another PNG compression step.
  const header = Buffer.from('P5\n' + stride + ' ' + rows + '\n255\n')
  const image = Buffer.alloc(header.length + stride * rows, 255)
  header.copy(image)
  const binarize = !alternate && g.height < 9 && g.length > 1
  const stretch = alternate ? contrast(src, g) : undefined
  const row = horizontalRows(src, left, top, width, height, scaledWidth)
  for (let y = 0; y < scaledHeight; y++) {
    const fy = (y + .5) * height / scaledHeight - .5
    const iy = Math.floor(fy), dy = fy - iy
    const base = header.length + (y + border) * stride + border
    const r0 = row(iy - 1), r1 = row(iy), r2 = row(iy + 1), r3 = row(iy + 2)
    for (let x = 0; x < scaledWidth; x++) {
      let value = cubic(r0[x], r1[x], r2[x], r3[x], dy)
      if (stretch) value = 127.5 + (value - stretch.center) * stretch.gain
      if (g.light) value = 255 - value
      image[base + x] = binarize ? (value < 255 * .75 ? 0 : 255) : Math.max(0, Math.min(255, Math.round(value)))
    }
  }
  return { image, left, top, width, height, border, scale, scaledWidth, scaledHeight }
}
