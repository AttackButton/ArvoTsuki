import { t } from '../i18n'
import { useMemo, useRef, useState } from 'react'
import { AlignCenter, ChartSpline, Check, Copy, Minus, Pencil, Pipette, Plus, RotateCcw, Sigma, TextCursorInput } from 'lucide-react'
import type { MathDraft, MathFormat } from '../editor/math-commands'
import { graphFunction } from '../editor/math-function'
import { validTex } from '../shared/markdown-math'
import { cellTextTone } from '../shared/cell-color'
import { Dialog, MenuItem, Tool } from './Controls'
import { MathPreview } from './MathPreview'

const snippets = [
  [t('Fração'), 'a⁄b', '\\frac{a}{b}', 'a', 6],
  [t('Raiz'), '√', '\\sqrt{x}', 'x', 6],
  [t('Potência'), 'x²', 'x^{2}', 'x', 0],
  [t('Índice'), 'xₙ', 'x_{n}', 'x', 0],
  [t('Somatório'), '∑', '\\sum_{i=1}^{n} x_i', 'n', 12],
  [t('Integral'), '∫', '\\int_{a}^{b} f(x)\\,dx', 'a', 6],
  [t('Matriz'), '▦', '\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}', 'a', 15],
  [t('Onda'), '∿', 'y = A\\sin(x-t)', 'A', 4, true],
] as const

interface Props {
  draft: MathDraft
  readOnly: boolean
  close(): void
  save(tex: string, block: boolean, graph: string | null, appearance: Pick<MathDraft, 'align' | 'background'>): void
  copy(tex: string): Promise<void>
}

const sizes = [[50, '½×'], [100, '1×'], [150, '1,5×'], [200, '2×'], [400, '4×']] as const
const alignments = [
  ['left', t('Alinhar fórmula à esquerda')],
  ['center-left', t('Alinhar fórmula ao centro-esquerda')],
  [null, t('Centralizar fórmula')],
  ['center-right', t('Alinhar fórmula ao centro-direita')],
  ['right', t('Alinhar fórmula à direita')],
] as const

