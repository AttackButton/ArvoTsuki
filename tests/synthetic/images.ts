import { createCanvas, GifEncoder } from '@napi-rs/canvas'

// Create tiny images on demand. Tests compare the bytes they actually received.
function solid(width: number, height: number, color: string) {
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = color
  ctx.fillRect(0, 0, width, height)
  return canvas
}

function chunk(tag: string, payload: Buffer) {
  const header = Buffer.alloc(8)
  header.write(tag)
  header.writeUInt32LE(payload.length, 4)
  return Buffer.concat([header, payload, Buffer.alloc(payload.length % 2)])
}

// The canvas encoder produces still WebPs. Wrap only their bitstreams in
// animation frames, excluding profiles and any extra container metadata.
function webpFrame(still: Buffer, delay: number) {
  const frame = Buffer.alloc(16)
  frame.writeUIntLE(63, 6, 3)
  frame.writeUIntLE(39, 9, 3)
  frame.writeUIntLE(delay, 12, 3)
  frame[15] = 2
  for (let i = 12; i + 8 <= still.length;) {
    const tag = still.toString('ascii', i, i + 4)
    const length = still.readUInt32LE(i + 4)
    const end = i + 8 + length + length % 2
    if (tag === 'VP8 ' || tag === 'VP8L') return chunk('ANMF', Buffer.concat([frame, still.subarray(i, end)]))
    i = end
  }
  throw Error('Missing WebP frame')
}

export function animation(format: 'gif' | 'webp', secondDelay = 250) {
  const frames = ['#fc1018', '#1522fb'].map(color => solid(64, 40, color))
  if (format === 'gif') {
    const encoder = new GifEncoder(64, 40, { repeat: 0 })
    frames.forEach((frame, i) => encoder.addFrame(frame.data(), 64, 40, { delay: i ? secondDelay : 250 }))
    return encoder.finish()
  }
  const header = Buffer.alloc(10)
  header[0] = 2
  header.writeUIntLE(63, 4, 3)
  header.writeUIntLE(39, 7, 3)
  return chunk('RIFF', Buffer.concat([
    Buffer.from('WEBP'), chunk('VP8X', header), chunk('ANIM', Buffer.alloc(6)),
    ...frames.map((frame, i) => webpFrame(frame.encodeSync('webp', 100), i ? secondDelay : 250)),
  ]))
}

export function raster(kind: 'png' | 'gif' | 'webp' | 'alphaPng' | 'alphaWebp') {
  if (kind === 'gif') return solid(1, 1, '#34626e').encodeSync('gif')
  if (kind === 'webp') return solid(64, 40, '#f72211').encodeSync('webp', 100)
  if (kind === 'alphaWebp') return solid(12, 8, '#5030fa80').encodeSync('webp', 100)
  if (kind === 'alphaPng') {
    const canvas = solid(96, 32, '#ff0000')
    const ctx = canvas.getContext('2d')
    ctx.clearRect(48, 0, 48, 32)
    ctx.fillStyle = '#00ff0080'
    ctx.fillRect(48, 0, 48, 32)
    return canvas.encodeSync('png')
  }
  return solid(2, 1, '#357741').encodeSync('png')
}
