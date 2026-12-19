import { Languages } from 'lucide-react'
import { t } from '../i18n'
import { Dialog } from './Controls'

export function QuickGuide({ close, preferences }: { close(): void; preferences(): void }) {
  return <Dialog title={t('Guia rápido')} close={close}>
    <div className="quick-guide">
      <h3>{t('Nova nota')}</h3>
      <p>{t('Selecione um caderno e escolha Nova nota. O {app} salva o texto automaticamente. Confira o estado na barra inferior.')}</p>
      <h3>{t('Links')}</h3>
      <p>{t('Digite [[ e parte do nome de outra nota. Escolha a sugestão para criar um link. Para organizar por assunto, digite # seguido de uma tag.')}</p>
      <h3>{t('Paleta de comandos')}</h3>
      <p>{t('Abra Comandos na barra superior e digite o nome de uma nota, ação ou preferência. Consulte os atalhos em Ferramentas → Atalhos de teclado.')}</p>
      <h3>{t('Backup da biblioteca')}</h3>
      <p>{t('Em Arquivo, escolha Backup da biblioteca e uma pasta em outra unidade. Para recuperar uma nota excluída, abra a Lixeira.')}</p>
    </div>
    <div className="dialog-actions">
      <button type="button" onClick={preferences}><Languages size={16} /> {t('Idioma da interface')}</button>
      <button type="button" className="primary" onClick={close}>{t('Fechar')}</button>
    </div>
  </Dialog>
}
