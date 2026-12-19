import { t } from '../i18n'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Crop, FlipHorizontal, FlipVertical, RotateCcw, RotateCw, SlidersHorizontal, Undo2 } from 'lucide-react'
import type { EditorView } from '@tiptap/pm/view'
import { MAX_IMAGE_BYTES, type DesktopAPI } from '../shared/api'
import type { MediaOccurrence } from '../editor/media-actions'
import { applyImageEdit, assertImageEditable } from '../editor/image-edit'
import { Dialog, Tool } from './Controls'
import {
  adjustCrop, colorFilter, dragCrop, drawOriented, editedPNG, entire, handles, initialEdit, oriented, transformEdit,
  type CropArea, type CropDrag, type CropEdit, type Orientation, type Size,
} from './image-crop'
import './image-edit-dialog.css'

type Source = { bitmap: ImageBitmap; copyHint?: string }
type Props = {
  api: Pick<DesktopAPI, 'readAnimation' | 'importImage'>
  view: EditorView
  item: MediaOccurrence
  close(): void
}

const message = (e: unknown) => e instanceof Error ? e.message.replace(/^.*?Error: /, '') : String(e)

// APNG has an animation control chunk before the first image data chunk.
// The regular PNG reader used by the note only needs its still image.
function animatedPNG(bytes: Uint8Array) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let offset = 8; offset + 12 <= bytes.length; offset += 12 + data.getUint32(offset)) {
    const type = data.getUint32(offset + 4)
    if (type === 0x6163544c) return true // acTL
    if (type === 0x49444154) break // IDAT
  }
  return false
}

async function loadImage(src: string, read: Props['api']['readAnimation']): Promise<Source> {
  const { bytes, mime, width, height, animated } = await read(src)
  if (width * height > 32_000_000 || Math.max(width, height) > 16384)
    throw Error(t('Escolha uma imagem de até 32 megapixels e 16.384 pixels por lado.'))
  // Decode once at full resolution, including the camera orientation. Each
  // preview and the final PNG start with the very same untouched pixels.
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime })).catch(() => {
    throw Error(t('Não foi possível abrir a imagem para edição.'))
  })
  const copyHint = src.endsWith('.svg') ? t('A cópia em PNG mantém o SVG original na nota.') :
    animated || mime === 'image/png' && animatedPNG(bytes) ?
      t('A cópia usa o primeiro quadro. A animação permanece na nota.') : undefined
  return { bitmap, copyHint }
}

function pointer(event: PointerEvent, size: Size) {
  const rect = event.currentTarget.getBoundingClientRect()
  return { x: (event.clientX - rect.left) * size.width / rect.width, y: (event.clientY - rect.top) * size.height / rect.height }
}

