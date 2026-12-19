import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import { t } from '../i18n'
import { MAX_IMAGE_BYTES, type DesktopAPI } from '../shared/api'
import type { OcrRegion, OcrTranscript } from '../shared/ocr'
import { figureCandidates } from '../editor/image-text-figures'
import { editedPNG, initialEdit } from './image-crop'

type Api = Pick<DesktopAPI, 'readAnimation' | 'importImage'>

async function original(api: Api, src: string, hash: string) {
  const { bytes, mime } = await api.readAnimation(src)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(digest, n => n.toString(16).padStart(2, '0')).join('') !== hash)
    throw Error(t('Anexo de imagem inválido.'))
  return createImageBitmap(new Blob([bytes], { type: mime }))
}

export async function proposeCrops(api: Api, src: string, hash: string, source: OcrTranscript) {
  const bitmap = await original(api, src, hash)
  try {
    const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = new OffscreenCanvas(width,height).getContext('2d')
    if (!ctx) return []
    ctx.drawImage(bitmap,0,0,width,height)
    return figureCandidates(ctx.getImageData(0,0,width,height).data, width, height, source)
  } finally { bitmap.close() }
}

// No temporary files during preview. Only materialise the regions the user
// kept when explicitly inserting blocks or creating a note.
export async function materializeCrops(api: Api, src: string, hash: string, schema: Schema, regions: OcrRegion[]) {
  const objects = new Map<OcrRegion, PMNode>()
  const kept = regions.filter(r => r.kind === 'preserve')
  const image = kept.some(r => !r.tex) ? await original(api, src, hash) : undefined
  try {
    for (const area of kept) {
      if (area.tex) {
        objects.set(area, schema.nodes.blockMath.create({ tex: area.tex }))
        continue
      }
      if (!image) throw Error(t('Anexo de imagem inválido.'))
      const x = Math.floor(area.x * image.width), y = Math.floor(area.y * image.height)
      const width = Math.ceil((area.x + area.width) * image.width) - x
      const height = Math.ceil((area.y + area.height) * image.height) - y
      const crop = await editedPNG(image, { ...initialEdit(image), crop: { x, y, width, height } })
      if (crop.size > MAX_IMAGE_BYTES) throw Error(t('O PNG ultrapassou 32 MB. Selecione uma área menor.'))
      const saved = await api.importImage({ kind:'bytes', bytes: new Uint8Array(await crop.arrayBuffer()) })
      objects.set(area, schema.nodes.paragraph.create(null, schema.nodes.image.create({src:saved.src, alt:t('Recorte')})))
    }
    return objects
  } finally { image?.close() }
}
