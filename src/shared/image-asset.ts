const assetName = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\\.(?:png|jpg|webp|gif|svg)'
export const assetPath = new RegExp('^\\.\\./assets/(' + assetName + ')$')
export const assetURL = new RegExp('^folio-asset://local/(' + assetName + ')$')

export function isOCRImage(src: unknown): boolean {
  return typeof src === 'string' && assetPath.test(src) && /\.(png|jpg|webp)$/.test(src)
}
