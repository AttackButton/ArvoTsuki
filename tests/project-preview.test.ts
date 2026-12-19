// @vitest-environment node
import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { asepritePreview } from '../electron/project-preview'

function chunk(type: number, data: Buffer) {
  const header = Buffer.alloc(6)
  header.writeUInt32LE(data.length + 6)
  header.writeUInt16LE(type, 4)
  return Buffer.concat([header, data])
}

function sprite(frames: Buffer[][], { width = 2, height = 1, depth = 32, flags = 1, transparent = 0 } = {}) {
  const header = Buffer.alloc(128)
  header.writeUInt16LE(0xa5e0, 4)
  header.writeUInt16LE(frames.length, 6)
  header.writeUInt16LE(width, 8)
  header.writeUInt16LE(height, 10)
  header.writeUInt16LE(depth, 12)
  header.writeUInt32LE(flags, 14)
  header[28] = transparent
  const file = Buffer.concat([header, ...frames.map((chunks, i) => {
    const frame = Buffer.concat([Buffer.alloc(16), ...chunks])
    frame.writeUInt32LE(frame.length)
    frame.writeUInt16LE(0xf1fa, 4)
    frame.writeUInt16LE(chunks.length, 6)
    if (i === 0) frame.writeUInt32LE(chunks.length, 12)
    return frame
  })])
  file.writeUInt32LE(file.length)
  return file
}

function layer({ kind = 0, flags = 1, level = 0, blend = 0, opacity = 255, tileset = 0 } = {}) {
  const name = Buffer.from(kind === 2 ? 'Mapa' : '')
  const data = Buffer.alloc(18 + name.length + (kind === 2 ? 4 : 0))
  data.writeUInt16LE(flags)
  data.writeUInt16LE(kind, 2)
  data.writeUInt16LE(level, 4)
  data.writeUInt16LE(blend, 10)
  data[12] = opacity
  data.writeUInt16LE(name.length, 16)
  name.copy(data, 18)
  if (kind === 2) data.writeUInt32LE(tileset, 18 + name.length)
  return chunk(0x2004, data)
}

function cel(index: number, pixels: number[], { kind = 2, x = 0, y = 0, z = 0, opacity = 255, width = 1, height = 1 } = {}) {
  const data = Buffer.alloc(kind === 1 ? 18 : 20)
  data.writeUInt16LE(index)
  data.writeInt16LE(x, 2)
  data.writeInt16LE(y, 4)
  data[6] = opacity
  data.writeUInt16LE(kind, 7)
  data.writeInt16LE(z, 9)
  data.writeUInt16LE(width, 16) // frame index for a linked cel
  if (kind !== 1) data.writeUInt16LE(height, 18)
  const raw = Buffer.from(pixels)
  return chunk(0x2005, Buffer.concat([data, kind === 2 ? deflateSync(raw) : raw]))
}

function tileset(id: number, tile: number[]) {
  const name = Buffer.from('Terreno')
  const data = Buffer.alloc(34 + name.length + 4)
  data.writeUInt32LE(id)
  data.writeUInt32LE(2 | 4, 4) // embedded tiles, tile 0 is empty
  data.writeUInt32LE(2, 8)
  data.writeUInt16LE(2, 12)
  data.writeUInt16LE(2, 14)
  data.writeInt16LE(1, 16)
  data.writeUInt16LE(name.length, 32)
  name.copy(data, 34)
  const compressed = deflateSync(Buffer.concat([Buffer.alloc(tile.length), Buffer.from(tile)]))
  data.writeUInt32LE(compressed.length, 34 + name.length)
  return chunk(0x2023, Buffer.concat([data, compressed]))
}

const flipX = 0x80000000, flipY = 0x40000000, flipD = 0x20000000

function tilemap(index: number, tiles: number[], x = 0) {
  const data = Buffer.alloc(48)
  data.writeUInt16LE(index)
  data.writeInt16LE(x, 2)
  data[6] = 255
  data.writeUInt16LE(3, 7)
  data.writeUInt16LE(tiles.length, 16)
  data.writeUInt16LE(1, 18)
  data.writeUInt16LE(32, 20)
  data.writeUInt32LE(0x1fffffff, 22)
  data.writeUInt32LE(flipX, 26)
  data.writeUInt32LE(flipY, 30)
  data.writeUInt32LE(flipD, 34)
  const ids = Buffer.alloc(tiles.length * 4)
  tiles.forEach((tile, i) => ids.writeUInt32LE(tile >>> 0, i * 4))
  return chunk(0x2005, Buffer.concat([data, deflateSync(ids)]))
}

