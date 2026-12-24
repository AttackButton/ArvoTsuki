import { useLayoutEffect, useMemo, useState } from 'react'
import { ArrowUpRight, FileText } from 'lucide-react'
import { t } from '../i18n'
import { setCaptionCounts, type AttachmentCounts } from '../editor/attachment-counts'
import { setImageCounts } from '../editor/image-counts'
import { matchingCards, type CardSnapshot, type CountOptions, type LocatedCard } from './attachment-cards'
import type { TreeItem } from '../shared/api'
import { readingKey } from '../shared/link-occurrences'
import { namesakeLabels } from '../shared/tree'
import { Popup } from './Controls'
import { itemPathLabel } from './Library'
import type { PageSession } from './PageSession'
import './attachment-occurrences.css'

export interface AttachmentOccurrence extends LocatedCard {
  pageId: string
  index: number
  repetitions: number
}

type Menu = {
  trigger: HTMLButtonElement
  pageId: string
  pos: number
  kind: LocatedCard['kind']
  pages: Map<string, LocatedCard[]>
}

function groupCards(snapshot: CardSnapshot, enabled: CountOptions) {
  const groups = new Map<string, { card: LocatedCard; total: number; pages: Map<string, LocatedCard[]> }>()
  function add(id: string, card: LocatedCard) {
    if (!enabled[card.kind]) return
    const key = card.kind + '/' + readingKey(card)
    const group = groups.get(key) ?? { card, total: 0, pages: new Map<string, LocatedCard[]>() }
    const page = group.pages.get(id) ?? []
    page.push(card)
    group.pages.set(id, page)
    group.total++
    groups.set(key, group)
  }
  for (const [id, cards] of Object.entries(snapshot.pdfCards ?? {}))
    for (const card of cards) add(id, { ...card, kind: 'pdf' })
  for (const [id, cards] of Object.entries(snapshot.mediaCards ?? {}))
    for (const card of cards) add(id, card)
  return groups
}

function fallbackLabel(kind: LocatedCard['kind'], n: number) {
  if (kind === 'image') return t('Imagem {0}', n)
  if (kind === 'video') return t('Vídeo {0}', n)
  if (kind === 'audio') return t('Áudio {0}', n)
  return t('Cartão {0}', n)
}

function applyCounts({ editor }: PageSession, counts?: AttachmentCounts) {
  if (editor.isDestroyed) return
  setCaptionCounts(editor.view, counts)
  setImageCounts(editor.view, counts)
}

export function AttachmentOccurrences({ visible, items, snapshot, enabled, visit }: {
  visible: PageSession[]
  items: TreeItem[]
  snapshot: CardSnapshot
  enabled: CountOptions
  visit: (row: AttachmentOccurrence) => void
}) {
  const [menu, setMenu] = useState<Menu>()
  const groups = useMemo(() => groupCards(snapshot, enabled), [snapshot, enabled])
  useLayoutEffect(() => {
    return () => {
      for (const tab of visible) applyCounts(tab)
      setMenu(undefined)
    }
  }, [visible])
  useLayoutEffect(() => {
    for (const tab of visible) {
      const { id } = tab
      const counts: AttachmentCounts = new Map()
      for (const [key, group] of groups) {
        if (group.total < 2 || !group.pages.has(id)) continue
        counts.set(key, {
          kind: group.card.kind, total: group.total, notes: group.pages.size,
          open(trigger, pos) {
            // A paragraph or section title may have changed without affecting the count.
            const pages = new Map(group.pages)
            for (const pane of visible) {
              if (pane.editor.isDestroyed) continue
              const cards = matchingCards(pane, group.card)
              if (cards.length) pages.set(pane.id, cards)
              else pages.delete(pane.id)
            }
            setMenu(old => old?.trigger === trigger ? undefined : { trigger, pos, pageId: id, kind: group.card.kind, pages })
          },
        })
      }
      applyCounts(tab, counts)
    }
  }, [groups, visible])
  useLayoutEffect(() => {
    if (!menu) return
    const { trigger } = menu
    trigger.setAttribute('aria-expanded', 'true')
    return () => trigger.setAttribute('aria-expanded', 'false')
  }, [menu])
  if (!menu) return null
  const { trigger, pages } = menu
  const byId = new Map(items.map(item => [item.id, item]))
  const labels = namesakeLabels(items)
  const total = [...pages.values()].reduce((sum, cards) => sum + cards.length, 0)
  const summary = pages.size === 1 ? t('{0} ocorrências nesta nota', total) : t('{0} ocorrências em {1} notas', total, pages.size)
  const close = () => setMenu(undefined)
  const box = trigger.getBoundingClientRect()
  const caption = trigger.closest('figcaption')
  const at = { x: box.right + 6, y: (caption?.getBoundingClientRect().bottom ?? box.bottom) + 7 }
  const prefix = menu.kind === 'pdf' ? 'pdf' : 'media'
  return <Popup at={at} trigger={trigger} label={trigger.title} close={close} focusFirst>
    <div className={'attachment-occurrences-menu ' + prefix + '-occurrences-menu'} role="dialog" aria-label={trigger.title}>
      <strong>{summary}</strong>
      {[menu.pageId, ...[...pages.keys()].filter(id => id !== menu.pageId)].map(id => {
        const note = byId.get(id), cards = pages.get(id)
        if (!note || !cards) return null
        const name = labels.get(id) ?? note.name
        const parent = note.parentId && byId.get(note.parentId)
        const folder = parent ? itemPathLabel(parent, byId, labels, ' › ') : t('Raiz da biblioteca')
        return <section key={id} aria-label={name}>
          <header><FileText size={14} /><strong>{name}</strong><small>{folder}</small></header>
          {cards.map((card, index) => {
            const current = id === menu.pageId && card.pos === menu.pos
            const label = card.heading || fallbackLabel(card.kind, index + 1)
            return <button key={index} type="button" className={'attachment-occurrence-go ' + prefix + '-occurrence-go'}
              aria-current={current ? 'location' : undefined}
              onClick={() => { close(); visit({ ...card, pageId: id, index, repetitions: cards.length }) }}>
              <span>{index + 1}</span><span>{label}</span>
              {current ? <b>{t('Atual')}</b> : <ArrowUpRight size={14} />}
            </button>
          })}
        </section>
      })}
    </div>
  </Popup>
}
