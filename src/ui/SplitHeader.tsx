import { useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpLeft, ChevronDown, Columns2, Columns2PlusRight,
  Columns2PlusLeft, Rows2, Rows2PlusBottom, Rows2PlusTop, PanelsTopLeft, Scan, X } from 'lucide-react'
import { t } from '../i18n'
import { anchorAt, MenuItem, Popup, Tool, type Anchor } from './Controls'
import { MAX_PANES, paneDivider, rotateSplit, swapSplit, type SplitDirection, type SplitLayout } from './split-layout'
import './split-header.css'

export const splitDirections = [
  { direction: 'right', label: t('Dividir à direita'), Icon: Columns2PlusRight },
  { direction: 'left', label: t('Dividir à esquerda'), Icon: Columns2PlusLeft },
  { direction: 'up', label: t('Dividir acima'), Icon: Rows2PlusTop },
  { direction: 'down', label: t('Dividir abaixo'), Icon: Rows2PlusBottom },
] as const

const moves = {
  left: { label: t('Mover divisão para a esquerda'), Icon: ArrowLeft },
  right: { label: t('Mover divisão para a direita'), Icon: ArrowRight },
  up: { label: t('Mover divisão para cima'), Icon: ArrowUp },
  down: { label: t('Mover divisão para baixo'), Icon: ArrowDown },
}

export const orientations = {
  x: { label: t('Empilhar painéis'), Icon: Rows2 },
  y: { label: t('Colocar painéis lado a lado'), Icon: Columns2 },
}

export function paneActions(layout: SplitLayout, id: number, apply: (next: SplitLayout) => void) {
  const divider = paneDivider(layout, id)
  if (!divider) return []
  const { branch, direction } = divider
  return [
    { ...moves[direction], run: () => apply(swapSplit(layout, branch)) },
    { ...orientations[branch.axis], run: () => apply(rotateSplit(layout, branch)) },
  ]
}

export function SplitHeader({ id, title, pageId, choices, change, activate, actions, glyphs, limit, split, isolate, showAll, close, open, closeNote, closeAll }: {
  id: number; title: string; glyphs: boolean; limit: boolean
  pageId: string; choices: { id: string; label: string }[]; change(pageId: string): void
  activate(): void; actions: ReturnType<typeof paneActions>
  split(direction: SplitDirection): void
  isolate?(): void; showAll?(): void
  close(): void; open(): void; closeNote?(): void; closeAll(): void
}) {
  const [menu, setMenu] = useState<{ at: Anchor; trigger: HTMLElement }>()
  const label = id ? t('Divisão {0}', id) : t('Navegação por abas')
  const inTabs = choices.find(choice => choice.id === pageId)
  const displayName = id && inTabs ? inTabs.label : title
  const openLabel = inTabs ? t('Ir para a aba de origem') : t('Abrir nas abas')
  const hint = limit ? t('Limite de {0} painéis, incluindo a navegação por abas.', MAX_PANES) : t('Dividir painel')
  function choose(fn: () => void) {
    setMenu(undefined)
    fn()
  }
  return <div className="split-header" title={label} onContextMenu={e => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ at: { x: e.clientX, y: e.clientY }, trigger: e.currentTarget })
  }}>
    <button type="button" className="split-focus" title={displayName} aria-label={label + ' · ' + displayName}
      onMouseDown={e => e.preventDefault()} onClick={() => choose(activate)}>
      <span className="split-label">
        {id === 0 ? <><PanelsTopLeft />{label}</> : glyphs ? <><Columns2 />{id}</> : null}
      </span>
      <span className="split-title">{displayName}</span>
    </button>
    {id > 0 && choices.some(choice => choice.id !== pageId) && (
      <span className="split-switch">
        <select aria-label={t('Trocar nota da divisão')} title={t('Trocar nota da divisão')}
          value={pageId} onPointerDown={() => setMenu(undefined)} onChange={e => change(e.target.value)}>
          {!inTabs && <option value={pageId} title={title}>{title}</option>}
          {choices.map(choice => <option key={choice.id} value={choice.id} title={choice.label}>{choice.label}</option>)}
        </select>
        <ChevronDown aria-hidden="true" />
      </span>
    )}
    {id > 0 && <Tool label={openLabel} onClick={open}><ArrowUpLeft /></Tool>}
    <Tool label={t('Dividir painel')} hint={hint} disabled={limit} expanded={!!menu} controls={menu ? 'split-pane-actions' : undefined}
      onClick={e => setMenu(menu ? undefined : { at: anchorAt(e.currentTarget), trigger: e.currentTarget })}>
      <Columns2 />
    </Tool>
    {id > 0 && <Tool label={t('Fechar divisão')} onClick={close}><X /></Tool>}
    {menu && <Popup {...menu} id="split-pane-actions" close={() => setMenu(undefined)} label={t('Dividir painel')} focusFirst>
      {id > 0 && <MenuItem label={openLabel} icon={<ArrowUpLeft />} onClick={() => choose(open)} />}
      {actions.map(({ label, Icon, run }) =>
        <MenuItem key={label} label={label} icon={<Icon />} onClick={() => choose(run)} />)}
      {isolate && <MenuItem label={t('Isolar divisões desta nota')} icon={<Scan />} onClick={() => choose(isolate)} />}
      {showAll && <MenuItem label={t('Mostrar todas as divisões')} icon={<PanelsTopLeft />} onClick={() => choose(showAll)} />}
      <hr />
      {splitDirections.map(({ direction, label, Icon }) =>
        <MenuItem key={direction} icon={<Icon />} label={label} title={limit ? hint : undefined}
          disabled={limit} onClick={() => choose(() => split(direction))} />)}
      <hr />
      {id > 0 && <MenuItem label={t('Fechar divisão')} icon={<X />} onClick={() => choose(close)} />}
      {closeNote && <MenuItem icon={<Columns2 />} onClick={() => choose(closeNote)}
        label={id ? t('Fechar outras divisões desta nota') : t('Fechar divisões desta nota')} />}
      <MenuItem label={t('Fechar todas as divisões')} icon={<PanelsTopLeft />} onClick={() => choose(closeAll)} />
    </Popup>}
  </div>
}
