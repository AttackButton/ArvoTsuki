import { t } from '../../i18n'
export const calendarOptions = [
  { id: 'sunday', label: t('Começar a semana no domingo'), default: false },
  { id: 'weekends', label: t('Destacar fins de semana'), default: true },
  { id: 'created', label: t('Incluir notas por data de criação'), default: true },
  { id: 'dots', label: t('Marcar dias com notas'), default: true },
]
