import { setImmediate } from 'node:timers/promises'
import { promisify } from 'node:util'
import { crc32, deflate, inflate } from 'node:zlib'

// https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md
// There is no flattened thumbnail. Index cels without inflating the animation,
// then read just the images referenced by the last frame. Never follow paths
// in an External Files chunk.
const unzip = promisify(inflate)
const zip = promisify(deflate)
const maxSide = 512
const maxBytes = 32 * 1024 * 1024

type SpritePreview = { width: number; height: number; src?: string; partial?: boolean }
type Cel = { x: number; y: number; z: number; opacity: number; image: Buffer }
type Tileset = { chunk: Buffer; pixels?: Buffer }
interface Layer {
  index: number
  visible: boolean
  background: boolean
  opacity: number
  blend: number
  tilesetId?: number
  children?: Layer[]
  cel?: Cel
}

function check(condition: boolean): asserts condition {
  if (!condition) throw Error('Unsupported sprite preview')
}

function readPalette(palette: Uint32Array, type: number, data: Buffer) {
  if (type === 0x2019) {
    const first = data.readUInt32LE(4)
    const last = data.readUInt32LE(8)
    let pos = 20
    // Indexed pixels can only address the first 256 entries.
    for (let i = first; i <= last && i < 256; i++) {
      const named = data.readUInt16LE(pos) & 1
      palette[i] = data.readUInt32LE(pos + 2)
      pos += 6
      if (named) pos += 2 + data.readUInt16LE(pos)
    }
    return
  }
  const packets = data.readUInt16LE(0)
  let pos = 2
  let index = 0
  const scale = type === 4 ? 1 : 255 / 63
  for (let p = 0; p < packets; p++) {
    index += data.readUInt8(pos++)
    const end = index + (data.readUInt8(pos++) || 256)
    check(end <= 256)
    while (index < end) {
      const r = Math.round(data.readUInt8(pos++) * scale)
      const g = Math.round(data.readUInt8(pos++) * scale)
      const b = Math.round(data.readUInt8(pos++) * scale)
      palette[index++] = r | g << 8 | b << 16 | 0xff000000
    }
  }
}

async function lastFrame(file: Buffer, frames: number, flags: number, palette: Uint32Array) {
  const layers: Layer[] = []
  const root: Layer[] = []
  const parents: Layer[] = []
  const images = new Map<number, Buffer>()
  const tilesets = new Map<number, Tileset>()
  let pos = 128
  let chunks = 0
  let modernPalette = false
  for (let frame = 0; frame < frames; frame++) {
    const end = pos + file.readUInt32LE(pos)
    check(end >= pos + 16 && end <= file.length && file.readUInt16LE(pos + 4) === 0xf1fa)
    const count = file.readUInt32LE(pos + 12) || file.readUInt16LE(pos + 6)
    check(chunks + count <= 65536)
    pos += 16
    for (let i = 0; i < count; i++) {
      if (++chunks % 512 === 0) await setImmediate()
      const next = pos + file.readUInt32LE(pos)
      check(next >= pos + 6 && next <= end)
      const type = file.readUInt16LE(pos + 4)
      const data = file.subarray(pos + 6, next)
      pos = next
      if (type === 0x2023 && data.length >= 8) {
        tilesets.set(data.readUInt32LE(0), { chunk: data })
      } else if (type === 0x2004) {
        const bits = data.readUInt16LE(0)
        const kind = data.readUInt16LE(2)
        const level = data.readUInt16LE(4)
        check(data.length >= 18 && layers.length < 512 && level <= 16 && level <= parents.length)
        parents.length = level
        const parent = parents.at(-1)
        const nameEnd = 18 + data.readUInt16LE(16)
        const layer: Layer = {
          index: layers.length, background: !!(bits & 8),
          visible: !!(bits & 1) && !(bits & 64) && (!parent || parent.visible),
          opacity: flags & 1 ? data.readUInt8(12) / 255 : 1,
          blend: data.readUInt16LE(10),
          tilesetId: kind === 2 && nameEnd + 4 <= data.length ? data.readUInt32LE(nameEnd) : undefined,
          children: kind === 1 ? [] : undefined,
        }
        layers.push(layer)
        if (layer.children) parents.push(layer)
        // Older files use pass-through groups. Preserve their visibility but
        // blend each child with the underlying layers in the root stack.
        if (flags & 2) (parent?.children ?? root).push(layer)
        else if (!layer.children) root.push(layer)
      } else if (type === 0x2005) {
        const index = data.readUInt16LE(0)
        const layer = layers[index]
        check(!!layer)
        if (!layer.visible) continue
        // A linked cel reuses an earlier image on the same layer but keeps
        // its own position, opacity and Z index. Each index is a WORD.
        const image = data.readUInt16LE(7) === 1
          ? images.get(data.readUInt16LE(16) * 65536 + index) : data
        check(!!image)
        images.set(frame * 65536 + index, image)
        if (frame === frames - 1) {
          layer.cel = { image, x: data.readInt16LE(2), y: data.readInt16LE(4),
            opacity: data.readUInt8(6) / 255, z: data.readInt16LE(9) }
        }
      } else if (palette.length && (type === 0x2019 || (!modernPalette && (type === 4 || type === 11 || type === 0x11)))) {
        // The 6-bit FLI palette is numbered 11 in Aseprite and 0x11 in the spec.
        readPalette(palette, type, data)
        modernPalette = type === 0x2019
      }
    }
    pos = end
  }
  return { root, tilesets }
}

