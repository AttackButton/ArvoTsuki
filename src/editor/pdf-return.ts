import type { Node as PMNode } from '@tiptap/pm/model'

export interface PdfReturnPoint {
  page: number
  fingerprint: string
}

// A file can occur twice in a note or be open at different pages in a split.
// Track each card in its own editor. Only plain offsets and PDF.js identifiers
// survive replacing the note, alongside its revision-checked cursor.
export class PdfReturns {
  private points?: WeakMap<PMNode, PdfReturnPoint>

  constructor(private readonly enabled: () => boolean) {}

  get(node: PMNode) {
    const point = this.points?.get(node)
    if (point && this.enabled()) return point
  }

  set(node: PMNode, point: PdfReturnPoint) {
    this.points ??= new WeakMap()
    this.points.set(node, point)
  }

  clear(node: PMNode) { this.points?.delete(node) }

  resize(node: PMNode, next: PMNode) {
    const point = this.points?.get(node)
    if (point && node !== next) {
      this.clear(node)
      this.set(next, point)
    }
  }

  save(doc: PMNode) {
    if (!this.points || !this.enabled()) return
    const points = this.points
    const saved = new Map<number, PdfReturnPoint>()
    doc.descendants((node, pos) => {
      const point = points.get(node)
      if (point) saved.set(pos, point)
    })
    return saved.size ? saved : undefined
  }

  restore(doc: PMNode, saved: Map<number, PdfReturnPoint>) {
    if (!this.enabled()) return
    for (const [pos, point] of saved) {
      const node = doc.nodeAt(pos)
      if (node?.type.name === 'documentFile') this.set(node, point)
    }
  }
}
