import { getLanguage, t } from '../i18n'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { Check, ChevronDown, ChevronUp, List, ListOrdered, Pencil, RotateCcw, Settings2 } from 'lucide-react'
import {
  applyBulletModelToSelection, applyListFormat, applyMarkerStyle, getListFormat, groupNumbering, hasLineMarker, listKindAtSelection,
  markerOrdinal, removeLineMarkers, renumberMarkerGroup, selectedMarkerStyle,
} from '../editor/lists'
import { EDIT_ORDINAL_EVENT, hasPickedMarkers, pickedLinePositions } from '../editor/line-selection'
import { markerLineBreaks } from '../editor/marker-lines'
import {
  BULLET_STYLES, CHESS_BULLETS, CHESS_2_BULLETS, CHESS_SUIT_BULLETS, FILLED_CHESS_BULLETS,
  decodeListFormat, expandBulletLevels, isNumberStyle, LEGAL_LIST_FORMAT, MAX_MARKER_GAP_CM,
  NUMBER_STYLES, previewBulletLevels, STANDARD_LIST_FORMAT,
  type BulletStyle, type ListFormat, type NumberStyle,
} from '../shared/list-format'
import { anchorAt, Dialog, Popup, Tool, type Anchor } from './Controls'
import { OrdinalDialog } from './OrdinalDialog'
import { preferenceFields as fields } from './palette-preferences'
import './list-formatting.css'

const models = [
  { id: 'standard', name: t('Padrão'), numbers: STANDARD_LIST_FORMAT.numbers },
  { id: 'legal', name: t('Jurídica'), numbers: LEGAL_LIST_FORMAT.numbers },
]
interface BulletModel {
  id: string
  name: string
  bullets: ListFormat['bullets']
}
const visibleModelCount = 4
const bulletModels: BulletModel[] = [
  { id: 'standard', name: t('Padrão'), bullets: STANDARD_LIST_FORMAT.bullets },
  { id: 'chess', name: t('Xadrez'), bullets: CHESS_BULLETS },
  { id: 'chess-2', name: t('Xadrez 2'), bullets: CHESS_2_BULLETS },
  { id: 'chess-suits', name: t('Xadrez e naipes'), bullets: CHESS_SUIT_BULLETS },
  { id: 'chess-filled', name: t('Xadrez (só cheias)'), bullets: FILLED_CHESS_BULLETS },
]
const numberEntries = Object.entries(NUMBER_STYLES) as [NumberStyle, string][]
const bulletNames: Record<BulletStyle, string> = {
  disc: t('Disco'), circle: t('Círculo'), square: t('Quadrado'), 'hollow-square': t('Quadrado vazado'),
  spade: t('Espadas'), 'hollow-spade': t('Espadas (contorno)'),
  heart: t('Copas'), 'hollow-heart': t('Copas (contorno)'),
  club: t('Paus'), 'hollow-club': t('Paus (contorno)'),
  diamond: t('Ouros'), 'hollow-diamond': t('Ouros (contorno)'),
  'triangle-right': t('Triângulo à direita'), 'hollow-triangle-right': t('Triângulo vazado à direita'),
  dash: t('Traço'),
  'triangle-up': t('Triângulo para cima'), 'hollow-triangle-up': t('Triângulo vazado para cima'),
  'chess-king': t('Rei'), 'chess-queen': t('Dama'), 'chess-rook': t('Torre'),
  'chess-bishop': t('Bispo'), 'chess-knight': t('Cavalo'), 'chess-pawn': t('Peão'),
  'hollow-chess-king': t('Rei (contorno)'), 'hollow-chess-queen': t('Dama (contorno)'),
  'hollow-chess-rook': t('Torre (contorno)'), 'hollow-chess-bishop': t('Bispo (contorno)'),
  'hollow-chess-knight': t('Cavalo (contorno)'), 'hollow-chess-pawn': t('Peão (contorno)'),
  'chess-king-2': t('Rei 2'), 'chess-queen-2': t('Dama 2'), 'chess-pawn-2': t('Peão 2'),
  'hollow-chess-king-2': t('Rei 2 (contorno)'), 'hollow-chess-queen-2': t('Dama 2 (contorno)'),
  'hollow-chess-pawn-2': t('Peão 2 (contorno)'),
}

