import { getLanguage, t } from '../i18n'
import { useId, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { autoRenumberFollowing, renumberFromItem } from '../editor/lists'
import { MAX_ORDINAL_INPUT, numberMarker, parseOrdinalInput } from '../editor/number-marker'
import { NUMBER_STYLES, type NumberStyle } from '../shared/list-format'
import { Dialog } from './Controls'

export function OrdinalDialog({ editor, value, style, applyToFollowing, remember, close }: {
  editor: Editor
  value: number
  style: NumberStyle
  applyToFollowing: boolean
  remember: (applyToFollowing: boolean) => void
  close: () => void
}) {
  const [text, setText] = useState(String(value))
  const [format, setFormat] = useState<NumberStyle | ''>('')
  const [following, setFollowing] = useState(applyToFollowing)
  const [error, setError] = useState('')
  const id = useId()
  const ordinal = parseOrdinalInput(text, format || style, !!format)
  const chosenStyle = format || ordinal?.style
  const message = !ordinal
    ? t('Informe um marcador válido ou uma posição entre 1 e {0}.', MAX_ORDINAL_INPUT.toLocaleString(getLanguage()))
    : error
  return (
    <Dialog title={t('Alterar marcador numérico')} close={close}>
      <form className="ordinal-form" onSubmit={event => {
        event.preventDefault()
        if (!ordinal) return
        if (!renumberFromItem(editor, ordinal.value, chosenStyle, following)) {
          setError(t('Não foi possível alterar o marcador deste item.'))
          return
        }
        if (following !== applyToFollowing) remember(following)
        close()
      }}>
        <label>{t('Marcador')}<input type="text" value={text} spellCheck={false} autoComplete="off"
            aria-describedby={id + '-hint' + (message ? ' ' + id + '-error' : '')}
            aria-invalid={!ordinal} onChange={event => { setText(event.target.value); setError('') }} />
        </label>
        <p id={id + '-hint'}>{t('Use letras ou romanos, como')} <code>a</code>, <code>vii</code> {t('ou')} <code>III</code>{t('. No modo automático,')} <code>8</code> {t('mantém o formato atual e')} <code>8.</code> {t('escolhe o decimal.')}</p>
        <label>{t('Formato')}<select value={format} onChange={event => { setFormat(event.target.value as NumberStyle | ''); setError('') }}>
            <option value="">{t('Detectar pelo marcador')}</option>
            {Object.entries(NUMBER_STYLES).map(([key, example]) =>
              <option key={key} value={key}>{example}</option>)}
          </select>
        </label>
        {message && <p id={id + '-error'} className="ordinal-error" role="alert">{message}</p>}
        {ordinal && <p className="ordinal-preview">{t('Prévia do marcador')}<output aria-label={t('Prévia do marcador')}>{numberMarker(chosenStyle ?? style, ordinal.value)}</output>
        </p>}
        <label className="pref-check">
          <input type="checkbox" checked={following} aria-describedby={id + '-following'}
            onChange={event => setFollowing(event.target.checked)} />
          {t('Aplicar o formato e a contagem aos itens numerados seguintes')}</label>
        <p id={id + '-following'}>{following
          ? t('Os próximos itens numerados do mesmo nível passam a usar o formato escolhido. A contagem pula bullets e tarefas sem número.')
          : autoRenumberFollowing(editor.state)
            ? t('A contagem continua nos itens seguintes do mesmo nível e formato, até a primeira interrupção.')
            : t('A nova contagem se aplica apenas a este item.')}</p>
        <div className="dialog-actions">
          <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
          <button type="submit" className="primary" disabled={!ordinal}>{t('Aplicar')}</button>
        </div>
      </form>
    </Dialog>
  )
}
