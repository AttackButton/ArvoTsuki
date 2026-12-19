import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n'
import { notifyOcrCleared } from '../editor/ocr-events'
import { Dialog } from './Controls'

type Prepare = (signal: AbortSignal, progress: (index: number, total: number) => void,
  committing: (pdfs: boolean) => void) => Promise<number>

type Target = { title: string; clear: Prepare } | { library: () => Promise<void> }

// The same confirmation guards the preferences, search, selection and tree.
// Preparation is cancellable. The final cache transaction is indivisible.
export function ClearOcrDialog({ target, cancel, complete }: {
  target: Target
  cancel(): void
  complete(message: string): void
}) {
  const controller = useRef<AbortController | null>(null)
  const [stage, setStage] = useState<'confirm' | 'prepare' | 'commit' | 'error'>('confirm')
  const [progress, setProgress] = useState('')
  useEffect(() => () => controller.current?.abort(), [])
  function close() {
    if (stage === 'commit') return
    controller.current?.abort()
    cancel()
  }
  async function submit() {
    if (controller.current) return
    const request = controller.current = new AbortController()
    let message = t('Cache de OCR limpo. As notas e os anexos foram preservados.')
    function commit(pdfs: boolean) {
      setStage('commit')
      // Close searches before deleting so an in-flight query cannot
      // immediately start populating the same scope again.
      notifyOcrCleared(pdfs)
    }
    try {
      if ('library' in target) {
        commit(true)
        await target.library()
      } else {
        setStage('prepare')
        const count = await target.clear(request.signal, (index, total) => setProgress(t('{0} de {1}', index, total)), commit)
        message = count ? t('Leituras removidas do cache de OCR · {0}', count) : t('Nenhuma leitura encontrada no cache de OCR.')
      }
      if (!request.signal.aborted) complete(message)
    } catch {
      if (!request.signal.aborted) setStage('error')
    }
  }
  return createPortal(<Dialog title={t('Limpar cache de OCR?')} close={close} keepMarkerSelection>
    <p><strong>{'library' in target ? t('Biblioteca inteira') : target.title}</strong></p>
    <p>{t('As notas, os textos inseridos e os anexos serão preservados. Uma nova busca pode refazer as leituras.')}</p>
    {'clear' in target && <p>{t('O cache é compartilhado. A limpeza também afeta cópias idênticas das imagens ou páginas de PDF em outras notas.')}</p>}
    {stage === 'error' && <p role="alert" className="danger">{t('Não foi possível limpar o cache de OCR.')}
      {'clear' in target && ' ' + t('Confira se os anexos estão acessíveis e se a prévia de PDF está ativada.')}</p>}
    {stage === 'prepare' && <p role="status">{t('Verificando anexos…')} {progress}</p>}
    {stage === 'commit' && <p role="status">{t('Limpar cache de OCR')}…</p>}
    <div className="dialog-actions">
      <button type="button" className="cancel" disabled={stage === 'commit'} data-initial-focus="" onClick={close}>
        {stage === 'error' ? t('Fechar') : t('Cancelar')}
      </button>
      {stage === 'confirm' && <button type="button" className="danger" onClick={submit}>{t('Limpar OCR')}</button>}
    </div>
  </Dialog>, document.body)
}
