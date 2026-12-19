import { t } from '../../i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import { renderMath } from '../../editor/math-render'

export default function Formula({ text, small }: { text: string; small?: boolean }) {
  const host = useRef<HTMLSpanElement>(null)
  const [invalid, setInvalid] = useState(false)
  useLayoutEffect(() => {
    setInvalid(!renderMath(host.current!, text, !small))
  }, [text, small])
  return <span className="property-equation">
    <span ref={host} />
    {!small && invalid && <small role="status">{t('Confira a expressão. O texto original será mantido.')}</small>}
  </span>
}
