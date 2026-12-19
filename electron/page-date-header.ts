import { createHash } from 'node:crypto'
import type { Preferences } from '../src/shared/api'
import { formatPageDate } from '../src/shared/page-date'
import { frontMatterEnd } from '../src/shared/markdown-frontmatter'

const bom = '\uFEFF'

// Keep YAML/TOML metadata at the beginning of the file, including its original line endings.
function headerLocation(source: string) {
  const start = source.startsWith(bom) ? 1 : 0
  const offset = frontMatterEnd(source, start)
  return { offset, afterFrontMatter: offset > start }
}

function signature(label: string) {
  return createHash('sha256').update(label).digest('hex').slice(0, 16)
}

export function withoutPageDate(source: string) {
  if (!source.includes('<!-- notarium:created-at=')) return source
  const { offset, afterFrontMatter } = headerLocation(source)
  const pattern = afterFrontMatter
    ? /^(?:\r?\n){2}([^\r\n]{1,128}) <!-- notarium:created-at=([0-9a-f]{16}) -->\r?\n/
    : /^([^\r\n]{1,128}) <!-- notarium:created-at=([0-9a-f]{16}) -->(?:\r?\n){2}/
  const header = pattern.exec(source.slice(offset))
  if (!header || signature(header[1]) !== header[2]) return source
  return source.slice(0, offset) + source.slice(offset + header[0].length)
}

export function withPageDate(body: string, createdAt: string, prefs: Preferences) {
  if (!prefs.includePageDateInMarkdown) return body
  const { date, time } = formatPageDate(createdAt, prefs.pageDateFormat)
  const label = [date, time].filter(Boolean).join('    ')
  const line = label + ' <!-- notarium:created-at=' + signature(label) + ' -->'
  const { offset, afterFrontMatter } = headerLocation(body)
  const eol = /\r?\n/.exec(body)?.[0] ?? '\n'
  const header = afterFrontMatter ? eol + eol + line + eol : line + eol + eol
  return body.slice(0, offset) + header + body.slice(offset)
}
