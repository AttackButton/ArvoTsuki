import { useRef, useState } from 'react'
import type { EditorView } from '@tiptap/pm/view'
import { t } from '../i18n'
import { formatMediaTime, parseMediaTime } from '../shared/web-media'
import type { MediaOccurrence } from '../editor/media-actions'
import { commitYoutubeStart } from '../editor/youtube-start'
import { Dialog } from './Controls'

export function YoutubeStartDialog({ view, card, close }: { view: EditorView; card: MediaOccurrence; close(): void }) {
  const input = useRef<HTMLInputElement>(null)
  const [time, setTime] = useState(() => formatMediaTime(card.node.attrs.start))
  const [resume, setResume] = useState(card.node.attrs.resume !== false)
  const [error, setError] = useState('')
  const seconds = parseMediaTime(time, true)

  function apply() {
    if (seconds === undefined) {
      setError(t('Informe os segundos ou use mm:ss ou h:mm:ss.'))
      input.current?.select()
      return
    }
    if (!commitYoutubeStart(view, card, seconds, resume)) {
      setError(t('O objeto mudou. Feche e abra o ajuste novamente.'))
      return
    }
    close()
  }

  return <Dialog title={t('Editar início do vídeo')} close={close} keepMarkerSelection>
    <form className="youtube-start-form" onSubmit={event => { event.preventDefault(); apply() }}>
      <div className="youtube-start-fields">
        <label>{t('Instante do link')}
          <input ref={input} value={time} placeholder="3:11" aria-describedby="youtube-time-format"
            onChange={event => { setTime(event.target.value); setError('') }} />
        </label>
        <button type="button" onClick={() => {
          setTime('0:00')
          setResume(false)
          setError('')
        }}>{t('Sempre do início')}</button>
      </div>
      <p id="youtube-time-format" className="pref-note">{t('Use segundos, mm:ss ou h:mm:ss.')}</p>
      <label className="pref-check">
        <input type="checkbox" checked={resume} onChange={event => setResume(event.target.checked)} />
        {t('Retomar de onde parei')}
      </label>
      <p className="pref-note" aria-live="polite">{seconds != null && (resume
        ? t('Sem progresso salvo, o vídeo começa em {0}.', formatMediaTime(seconds))
        : t('O vídeo sempre começa em {0} ao abrir este cartão.', formatMediaTime(seconds)))}</p>
      {error && <p className="danger" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary">{t('Salvar')}</button>
      </div>
    </form>
  </Dialog>
}
