import { useEffect, useState, type PointerEvent, type Ref } from 'react'
import { BookOpen, History, Scan, ScanText, Undo2, X, ListFilter, Save } from 'lucide-react'
import { getLanguage, t } from '../i18n'
import { maxOcrRegions, type OcrBounds, type OcrRegion, type OcrResult } from '../shared/ocr'
import type { ReviewCommand, OcrReviewState } from '../shared/ocr-review'
import { displayImage } from '../editor/schema'
import type { DesktopAPI } from '../shared/api'
import { OcrClip } from './OcrClips'
import { proposeCrops } from './image-ocr-crops'
import './image-review-tools.css'

type Panel = 'noise' | 'regions' | 'dictionary' | 'history'
interface Props {
  api: Pick<DesktopAPI, 'extractImageText' | 'cancelImageExtraction' | 'readAnimation' | 'importImage'>
  src: string
  alt: string
  imageRef?: Ref<HTMLImageElement>
  source?: OcrResult
  state: OcrReviewState
  restored: number[]
  restore(indices: number[]): void
  regions: OcrRegion[]
  scan(regions: OcrRegion[]): void
  pending(value: boolean): void
  updateTex(areas: OcrRegion[]): void
  command(action: ReviewCommand): Promise<boolean>
  original(): void
  suggestions: Set<string>
  replace(from: string, to: string): void
}

const rect = ({ x, y, width, height }: OcrBounds) => ({
  left: x * 100 + '%', top: y * 100 + '%', width: width * 100 + '%', height: height * 100 + '%',
})
const clamp = (value: number) => Math.min(1, Math.max(0, value))
function point(event: PointerEvent<HTMLDivElement>) {
  const bounds = event.currentTarget.getBoundingClientRect()
  return { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp((event.clientY - bounds.top) / bounds.height) }
}

