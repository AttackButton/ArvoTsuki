import { t } from '../i18n'
import type { TabCountMode } from '../shared/api'

export type TabCountChoice = TabCountMode | 'hidden'

export const tabCountOptions: { value: TabCountChoice; label: string; hint?: string }[] = [
  { value: 'auto', label: t('Automático'), hint: t('Quando as abas não cabem na barra') },
  { value: 'always', label: t('Sempre visível') },
  { value: 'temporary', label: t('Temporário'), hint: t('Por 2 segundos ao abrir ou fechar abas') },
  { value: 'hidden', label: t('Oculto') },
]