const bulletEntries = (Object.keys(BULLET_STYLES) as BulletStyle[]).map((style) => (
  [style, BULLET_STYLES[style] + ' ' + bulletNames[style]] as const
))

function modelFor(numbers: ListFormat['numbers']) {
  return models.find((model) => model.numbers.every((style, i) => numbers[i] === style))
}

function bulletModelFor(bullets: ListFormat['bullets']) {
  return bulletModels.find(model => sameBullets(model.bullets, bullets))
}

function sameBullets(a: ListFormat['bullets'], b: ListFormat['bullets']) {
  return a.length === b.length && a.every((style, i) => b[i] === style)
}

// Collect local cycles only on expansion. Numbering and alignment don't change the bullet preset.
function additionalBulletModels(editor: Editor) {
  const extra = bulletModels.slice(visibleModelCount)
  const seen = new Set(bulletModels.map(model => model.bullets.join(' ')))
  const doc = editor.state.doc
  const defaults = getListFormat(editor, doc.resolve(0)).bullets
  if (!bulletModelFor(defaults)) {
    extra.push({ id: 'preference', name: t('Meu modelo'), bullets: defaults })
    seen.add(defaults.join(' '))
  }
  let count = 0
  doc.descendants(node => {
    if (node.isTextblock) return false
    if (!node.attrs.listFormat) return
    const bullets = decodeListFormat(node.attrs.listFormat)?.bullets
    if (!bullets || seen.has(bullets.join(' '))) return
    seen.add(bullets.join(' '))
    count++
    extra.push({ id: 'local-' + count, name: t('Da nota ({0})', count), bullets })
  })
  return extra
}

function withNumber(format: ListFormat, level: number, style: NumberStyle): ListFormat {
  const numbers: ListFormat['numbers'] = [...format.numbers]
  numbers[level] = style
  return { ...format, numbers }
}

interface FormatFieldsProps {
  format: ListFormat
  change: (format: ListFormat) => void
}

