import { SaxesParser, type SaxesAttributeNS } from 'saxes'

const namespace = 'http://www.w3.org/2000/svg'

function viewBoxSize(attributes: Record<string, SaxesAttributeNS>) {
  if (!attributes.viewBox || /(?:^|;)\s*(?:width|height)\s*:/i.test(attributes.style?.value ?? '')) return
  // With a fixed size on either axis, Chromium computes the intrinsic
  // dimensions. Otherwise its default 300×150 viewport hides the design size.
  const absolute = /^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:px|in|cm|mm|q|pt|pc)?$/i
  if ([attributes.width, attributes.height].some(value => value && absolute.test(value.value.trim()))) return
  const box = attributes.viewBox.value.trim().split(/[\s,]+/).map(Number)
  if (box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0)
    return { width: box[2], height: box[3] }
}

// SVG is an XML document. Filename extensions and an <svg> somewhere inside
// an HTML download are insufficient to identify a standalone vector image.
export function inspectSvgImage(bytes: Buffer) {
  let encoding = 'utf-8'
  if (bytes[0] === 0xff && bytes[1] === 0xfe || bytes[0] === 0x3c && bytes[1] === 0) {
    encoding = 'utf-16le'
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff || bytes[0] === 0 && bytes[1] === 0x3c) {
    encoding = 'utf-16be'
  } else {
    const offset = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
    const prefix = bytes.toString('latin1', offset, offset + 256)
    if (!/^[\t\n\r <]/.test(prefix)) return
    const declared = /^<\?xml\s+[^?>]*?\bencoding\s*=\s*["']([\w.-]+)["']/i.exec(prefix)
    if (declared && !offset) encoding = declared[1]
  }
  try {
    const source = new TextDecoder(encoding, { fatal: true }).decode(bytes)
    const parser = new SaxesParser({ xmlns: true })
    let elements = 0
    let depth = 0
    let size: ReturnType<typeof viewBoxSize>
    parser.on('opentag', node => {
      if (!elements) {
        if (node.local !== 'svg' || node.uri !== namespace) throw Error()
        size = viewBoxSize(node.attributes)
      }
      if (++depth > 256 || ++elements > 250_000) throw Error()
    })
    parser.on('closetag', () => { depth-- })
    parser.on('doctype', declaration => {
      // Legacy SVG 1.1 exporters include a DOCTYPE. Saxes never fetches a
      // DTD. Also keep internal entity declarations out of the stored file.
      if (declaration.includes('[')) throw Error()
    })
    parser.write(source).close()
    return { viewBoxSize: size }
  } catch {
    return
  }
}
