import { displayName } from '../../shared/branding'
import { t } from '../../i18n'
import { CalendarDays } from 'lucide-react'
import type { BundledPlugin } from '../bundled'
import { CalendarPanel } from './CalendarPanel'
import { calendarOptions } from './options'

export const calendar: BundledPlugin = {
  fingerprint: 'builtin',
  enabledByDefault: true,
  manifest: {
    id: 'notarium-calendar', name: t('Calendário'), author: displayName, apiVersion: 1, version: '1.0.0',
    description: t('Consulte as notas de cada dia e crie ou vincule notas pelo calendário ao lado da Lixeira.'),
    permissions: [], commands: [],
    settings: [
      { id: 'expanded', label: t('Mostrar calendário no painel de cadernos'), default: false },
      ...calendarOptions,
    ],
  },
  sidebar: {
    Icon: CalendarDays, Panel: CalendarPanel,
    access: t('Listar nomes, caminhos e datas das notas. Criar notas e alterar vínculos de data a seu pedido.'),
  },
}
