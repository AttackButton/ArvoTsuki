import { t } from '../src/i18n'
/** The system receives only URLs with a known external application. */
export function externalURL(value: string): string {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) throw Error(t('Link inválido.'))
  const url = new URL(value)
  if (
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    url.hostname &&
    !url.username &&
    !url.password
  ) {
    return url.href
  }
  if (url.protocol === 'mailto:' && !url.hash && !url.host) {
    const address = decodeURIComponent(url.pathname)
    const fields = [...url.searchParams.entries()]
    if (
      /^[^\s@,;<>?&]+@[^\s@,;<>?&]+\.[^\s@,;<>?&]+$/.test(address) &&
      !/[\u0000-\u001f\u007f]/.test(address) &&
      fields.every(
        ([key, text]) => (key === 'subject' || key === 'body') && !/[\u0000-\u001f\u007f]/.test(text),
      )
    ) {
      return url.href
    }
  }
  throw Error(t('Use um endereço HTTP, HTTPS ou de e-mail válido.'))
}
