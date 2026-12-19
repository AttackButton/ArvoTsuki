import { t } from '../i18n'
import type { Node as PMNode } from '@tiptap/pm/model'
import { webImageFormatHint } from '../shared/animated-image'
import { avKind } from '../shared/av-media'
import { documentFormat } from '../shared/document-file'
import { compareNames } from '../shared/sorting'
import { webAddress } from '../shared/web-links'
import type { OutlineRow } from './moved-outline-blocks'

type Line = Pick<OutlineRow, 'node' | 'headCount'>
type NodeTest = (node: PMNode) => boolean

const hasCheckbox: NodeTest = node => node.type.name === 'taskItem' || node.attrs.taskChecked != null

function imageFormat(node: PMNode) {
  if (node.type.name !== 'image') return
  const src = node.attrs.src
  const url = webAddress(src)
  return url ? webImageFormatHint(url) : /\.(gif|webp)$/i.exec(src)?.[1].toLowerCase()
}

function grouping<const K extends string>(key: K, label: string, matches: NodeTest) {
  return [
    { value: `${key}-first`, label: t('{0} no topo', label), first: true, matches },
    { value: `${key}-last`, label: t('{0} no fim', label), first: false, matches },
  ] as const
}

export const lineSortOptions = [
  { value: 'alphabetical', label: t('Alfabética (A–Z)') },
  { value: 'alphabetical-desc', label: t('Alfabética (Z–A)') },
  { value: 'uppercase-first', label: t('Inicial maiúscula no topo') },
  { value: 'shortest', label: t('Mais curtas primeiro') },
  { value: 'longest', label: t('Mais longas primeiro') },
  { value: 'date-asc', label: t('Data no texto (mais antigas primeiro)') },
  { value: 'date-desc', label: t('Data no texto (mais recentes primeiro)') },
  { value: 'reverse', label: t('Inverter a ordem atual') },
  ...grouping('checkbox', t('Linhas com caixa de tarefa'), hasCheckbox),
  { value: 'checkbox-alphabetical', label: t('Ordenar só as linhas com caixa de tarefa (A–Z)') },
  ...grouping('image', t('Linhas com imagem'), node => node.type.name === 'image'),
  ...grouping('gif', t('Linhas com GIF'), node => imageFormat(node) === 'gif'),
  ...grouping('webp', t('Linhas com WebP'), node => imageFormat(node) === 'webp'),
  ...grouping('video', t('Linhas com vídeo'), node => node.type.name === 'youtubeCard' ||
    (node.type.name === 'mediaFile' && avKind(node.attrs.src) === 'video')),
  ...grouping('audio', t('Linhas com áudio'), node => node.type.name === 'mediaFile' && avKind(node.attrs.src) === 'audio'),
  ...grouping('document', t('Linhas com documento'), node => node.type.name === 'documentFile'),
  ...grouping('pdf', t('Linhas com PDF'), node => node.type.name === 'documentFile' && documentFormat(node.attrs.src) === 'pdf'),
  ...grouping('txt', t('Linhas com TXT'), node => node.type.name === 'documentFile' && documentFormat(node.attrs.src) === 'txt'),
  ...grouping('md', t('Linhas com Markdown'), node => node.type.name === 'documentFile' && documentFormat(node.attrs.src) === 'md'),
  { value: 'shuffle', label: t('Embaralhar linhas') },
] as const

export type LineSortCriterion = typeof lineSortOptions[number]['value']

// The required paragraph and its block media can represent one line.
// The rest of a list item's children are separate outline rows.
function headNodes(line: Line): readonly PMNode[] {
  return line.headCount ? line.node.content.content.slice(0, line.headCount) : [line.node]
}

function matchesLine(line: Line, matches: NodeTest) {
  const contains = (node: PMNode): boolean => matches(node) || node.content.content.some(contains)
  return line.headCount ? matches(line.node) || headNodes(line).some(contains) : contains(line.node)
}

function lineText(line: Line) {
  const leafText = (node: PMNode): string => node.attrs.name || node.attrs.alt || node.attrs.title || ''
  return headNodes(line).map(node => node.isLeaf ? leafText(node) :
    node.textBetween(0, node.content.size, ' ', leafText)).join('')
}

const graphemes = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' })
function visibleLength(text: string) {
  let length = 0
  for (const _ of graphemes.segment(text)) length++
  return length
}

function firstWrittenDate(text: string) {
  const dates = /(?<!\d)(?:(\d{4}-\d{2}-\d{2})|(\d{1,2})\/(\d{1,2})\/(\d{4}))(?!\d)/g
  for (const [, iso, day, month, year] of text.matchAll(dates)) {
    const date = iso ?? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
    const time = Date.parse(date + 'T00:00:00Z')
    // Date.parse can normalize February 30 to March. Only accept the requested calendar day.
    if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date) return time
  }
}

export function sortLines<T extends Line>(lines: readonly T[], criterion: LineSortCriterion): T[] {
  if (criterion === 'reverse') return [...lines].reverse()
  if (criterion === 'shuffle') {
    const shuffled = [...lines]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      const other = shuffled[j]
      shuffled[j] = shuffled[i]
      shuffled[i] = other
    }
    return shuffled
  }
  const option = lineSortOptions.find(option => option.value === criterion)
  if (option && 'matches' in option) {
    const matching: T[] = [], other: T[] = []
    for (const line of lines) {
      const group = matchesLine(line, option.matches) ? matching : other
      group.push(line)
    }
    return option.first ? matching.concat(other) : other.concat(matching)
  }
  if (criterion === 'checkbox-alphabetical') {
    const positions = lines.map(line => matchesLine(line, hasCheckbox))
    const tasks = sortLines(lines.filter((_line, i) => positions[i]), 'alphabetical')
    let next = 0
    return lines.map((line, i) => positions[i] ? tasks[next++] : line)
  }
  if (criterion === 'date-asc' || criterion === 'date-desc') {
    const dated: { line: T; time: number }[] = [], undated: T[] = []
    for (const line of lines) {
      const time = firstWrittenDate(lineText(line))
      if (time === undefined) undated.push(line)
      else dated.push({ line, time })
    }
    const direction = criterion === 'date-asc' ? 1 : -1
    return dated.sort((a, b) => direction * (a.time - b.time)).map(entry => entry.line).concat(undated)
  }
  if (criterion === 'shortest' || criterion === 'longest') {
    const lengths = lines.map(line => ({ line, length: visibleLength(lineText(line)) }))
    const direction = criterion === 'shortest' ? 1 : -1
    return lengths.sort((a, b) => direction * (a.length - b.length)).map(entry => entry.line)
  }
  if (criterion === 'uppercase-first') {
    const uppercase: T[] = [], other: T[] = []
    for (const line of lines) {
      const group = /^\s*[\p{Lu}\p{Lt}]/u.test(lineText(line)) ? uppercase : other
      group.push(line)
    }
    return uppercase.concat(other)
  }
  const entries = lines.map(line => ({ line, text: lineText(line).trim() }))
  const direction = criterion === 'alphabetical-desc' ? -1 : 1
  return entries.sort((a, b) => direction * compareNames(a.text, b.text)).map(entry => entry.line)
}
