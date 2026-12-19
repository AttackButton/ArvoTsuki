import { t } from '../i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import type { MathAlign } from '../shared/markdown-math'
import './math.css'

export function MathPreview({ tex, block, align }: { tex: string; block: boolean; align?: MathAlign | null }) {
  const host = useRef<HTMLSpanElement>(null)
  const [invalid, setInvalid] = useState(false)
  useLayoutEffect(() => {
    const el = host.current!
    let active = true
    el.textContent = tex
    setInvalid(false)
    if (tex.trim()) void import('../editor/math-render').then(({ renderMath }) => {
      if (active) setInvalid(!renderMath(el, tex, block))
    }).catch(() => { if (active) setInvalid(true) })
    return () => { active = false }
  }, [tex, block])
  return <span className="math-preview" data-math-align={block && align || undefined} data-invalid={invalid || undefined}>
    <span ref={host} />
    {invalid && <small role="status">{t('Confira a expressão. Você pode guardar o TeX e corrigir depois.')}</small>}
  </span>
}
