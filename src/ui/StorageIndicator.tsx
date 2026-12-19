import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { Archive, Globe, Link2, Link2Off } from 'lucide-react'
import { t } from '../i18n'
import type { DesktopAPI, Preferences } from '../shared/api'
import { fileLocation, type FileLocationInfo } from '../shared/file-location'
import './storage-indicators.css'

type Reader = DesktopAPI['attachmentLocations']
type Entry = { info?: FileLocationInfo; listeners: Set<() => void> }

// Only mounted badges and open menus subscribe. One IPC request covers repeated
// occurrences, including a file shown in two panes and the page header.
function locationStore(read: Reader) {
  const entries = new Map<string, Entry>()
  const pending = new Set<string>()
  let scheduled = false
  async function flush() {
    while (pending.size) {
      const batch = new Map<string, Entry>()
      for (const src of pending) {
        pending.delete(src)
        const entry = entries.get(src)
        if (entry) batch.set(src, entry)
        if (batch.size === 64) break
      }
      if (!batch.size) continue
      try {
        const results = await read([...batch.keys()])
        for (const [src, entry] of batch) {
          const next = results[src]
          if (entry !== entries.get(src) || !next ||
            entry.info?.available === next.available && entry.info.path === next.path) continue
          entry.info = next
          for (const notify of entry.listeners) notify()
        }
      } catch { /* An IPC error alone does not mean the file is missing. */ }
    }
    scheduled = false
  }
  function check(src: string) {
    if (!entries.has(src)) return
    pending.add(src)
    if (!scheduled) {
      scheduled = true
      queueMicrotask(flush)
    }
  }
  return {
    check,
    refresh() { for (const src of entries.keys()) check(src) },
    observe(src: string) {
      return {
        snapshot: () => entries.get(src)?.info,
        subscribe(notify: () => void) {
          const entry = entries.get(src) ?? { listeners: new Set<() => void>() }
          entries.set(src, entry)
          entry.listeners.add(notify)
          check(src)
          return () => {
            entry.listeners.delete(notify)
            if (!entry.listeners.size) entries.delete(src)
          }
        },
      }
    },
  }
}

type Mode = Preferences['storageIndicators']
const Storage = createContext<{ mode: Mode; store?: ReturnType<typeof locationStore> }>({ mode: 'external' })

export function StorageProvider({ read, mode, children }: { read: Reader; mode: Mode; children: ReactNode }) {
  const store = useMemo(() => read && locationStore(read), [read])
  const value = useMemo(() => ({ mode, store }), [mode, store])
  useEffect(() => {
    if (!store) return
    window.addEventListener('focus', store.refresh)
    return () => window.removeEventListener('focus', store.refresh)
  }, [store])
  return <Storage.Provider value={value}>{children}</Storage.Provider>
}

const empty = { snapshot: () => undefined, subscribe: () => () => {} }
const icons = { library: Archive, external: Link2, web: Globe, missing: Link2Off }
const labels = () => ({
  library: t('Cópia no {app}'), external: t('Vínculo externo'),
  web: t('Na internet'), missing: t('Arquivo indisponível'),
})

export function useFileLocation(src?: string) {
  const { store } = useContext(Storage)
  const origin = fileLocation(src)
  const subscription = useMemo(() => src && origin && origin !== 'web' && store ? store.observe(src) : empty,
    [src, origin, store])
  const info = useSyncExternalStore(subscription.subscribe, subscription.snapshot)
  if (!origin || !src) return
  const kind = info?.available === false ? 'missing' : origin
  const label = labels()[origin]
  const explanation = origin === 'web' ? t('O conteúdo depende da internet e fica fora do backup.') :
    origin === 'library' ? (kind === 'missing' ? t('O arquivo da biblioteca está ausente ou inacessível.') : t('Incluído no backup da biblioteca.')) :
      kind === 'missing' ? t('O original foi movido ou está inacessível. Use “Localizar arquivo…” para reparar o vínculo.') :
        t('O backup guarda o vínculo. Faça uma cópia do arquivo original à parte.')
  return {
    kind, origin, Icon: icons[kind], path: info?.path, available: info?.available, explanation,
    label: kind === 'missing' ? labels().missing + ' · ' + label : label,
    refresh: () => store?.check(src),
  }
}

interface Props {
  src: string
  name?: string
  imageAnchor?: string
  target?: HTMLElement
  summary?: boolean
}

export function StorageIndicator({ src, name, imageAnchor, target, summary }: Props) {
  const { mode } = useContext(Storage)
  const location = useFileLocation(src)
  const marker = useRef<HTMLSpanElement>(null)
  const show = summary || location?.kind === 'missing' ||
    mode === 'always' || mode === 'hover' || mode === 'external' && location?.kind === 'external'
  const anchor = show && location ? imageAnchor : undefined
  useLayoutEffect(() => {
    if (!anchor || !target) return
    target.style.setProperty('anchor-name', anchor)
    return () => { target.style.removeProperty('anchor-name') }
  }, [target, anchor])
  useLayoutEffect(() => {
    const badge = marker.current
    if (!anchor || !target || mode !== 'hover' || !badge) return
    const update = () => badge.toggleAttribute('data-over', target.matches(':hover'))
    update()
    target.addEventListener('pointerenter', update)
    target.addEventListener('pointerleave', update)
    return () => {
      target.removeEventListener('pointerenter', update)
      target.removeEventListener('pointerleave', update)
    }
  }, [anchor, target, mode])
  if (!location || !show) return null
  const { Icon, kind, label, path, explanation, refresh } = location
  const title = [label, name, path, explanation].filter(Boolean).join('\n')
  if (summary) return <div className="storage-summary" data-location={kind} title={title}
    aria-label={t('Armazenamento') + ' · ' + label} role="note" aria-description={explanation}>
    <Icon size={16} aria-hidden="true" /><span>{label}</span>
  </div>
  return <span ref={marker} className={'storage-indicator' + (imageAnchor ? ' storage-image' : '')}
    data-location={kind} data-hover={mode === 'hover' && kind !== 'missing' || undefined}
    style={imageAnchor ? { positionAnchor: imageAnchor } : undefined}
    role="img" aria-label={title} title={title} contentEditable={false}
    onPointerEnter={refresh}
    onMouseDown={target ? event => event.preventDefault() : undefined}
    onContextMenu={target ? event => {
      event.preventDefault()
      event.stopPropagation()
      target.dispatchEvent(new MouseEvent('contextmenu', event.nativeEvent))
    } : undefined}>
    <Icon size={15} aria-hidden="true" />
  </span>
}