// Tiles in an embedded set are stacked vertically. Sample them directly
// instead of allocating the (potentially very large) expanded tilemap.
async function tilemap(image: Buffer, set: Tileset, depth: number,
  unpack: (bytes: Buffer, length: number) => Promise<Buffer>) {
  const { chunk } = set
  const flags = chunk.readUInt32LE(4)
  check(!!(flags & 2) && image.readUInt16LE(20) === 32)
  const count = chunk.readUInt32LE(8), tw = chunk.readUInt16LE(12), th = chunk.readUInt16LE(14)
  if (!set.pixels) {
    // Skip any external reference, even if the file provides both forms.
    const pos = 34 + chunk.readUInt16LE(32) + (flags & 1 ? 8 : 0)
    const end = pos + 4 + chunk.readUInt32LE(pos)
    check(end <= chunk.length)
    set.pixels = await unpack(chunk.subarray(pos + 4, end), count * tw * th * (depth / 8))
  }
  const cols = image.readUInt16LE(16), rows = image.readUInt16LE(18)
  const mask = image.readUInt32LE(22)
  check(mask !== 0)
  const shift = 31 - Math.clz32(mask & -mask)
  const flipX = image.readUInt32LE(26), flipY = image.readUInt32LE(30), diagonal = image.readUInt32LE(34)
  const grid = await unpack(image.subarray(48), cols * rows * 4)
  function pixel(x: number, y: number) {
    const tile = grid.readUInt32LE((Math.floor(y / th) * cols + Math.floor(x / tw)) * 4)
    const index = (tile & mask) >>> shift
    if ((flags & 4 ? index === 0 : tile === 0xffffffff) || index >= count) return -1
    let u = x % tw, v = y % th
    if (tile & flipX) u = tw - 1 - u
    if (tile & flipY) v = th - 1 - v
    if (tile & diagonal) {
      if (v >= tw || u >= th) return -1
      return (index * th + u) * tw + v
    }
    return (index * th + v) * tw + u
  }
  return { raw: set.pixels, width: cols * tw, height: rows * th, pixel }
}

