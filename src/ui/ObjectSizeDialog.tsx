import { t } from '../i18n'
import { useState } from 'react'
import type { EditorView } from '@tiptap/pm/view'
import { MAX_IMAGE_DIMENSION } from '../shared/image-size'
import { availableWidth, websiteMinimumWidth } from '../editor/block-resize'
import { sharedImageWidth } from '../editor/image-resize'
import type { MediaOccurrence } from '../editor/media-actions'
import { commitObjectSize, objectKind, objectMinimum, viewportKind, type Preference } from '../editor/object-size'
import { measureObject, resizeSelection } from '../editor/page-media-sizes'
import { Dialog } from './Controls'
import './object-size-dialog.css'

export function ObjectSizeDialog({ view, cards, close }: { view: EditorView; cards: readonly MediaOccurrence[]; close: () => void }) {
  const multiple = cards.length > 1
  const imagesOnly = cards.every(card => card.node.type.name === 'image')
  const [group] = useState(() => multiple && imagesOnly ? sharedImageWidth(view, cards) : undefined)
  const [keepEqual, setKeepEqual] = useState(group?.keepEqual ?? false)
  const [doc] = useState(() => view.state.doc)
  const { pos, node } = cards[0]
  const kind = objectKind(node)!
  const independent = !multiple && viewportKind(kind)
  const { width, height, widthPercent, halfSize }: Preference = multiple ? {} : node.attrs
  const [{ size, minimum, room }] = useState(() => {
    // A batch has no common aspect ratio or minimum. Each object applies
    // its own limits when the chosen axis is committed.
    if (multiple) return { size: undefined, minimum: { width: 1, height: 1 }, room: 0 }
    const dom = view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement) || !dom.parentElement)
      return { size: undefined, minimum: objectMinimum(kind, kind === 'image' ? 1 : 16 / 9), room: 0 }
    const measured = measureObject(dom, node, kind)
    if (kind === 'websiteCard' && !dom.querySelector('.website-viewport')) {
      const width = dom.getBoundingClientRect().width / (dom.currentCSSZoom || 1)
      measured.minimum.width = Math.max(measured.minimum.width, websiteMinimumWidth(dom, width))
    }
    return { ...measured, room: availableWidth(dom) }
  })
  const initialPercent = !!(widthPercent || halfSize)
  const initialWidth = String(width || widthPercent || (halfSize ? 50 : ''))
  const initialHeight = String(height || '')
  const [percent, setPercent] = useState(initialPercent)
  const [w, setWidth] = useState(initialWidth)
  const [h, setHeight] = useState(initialHeight)
  const [restore, setRestore] = useState(false)
  const [error, setError] = useState('')
  const unchanged = percent === initialPercent && w === initialWidth && h === initialHeight
  const needsChoice = multiple && !restore && !w && !h
  const fixedWidth = percent && Number.isInteger(Number(w)) && Number(w) >= 1 && Number(w) <= 100
    ? group?.forPercent(Number(w)) : undefined

  function changeWidth(value: string) {
    setRestore(false)
    setWidth(value)
    if (!independent) setHeight('')
  }
  function apply() {
    if (needsChoice) return
    if (view.isDestroyed || !view.editable || view.state.doc !== doc ||
        cards.some(card => doc.nodeAt(card.pos) !== card.node || !objectKind(card.node))) {
      setError(multiple ? t('A seleção mudou. Feche e abra o ajuste novamente.') : t('O objeto mudou. Feche e abra o ajuste novamente.'))
      return
    }
    if (multiple || !unchanged) {
      const attrs: Preference = {}
      if (w) {
        if (keepEqual && fixedWidth) attrs.width = fixedWidth
        else if (independent && percent && Number(w) === 50 && !h) attrs.halfSize = true
        else if (percent) attrs.widthPercent = Number(w)
        else attrs.width = Math.max(minimum.width, Number(w))
      }
      if (h) attrs.height = Math.max(minimum.height, Number(h))
      if (multiple) resizeSelection(view, cards, attrs)
      else commitObjectSize(view, pos, node, attrs)
    }
    close()
  }

  // Show the proportional dimension as a hint, never as a second saved constraint.
  const ratio = !independent && size?.width && size.height ? size.width / size.height : undefined
  const targetWidth = percent ? room * Number(w) / 100 : Number(w)
  const previewWidth = room && ratio && h ? Math.max(minimum.height, Number(h)) * ratio : targetWidth
  const limit = kind === 'image' && ratio ? Math.min(room, window.innerHeight * .75 * ratio) : room
  const projected = ratio && previewWidth > 0 && room ? Math.max(minimum.width, Math.min(limit, previewWidth)) : 0
  const hint = (n?: number) => n ? String(Math.round(n)) : multiple && !restore ? '—' : t('Automático')
  const widthHint = projected && h && !percent ? hint(projected) : hint(unchanged ? size?.width : undefined)
  const heightHint = projected && w && ratio ? hint(projected / ratio) : hint(unchanged ? size?.height : undefined)
  const unit = percent ? '%' : 'px'
  const proportion = independent ? t('A largura e a altura da área de visualização são independentes.')
    : t('Ao definir uma medida, a outra acompanha a proporção do objeto.')
  const viewportHint = independent
    ? (' ' + t('A porcentagem se aplica à área de visualização {0}. O zoom é independente.', (kind === 'documentFile' ? t('do PDF') : t('do site'))))
    : ''
  const space = keepEqual ? t('na linha mais larga da seleção')
    : multiple ? t('no local de cada objeto selecionado') : t('neste ponto da nota')
  return <Dialog title={multiple ? t('Tamanho dos objetos') : t('Tamanho do objeto')} close={close} keepMarkerSelection>
    <form className="object-size-form" onSubmit={event => { event.preventDefault(); apply() }}>
      <div className="object-dimensions">
        <label>{t('Largura')}<span className="object-measure">
            <input type="number" aria-label={t('Largura')} placeholder={widthHint}
              title={multiple ? t('Ajustar a largura de cada objeto selecionado.') : t('Largura mínima de {0} px. {1}', minimum.width, proportion)}
              min={1} max={percent ? 100 : MAX_IMAGE_DIMENSION} value={w}
              onChange={event => changeWidth(event.target.value)} />
            {(w || !multiple && /^\d/.test(widthHint)) && <span className="object-unit" aria-hidden="true">{unit}</span>}
          </span>
        </label>
        <label>{t('Unidade')}<select aria-label={t('Unidade da largura')} value={unit}
          title={t('A largura em porcentagem acompanha o espaço disponível {0}.{1}', space, viewportHint)}
          onChange={event => { setRestore(false); setPercent(event.target.value === '%'); setWidth('') }}>
          <option>px</option><option>%</option>
        </select></label>
        <label>{t('Altura')}<span className="object-measure">
            <input type="number" aria-label={t('Altura')} placeholder={heightHint} min={1} max={MAX_IMAGE_DIMENSION}
              title={multiple ? t('Ajustar a altura de cada objeto selecionado.') : t('Altura mínima de {0} px. {1}', minimum.height, proportion)}
              value={h} onChange={event => {
                setRestore(false)
                setHeight(event.target.value)
                if (!independent) { setWidth(''); setPercent(false) }
              }} />
            {(h || !multiple && /^\d/.test(heightHint)) && <span className="object-unit" aria-hidden="true">px</span>}
          </span>
        </label>
      </div>
      <div className="object-presets">
        {(imagesOnly ? [25, 50, 75, 100] : [50, 75, 100]).map(value => <button key={value} type="button"
          title={t('Usar {0}% da largura disponível {1}.{2}', value, space, viewportHint)}
          aria-pressed={percent && Number(w) === value}
          onClick={() => { setPercent(true); changeWidth(String(value)) }}>{value}%</button>)}
        <button type="button" className="object-reset"
          title={t('Limpar as medidas personalizadas e voltar ao tamanho automático ao aplicar.')}
          onClick={() => { setRestore(true); setWidth(''); setHeight(''); setPercent(false) }}>{t('Restaurar tamanho automático')}</button>
      </div>
      {fixedWidth && <label className="pref-check"
        title={t('O cálculo usa a linha mais larga e respeita o espaço disponível na mais estreita.')}>
        <input type="checkbox" checked={keepEqual} onChange={event => setKeepEqual(event.target.checked)} />
        {t('Fixar a mesma largura para todas as imagens ({0} px)', fixedWidth)}
      </label>}
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={needsChoice}>{t('Aplicar')}</button>
      </div>
    </form>
  </Dialog>
}
