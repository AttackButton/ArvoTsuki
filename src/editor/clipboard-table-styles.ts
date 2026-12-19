// Read embedded spreadsheet and web table rules in a detached stylesheet.
// Only copy the properties used by the table importer, never attach the sheet.
const properties = ['background-color', 'width', 'max-width', 'height', 'inline-size', 'max-inline-size', 'block-size', 'text-align', 'vertical-align']
const tableParts = 'table, colgroup, col, thead, tbody, tfoot, tr, td, th'
const identifier = '[a-zA-Z_][\\w-]*'
const nth = '(?:even|odd|[+-]?\\d+|[+-]?\\d*n(?:\\s*[+-]\\s*\\d+)?)'
const pseudo = ':(?:first-child|last-child|nth-child\\(\\s*' + nth + '\\s*\\))'
const atom = '(?:[#.]' + identifier + '|' + pseudo + ')'
const compound = '(?:(?:' + identifier + '|\\*)' + atom + '*|' + atom + '+)'
const selectorPattern = new RegExp('^' + compound + '(?:(?:\\s*>\\s*|\\s+)' + compound + ')*$', 'i')

function specificity(selector: string) {
  const ids = selector.match(/#/g)?.length ?? 0
  const classes = selector.match(/[.:]/g)?.length ?? 0
  const tags = selector.replace(/\([^)]*\)/g, '').match(/(?:^|[ >])\s*[a-z]/gi)?.length ?? 0
  return ids * 1000000 + classes * 1000 + tags
}

export function inlineClipboardTableRules(html: string) {
  if (!/<style[\s>]/i.test(html) || !/<table[\s>]/i.test(html)) return html
  const template = document.createElement('template')
  template.innerHTML = html
  const rules: { selector: string; weight: number; order: number; style: CSSStyleDeclaration }[] = []
  let remaining = 262144
  for (const element of template.content.querySelectorAll('style')) {
    if (!(element instanceof HTMLStyleElement)) continue
    const css = element.textContent
    if (!css || css.length > remaining || !['', 'all', 'screen'].includes(element.media.trim().toLowerCase())) continue
    remaining -= css.length
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule) || !properties.some(name => rule.style.getPropertyValue(name))) continue
      for (const entry of rule.selectorText.split(',')) {
        const selector = entry.trim()
        if (selector.length > 180 || !selectorPattern.test(selector)) continue
        rules.push({ selector, weight: specificity(selector), order: rules.length, style: rule.style })
        if (rules.length === 512) break
      }
      if (rules.length === 512) break
    }
    if (rules.length === 512) break
  }
  // First applicable declaration wins. An important rule can still replace
  // an ordinary declaration, including an inline one.
  rules.sort((a, b) => b.weight - a.weight || b.order - a.order)
  for (const { selector, style } of rules) {
    for (const element of template.content.querySelectorAll<HTMLElement>(selector)) {
      if (!(element instanceof HTMLElement) || !element.matches(tableParts)) continue
      for (const name of properties) {
        const value = style.getPropertyValue(name)
        if (!value) continue
        const priority = style.getPropertyPriority(name)
        if (!element.style.getPropertyValue(name) || priority && !element.style.getPropertyPriority(name))
          element.style.setProperty(name, value, priority)
      }
    }
  }
  return template.innerHTML
}
