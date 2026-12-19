import type { OcrBounds, OcrRegion, OcrTranscript } from '../shared/ocr'

// Use full-width runs of unrecognised ink only as proposals. The user can
// discard every box before asking for another scan. No inference runs here.
export function figureCandidates(data: Uint8ClampedArray, width: number, height: number,
  source: OcrTranscript): OcrRegion[] {
  const result: OcrRegion[] = []
  const dark = Array.from({length: width}, (_, x) => data[x * 4] < 128).filter(Boolean).length > width / 2
  const ink = new Uint8Array(width * height)
  const runs: { left: number; right: number; top: number; bottom: number }[] = []
  for (let y = 0; y < height; y++) {
    let left = width, right = 0, count = 0
    for (let x = 0; x < width; x++) {
      const pixel = (y * width + x) * 4
      const value = (data[pixel] + 2 * data[pixel + 1] + data[pixel + 2]) / 4
      if (data[pixel+3] < 100 || (dark ? value < 145 : value > 165)) continue
      ink[y * width + x] = 1
      count++
      left = Math.min(left, x)
      right = x + 1
    }
    if (count < Math.max(2, width * .002)) continue
    const last = runs.at(-1)
    if (!last || y - last.bottom > Math.max(2, height * .008)) runs.push({ left, right, top: y, bottom: y + 1 })
    else {
      last.left = Math.min(last.left, left)
      last.right = Math.max(last.right, right)
      last.bottom = y + 1
    }
  }
  const sizes = source.words.map(w => w.height * height).sort((a,b) => a-b)
  const unit = sizes[sizes.length >> 1] || 10
  const separate = runs.flatMap(({ left, right, top, bottom }) => {
    const boxes = []
    let start = left, end = left
    for (let x = left; x < right; x++) {
      for (let y = top; y < bottom; y++) if (ink[y * width + x]) {
        if (x - end > Math.max(3 * unit, width * .09)) {
          boxes.push({left:start, right:end, top, bottom})
          start = x
        }
        end = x + 1
        break
      }
    }
    boxes.push({left:start, right:end, top, bottom})
    return boxes
  })
  for (const run of separate) {
    const { left, right, top, bottom } = run
    if (right-left < Math.max(16, width * .07) || bottom-top < 6) continue
    const words = source.words.filter(w => (w.y + w.height / 2) * height >= top && (w.y + w.height / 2) * height < bottom &&
      (w.x + w.width / 2) * width >= left && (w.x + w.width / 2) * width < right)
    const text = words.map(w => source.text.slice(w.from,w.to)).join(' ')
    const expression = /[∫∑√²³₀-₉≤≥≈→⇌]|[\p{L}\d)]\s*[=±×÷]\s*\S/u.test(text)
    const missing = bottom-top > Math.max(1.8 * unit, height * .04) &&
      words.filter(w => w.confidence > .65).length <= 2
    if ((!expression && !missing) || bottom-top > .8 * height) continue
    const x = Math.max(0, left-3), y = Math.max(0, top-3)
    result.push({kind:'preserve', x:x/width, y:y/height,
      width:(Math.min(width,right+3)-x)/width, height:(Math.min(height,bottom+3)-y)/height})
    if (result.length === 8) break
  }
  return result
}

// Preserve the reviewer's paragraph order. Put each object just before the
// nearest following paragraph in its column. Never guess a mid-word offset.
export function mixedSegments(text: string, draft: OcrTranscript | undefined, areas: OcrRegion[]) {
  const objects = areas.filter(r => r.kind === 'preserve').sort((a,b) => a.y-b.y || a.x-b.x)
  const parts = text.split('\n\n')
  const anchors: { i: number; y: number; x: number; end: number }[] = []
  if (draft) {
    const base = draft.text.split('\n\n')
    let from = 0, index = 0
    for (const [i, part] of base.entries()) {
      const to = from + part.length
      let y = 1, x = 1, end = 0
      while (index < draft.words.length && draft.words[index].from < to) {
        const word = draft.words[index++]
        x = Math.min(x, word.x)
        y = Math.min(y, word.y)
        end = Math.max(end, word.x + word.width)
      }
      from = to + 2
      const position = parts.length === base.length ? i : parts.indexOf(part)
      if (position >= 0 && x < end) anchors.push({ i: position, y, x, end })
    }
  }
  const at = objects.map(area => {
    let distance = Infinity, result = parts.length
    for (const a of anchors) {
      const dy = a.y - area.y - area.height / 2
      const aligned = a.end >= area.x && a.x <= area.x + area.width
      const d = Math.abs(dy) + (aligned ? 0 : 2) + (dy < 0 ? 1 : 0)
      if (d < distance) { distance = d; result = a.i + Number(dy < 0) }
    }
    return result
  })
  const segments: (OcrRegion | { text: string; line: number })[] = []
  let line = 0, start = 0
  for (let i = 0; i <= parts.length; i++) {
    if (!at.includes(i) && i < parts.length) continue
    const chunk = parts.slice(start,i).join('\n\n')
    if (chunk.trim()) segments.push({ text: chunk, line })
    if (i > start) line += chunk.split('\n').length + 1
    objects.forEach((r, j) => { if (at[j] === i) segments.push(r) })
    start = i
  }
  return segments
}
