import type { ButtonHTMLAttributes, CSSProperties } from 'react'
import type { TagStyle } from '../shared/api'
import { TagGlyph } from './TagGlyph'
import './page-tags.css'

type TagChipProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tagStyle: TagStyle
  color: string
  label: string
  preview?: boolean
}

export function TagChip({ tagStyle, color, label, children, preview, ...button }: TagChipProps) {
  const appearance = {
    className: 'page-tag',
    'data-tag-style': tagStyle,
    style: { '--tag-color': color } as CSSProperties,
  }
  const content = <><TagGlyph solid={tagStyle !== 'outlined'} /><span>{label}</span>{children}</>
  return preview
    ? <span {...appearance} aria-hidden="true">{content}</span>
    : <button type="button" {...appearance} {...button}>{content}</button>
}
