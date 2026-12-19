import { displayName } from '../src/shared/branding'
import { parentPort, workerData } from 'node:worker_threads'
import { EncryptedPDFError, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, type PDFPage } from 'pdf-lib'
import type { HighlightBox, ReadingMark } from '../src/shared/attachment-state'
import type { PdfExportJob } from './pdf-export'

const key = PDFName.of
const text = PDFHexString.fromText
type Rect = [number, number, number, number]

// PDF.js normalizes the rotated, visible part of a page from its upper left.
// Annotations use unrotated user space, including the original page offset.
function pageGeometry(page: PDFPage) {
  const media = page.getMediaBox(), crop = page.getCropBox()
  let x = Math.max(media.x, crop.x), y = Math.max(media.y, crop.y)
  let width = Math.min(media.x + media.width, crop.x + crop.width) - x
  let height = Math.min(media.y + media.height, crop.y + crop.height) - y
  if (width <= 0 || height <= 0) ({ x, y, width, height } = media)
  const rotation = (page.getRotation().angle % 360 + 360) % 360
  function point(u: number, v: number) {
    if (rotation === 90) return [x + width * v, y + height * u]
    if (rotation === 180) return [x + width * (1 - u), y + height * v]
    if (rotation === 270) return [x + width * (1 - v), y + height * (1 - u)]
    return [x + width * u, y + height * (1 - v)]
  }
  function rect([u, v, w, h]: HighlightBox): Rect {
    const [a, b] = point(u, v), [c, d] = point(u + w, v + h)
    return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]
  }
  function icon(at: [number, number] = [.96, 0]): Rect {
    const [u, v] = point(...at)
    const size = Math.min(width, height, 18)
    const left = Math.max(x, Math.min(u, x + width - size))
    const top = Math.min(y + height, Math.max(v, y + size))
    return [left, top - size, left + size, top]
  }
  return { rect, icon, point }
}

// Append siblings in the existing outline. Never replace the PDF's own
// chapters, their nested children, actions or expanded/collapsed state.
function appendBookmarks(pdf: PDFDocument, marks: ReadingMark[]) {
  if (!marks.length) return
  const { catalog, context } = pdf
  const outlines = key('Outlines'), first = key('First'), last = key('Last'), count = key('Count')
  const root = catalog.lookupMaybe(outlines, PDFDict) ?? context.obj({ Type: 'Outlines' })
  const parent = context.getObjectRef(root) ?? context.register(root)
  catalog.set(outlines, parent)
  let prev = root.get(last)
  if (!!prev !== root.has(first)) throw Error('Incomplete PDF outline')
  for (const { page, label, point } of marks.sort((a, b) => a.page - b.page)) {
    if (prev && !(prev instanceof PDFRef)) throw Error('Invalid PDF outline')
    const target = pdf.getPage(page - 1)
    const dest = point ? [target.ref, 'XYZ', ...pageGeometry(target).point(...point), null] : [target.ref, 'Fit']
    const ref = context.register(context.obj({
      Title: text(label), Parent: parent, Dest: dest, Prev: prev,
    }))
    if (prev) context.lookup(prev, PDFDict).set(key('Next'), ref)
    else root.set(first, ref)
    prev = ref
  }
  root.set(last, prev!)
  const previous = root.lookupMaybe(count, PDFNumber)?.asNumber() ?? 0
  root.set(count, PDFNumber.of(previous + marks.length))
}

function annotate(pdf: PDFDocument, marks: ReadingMark[], includeComments: boolean) {
  const { context } = pdf
  const bookmarks: ReadingMark[] = []
  const touched = new Set<PDFPage>()
  for (const mark of marks) {
    const kind = mark.kind ?? (mark.boxes.length ? 'highlight' : 'bookmark')
    if (kind === 'quote' || (kind === 'comment' && !includeComments)) continue
    const comment = includeComments ? mark.comment?.trim() : undefined
    if (kind === 'bookmark') bookmarks.push(mark)
    const hex = mark.color ?? '#ffdc43'
    const color = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    for (const part of [mark, ...(mark.more ?? [])]) {
      const page = pdf.getPage(part.page - 1)
      const geometry = pageGeometry(page)
      function add(annotation: PDFDict) {
        if (!touched.has(page)) {
          // Some pages share an indirect Annots array.
          page.node.set(key('Annots'), page.node.Annots()?.clone() ?? context.obj([]))
          touched.add(page)
        }
        page.node.Annots()!.push(context.register(annotation))
      }
      const fields = {
        Type: 'Annot', P: page.ref, T: text(displayName), F: 4, C: color,
        Contents: comment && part === mark ? text(comment) : undefined,
      }
      if (kind === 'bookmark' || kind === 'comment') {
        if (comment) add(context.obj({ ...fields, Subtype: 'Text', Name: 'Comment', Rect: geometry.icon(mark.point) }))
        continue
      }
      const rects = part.boxes.map(geometry.rect)
      if (!rects.length) throw Error('Missing annotation geometry')
      if (kind === 'crop') {
        for (const rect of rects)
          add(context.obj({ ...fields, Subtype: 'Square', Rect: rect, BS: { W: 1.5, S: 'S' } }))
        continue
      }
      const bounds = [...rects[0]]
      const quads: number[] = []
      const paths: string[] = []
      for (const [l, b, r, t] of rects) {
        bounds[0] = Math.min(bounds[0], l)
        bounds[1] = Math.min(bounds[1], b)
        bounds[2] = Math.max(bounds[2], r)
        bounds[3] = Math.max(bounds[3], t)
        quads.push(l, t, r, t, l, b, r, b)
        paths.push([l, b, r - l, t - b].map(n => PDFNumber.of(n)).join(' ') + ' re')
      }
      // Preserve selectable text. An appearance stream keeps the highlight
      // translucent even in viewers that do not synthesize one from QuadPoints.
      const appearance = context.flateStream('q /G gs ' + color.join(' ') + ' rg ' + paths.join(' ') + ' f Q', {
        Type: 'XObject', Subtype: 'Form', BBox: bounds,
        Resources: { ExtGState: { G: { Type: 'ExtGState', BM: 'Multiply', ca: .5 } } },
      })
      add(context.obj({ ...fields, Subtype: 'Highlight', Rect: bounds, QuadPoints: quads, CA: .5,
        AP: { N: context.register(appearance) } }))
    }
  }
  appendBookmarks(pdf, bookmarks)
}

export async function annotatedPdf({ bytes, marks, includeComments }: PdfExportJob) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true })
  // Re-serializing the signed byte ranges would invalidate a digital signature.
  for (const [, entry] of pdf.context.enumerateIndirectObjects()) {
    if (entry instanceof PDFDict && ((entry.has(key('ByteRange')) && entry.has(key('Contents'))) ||
      (entry.get(key('FT')) === key('Sig') && entry.has(key('V')))))
      return 'signed' as const
  }
  annotate(pdf, marks, includeComments)
  return pdf.save({ updateFieldAppearances: false, addDefaultPage: false })
}

if (parentPort && workerData?.bytes instanceof Uint8Array) {
  annotatedPdf(workerData).then(data => {
    if (data === 'signed') parentPort!.postMessage(data)
    else parentPort!.postMessage(data, [data.buffer as ArrayBuffer])
  }).catch(error => parentPort!.postMessage(error instanceof EncryptedPDFError ? 'encrypted' : 'failed'))
}