function FormatOptions({ format, change, defaultModel = false }: FormatFieldsProps & { defaultModel?: boolean }) {
  const model = modelFor(format.numbers)
  const bulletModel = bulletModelFor(format.bullets)
  // Only extend a saved cycle when the user edits a repeating level.
  const levels = previewBulletLevels(format)
  return (
    <div className="list-format-options">
      <div className="list-models">
        <label>
          {defaultModel ? t('Modelo de numeração padrão') : t('Modelo de numeração')}
          <select value={model?.id ?? ''} onChange={(event) => {
            const next = models.find((entry) => entry.id === event.target.value)
            if (next) change({ ...format, numbers: next.numbers })
          }}>
            {!model && <option value="">{t('Personalizada')}</option>}
            {models.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
        <label>
          {defaultModel ? t('Modelo de bullets padrão') : t('Modelo de bullets')}
          <select value={bulletModel?.id ?? ''} onChange={event => {
            const next = bulletModels.find(entry => entry.id === event.target.value)
            if (next) change({ ...format, bullets: next.bullets })
          }}>
            {!bulletModel && <option value="">{t('Personalizado')}</option>}
            {bulletModels.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
      </div>
      <table>
        <thead><tr><th>{t('Nível')}</th><th>{t('Sequência')}</th><th>{t('Bullet')}</th></tr></thead>
        <tbody>
          {levels.map((bullet, i) => (
            <tr key={i}>
              <th scope="row">{t('{0}º', i + 1)}</th>
              <td>{i < format.numbers.length ? (
                <select aria-label={t('Sequência do nível {0}', (i + 1))} value={format.numbers[i]}
                  onChange={(e) => change(withNumber(format, i, e.target.value as NumberStyle))}>
                  {numberEntries.map(([key, example]) => <option value={key} key={key}>{example}</option>)}
                </select>
              ) : <span>{t('Repete o {0}º nível', i % format.numbers.length + 1)}</span>}</td>
              <td>
                <select aria-label={t('Bullet do nível {0}', (i + 1))} value={i < format.bullets.length ? bullet : ''}
                  onChange={(e) => {
                    const bullets: ListFormat['bullets'] = i < format.bullets.length ? [...format.bullets] : [...levels]
                    bullets[i] = e.target.value as BulletStyle
                    const next = { ...format, bullets }
                    change(defaultModel ? expandBulletLevels(next) : next)
                  }}>
                  {i >= format.bullets.length && <option value="" disabled>
                    {t('Repete o {0}º nível ({1})', i % format.bullets.length + 1, BULLET_STYLES[bullet])}</option>}
                  {bulletEntries.map(([key, example]) => (
                    <option key={key} value={key}>{example}</option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <fieldset>
        <legend>{t('Alinhamento dos marcadores')}</legend>
        {(['left', 'right'] as const).map((align) => (
          <label className="pref-check" key={align}>
            <input type="radio" name="list-marker-alignment" checked={format.align === align}
              onChange={() => change({ ...format, align })} />
            {align === 'left' ? t('À esquerda') : t('À direita')}
          </label>
        ))}
      </fieldset>
      <label className="marker-gap">
        <span>{t('Distância entre marcador e texto')}</span>
        <output>{format.gapCm.toLocaleString(getLanguage(), { minimumFractionDigits: 2 })} cm</output>
        <input type="range" aria-label={t('Distância entre marcador e texto')} min={0} max={MAX_MARKER_GAP_CM} step={0.05}
          value={format.gapCm} aria-valuetext={t('{0} centímetros', format.gapCm.toLocaleString(getLanguage()))}
          onChange={(e) => change({ ...format, gapCm: e.target.valueAsNumber })} />
      </label>
    </div>
  )
}

export function ListFormatFields({ format, change, listMarkersByLevel, setListMarkersByLevel, autoRenumberFollowing, setAutoRenumberFollowing }: FormatFieldsProps & {
  listMarkersByLevel: boolean
  setListMarkersByLevel: (enabled: boolean) => void
  autoRenumberFollowing: boolean
  setAutoRenumberFollowing: (enabled: boolean) => void
}) {
  return (
    <details className="list-formatting">
      <summary>{fields.listFormat.label}</summary>
      <label className="pref-check" data-preference-keywords={fields.listMarkersByLevel.keywords}>
        <input type="checkbox" checked={listMarkersByLevel} aria-describedby="list-levels-hint"
          onChange={event => setListMarkersByLevel(event.target.checked)} />
        {fields.listMarkersByLevel.label}
      </label>
      <p className="pref-note" id="list-levels-hint">
        {t('Desmarque para usar o número e o bullet do primeiro nível em todos os recuos. Os marcadores escolhidos para linhas específicas conservam seu formato.')}</p>
      <label className="pref-check" data-preference-keywords={fields.autoRenumberFollowing.keywords}>
        <input type="checkbox" checked={autoRenumberFollowing} aria-describedby="renumber-following-hint"
          onChange={event => setAutoRenumberFollowing(event.target.checked)} />
        {fields.autoRenumberFollowing.label}
      </label>
      <p className="pref-note" id="renumber-following-hint">
        {t('Ao inserir, alterar ou remover um número ou mudar o recuo do item, os itens seguintes do mesmo nível e formato acompanham a contagem até a primeira interrupção. Desmarque para aplicar a mudança somente às linhas escolhidas.')}</p>
      <FormatOptions format={format} change={change} defaultModel />
    </details>
  )
}

export function MarkerTool({ editor, kind, label, apply, active, ordinalPreference }: {
  editor: Editor | null
  label: string
  apply: () => void
  active: boolean
} & (
  | { kind: 'orderedList'; ordinalPreference: { applyToFollowing: boolean; remember: (applyToFollowing: boolean) => void } }
  | { kind: 'bulletList'; ordinalPreference?: never }
)) {
  const [menu, setMenu] = useState<{ at: Anchor; keyboard: boolean; extraModels?: BulletModel[] } | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState<ListFormat | null>(null)
  const [ordinal, setOrdinal] = useState<{ editor: Editor; value: number; style: NumberStyle } | null>(null)
  const groupHint = useId()
  const ordered = kind === 'orderedList'
  const options = ordered ? numberEntries : bulletEntries
  const style = menu && editor ? selectedMarkerStyle(editor, kind) : null
  const selection = menu && editor && (ordered
    ? hasPickedMarkers(editor.state) || markerLineBreaks(editor.state).multiple
    : pickedLinePositions(editor.state).length > 0 || !editor.state.selection.empty)
  const numberedLine = ordered && menu && editor && !selection && markerOrdinal(editor) !== null
  const group = ordered && menu && editor && hasPickedMarkers(editor.state) ? groupNumbering(editor) : null
  const listFormat = menu && editor && !selection ? getListFormat(editor) : null
  const title = ordered ? t('Personalizar Numeração') : t('Escolher bullet')
  const scope = selection ? t('da seleção') : t('da linha')

  const openOrdinal = useCallback(() => {
    if (!editor) return
    const value = markerOrdinal(editor)
    const style = selectedMarkerStyle(editor, 'orderedList')
    if (value !== null && isNumberStyle(style)) {
      setMenu(null)
      setOrdinal({ editor, value, style })
    }
  }, [editor])

  useEffect(() => {
    if (!ordered || !editor) return
    const dom = editor.view.dom
    dom.addEventListener(EDIT_ORDINAL_EVENT, openOrdinal)
    return () => dom.removeEventListener(EDIT_ORDINAL_EVENT, openOrdinal)
  }, [ordered, editor, openOrdinal])

  function finish(applied: boolean) {
    setMenu(null)
    if (applied) editor?.view.focus()
  }

  function renderBulletModel(model: BulletModel) {
    if (!editor) return null
    const selected = listFormat ? sameBullets(model.bullets, listFormat.bullets) : undefined
    return (
      <button type="button" className="menu-item numbering-model bullet-model" key={model.id}
        aria-label={model.name} aria-pressed={selected} onMouseDown={e => e.preventDefault()}
        onClick={() => finish(listFormat
          ? applyListFormat(editor, { ...listFormat, bullets: model.bullets }, 'bulletList')
          : applyBulletModelToSelection(editor, model.bullets))}>
        {model.name}
        <small>{model.bullets.map(key => BULLET_STYLES[key]).join(' ')}</small>
        {selected && <Check aria-hidden="true" />}
      </button>
    )
  }

  return (
    <div className="split-control">
      <Tool label={label}
        active={active} disabled={!editor} onClick={apply}>
        {ordered ? <ListOrdered /> : <List />}
      </Tool>
      <button className="tool chevron-tool" type="button" title={title}
        ref={trigger} aria-label={title} aria-expanded={!!menu} disabled={!editor}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => setMenu(menu ? null : { at: anchorAt(e.currentTarget), keyboard: e.detail === 0 })}>
        <ChevronDown />
      </button>
      {menu && editor && (
        <Popup label={ordered ? t('Opções de numeração') : t('Opções de bullets')} at={menu.at} close={() => setMenu(null)}
          trigger={trigger.current ?? undefined} focusFirst={menu.keyboard}>
          {!ordered && (
            <>
              <h3>{selection ? t('Modelo da seleção') : t('Modelo da lista inteira')}</h3>
              {bulletModels.slice(0, visibleModelCount).map(renderBulletModel)}
              <button type="button" className="menu-item bullet-model-toggle" aria-expanded={!!menu.extraModels}
                onMouseDown={e => e.preventDefault()}
                onClick={() => setMenu({
                  ...menu, at: anchorAt(trigger.current!),
                  extraModels: menu.extraModels ? undefined : additionalBulletModels(editor),
                })}>
                {menu.extraModels ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                {menu.extraModels ? t('Menos modelos') : t('Mais modelos')}
              </button>
              {menu.extraModels && (
                <div className="extra-bullet-models">{menu.extraModels.map(renderBulletModel)}</div>
              )}
              <hr />
            </>
          )}
          <h3>{ordered ? t('Numeração') : t('Bullet')} {scope}</h3>
          {numberedLine && (
            <button type="button" className="menu-item count-action" onMouseDown={e => e.preventDefault()} onClick={openOrdinal}>
              <Pencil aria-hidden="true" />{t('Alterar marcador numérico…')}</button>
          )}
          {group?.discontinuous && (
            <>
              <button type="button" className="menu-item count-action" aria-describedby={groupHint}
                onMouseDown={e => e.preventDefault()} onClick={() => finish(renumberMarkerGroup(editor))}>
                <ListOrdered aria-hidden="true" />{t('Numerar a partir de {0}', group.start)}</button>
              <p className="count-hint" id={groupHint}>
                {t('Os {0} itens numerados da seleção ficarão em sequência.', group.count)}</p>
            </>
          )}
          <div className={ordered ? undefined : 'bullet-choices'}>
            {options.map(([key, example]) => (
              <button type="button" className="menu-item numbering-choice" key={key} data-style={key}
                aria-pressed={style === key} onMouseDown={(e) => e.preventDefault()}
                onClick={() => finish(applyMarkerStyle(editor, kind, key))}>
                {example}{style === key && <Check aria-hidden="true" />}
              </button>
            ))}
          </div>
          <button type="button" className="menu-item" onMouseDown={(e) => e.preventDefault()}
            onClick={() => finish(applyMarkerStyle(editor, kind))}>
            <RotateCcw aria-hidden="true" />{t('Usar padrão do nível')}</button>
          <button type="button" className="remove-line-marker" disabled={!hasLineMarker(editor)}
            onMouseDown={e => e.preventDefault()} onClick={() => finish(removeLineMarkers(editor))}>
            {t('Remover marcador')}</button>
          {listFormat && ordered && (
            <>
              <hr />
              <h3>{t('Modelo da lista inteira')}</h3>
              {models.map((model) => {
                const selected = modelFor(listFormat.numbers)?.id === model.id
                return (
                  <button type="button" className="menu-item numbering-model" key={model.id}
                    aria-label={model.name} aria-pressed={selected} onMouseDown={(e) => e.preventDefault()}
                    onClick={() => finish(applyListFormat(editor, { ...listFormat, numbers: model.numbers }))}>
                    <span>{model.name}</span>
                    <small>{model.numbers.map((key) => NUMBER_STYLES[key].split(',')[0]).join(' › ')}</small>
                    {selected && <Check aria-hidden="true" />}
                  </button>
                )
              })}
              <button type="button" className="menu-item" onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setDraft(listFormat); setMenu(null) }}>
                <Settings2 aria-hidden="true" />{t('Personalizar lista…')}</button>
            </>
          )}
        </Popup>
      )}
      {ordinal && ordinal.editor === editor && ordinalPreference && (
        <OrdinalDialog {...ordinal} {...ordinalPreference} close={() => {
          setOrdinal(null)
          requestAnimationFrame(() => { if (!ordinal.editor.isDestroyed) ordinal.editor.view.focus() })
        }} />
      )}
      {draft && editor && (
        <Dialog title={t('Personalizar Numeração')} close={() => setDraft(null)}>
          <form onSubmit={(event) => {
            event.preventDefault()
            setDraft(null)
            const listKind = listKindAtSelection(editor.state) === 'bulletList' ? 'bulletList' : 'orderedList'
            if (applyListFormat(editor, draft, listKind))
              requestAnimationFrame(() => { if (!editor.isDestroyed) editor.view.focus() })
          }}>
            <FormatOptions format={draft} change={setDraft} />
            <div className="dialog-actions">
              <button type="button" className="cancel" onClick={() => setDraft(null)}>{t('Cancelar')}</button>
              <button type="submit" className="primary">{t('Aplicar')}</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