function CropPreview({ bitmap, edit, size, onCrop }: {
  bitmap: ImageBitmap; edit: CropEdit; size: Size; onCrop(crop: CropArea): void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; start: ReturnType<typeof pointer>; action: CropDrag; original: CropArea
    clientX: number; clientY: number; moved: boolean } | null>(null)
  const { width, height } = size
  const { turns, mirrored, crop } = edit
  const full = crop.width === width && crop.height === height
  useLayoutEffect(() => {
    const preview = canvas.current!
    const scale = Math.min(1, 2048 / Math.max(width, height))
    preview.width = Math.max(1, Math.round(width * scale))
    preview.height = Math.max(1, Math.round(height * scale))
    const context = preview.getContext('2d')!
    context.scale(preview.width / width, preview.height / height)
    drawOriented(context, bitmap, turns, mirrored)
  }, [bitmap, width, height, turns, mirrored])

  const bounds = {
    left: crop.x / width * 100 + '%', top: crop.y / height * 100 + '%',
    width: crop.width / width * 100 + '%', height: crop.height / height * 100 + '%',
  }
  return <div className="image-crop-stage">
    <div className="image-crop-surface" tabIndex={0} role="group" aria-label={t('Área de recorte')}
      aria-description={t('Mova o recorte com as setas. Use Shift para mover dez pixels.')}
      style={{ width: 'min(100cqw, ' + width / height * 100 + 'cqh)', aspectRatio: width + ' / ' + height }}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return
        const target = event.target as HTMLElement
        const action = (target.dataset.handle as CropDrag | undefined) ??
          (!full && !event.altKey && target.matches('.image-crop-box') ? 'move' : 'draw')
        event.currentTarget.focus({ preventScroll: true })
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { id: event.pointerId, start: pointer(event, size), action, original: crop,
          clientX: event.clientX, clientY: event.clientY, moved: false }
        event.preventDefault()
      }}
      onPointerMove={event => {
        const state = drag.current
        if (!state || state.id !== event.pointerId) return
        if (state.action === 'draw' && !state.moved && Math.hypot(event.clientX - state.clientX, event.clientY - state.clientY) < 3) return
        state.moved = true
        onCrop(dragCrop(state.original, size, state.action, state.start, pointer(event, size)))
      }}
      onPointerCancel={event => {
        if (drag.current?.id === event.pointerId) onCrop(drag.current.original)
      }}
      onLostPointerCapture={event => { if (drag.current?.id === event.pointerId) drag.current = null }}
      onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
        event.preventDefault()
        const step = event.shiftKey ? 10 : 1
        const x = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
        const y = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
        onCrop(dragCrop(crop, size, 'move', { x: 0, y: 0 }, { x, y }))
      }}>
      <canvas ref={canvas} style={{ filter: colorFilter(edit) }} />
      <div className="image-crop-shade"><div style={bounds} /></div>
      <div className="image-crop-box" style={{ ...bounds, cursor: full ? 'crosshair' : 'move' }}>
        {handles.map(h => <span key={h} data-handle={h} style={{ cursor: h + '-resize',
          left: h.includes('w') ? '0%' : h.includes('e') ? '100%' : '50%',
          top: h.includes('n') ? '0%' : h.includes('s') ? '100%' : '50%' }} />)}
      </div>
    </div>
  </div>
}

