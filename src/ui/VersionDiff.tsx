import { t } from '../i18n'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, Check } from 'lucide-react'
import { compareVersions, type DiffLine } from '../editor/version-diff'
import './version-diff.css'

function Skipped({ count }: { count: number }) {
  if (!count) return null
  return <div className="version-diff-gap">{count} {count === 1 ? t('linha sem alteração') : t('linhas sem alteração')}</div>
}

function DiffRow({ line }: { line: DiffLine }) {
  const label = line.kind === 'added' ? t('Adicionada na nota atual') :
    line.kind === 'removed' ? t('Removida da versão') : t('Sem alteração')
  const location = [line.before && t('Versão, linha {0}', line.before), line.after && t('Nota atual, linha {0}', line.after)]
    .filter(Boolean).join(' · ')
  return <div className="version-diff-line" data-kind={line.kind} role="listitem" aria-label={label + ' · ' + location}>
    <span className="version-diff-number" aria-hidden="true" title={location}>{line.before}</span>
    <span className="version-diff-number" aria-hidden="true" title={location}>{line.after}</span>
    <span className="version-diff-sign" aria-hidden="true">{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ''}</span>
    <span className="version-diff-text">{line.parts?.map(({ changed, text }, index) =>
      changed ? <mark key={index}>{text}</mark> : text) ?? line.text}
      {line.ending && <small>{line.ending}</small>}
    </span>
  </div>
}

export function VersionDiff({ before, after }: { before: string; after: string }) {
  const comparison = useMemo(() => compareVersions(before, after), [before, after])
  const [active, setActive] = useState(0)
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    setActive(0)
    if (scroll.current) scroll.current.scrollTop = 0
  }, [comparison])

  if (!comparison) return <div className="version-diff-message" role="status">
    {t('O texto é extenso demais para a comparação automática. Abra a aba Markdown para consultar a versão completa.')}</div>
  const { added, removed, sections, trailing } = comparison
  if (!sections.length) return <div className="version-diff-message" role="status">
    <Check aria-hidden="true" /> {t('Esta versão tem o mesmo conteúdo da nota atual.')}</div>

  function goTo(index: number) {
    const target = scroll.current?.querySelector<HTMLElement>('[data-section="' + index + '"]')
    if (!scroll.current || !target) return
    setActive(index)
    scroll.current.scrollTop = target.offsetTop
  }

  return <div className="version-diff">
    <div className="version-diff-summary">
      <span>{t('Versão')} <ArrowRight aria-label={t('para')} /> {t('Nota atual')}</span>
      <span className="version-diff-removed">−{removed} {removed === 1 ? t('removida') : t('removidas')}</span>
      <span className="version-diff-added">+{added} {added === 1 ? t('adicionada') : t('adicionadas')}</span>
      {sections.length > 1 && <div className="version-diff-jump">
        <output aria-label={t('Trecho com alterações')}>{active + 1} {t('de {0}', sections.length)}</output>
        <button type="button" title={t('Trecho anterior')} aria-label={t('Trecho anterior')} disabled={!active}
          onClick={() => goTo(active - 1)}><ArrowUp /></button>
        <button type="button" title={t('Próximo trecho')} aria-label={t('Próximo trecho')} disabled={active === sections.length - 1}
          onClick={() => goTo(active + 1)}><ArrowDown /></button>
      </div>}
    </div>
    <div className="version-diff-scroll" role="region" aria-label={t('Comparação com a nota atual')} tabIndex={0} ref={scroll}>
      {sections.map(({ skipped, lines }, index) => <div key={index}>
        <Skipped count={skipped} />
        <div data-section={index} role="list" aria-label={t('Trecho {0}', (index + 1))}
          aria-current={sections.length > 1 && active === index ? 'true' : undefined}>
          {lines.map((line, n) => <DiffRow key={n} line={line} />)}
        </div>
      </div>)}
      <Skipped count={trailing} />
    </div>
  </div>
}
