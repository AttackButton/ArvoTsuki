import { Fragment, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { t } from '../i18n'
import type { OcrListMode, OcrWord } from '../shared/ocr'
import { reviewWords } from '../editor/image-text-checks'
import { imageReviewLines } from '../editor/image-text-lines'
import type { OcrListMarker } from '../shared/ocr-list'
import { numberMarker } from '../editor/number-marker'
import type { ImageTextLevel } from '../editor/image-text-headings'

// The preview owns no rich-text editing state. A click places a plain-text
// caret near the same character even when the title was displayed larger.
function clickOffset(event: MouseEvent<HTMLDivElement>, length: number) {
  const point = document.caretPositionFromPoint(event.clientX, event.clientY)
  const node = point?.offsetNode
  const line = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-start]')
  if (!point || !line || !event.currentTarget.contains(line)) return length
  const range = document.createRange()
  range.selectNodeContents(line)
  range.setEnd(point.offsetNode, point.offset)
  return Math.min(length, Number(line.dataset.start) + range.toString().length)
}

function markerLabel(marker: OcrListMarker) {
  const label = marker.kind === 'orderedList' ? numberMarker(marker.style, marker.start) :
    marker.kind === 'bulletList' ? marker.style === 'disc' ? '•' : marker.prefix.trim() : ''
  const box = marker.checked === undefined ? '' : marker.checked ? '☑' : '☐'
  return [label, box].filter(Boolean).join(' ')
}

export function ImageTextField({ label, value, levels, shade, column, lists, bullet, blankLine, paragraphStarts, onChange, review }: {
  label: string
  value: string
  levels?: ReadonlyMap<number, ImageTextLevel>
  shade: boolean
  column?: number
  lists: OcrListMode
  blankLine: boolean
  bullet?: string
  paragraphStarts?: ReadonlySet<number>
  onChange(text: string): void
  review?: { original: string; words?: OcrWord[]; active?: number; inspect(word: OcrWord, anchor: HTMLElement): void }
}) {
  const [caret, setCaret] = useState<number | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const scroll = useRef(0)
  const height = useRef(0)
  function edit(start: number) {
    if (preview.current) {
      scroll.current = preview.current.scrollTop
      height.current = preview.current.offsetHeight
    }
    setCaret(start)
  }
  useLayoutEffect(() => {
    if (caret !== null && input.current) {
      input.current.focus({ preventScroll: true })
      input.current.setSelectionRange(caret, caret)
      input.current.scrollTop = scroll.current
    } else if (preview.current) preview.current.scrollTop = scroll.current
  }, [caret])
  if (caret !== null) return <textarea ref={input} aria-label={label} value={value} spellCheck={false}
    style={column === undefined ? undefined : { height: height.current }}
    onChange={event => onChange(event.target.value)}
    onBlur={event => {
      scroll.current = event.target.scrollTop
      setCaret(null)
    }}
    onKeyDown={event => {
      if (!event.nativeEvent.isComposing && (event.key === 'Escape' || (event.ctrlKey && event.key === 'Enter'))) {
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.blur()
        requestAnimationFrame(() => preview.current?.focus({ preventScroll: true }))
      }
    }} />
  const lines = imageReviewLines(value, { column, paragraphStarts, blankLine })
  let continuation = false
  const checks = review && reviewWords(review.original, review.words, value)
  let next = 0
  function checkedText(body: string, start: number) {
    if (!review || !checks?.length) return body
    const end = start + body.length
    let cursor = start
    const parts: ReactNode[] = []
    while (next < checks.length && checks[next].from < end) {
      const word = checks[next++]
      // Hidden list prefixes and line breaks are not editable words.
      if (word.from < cursor || word.to > end) continue
      const token = value.slice(word.from, word.to)
      if (!token.trim()) continue
      const label = t('Conferir “{0}”', token)
      parts.push(value.slice(cursor, word.from),
        <span key={word.from} className="ocr-check" role="button" tabIndex={0} aria-label={label}
          aria-expanded={review.active === word.from} title={label}
          onClick={event => {
            event.stopPropagation()
            if (window.getSelection()?.isCollapsed) review.inspect(word, event.currentTarget)
          }}
          onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.stopPropagation()
            review.inspect(word, event.currentTarget)
          }}>{token}</span>)
      cursor = word.to
    }
    if (cursor === start) return body
    parts.push(value.slice(cursor, end))
    return parts
  }
  return <div className="image-text-preview" ref={preview} role="region" tabIndex={0}
    aria-label={column === undefined ? t('Prévia') : label} aria-description={t('Clique no texto para editar.')}
    onClick={event => {
      if (!window.getSelection()?.isCollapsed) return
      edit(clickOffset(event, value.length))
    }}
    onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'F2') {
        event.preventDefault()
        edit(0)
      }
    }}>
    {lines.map(({ line, start, color, index, marker, bullet: eligible, gapAfter }) => {
      const prefix = lists === 'literal' ? 0 : marker?.prefix.length ?? 0
      const body = checkedText(line.slice(prefix), start + prefix)
      const shown = !body ? <br /> : shade ? <mark style={{ backgroundColor: 'light-dark(' + color +
        ', oklch(from ' + color + ' .38 min(c, .08) h))' }}>{body}</mark> : body
      const generated = bullet && eligible
      continuation = !!generated || (continuation && !!line.trim() && !marker)
      return <Fragment key={index}>
        {continuation || (marker && lists === 'native')
        ? <div className="image-text-item">
            <span data-start={start}>{generated ? bullet : marker && markerLabel(marker)}</span>
            <span data-start={start + prefix} data-level={levels?.get(index)}>{shown}</span>
          </div>
        : <div data-start={start + prefix} data-level={levels?.get(index)}>{shown}</div>}
        {gapAfter && <div data-start={start + line.length}><br /></div>}
      </Fragment>
    })}
  </div>
}
