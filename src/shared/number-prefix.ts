// Preserve a saved multi-level marker. The final component is the list ordinal.
export function isNumberPrefix(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[1-9]\d{0,8}\.){1,15}$/.test(value)
}

export function numberPrefixFromHTML(el: Element): string | null {
  const value = el.getAttribute('data-number-prefix')
  if (!isNumberPrefix(value) || !el.matches('ol > li:not([data-checked], [data-type="taskItem"])')) return null
  const style = el.getAttribute('data-marker-style')
  return style === null || style === 'decimal' ? value : null
}