export function ImageReviewTools({ api, pending, updateTex, src, alt, imageRef, source, state, regions, scan, restored, restore,
  suggestions, replace, command, original }: Props) {
  const noise = source?.noise ?? []
  const [panel, setPanel] = useState<Panel | null>(noise.length ? 'noise' : regions.length || !source ? 'regions' : null)
  const [active, setActive] = useState<number>()
  const [areas, setAreas] = useState(regions)
  const [kind, setKind] = useState<OcrRegion['kind']>('include')
  const [start, setStart] = useState<{x: number; y: number}>()
  const [drag, setDrag] = useState<OcrRegion>()
  const [name, setName] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [notice, setNotice] = useState('')
  const [remove, setRemove] = useState<number>()
  const [editing, setEditing] = useState<OcrRegion>()
  const drawing = panel === 'regions'
  const dirty = (areas.some(a => a.kind === 'preserve') || regions.some(a => a.kind === 'preserve')) &&
    JSON.stringify(areas) !== JSON.stringify(regions)
  useEffect(() => { pending(dirty || !!editing) }, [pending, dirty, editing])
  const update = (area: OcrRegion, next?: OcrRegion) => {
    setEditing(undefined)
    const changed = next ? areas.map(a => a === area ? next : a) : areas.filter(a => a !== area)
    setAreas(changed)
    if (!dirty && next && next.tex !== area.tex) updateTex(changed)
  }
  const toggle = (next: Panel) => {
    setPanel(panel === next ? null : next)
    setActive(undefined)
    setRemove(undefined)
  }
  function toggleNoise(index: number) {
    restore(restored.includes(index) ? restored.filter(n => n !== index) : [...restored, index])
  }
  function draw(event: PointerEvent<HTMLDivElement>, end: boolean) {
    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const p = point(event)
    const box = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), kind,
      width: Math.abs(start.x - p.x), height: Math.abs(start.y - p.y) }
    if (!end) { setDrag(box); return }
    setStart(undefined)
    setDrag(undefined)
    if (box.width * event.currentTarget.clientWidth >= 3 && box.height * event.currentTarget.clientHeight >= 3)
      setAreas([...areas, box])
  }
  const kept = areas.filter(r => r.kind === 'preserve')
  const conflict = kept.some(a => areas.some(b => b !== a && b.kind !== 'include' &&
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height))
  async function suggest() {
    if (!source) return
    setNotice('')
    try {
      const candidates = await proposeCrops(api, src, state.hash, source)
      if (!candidates.length) setNotice(t('Nenhum recorte sugerido. Marque a área manualmente.'))
      else setAreas(current => current.length ? current : candidates)
    } catch (e) { setNotice(String(e)) }
  }
  const tooltip = t('Arraste sobre a imagem para marcar uma ou mais áreas. As áreas ignoradas têm prioridade.')
  const corrections = [...state.corrections].sort((a, b) => Number(suggestions.has(b.from)) - Number(suggestions.has(a.from)))
  return <div className="ocr-tools">
    <div className={'ocr-photo' + (drawing ? ' drawing' : '')}
      onPointerDown={e => {
        if (editing || !drawing || !e.isPrimary || e.button !== 0 || areas.length >= maxOcrRegions) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setStart(point(e))
      }} onPointerMove={e => draw(e, false)} onPointerUp={e => draw(e, true)}
      onLostPointerCapture={() => { setStart(undefined); setDrag(undefined) }}>
      <img ref={imageRef} src={displayImage(src)} alt={alt || t('Imagem selecionada')} draggable={false} />
      {drawing && [...areas, ...(drag ? [drag] : [])].map((a, i) =>
        <span className={'ocr-area ' + a.kind} key={i} style={rect(a)}>{i+1}</span>)}
      {panel === 'noise' && noise.map((n, i) =>
        <button type="button" key={i} className={'ocr-area noise' + (active === i ? ' active' : '')}
          aria-label={t('Trecho {0}', n.text)} aria-pressed={restored.includes(i)} style={rect(n)}
          onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(undefined)}
          onFocus={() => setActive(i)} onBlur={() => setActive(undefined)} onClick={() => toggleNoise(i)} />)}
    </div>
    <div className="ocr-tool-row" inert={!!editing || dirty}>
      {!!noise.length && <button type="button" aria-expanded={panel === 'noise'} onClick={() => toggle('noise')}>
        <ListFilter />{t('Possíveis ruídos · {0}', noise.length)}</button>}
      <button type="button" aria-expanded={drawing} onClick={() => toggle('regions')}>
        <Scan />{t('Áreas')}{regions.length ? ' · ' + regions.length : ''}</button>
      {source && <button type="button" aria-expanded={panel === 'dictionary'} onClick={() => toggle('dictionary')}>
        <BookOpen />{t('Dicionário')}{suggestions.size > 0 && <b>{suggestions.size}</b>}</button>}
      {!!state.versions.length && <button type="button" aria-expanded={panel === 'history'} onClick={() => toggle('history')}>
        <History />{t('Histórico')}</button>}
    </div>
    {panel === 'noise' && !!noise.length && <div className="ocr-panel">
      <label><input type="checkbox" checked={restored.length === 0}
        ref={el => { if (el) el.indeterminate = !!restored.length && restored.length < noise.length }}
        onChange={e => restore(e.target.checked ? [] : noise.map((_, i) => i))} />
        {t('Filtrar possíveis ruídos')}</label>
      <p>{t('Marque os trechos que deseja incluir. Passe o mouse para localizá-los na imagem.')}</p>
      <div className="ocr-tool-row">{noise.map((n, i) =>
        <label key={i} className={'ocr-candidate' + (active === i ? ' active' : '')}
          onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(undefined)}
          onFocus={() => setActive(i)} onBlur={() => setActive(undefined)}>
          <input type="checkbox" checked={restored.includes(i)} aria-label={n.text} onChange={() => toggleNoise(i)} />
          {n.text} <small title={t('Confiança do OCR')}>{Math.round(n.confidence * 100)}</small>
        </label>)}</div>
    </div>}
    {drawing && <div className="ocr-panel">
      <div className="ocr-tool-row" inert={!!editing}>
        <button type="button" aria-pressed={kind === 'include'} onClick={() => setKind('include')}>{t('Ler somente')}</button>
        <button type="button" aria-pressed={kind === 'exclude'} onClick={() => setKind('exclude')}>{t('Ignorar')}</button>
        <button type="button" aria-pressed={kind === 'preserve'} onClick={() => setKind('preserve')}>{t('Manter recorte')}</button>
        {source && !areas.length && <button type="button" onClick={suggest}>{t('Sugerir recortes')}</button>}
        <button type="button" disabled={!areas.length} aria-label={t('Desfazer última área')} title={t('Desfazer última área')}
          onClick={() => setAreas(areas.slice(0, -1))}><Undo2 /></button>
        <button type="button" disabled={!areas.length} onClick={() => setAreas([])}>{t('Limpar áreas')}</button>
      </div>
      {notice && !areas.length && <p role="status">{notice}</p>}
      <p>{areas.length >= maxOcrRegions ? t('Limite de {0} áreas atingido.', maxOcrRegions) : tooltip}</p>
      <div className="ocr-tool-row">
        <button type="button" className="primary" disabled={!!editing || conflict} onClick={() => scan(areas)}>
          <ScanText />{areas.length ? t('Ler áreas') : t('Ler imagem inteira')}</button>
        {dirty && !editing && <button type="button" onClick={() => setAreas(regions)}>{t('Restaurar')}</button>}
        {!!state.templates.length && <select disabled={!!editing} aria-label={t('Modelos de áreas')} value="" onChange={e => {
          const selected = state.templates.find(v => v.name === e.target.value)
          if (selected) { setName(selected.name); setAreas(selected.regions) }
        }}><option value="" disabled>{t('Modelos de áreas')}</option>
          {state.templates.map(v => <option key={v.name}>{v.name}</option>)}</select>}
      </div>
      {conflict && <p role="alert">{t('Separe os recortes entre si e das áreas ignoradas.')}</p>}
      {!!kept.length && <p>{t('Use Ler áreas para aplicar os recortes. A nota recebe imagens ou fórmulas. A cópia inclui apenas texto e TeX.')}</p>}
      {kept.map(a => <OcrClip key={[a.x,a.y,a.width,a.height,areas.indexOf(a)].join('/')} area={a} api={api} src={src}
        number={areas.indexOf(a) + 1} locked={!!editing && editing !== a}
        begin={() => setEditing(a)} update={next => update(a,next)} />)}
      <div className="ocr-tool-row">
        <input type="text" aria-label={t('Nome do modelo')} maxLength={100} value={name} placeholder={t('Nome do modelo')}
          onChange={e => setName(e.target.value)} />
        <button type="button" disabled={!!editing || conflict || !name.trim() || !areas.length} onClick={() =>
          void command({ type: 'template', name: name.trim(), regions: areas.map(({ tex: _tex, ...a }) => a) })}><Save />{t('Salvar modelo')}</button>
        {state.templates.some(v => v.name === name.trim()) && <button type="button" aria-label={t('Excluir modelo')}
          onClick={() => void command({ type: 'template', name: name.trim(), regions: null })}><X /></button>}
      </div>
    </div>}
    {panel === 'dictionary' && <div className="ocr-panel">
      <p>{t('As sugestões valem nesta biblioteca. Aplique cada correção ao texto quando quiser.')}</p>
      <div className="ocr-tool-row">
        <input type="text" value={from} maxLength={100} placeholder={t('Texto lido')} aria-label={t('Texto lido')} onChange={e => setFrom(e.target.value)} />
        <input type="text" value={to} maxLength={100} placeholder={t('Correção')} aria-label={t('Correção')} onChange={e => setTo(e.target.value)} />
        <button type="button" disabled={!from.trim() || !to.trim() || from.trim() === to.trim()} onClick={async () => {
          if (await command({ type: 'correction', from: from.trim(), to: to.trim() })) { setFrom(''); setTo('') }
        }}>{t('Adicionar')}</button>
      </div>
      {corrections.map(item => <div className="ocr-tool-row" key={item.from}>
        <span>{item.from} → {item.to}</span>
        {suggestions.has(item.from) && <button type="button" onClick={() => replace(item.from, item.to)}>{t('Aplicar')}</button>}
        <button type="button" aria-label={t('Remover sugestão de {0}', item.from)}
          onClick={() => void command({ type: 'correction', from: item.from, to: null })}><X /></button>
      </div>)}
    </div>}
    {panel === 'history' && !!state.versions.length && <div className="ocr-panel">
      <p>{t('As cinco últimas revisões desta imagem ficam na biblioteca, separadas do cache.')}</p>
      <div className="ocr-tool-row">
        <button type="button" onClick={original}>{t('Ver leitura original')}</button>
      </div>
      {state.versions.map(({ id, at }) => <div className="ocr-tool-row" key={id}>
        <span>#{id} · {new Date(at).toLocaleString(getLanguage())}</span>
        {remove === id ? <>
          <button type="button" onClick={() => setRemove(undefined)}>{t('Manter')}</button>
          <button type="button" className="danger" onClick={() => void command({ type: 'delete', id })}>{t('Confirmar exclusão')}</button>
        </> : <>
          <button type="button" onClick={() => void command({ type: 'open', id })}>{t('Abrir')}</button>
          <button type="button" aria-label={t('Excluir revisão {0}', id)} onClick={() => setRemove(id)}><X /></button>
        </>}
      </div>)}
    </div>}
  </div>
}