// Blend numbers follow the Layer Chunk table. The four non-separable modes
// exchange hue, saturation, color or luminosity between the two RGB triplets.
// https://www.w3.org/TR/compositing-1/#blendingnonseparable
function colorBlend(mode: number, dest: Buffer, offset: number, rgba: number) {
  const dr = dest[offset], dg = dest[offset + 1], db = dest[offset + 2]
  const sr = rgba & 255, sg = (rgba >>> 8) & 255, sb = (rgba >>> 16) & 255
  const srcHue = mode === 12 || mode === 14
  const r = srcHue ? sr : dr, g = srcHue ? sg : dg, b = srcHue ? sb : db
  const srcLum = .3 * sr + .59 * sg + .11 * sb
  const destLum = .3 * dr + .59 * dg + .11 * db
  const from = srcHue ? srcLum : destLum
  const to = mode === 15 ? srcLum : destLum
  const min = Math.min(r, g, b), max = Math.max(r, g, b)
  if (min === max) return Math.trunc(to) * 0x010101
  const saturation = mode === 12 ? Math.max(dr, dg, db) - Math.min(dr, dg, db) :
    mode === 13 ? Math.max(sr, sg, sb) - Math.min(sr, sg, sb) : max - min
  // Scale deviations from the target luminosity without leaving the RGB gamut.
  const scale = Math.min(saturation / (max - min), to / (from - min), (255 - to) / (max - from))
  return Math.trunc(to + scale * (r - from)) | Math.trunc(to + scale * (g - from)) << 8 |
    Math.trunc(to + scale * (b - from)) << 16
}

function blend(mode: number, back: number, front: number): number {
  switch (mode) {
    case 1: return back * front / 255
    case 2: return 255 - (255 - back) * (255 - front) / 255
    case 3: return back < 128 ? 2 * back * front / 255 : 255 - 2 * (255 - back) * (255 - front) / 255
    case 4: return Math.min(back, front)
    case 5: return Math.max(back, front)
    case 6: return back === 0 ? 0 : Math.min(255, 255 * back / (255 - front))
    case 7: return back === 255 ? 255 : 255 - Math.min(255, 255 * (255 - back) / front)
    case 8: return blend(3, front, back)
    case 9: {
      const b = back / 255
      const d = b <= .25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)
      return back + (2 * front - 255) * (front < 128 ? b * (1 - b) : d - b)
    }
    case 10: return Math.abs(back - front)
    case 11: return back + front - 2 * Math.round(back * front / 255)
    case 16: return Math.min(255, back + front)
    case 17: return Math.max(0, back - front)
    case 18: return back === 0 ? 0 : Math.min(255, 255 * back / front)
    default: throw Error('Unsupported blend mode')
  }
}

function composite(dest: Buffer, offset: number, rgba: number, opacity: number, mode: number) {
  const alpha = (rgba >>> 24) * opacity
  if (!alpha) return
  const background = dest[offset + 3] / 255
  const remaining = (255 - alpha) * background
  const mixed = mode >= 12 && mode <= 15 ? colorBlend(mode, dest, offset, rgba) : undefined
  for (let i = 0; i < 3; i++) {
    const back = dest[offset + i]
    let front = (rgba >>> (8 * i)) & 255
    if (mode) {
      const channel = mixed === undefined ? blend(mode, back, front) : (mixed >>> (8 * i)) & 255
      front += (channel - front) * background
    }
    dest[offset + i] = Math.round((front * alpha + back * remaining) / (alpha + remaining))
  }
  dest[offset + 3] = Math.round(alpha + remaining)
}

