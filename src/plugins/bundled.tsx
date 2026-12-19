import { displayName } from '../shared/branding'
import { getLanguage, plural, t } from '../i18n'
import { useEffect, useState, type ComponentType } from 'react'
import type { Editor } from '@tiptap/core'
import type { PluginInput, PluginPackage, PluginResult, PluginValues } from '../shared/plugins'

import type { SidebarContribution } from './sidebar'
import { calendar } from './calendar/plugin'
import { properties } from './properties/plugin'
import type { HeaderProps } from './properties/PropertyHeader'

export interface BundledPlugin extends PluginPackage {
  enabledByDefault: boolean
  sidebar?: SidebarContribution
  header?: { Panel: ComponentType<HeaderProps>; access: string }
  run?: (input: PluginInput) => PluginResult
  Status?: ComponentType<{ editor: Editor | null; settings: PluginValues }>
}

const segmenter = new Intl.Segmenter(getLanguage(), { granularity: 'word' })
function words(text: string) {
  const language = getLanguage()
  if (language !== 'zh-Hans' && language !== 'ja') return text.match(/\S+/gu)?.length ?? 0
  let count = 0
  for (const part of segmenter.segment(text)) if (part.isWordLike) count++
  return count
}
const wordLabel = (n: number) => plural(n, '{0} palavra', '{0} palavras')

function ReadingStatus({ editor, settings }: { editor: Editor | null; settings: PluginValues }) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!editor) return setCount(0)
    let timer: ReturnType<typeof setTimeout>
    const update = () => {
      const { doc } = editor.state
      setCount(words(doc.textBetween(0, doc.content.size, ' ', node => node.type.name === 'hardBreak' ? ' ' : '')))
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(update, 180)
    }
    update()
    editor.on('update', schedule)
    return () => {
      clearTimeout(timer)
      editor.off('update', schedule)
    }
  }, [editor])
  return <>
    <span className="status-divider" />
    <span>{wordLabel(count)}{settings.time && ' · ' + t('{0} min', Math.ceil(count / Number(settings.speed)))}</span>
  </>
}

const reading: BundledPlugin = {
  fingerprint: 'builtin',
  enabledByDefault: true,
  manifest: {
    id: 'notarium-reading', name: t('Estatísticas de leitura'), author: displayName, apiVersion: 1, version: '1.0.0',
    description: t('Conta palavras no rodapé e calcula o tempo de leitura da nota ou da seleção.'),
    permissions: ['note.read', 'selection.read'],
    settings: [
      { id: 'time', label: t('Mostrar tempo de leitura no rodapé'), default: false },
      { id: 'speed', label: t('Palavras por minuto'), default: 220, min: 50, max: 1000 },
    ],
    commands: [{ id: 'count', name: t('Contar palavras e caracteres') }],
  },
  Status: ReadingStatus,
  run({ text, selection, settings }) {
    const content = selection || text || ''
    const count = words(content)
    const chars = Array.from(content).length
    return { type: 'message', text: [
      selection ? t('Texto selecionado') : t('Nota inteira'),
      wordLabel(count), plural(chars, '{0} caractere', '{0} caracteres'),
      t('{0} min de leitura', Math.ceil(count / Number(settings.speed))),
    ].join('\n') }
  },
}

const templates: BundledPlugin = {
  fingerprint: 'builtin',
  enabledByDefault: true,
  manifest: {
    id: 'notarium-templates', name: t('Modelos rápidos'), author: displayName, apiVersion: 1, version: '1.0.0',
    description: t('Insere a data, a hora ou uma pauta de reunião na posição do cursor.'),
    permissions: ['editor.write'],
    settings: [{ id: 'team', label: t('Nome da equipe'), default: t('Equipe') }],
    commands: [
      { id: 'date', name: t('Inserir data e hora'), template: '{{date}} · {{time}}' },
      { id: 'meeting', name: t('Inserir pauta de reunião'),
        template: t('{{settings.team}} · {{date}}\n\nParticipantes\n\nPauta\n\nDecisões\n\nPróximos passos') },
    ],
  },
}

export const bundledPlugins = [reading, templates, calendar, properties]
