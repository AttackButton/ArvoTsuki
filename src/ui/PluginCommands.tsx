import { t } from '../i18n'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { readOnlyMessage } from '../shared/read-only'
import { ChevronRight, Search, Settings2 } from 'lucide-react'
import { Dialog } from './Controls'
import { executePlugin, type Plugin } from '../plugins/registry'
import { applyPluginText, pluginTextContext } from '../editor/plugin-text'
import { searchable } from '../shared/search-text'
import type { PluginResult } from '../shared/plugins'

export function pluginCommands(plugins: Plugin[]) {
  return plugins.flatMap(plugin => plugin.config.enabled
    ? plugin.manifest.commands.map(command => ({ plugin, command })) : [])
}

export type PluginCommandId = { pluginId: string; commandId: string }

export function PluginCommands({ editor, title, plugins, manage, close, current, initialCommand, back }: {
  editor: Editor | null; title: string; plugins: Plugin[]; manage: () => void; close: () => void; current: () => boolean
  initialCommand?: PluginCommandId; back?: () => void
}) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [snapshot] = useState(() => editor?.state)
  const [selected, setSelected] = useState(initialCommand)
  const [result, setResult] = useState<PluginResult>()
  const [error, setError] = useState('')
  const focus = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const terms = searchable(query.trim()).split(/\s+/)
  const commands = pluginCommands(plugins)
  const active = selected && commands.find(({ plugin, command }) =>
    plugin.manifest.id === selected.pluginId && command.id === selected.commandId)
  const entries = selected ? [] : commands.filter(({ plugin, command }) => {
    const text = searchable(plugin.manifest.name + ' ' + command.name)
    return terms.every(term => text.includes(term))
  })
  useLayoutEffect(() => {
    if (selected) focus.current?.focus()
    else {
      search.current?.focus()
      list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
    }
  }, [selected, index, query, result, error])

  function unchanged() {
    return editor && !editor.isDestroyed && current() && editor.state.doc === snapshot?.doc &&
      editor.state.selection.eq(snapshot.selection)
  }
  const changed = t('A nota ou a seleção mudou. Escolha o trecho e abra o comando novamente.')
  function choose({ plugin, command }: typeof entries[number]) {
    setSelected({ pluginId: plugin.manifest.id, commandId: command.id })
  }
  const preview = useEffectEvent(async (signal: AbortSignal) => {
    try {
      if (!active) throw Error(t('O comando não está disponível. Verifique se o plugin está ativado.'))
      if (!editor || !snapshot) throw Error(t('Abra uma nota para usar este comando.'))
      if (!unchanged()) throw Error(changed)
      const { plugin, command } = active
      const { doc } = snapshot
      const context = pluginTextContext(editor)
      const output = await executePlugin(plugin, command, {
        title, selection: context.selection,
        text: () => doc.textBetween(0, doc.content.size, '\n', node => node.type.name === 'hardBreak' ? '\n' : ''),
      }, signal)
      if (output.type !== 'message' && !editor.isEditable) throw Error(readOnlyMessage)
      if (output.type === 'insertText' && !context.canInsert)
        throw Error(t('Coloque o cursor no texto, sem selecionar um trecho, para inserir o conteúdo.'))
      if (output.type === 'replaceSelection' && !context.canReplace)
        throw Error(t('Selecione um trecho contínuo com a mesma formatação em um único parágrafo.'))
      if (!signal.aborted) setResult(output)
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : t('O comando falhou.'))
    }
  })
  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    // Let a cancelled mount (including a StrictMode replay) finish before running a plugin.
    queueMicrotask(() => { if (!controller.signal.aborted) void preview(controller.signal) })
    return () => controller.abort()
  }, [selected])

  function apply() {
    if (!editor || !active || !result || result.type === 'message') return
    if (!unchanged()) return setError(changed)
    if (!editor.isEditable) return setError(readOnlyMessage)
    if (!applyPluginText(editor, result.type, result.text))
      return setError(t('Esse trecho não aceita a edição proposta. Escolha outra posição na nota.'))
    close()
  }
  const editing = result && result.type !== 'message'
  return <Dialog title={t('Comandos de plugins')} close={close} keepMarkerSelection>
    <div className="plugin-commands">
      {!selected ? <>
        <div className="preference-search">
          <Search size={16} />
          <input type="search" ref={search} placeholder={t('Buscar comando ou plugin')} aria-label={t('Buscar comando ou plugin')}
            value={query} onChange={e => { setQuery(e.target.value); setIndex(0) }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape') { e.preventDefault(); close() }
              if (!entries.length || !editor) return
              if (e.key === 'Enter' && entries[index]) { e.preventDefault(); choose(entries[index]) }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length)
              }
            }} />
        </div>
        {!editor && <p>{t('Abra uma nota para usar os comandos.')}</p>}
        {!entries.length && <p>{query ? t('Nenhum comando encontrado.') : t('Ative um plugin nas preferências.')}</p>}
        <div className="plugin-list" ref={list}>
          {entries.map(({ plugin, command }, i) => <button type="button" key={plugin.manifest.id + ':' + command.id}
            aria-current={index === i} disabled={!editor} onClick={() => choose({ plugin, command })}>
            <span>{command.name}<small>{plugin.manifest.name} · {plugin.bundled ? t('Integrado') : plugin.manifest.id}</small></span>
            <ChevronRight size={16} />
          </button>)}
        </div>
        <button className="plugin-manage" type="button" onClick={manage}><Settings2 /> {t('Gerenciar plugins')}</button>
      </> : <>
        <strong>{active ? active.plugin.manifest.name + ' · ' + active.command.name : t('Comando indisponível')}</strong>
        {error ? <p role="alert" className="danger">{error}</p> : result ? <>
          {editing && <p>{result.type === 'insertText' ? t('Inserir no cursor') : t('Substituir a seleção')} {t('em')} <b>{title}</b></p>}
          <pre dir="auto" tabIndex={0}>{result.text}</pre>
        </> : <p role="status">{t('Executando…')}</p>}
        <div className="dialog-actions">
          <button type="button" className="cancel" ref={focus} onClick={() => {
            if (back) return back()
            setSelected(undefined)
            setResult(undefined)
            setError('')
          }}>{t('Voltar')}</button>
          {editing && !error ? <button type="button" className="primary" onClick={apply}>
            {result.type === 'insertText' ? t('Inserir') : t('Substituir seleção')}
          </button> : <button type="button" className="primary" onClick={close}>{result || error ? t('Concluir') : t('Cancelar')}</button>}
        </div>
      </>}
    </div>
  </Dialog>
}