async function render(layers: Layer[], tilesets: Map<number, Tileset>, size: SpritePreview, depth: number,
  transparent: number, palette: Uint32Array) {
  const ratio = Math.min(1, maxSide / Math.max(size.width, size.height))
  const width = Math.max(1, Math.round(size.width * ratio))
  const height = Math.max(1, Math.round(size.height * ratio))
  const xs = Array.from({ length: width }, (_, x) => Math.floor((x + .5) * size.width / width))
  const ys = Array.from({ length: height }, (_, y) => Math.floor((y + .5) * size.height / height))
  let remainingBytes = maxBytes * 2
  let remainingPixels = 16 * 1024 * 1024
  let partial = false

  async function unpack(bytes: Buffer, length: number, compressed = true) {
    check(length > 0 && length <= maxBytes && length <= remainingBytes)
    remainingBytes -= length
    const raw = compressed ? await unzip(bytes, { maxOutputLength: length }) : bytes
    check(raw.length === length)
    return raw
  }

  async function draw(stack: Layer[]): Promise<Buffer> {
    const dest = Buffer.alloc(width * height * 4)
    stack.sort((a, b) => {
      const az = a.cel?.z ?? 0, bz = b.cel?.z ?? 0
      return (a.index + az) - (b.index + bz) || az - bz
    })
    for (const { visible, opacity, background, children, blend, cel, tilesetId } of stack) {
      if (!visible || !opacity || (!children && !cel?.opacity)) continue
      remainingPixels -= width * height
      check(remainingPixels >= 0)
      await setImmediate()
      const mode = depth === 16 && blend >= 12 && blend <= 15 ? 0 : blend
      if (children) {
        const group = await draw(children)
        for (let p = 0; p < dest.length; p += 4) composite(dest, p, group.readUInt32LE(p), opacity, mode)
      } else if (cel) {
        const { x, y, image } = cel
        const kind = image.readUInt16LE(7)
        const set = tilesetId === undefined ? undefined : tilesets.get(tilesetId)
        const map = kind === 3 && set ? await tilemap(image, set, depth, unpack).catch(() => undefined) : undefined
        if (!map && kind !== 0 && kind !== 2) {
          partial = true
          continue
        }
        const w = map?.width ?? image.readUInt16LE(16), h = map?.height ?? image.readUInt16LE(18)
        const raw = map?.raw ?? await unpack(image.subarray(20), w * h * (depth / 8), kind === 2)
        for (let row = 0; row < height; row++) {
          const sy = ys[row] - y
          if (sy < 0 || sy >= h) continue
          for (let col = 0; col < width; col++) {
            const sx = xs[col] - x
            if (sx < 0 || sx >= w) continue
            const p = map ? map.pixel(sx, sy) : sy * w + sx
            if (p < 0) continue
            if (depth === 8 && !background && raw[p] === transparent) continue
            const rgba = depth === 32 ? raw.readUInt32LE(p * 4) : depth === 8 ? palette[raw[p]] :
              raw[p * 2] * 0x010101 + raw[p * 2 + 1] * 0x1000000
            composite(dest, (row * width + col) * 4, rgba, opacity * cel.opacity, mode)
          }
        }
      }
    }
    return dest
  }

  const pixels = await draw(layers)
  if (!pixels.some((value, i) => i % 4 === 3 && value)) return size
  return { ...size, src: await png(width, height, pixels), ...(partial ? { partial: true } : {}) }
}

function chunk(type: string, data: Buffer) {
  const result = Buffer.alloc(data.length + 12)
  result.writeUInt32BE(data.length)
  result.write(type, 4, 'ascii')
  data.copy(result, 8)
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
  return result
}

async function png(width: number, height: number, pixels: Buffer) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6 // RGBA
  const stride = width * 4
  const rows = Buffer.alloc(height * (stride + 1)) // zero filter byte per row
  for (let y = 0; y < height; y++) pixels.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  const file = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', await zip(rows)), chunk('IEND', Buffer.alloc(0))])
  return 'data:image/png;base64,' + file.toString('base64')
}

export async function asepritePreview(bytes: Uint8Array): Promise<SpritePreview> {
  const size = { width: 0, height: 0 }
  try {
    const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    check(file.length >= 128 && file.readUInt16LE(4) === 0xa5e0)
    size.width = file.readUInt16LE(8)
    size.height = file.readUInt16LE(10)
    const frames = file.readUInt16LE(6), depth = file.readUInt16LE(12)
    check(file.length <= maxBytes && file.readUInt32LE(0) === file.length)
    check(size.width > 0 && size.height > 0 && frames > 0 && frames <= 8192 && [8, 16, 32].includes(depth))
    const palette = new Uint32Array(depth === 8 ? 256 : 0)
    const { root, tilesets } = await lastFrame(file, frames, file.readUInt32LE(14), palette)
    return await render(root, tilesets, size, depth, file[28], palette)
  } catch {
    // Missing previews must not prevent attaching or opening the project.
    return size
  }
}
