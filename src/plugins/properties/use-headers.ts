import { t } from '../../i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DesktopAPI, TreeItem } from '../../shared/api'
import type { HeaderAction, HeaderState } from '../../shared/headers'
import { buildHeaderIndex } from '../../shared/header-index'
import type { Tag } from '../../shared/tags'

export function useHeaders(api: DesktopAPI, enabled: boolean, items: TreeItem[], tags: Tag[], notify: (error: unknown) => void) {
  const [state, setState] = useState<HeaderState>()
  const pending = useRef(false)
  const receive = useCallback((next: HeaderState) => {
    setState(prev => prev && prev.revision > next.revision ? prev : next)
  }, [])
  useEffect(() => {
    if (!enabled || !api?.headers) { setState(undefined); return }
    let live = true
    void api.headers().then(next => { if (live) receive(next) }, notify)
    return () => { live = false }
  }, [api, enabled, items, notify, receive])
  const run = useCallback(async (action: HeaderAction) => {
    if (!enabled || !state || pending.current) throw Error(t('Aguarde a atualização do cabeçalho.'))
    pending.current = true
    try {
      receive(await api.updateHeaders(state.revision, action))
    } catch (error) {
      await api.headers().then(receive, notify)
      throw error
    } finally { pending.current = false }
  }, [api, state, enabled, receive, notify])
  const index = useMemo(() => enabled && state ? buildHeaderIndex(items, tags, state) : undefined,
    [items, tags, state, enabled])
  return { state, index, run, pending }
}