function CropField({ label, value, min, max, change }: {
  label: string; value: number; min: number; max: number; change(value: number): void
}) {
  const [draft, setDraft] = useState<string>()
  return <label>{label}
    <input type="number" min={min} max={max} step={1} value={draft ?? value}
      onFocus={event => event.currentTarget.select()}
      onChange={event => {
        const field = event.currentTarget
        setDraft(field.value)
        if (field.validity.valid && field.value) change(field.valueAsNumber)
      }}
      onBlur={event => {
        if (draft && !event.currentTarget.validity.valid) change(Number(draft))
        setDraft(undefined)
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
  </label>
}

function ImageControls({ source: { bitmap, copyHint }, busy, save, close }: {
  source: Source; busy: boolean; save(edit: CropEdit, mode: 'replace' | 'copy'): void; close(): void
}) {
  const [edit, setEdit] = useState(() => initialEdit(bitmap))
  const { crop } = edit
  const size = oriented(bitmap, edit.turns)
  const full = crop.width === size.width && crop.height === size.height
  const changed = !full || !!edit.turns || edit.mirrored || colorFilter(edit) !== 'none'
  const rotate = (op: Orientation) => setEdit(transformEdit(edit, size, op))
  const onCrop = (crop: CropArea) => setEdit(current => ({ ...current, crop }))
  function field(key: keyof CropArea, label: string, min: number, max: number) {
    return <CropField label={label} min={min} max={max} value={crop[key]}
      change={value => onCrop(adjustCrop(crop, size, key, value))} />
  }
  function slider(key: 'brightness' | 'contrast', label: string) {
    return <label className="image-adjust">{label}<span>{edit[key] > 0 ? '+' : ''}{edit[key]}</span>
      <input type="range" aria-label={label} min="-100" max="100" value={edit[key]}
        onChange={event => setEdit({ ...edit, [key]: event.target.valueAsNumber })} />
    </label>
  }
  return <>
    <div className="image-edit-workspace" inert={busy}>
      <div className="image-edit-preview">
        <div className="image-edit-bar">
          <Tool label={t('Girar 90° à esquerda')} onClick={() => rotate('left')}><RotateCcw /></Tool>
          <Tool label={t('Girar 90° à direita')} onClick={() => rotate('right')}><RotateCw /></Tool>
          <i />
          <Tool label={t('Espelhar na horizontal')} onClick={() => rotate('horizontal')}><FlipHorizontal /></Tool>
          <Tool label={t('Espelhar na vertical')} onClick={() => rotate('vertical')}><FlipVertical /></Tool>
          <button className="image-edit-reset" disabled={!changed} onClick={() => setEdit(initialEdit(bitmap))}><Undo2 /> {t('Restaurar')}</button>
        </div>
        <CropPreview bitmap={bitmap} edit={edit} size={size} onCrop={onCrop} />
        <p>{t('Arraste para recortar. Use as alças para ajustar a seleção ou arraste o centro para movê-la.')}</p>
      </div>
      <div className="image-edit-settings">
        <h3><Crop /> {t('Recorte')} <span>px</span></h3>
        <div className="image-edit-fields">
          {field('x', t('Esquerda'), 0, size.width - 1)}
          {field('y', t('Topo'), 0, size.height - 1)}
          {field('width', t('Largura'), 1, size.width - crop.x)}
          {field('height', t('Altura'), 1, size.height - crop.y)}
        </div>
        <button className="image-edit-entire" onClick={() => onCrop(entire(size))} disabled={full}>{t('Imagem inteira')}</button>
        <h3><SlidersHorizontal /> {t('image::Ajustes')}</h3>
        {slider('brightness', t('Brilho'))}
        {slider('contrast', t('Contraste'))}
        <label className="image-edit-gray"><input type="checkbox" checked={edit.grayscale}
          onChange={event => setEdit({ ...edit, grayscale: event.target.checked })} /> {t('Tons de cinza')}</label>
      </div>
    </div>
    <p className="image-edit-hint">{copyHint || t('Aplicar substitui apenas esta imagem na nota. As outras ocorrências ficam intactas.')}</p>
    <div className="dialog-actions">
      <span role="status">{busy ? t('Salvando…') : 'PNG · ' + crop.width + ' × ' + crop.height + ' px'}</span>
      <button disabled={busy} onClick={close}>{t('Cancelar')}</button>
      <button disabled={busy || !changed && !copyHint} className={copyHint ? 'primary' : ''}
        onClick={() => save(edit, 'copy')}>{t('Inserir como cópia')}</button>
      {!copyHint && <button className="primary" disabled={busy || !changed} onClick={() => save(edit, 'replace')}>{t('Aplicar')}</button>}
    </div>
  </>
}

export function ImageEditDialog({ api, view, item, close }: Props) {
  const [source, setSource] = useState<Source>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const src: string = item.node.attrs.src
  useEffect(() => {
    let active = true
    let loaded: Source | undefined
    void loadImage(src, api.readAnimation).then(result => {
      if (!active) return result.bitmap.close()
      loaded = result
      setSource(result)
    }).catch(e => { if (active) setError(message(e)) })
    return () => { active = false; loaded?.bitmap.close() }
  }, [src, api.readAnimation])

  async function save(edit: CropEdit, mode: 'replace' | 'copy') {
    if (!source || busy) return
    setBusy(true)
    setError('')
    try {
      const png = await editedPNG(source.bitmap, edit)
      if (png.size > MAX_IMAGE_BYTES) throw Error(t('O PNG ultrapassou 32 MB. Selecione uma área menor.'))
      const bytes = new Uint8Array(await png.arrayBuffer())
      assertImageEditable(view, item)
      const image = await api.importImage({ kind: 'bytes', bytes })
      applyImageEdit(view, item, image, mode)
      close()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }

  return <Dialog title={t('Editar imagem')} close={() => { if (!busy) close() }} keepMarkerSelection>
    <div className="image-edit-dialog">
      {source ? <ImageControls source={source} busy={busy} save={save} close={close} /> :
        !error && <p role="status">{t('Abrindo imagem…')}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </Dialog>
}
