import { t } from '../i18n'
import { ArrowDownAZ, ArrowDownZA } from 'lucide-react'
import { Tool } from './Controls'

export function AlphabeticalOrder({ descending, toggle }: { descending: boolean; toggle(): void }) {
  const Sort = descending ? ArrowDownZA : ArrowDownAZ
  return <Tool label={descending ? t('Ordenar de A a Z') : t('Ordenar de Z a A')}
    hint={descending ? t('Ordem atual Z → A') : t('Ordem atual A → Z')} onClick={toggle}><Sort /></Tool>
}
