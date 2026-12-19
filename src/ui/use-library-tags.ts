import { t } from '../i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DesktopAPI } from '../shared/api'
import { tagKey, tagPath, type TagAction, type TagState } from '../shared/tags'

export function useLibraryTags(api: DesktopAPI, notify: (cause: unknown) => void, locked: { readonly current: boolean }) {
  const [state, setState] = useState<TagState>({ revision: -1, tags: [] })
  const latest = useRef(state)
  const pending = useRef(0)
  const receive = useCallback((next: TagState) => {
    if (next.revision <= latest.current.revision) return
    latest.current = next
    setState(next)
  }, [])
  const refresh = useCallback(() => api.tags().then(receive, notify), [api, notify, receive])
  useEffect(() => {
    if (!api) return
    const off = api.onInlineTagsChanged?.(refresh)
    void refresh()
    return off
  }, [api, refresh])

  const run = useCallback(async (action: TagAction) => {
    if (locked.current) throw Error(t('Aguarde a operação em andamento na biblioteca.'))
    if (pending.current) throw Error(t('Aguarde a alteração de tags em andamento.'))
    pending.current++
    try {
      receive(await api.updateTags(state.revision, action))
    } catch (error) {
      await refresh()
      throw error
    } finally { pending.current-- }
  }, [api, state.revision, receive, refresh, locked])

  // Consecutive hashtags can arrive before the previous tag has an ID. Only
  // creation by path is idempotent; a manager preview always uses its own revision.
  const queue = useRef(Promise.resolve())
  const ensure = useCallback((path: string, pageId?: string, color?: string) => {
    pending.current++
    const result = queue.current.then(async () => {
      const key = tagKey(path)
      const find = () => latest.current.tags.find(tag => tagKey(tagPath(latest.current.tags, tag.id)) === key)
      const existing = find()
      if (!existing || (pageId && !(existing.manualPageIds ?? existing.pageIds).includes(pageId))) {
        const revision = latest.current.revision
        const action = { type: 'create' as const, path, pageId, color }
        try { receive(await api.updateTags(revision, action)) }
        catch (cause) {
          await refresh()
          if (latest.current.revision === revision) throw cause
          receive(await api.updateTags(latest.current.revision, action))
        }
      }
      const tag = find()
      if (!tag) throw Error(t('Não foi possível localizar a tag criada.'))
      return { id: tag.id, path: tagPath(latest.current.tags, tag.id) }
    }).finally(() => { pending.current-- })
    queue.current = result.then(() => {}, () => {})
    return result
  }, [api, receive, refresh])
  return { state, run, pending, refresh, ensure }
}
