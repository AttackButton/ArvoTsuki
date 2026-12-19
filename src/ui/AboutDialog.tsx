import { author, license, version } from '../../package.json'
import agpl from '../../LICENSE?raw'
import creativeCommons from '../../LICENSES/CC-BY-SA-4.0.txt?raw'
import { t } from '../i18n'
import { Dialog } from './Controls'

export function AboutDialog({ close }: { close(): void }) {
  const licenses = [
    { label: t('Código do aplicativo'), name: license, text: agpl },
    { label: t('Guias originais'), name: 'CC BY-SA 4.0', text: creativeCommons },
  ]
  return <Dialog title={t('Sobre o {app}')} close={close}>
    <div className="about-content">
      <div className="about-version">
        <span className="brand-icon" aria-hidden="true" />
        <div>
          <strong>{t('Versão')} {version}</strong>
          <div>© 2026 {author}</div>
        </div>
      </div>
      <p>{t('Você pode modificar e redistribuir o {app} nos termos da GNU AGPL versão 3 ou posterior. O programa é fornecido sem garantia, nos limites da lei.')}</p>
      <h3>{t('Licenças e créditos')}</h3>
      {licenses.map(({ label, name, text }) => (
        <details key={name} name="about-notices">
          <summary>{label} · {name}</summary>
          <pre role="region" aria-label={name} tabIndex={0} lang="en">{text}</pre>
        </details>
      ))}
      <details name="about-notices">
        <summary>{t('Créditos de terceiros')}</summary>
        <p>Electron · Chromium · React · Tiptap · Lucide · Inter · KaTeX · PDF.js · Tesseract.js</p>
        <p>{t('Na pasta de instalação, consulte {0} para ver os créditos e as licenças dos componentes de terceiros.', 'resources/notices')}</p>
        <p>{t('Os avisos do Electron e do Chromium ficam ao lado do executável, em {0} e {1}.', 'LICENSE.electron.txt', 'LICENSES.chromium.html')}</p>
      </details>
    </div>
    <div className="dialog-actions">
      <button type="button" className="primary" onClick={close}>{t('Fechar')}</button>
    </div>
  </Dialog>
}
