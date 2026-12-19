export function validIntegerAttribute(value: string, signed = false): boolean {
  return (signed ? /^-?\d+$/ : /^\d+$/).test(value) && Number.isSafeInteger(Number(value))
}

export function signedIndentAttribute(el: Element, name: string): boolean {
  return name === 'data-line-indent' || (name === 'data-item-indent' && el.matches('div[data-notarium="unmarked-item"]'))
}