async function pixels(file: Buffer) {
  const { src } = await asepritePreview(file)
  expect(src).toMatch(/^data:image\/png;base64,/)
  const bytes = Buffer.from(src!.split(',')[1], 'base64')
  expect(bytes.toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
  const compressed = []
  for (let pos = 8; pos < bytes.length;) {
    const end = pos + 8 + bytes.readUInt32BE(pos)
    expect(crc32(bytes.subarray(pos + 4, end))).toBe(bytes.readUInt32BE(end))
    if (bytes.toString('ascii', pos + 4, pos + 8) === 'IDAT') compressed.push(bytes.subarray(pos + 8, end))
    pos = end + 4
  }
  const data = inflateSync(Buffer.concat(compressed))
  expect(data.length).toBe((1 + width * 4) * height)
  return Array.from(data.filter((_, i) => i % (1 + width * 4) !== 0))
}

const red = [255, 0, 0, 255], green = [0, 255, 0, 255], blue = [0, 0, 255, 255], clear = [0, 0, 0, 0]

it('compõe o último quadro com recorte, opacidade e cels vinculadas, sem alterar o original', async () => {
  const file = sprite([
    [layer(), layer({ opacity: 128 }), layer({ flags: 0 }),
      cel(0, [...green, ...red, ...blue], { width: 3 }), cel(1, green)],
    [cel(0, [], { kind: 1, width: 0, x: -1 }), cel(1, red, { kind: 0, x: 1, opacity: 128 }), cel(2, green)],
  ])
  const original = Buffer.from(file)
  expect(await pixels(file)).toEqual([...red, 64, 0, 191, 255])
  expect(file).toEqual(original)
})

it('usa o índice Z e compõe o grupo inteiro antes de aplicar sua opacidade', async () => {
  const file = sprite([[layer(), layer({ kind: 1, opacity: 128 }), layer({ level: 1 }), layer({ level: 1 }),
    layer({ kind: 1, flags: 0 }), layer({ level: 1 }), cel(0, red), cel(2, blue, { z: 1 }), cel(3, green), cel(5, red)]],
  { flags: 3 })
  expect(await pixels(file)).toEqual([127, 0, 128, 255, ...clear])
})

it('aplica multiply, interpreta cinza e alfa e ignora opacidade de camada sem a flag', async () => {
  const file = sprite([[layer({ opacity: 0 }), layer({ blend: 1 }), cel(0, [200, 255]), cel(1, [128, 255])]],
    { depth: 16, flags: 0 })
  expect(await pixels(file)).toEqual([100, 100, 100, 255, ...clear])
})

it('reproduz as amostras dos modos de mesclagem renderizadas pelo Aseprite 1.3.18.6', async () => {
  // RGB samples from Image:drawSprite(), from Normal (0) to Divide (18).
  const samples = [
    [134, 52, 11], [41, 22, 9], [171, 140, 217], [82, 45, 178], [78, 52, 11],
    [134, 110, 215], [164, 138, 225], [0, 0, 0], [87, 45, 19], [81, 73, 184],
    [56, 58, 204], [130, 118, 208], [180, 89, 43], [81, 110, 204], [173, 91, 50],
    [38, 70, 175], [212, 162, 226], [0, 58, 204], [148, 255, 255],
  ]
  const width = samples.length
  const layers = samples.map((_, blend) => layer({ blend }))
  const base = cel(0, samples.flatMap(() => [78, 110, 215, 255]), { width })
  const spots = samples.map((_, x) => cel(x + 1, [134, 52, 11, 255], { x }))
  expect(await pixels(sprite([[layer(), ...layers, base, ...spots]], { width })))
    .toEqual(samples.flatMap(rgb => [...rgb, 255]))
})

it('lê paletas antigas e modernas, inclusive cores nomeadas, transparência e camada de fundo', async () => {
  const old = chunk(4, Buffer.from([1, 0, 0, 2, 255, 0, 0, 0, 255, 0]))
  const image = cel(0, [0, 1], { width: 2 })
  expect(await pixels(sprite([[old, layer({ flags: 9 }), image]], { depth: 8 }))).toEqual([...red, ...green])
  const header = Buffer.alloc(20)
  header.writeUInt32LE(2)
  header.writeUInt32LE(1, 8)
  const palette = chunk(0x2019, Buffer.concat([header, Buffer.from([1, 0, ...green, 1, 0, 65, 0, 0, ...blue])]))
  expect(await pixels(sprite([[palette, old, layer(), image]], { depth: 8 }))).toEqual([...clear, ...blue])
})

it('limita a miniatura e informa as dimensões originais', async () => {
  const file = sprite([[layer(), cel(0, Array(1024 * 4).fill(255), { width: 1024 })]], { width: 1024 })
  expect(await asepritePreview(file)).toMatchObject({ width: 1024, height: 1 })
  expect(await pixels(file)).toHaveLength(512 * 4)
})

it('compõe tiles incorporados sobre a camada raster, respeitando deslocamento, transparência e tile vazio', async () => {
  const white = [255, 255, 255, 255]
  const file = sprite([[tileset(7, [...red, ...green, ...blue, ...clear]), layer(), layer({ kind: 2, tileset: 7 }),
    cel(0, Array(5 * 2 * 4).fill(255), { width: 5, height: 2 }), tilemap(1, [1, 0], 1)]], { width: 5, height: 2 })
  expect(await asepritePreview(file)).not.toHaveProperty('partial', true)
  expect(await pixels(file)).toEqual([
    ...white, ...red, ...green, ...white, ...white,
    ...white, ...blue, ...white, ...white, ...white,
  ])
})

it('aplica os espelhamentos horizontal, vertical e diagonal, inclusive combinados, em cada tile', async () => {
  const file = sprite([[tileset(0, [...red, ...green, ...blue, ...clear]), layer({ kind: 2 }),
    tilemap(0, [flipX | 1, flipY | 1, flipD | 1, flipX | flipD | 1])]], { width: 8, height: 2 })
  expect(await pixels(file)).toEqual([
    ...green, ...red, ...blue, ...clear, ...red, ...blue, ...blue, ...red,
    ...clear, ...blue, ...red, ...green, ...green, ...clear, ...clear, ...green,
  ])
})

it('reaproveita o mapa vinculado no último quadro e usa a paleta de pixels indexados', async () => {
  const palette = chunk(4, Buffer.from([1, 0, 0, 2, 255, 0, 0, 0, 255, 0]))
  const file = sprite([
    [palette, tileset(9, [1, 0, 0, 1]), layer({ kind: 2, tileset: 9 }), tilemap(0, [1])],
    [cel(0, [], { kind: 1, width: 0, x: 1 })],
  ], { width: 3, height: 2, depth: 8 })
  expect(await pixels(file)).toEqual([...clear, ...green, ...clear, ...clear, ...clear, ...green])
})

it('rejeita um tileset externo ou grande demais sem perder a camada raster', async () => {
  const external = tileset(7, red)
  external.writeUInt32LE(1 | 4, 6 + 4)
  const huge = tileset(7, red)
  huge.writeUInt32LE(0xffffffff, 6 + 8)
  for (const set of [external, huge]) {
    const file = sprite([[set, layer(), layer({ kind: 2, tileset: 7 }), cel(0, blue), tilemap(1, [1])]])
    expect(await asepritePreview(file)).toMatchObject({ partial: true })
    expect(await pixels(file)).toEqual([...blue, ...clear])
  }
})

it('sinaliza a falta de tileset visível como prévia parcial apenas se houver imagem para exibir', async () => {
  const missing = layer({ kind: 2, tileset: 7 })
  const file = sprite([[layer(), missing, cel(0, red), tilemap(1, [1])]])
  expect(await asepritePreview(file)).toMatchObject({ partial: true, src: expect.stringMatching(/^data:image\/png;base64,/) })
  expect(await pixels(file)).toEqual([...red, ...clear])
  for (const blank of [sprite([[missing, tilemap(0, [1])]]), sprite([[layer(), missing, cel(0, clear), tilemap(1, [1])]])])
    expect(await asepritePreview(blank)).toEqual({ width: 2, height: 1 })
  const hidden = sprite([[layer(), layer({ kind: 2, flags: 0 }), cel(0, blue), tilemap(1, [1])]])
  expect(await asepritePreview(hidden)).not.toHaveProperty('partial', true)
  expect(await pixels(hidden)).toEqual([...blue, ...clear])
})

it('mantém apenas as dimensões se faltarem dados, a imagem exceder o limite ou o tilemap estiver truncado', async () => {
  const base = sprite([[layer(), cel(0, red)]])
  const overflow = Buffer.from(base)
  overflow.writeUInt32LE(0xffffffff, 144)
  const excessive = sprite([[layer(), cel(0, [], { width: 65535, height: 65535 })]])
  const overrun = sprite([[layer(), cel(0, Array(1024).fill(0))]])
  const tilemap = sprite([[layer({ kind: 2 }), cel(0, [], { kind: 3 })]])
  const missing = sprite([[layer(), cel(0, [], { kind: 1, width: 0 })]])
  for (const file of [base.subarray(0, -1), overflow, excessive, overrun, tilemap, missing])
    expect(await asepritePreview(file)).toEqual({ width: 2, height: 1 })
  expect(await asepritePreview(Buffer.alloc(128))).toEqual({ width: 0, height: 0 })
})