function MathAlignment({ value, change }: { value: MathDraft['align']; change(align: MathDraft['align']): void }) {
  return <div className="math-size math-alignment" role="group" aria-label={t('Alinhamento da fórmula')}>
    <span>{t('Alinhamento')}</span>
    {alignments.map(([align, label], index) => {
      const x = 2 + index * 3
      return <Tool key={label} label={label} active={value === align} onClick={() => change(align)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
          <path d={`M2 4h20 M${x} 9h8 M2 14h20 M${x} 19h8`} />
        </svg>
      </Tool>
    })}
  </div>
}

const fills = [[t('Branco'), '#ffffff'], [t('Amarelo'), '#ffecad'], [t('Verde'), '#b9efde'], [t('Lavanda'), '#ded7ff'], [t('Azul escuro'), '#24364e']] as const

function MathBackground({ value, change }: { value: string | null; change(color: string | null): void }) {
  return <div className="math-background" role="group" aria-label={t('Cor de fundo da fórmula')}>
    <span>{t('Fundo')}</span>
    {fills.map(([name, color]) => <button type="button" key={color} aria-label={name} title={name}
      aria-pressed={value?.toLowerCase() === color} className="math-swatch" style={{ backgroundColor: color }}
      onMouseDown={e => e.preventDefault()} onClick={() => change(color)} />)}
    <label className="tool" title={t('Escolher outra cor de fundo')}>
      <Pipette />
      <input type="color" aria-label={t('Escolher outra cor de fundo')} value={value ?? '#ded7ff'}
        onChange={e => change(e.target.value)} />
    </label>
    <Tool label={t('Restaurar fundo padrão')} disabled={!value} onClick={() => change(null)}><RotateCcw /></Tool>
  </div>
}

export function MathMenu({ draft, readOnly, activate, copy, format }: {
  draft: MathDraft
  readOnly: boolean
  activate(action: 'edit' | 'toggle'): void
  copy(): void
  format(options: MathFormat): void
}) {
  const size = draft.size ?? 100
  return <>
    <MenuItem label={readOnly ? t('Ver fórmula…') : t('Editar fórmula…')} icon={readOnly ? <Sigma /> : <Pencil />}
      shortcut="Enter" onClick={() => activate('edit')} />
    {!readOnly && <MenuItem label={draft.block ? t('Converter em linha') : t('Converter em bloco')}
      icon={draft.block ? <TextCursorInput /> : <AlignCenter />} disabled={!draft.allowBlock}
      title={!draft.allowBlock ? t('Use um parágrafo fora de títulos, listas e tabelas.') : undefined}
      onClick={() => activate('toggle')} />}
    <MenuItem label={t('Copiar TeX')} icon={<Copy />} onClick={copy} />
    {!readOnly && draft.block && <>
      <hr />
      <div className="math-size" role="group" aria-label={t('Tamanho da fórmula')}>
        <span>{t('Tamanho')}</span>
        <Tool label={t('Diminuir fórmula')} disabled={size <= 50} onClick={() => format({ size: Math.max(50, size - 10) })}><Minus /></Tool>
        <output>{size}%</output>
        <Tool label={t('Aumentar fórmula')} disabled={size >= 400} onClick={() => format({ size: Math.min(400, size + 10) })}><Plus /></Tool>
        <Tool label={t('Restaurar tamanho da fórmula')} hint={t('Restaurar tamanho da fórmula (100%)')}
          disabled={size === 100} onClick={() => format({ size: 100 })}><RotateCcw /></Tool>
      </div>
      <div className="math-presets" role="group" aria-label={t('Tamanhos rápidos')}>
        {sizes.map(([percent, label]) => <Tool key={percent} label={label} hint={t('Usar {0}% do tamanho original', percent)}
          active={size === percent} onClick={() => format({ size: percent })}>{label}</Tool>)}
      </div>
      <MathAlignment value={draft.align} change={align => format({ align })} />
    </>}
    {!readOnly && <MathBackground value={draft.background} change={background => format({ background })} />}
  </>
}

export function MathDialog({ draft, readOnly, close, save, copy }: Props) {
  const [tex, setTex] = useState(draft.tex)
  const [block, setBlock] = useState(draft.block)
  const [plot, setPlot] = useState(!!draft.graph)
  const [align, setAlign] = useState(draft.align)
  const [background, setBackground] = useState(draft.background)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const plottable = useMemo(() => !!graphFunction(tex), [tex])
  const multi = /[\r\n]/.test(tex)
  const hasComment = multi && /(^|[^\\])(?:\\\\)*%/.test(tex)
  const canSave = validTex(tex, block)
  function submit() {
    if (!canSave || readOnly) return
    try {
      save(tex, block, plot && plottable ? draft.graph ?? '{}' : null, { align, background })
    } catch (e) { setError((e as Error).message) }
  }
  function replace(start: number, end: number, text: string, select: number, length: number) {
    const field = input.current!
    if (tex.length + text.length - (end - start) > field.maxLength) return
    field.focus()
    field.setRangeText(text, start, end)
    field.setSelectionRange(start + select, start + select + length)
    setTex(field.value)
    setCopied(false)
    setError('')
  }
  function snippet([, , text, sample, pos, graph]: typeof snippets[number]) {
    const { selectionStart: start, selectionEnd: end } = input.current!
    const fill = tex.slice(start, end) || sample
    replace(start, end, text.slice(0, pos) + fill + text.slice(pos + sample.length), pos, fill.length)
    if (graph && draft.allowBlock && start === 0 && end === tex.length) {
      setBlock(true)
      setPlot(true)
    }
  }

  return <Dialog title={readOnly ? t('Fórmula') : draft.editing ? t('Editar fórmula') : t('Inserir fórmula')} close={close}>
    <div className="math-dialog">
      {!readOnly && <div className="math-format" role="group" aria-label={t('Posição da fórmula')}>
        <button aria-pressed={!block} disabled={hasComment} onClick={() => {
          if (multi) {
            setTex(tex.replace(/\r\n?|\n/g, ' '))
            setCopied(false)
          }
          setBlock(false)
        }}>{t('No texto')}</button>
        <button aria-pressed={block} disabled={!draft.allowBlock} onClick={() => setBlock(true)}>{t('Em bloco')}</button>
      </div>}
      <div className="math-view" aria-label={t('Prévia da fórmula')} data-fill={background ?? undefined}
        style={background ? { backgroundColor: background, color: cellTextTone(background) === 'light' ? 'white' : 'black' } : undefined}>
        {tex.trim() ? <MathPreview tex={tex} block={block} align={align} /> : <span>{t('A prévia aparece enquanto você escreve.')}</span>}
      </div>
      <div className="math-code-heading">
        <label htmlFor="formula-tex">{t('Código TeX')}</label>
        <button disabled={!tex} onClick={() => void copy(tex).then(() => setCopied(true), e => setError(String(e)))}>
          {copied ? <Check /> : <Copy />}{copied ? t('Copiado') : t('Copiar TeX')}
        </button>
      </div>
      <textarea ref={input} id="formula-tex" spellCheck={false} maxLength={32768} readOnly={readOnly}
        rows={block ? 4 : 2} value={tex} placeholder={t('Ex.  x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}')}
        onChange={e => {
          setTex(e.target.value)
          if (draft.allowBlock && /[\r\n]/.test(e.target.value)) setBlock(true)
          setCopied(false)
          setError('')
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || readOnly) return
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || !block && !event.shiftKey)) {
            event.preventDefault()
            submit()
          }
          if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
          const { selectionStart: start, selectionEnd: end } = event.currentTarget
          const match = /(?:^|[\s=+\-(])([\p{L}\d]+)\/([\p{L}\d]+)$/u.exec(tex.slice(0, start))
          if (match && start === end) {
            event.preventDefault()
            const fraction = '\\frac{' + match[1] + '}{' + match[2] + '}'
            replace(start - match[1].length - match[2].length - 1, end, fraction, fraction.length, 0)
          }
        }} data-initial-focus />
      {!readOnly && <>
        <div className="math-snippets" role="group" aria-label={t('Estruturas matemáticas')}>
          {snippets.map(item => <button key={item[0]} aria-label={item[0]} title={item[0]}
            onMouseDown={e => e.preventDefault()} onClick={() => snippet(item)}>{item[1]}</button>)}
        </div>
        {block && <MathAlignment value={align} change={setAlign} />}
        <MathBackground value={background} change={setBackground} />
        {draft.allowBlock && plottable && <label className="math-with-graph">
          <input type="checkbox" checked={plot && block} onChange={e => {
            setPlot(e.target.checked)
            if (e.target.checked) setBlock(true)
          }} />
          <ChartSpline /> {t('Mostrar gráfico em bloco')}</label>}
        <p className="math-tip">{!draft.allowBlock ? t('Use uma única linha neste trecho. Blocos precisam de um parágrafo próprio.') :
          draft.graph && (!plottable || !plot) ? t('Ao salvar, o gráfico e seus ajustes serão removidos.') :
          hasComment ? t('Revise os comentários com % antes de juntar as linhas.') :
          multi ? t('A opção No texto troca as quebras de linha do código por espaços.') :
          !block && plot ? t('O gráfico ficará guardado até você voltar ao formato em bloco.') :
            t('Escreva sem $. Tab após a/b cria uma fração. Ctrl+Enter confirma.')}</p>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button onClick={close}>{readOnly ? t('Concluir') : t('Cancelar')}</button>
        {!readOnly && <button className="primary" disabled={!canSave} onClick={submit}>
          {draft.editing ? t('Salvar fórmula') : t('Inserir fórmula')}
        </button>}
      </div>
    </div>
  </Dialog>
}
