import { t } from '../i18n'
import { surfaceRef } from './motion'
import { useCallback, useEffect, useRef, useState } from 'react'
import { FolderInput, Link, RotateCcw, Trash2, X, XCircle } from 'lucide-react'
import './library-notices.css'

const icons = { trash: Trash2, restore: RotateCcw, delete: XCircle, move: FolderInput, link: Link }
export type LibraryNotice = { message: string; tone: keyof typeof icons; undoToken?: string; dropIds?: readonly string[] }
type RevealDrop = (ids: readonly string[]) => void
type VisibleNotice = LibraryNotice & { id: number; expiresAt: number }

function NoticeCard({ notice, dismiss, undo, reveal }: {
  notice: VisibleNotice; dismiss: (id: number) => void; undo?: (token: string) => void; reveal?: RevealDrop
}) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const remaining = useRef(Math.max(0, notice.expiresAt - Date.now()))
  const Icon = icons[notice.tone]
  const token = notice.undoToken
  const ids = notice.dropIds

  useEffect(() => {
    if (hovered || focused) return
    const start = Date.now()
    const timer = window.setTimeout(() => dismiss(notice.id), remaining.current)
    return () => {
      window.clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (Date.now() - start))
    }
  }, [notice.id, dismiss, hovered, focused])

  return (
    <div ref={surfaceRef} className="library-notice" data-tone={notice.tone} data-tree-drop={ids && reveal ? '' : undefined}
      onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <Icon aria-hidden="true" />
      <span title={notice.message}>{notice.message}</span>
      {ids && reveal && <button type="button" className="library-notice-reveal" aria-description={notice.message}
        onClick={() => { dismiss(notice.id); reveal(ids) }}>{t('Mostrar na árvore')}</button>}
      {undo && token && <button type="button" className="library-notice-undo" aria-description={notice.message}
        onClick={() => { dismiss(notice.id); undo(token) }}>{t('Desfazer')}</button>}
      <button type="button" aria-label={t('Dispensar aviso')} title={t('Dispensar aviso')} onClick={() => dismiss(notice.id)}>
        <X aria-hidden="true" />
      </button>
    </div>
  )
}

export function useLibraryNotices(enabled: boolean, undoTokens: readonly string[] | null, undo: (token: string) => void, reveal?: RevealDrop) {
  const nextId = useRef(0)
  const [cards, setCards] = useState<VisibleNotice[]>([])
  useEffect(() => {
    if (!enabled) setCards(previous => previous.length ? [] : previous)
    // The Trash dialog temporarily hides undo actions but retains their notices.
    else if (undoTokens) setCards(previous => {
      const valid = previous.filter(card => !card.undoToken || undoTokens.includes(card.undoToken))
      return valid.length === previous.length ? previous : valid
    })
  }, [enabled, undoTokens])
  const notifyLibraryAction = useCallback((notice: LibraryNotice) => {
    if (!enabled) return
    const card = { ...notice, id: ++nextId.current, expiresAt: Date.now() + 6000 }
    setCards(previous => [...previous.slice(-2), card])
  }, [enabled])
  const dismiss = useCallback((id: number) => {
    setCards(previous => previous.filter(card => card.id !== id))
  }, [])
  const libraryNotices = enabled && (
    <section className="library-notices" aria-label={t('Avisos da biblioteca')}>
      <div role="log" aria-live="polite" aria-relevant="additions">
        {cards.map(card => <NoticeCard key={card.id} notice={card} dismiss={dismiss} reveal={reveal}
          undo={card.undoToken && undoTokens?.includes(card.undoToken) ? undo : undefined} />)}
      </div>
    </section>
  )
  return { libraryNotices, notifyLibraryAction }
}
