import { t } from '../i18n'
import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import './page-name.css'

export interface PageNameHandle {
  commit(): Promise<void>
}

export function PageNameField({ ref, name, rename, finish, newPage = false }: {
  ref: Ref<PageNameHandle>
  name: string
  rename: (name: string) => Promise<void>
  finish: (returnFocus: boolean) => void
  newPage?: boolean
}) {
  const [error, setError] = useState('')
  const errorId = useId()
  const input = useRef<HTMLInputElement>(null)
  const saving = useRef<Promise<void> | null>(null)
  useLayoutEffect(() => {
    const field = input.current!
    if (newPage) field.closest('[role=treeitem]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    field.focus({ preventScroll: true })
    field.select()
  }, [newPage])

  async function commit(returnToBody = false) {
    if (saving.current) return saving.current
    const field = input.current
    if (!field || field.readOnly) return
    const next = field.value.trim() || (newPage ? name : '')
    field.readOnly = true
    try {
      if (!next) throw Error(t('Digite um nome para a nota.'))
      if (next !== name) {
        saving.current = rename(next)
        await saving.current
      }
      setError('')
      finish(returnToBody && document.activeElement === field)
    } catch (cause) {
      field.readOnly = false
      setError(cause instanceof Error ? cause.message : String(cause))
      throw cause
    } finally {
      saving.current = null
    }
  }
  useImperativeHandle(ref, () => ({ commit }))

  return (
    <>
      <input ref={input} type="text" aria-label={newPage ? t('Nome da nova nota') : t('Nome da nota')}
        defaultValue={name} maxLength={newPage ? 200 : undefined}
        aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
        onChange={() => { if (error) setError('') }}
        onBlur={() => { void commit().catch(() => {}) }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.currentTarget.readOnly) return
          if (event.key === 'Enter') {
            event.preventDefault()
            void commit(true).catch(() => {})
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.currentTarget.readOnly = true
            setError('')
            finish(true)
          }
        }}
      />
      {error && <p role="alert" id={errorId}>{error}</p>}
    </>
  )
}

export function PageName({ ref, name, rename, focusBody, grip, readOnly }: {
  grip?: React.ReactNode
  readOnly?: boolean
  ref: Ref<PageNameHandle>
  name: string
  rename: (name: string) => Promise<void>
  focusBody: () => void
}) {
  const [editing, setEditing] = useState(false)
  if (readOnly) return <div className="page-name"><h1>{name}</h1></div>
  return (
    <div className="page-name">
      {grip}
      {editing ? (
        <PageNameField ref={ref} name={name} rename={rename} finish={(returnFocus) => {
          setEditing(false)
          if (returnFocus) focusBody()
        }} />
      ) : (
        <h1>
          <button type="button" title={t('Clique duas vezes para renomear. Com o nome em foco, use Enter ou Espaço.')}
            onDoubleClick={() => setEditing(true)}
            onClick={(event) => { if (event.detail === 0) setEditing(true) }}>
            {name}
          </button>
        </h1>
      )}
    </div>
  )
}
