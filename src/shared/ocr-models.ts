// @tesseract.js-data/<code>@1.0.0, 4.0.0_best_int. The hashes identify the
// compressed model bytes, independently of both the app and the OCR engine.
export const ocrModelCatalog = {
  por: { locale: 'pt', bytes: 1392239, sha256: 'dacebc1386ddaaf8389f81094236cca0d690897cde693d48cbdaa881c86e2b4c' },
  eng: { locale: 'en', bytes: 2952873, sha256: '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91' },
  spa: { locale: 'es', bytes: 2100190, sha256: '40be52f97b5d4eb7460073dc1f94cd546b27150333c0bf854ed7e7132db6bceb' },
  fra: { locale: 'fr', bytes: 707406, sha256: 'd611139672b3752c7097e671e4a1d9209dfd37f2aeb081ef6487fba3351e9255' },
  deu: { locale: 'de', bytes: 1333102, sha256: '306c4280d0cbed46fbff727486bd43b92730181bae80f56941a091f363bdf28b' },
  ita: { locale: 'it', bytes: 1660998, sha256: 'f702fcfad297ce028ede3626d1467b67939f23ff23595f9badd54681cf25a4d3' },
  jpn: { locale: 'ja', bytes: 2030256, sha256: '2b63ebfbf1484de4a08ce53b29ef98a1c17658a93cbd38acb665d7d316d0be88' },
  chi_sim: { locale: 'zh-Hans', bytes: 1718768, sha256: 'b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c' },
  hin: { locale: 'hi', bytes: 1389692, sha256: 'f3b6a0d320df38d886178cdd727b90dbf9df3db053adb32bd9cf73f0463cda07' },
} as const

export type OcrModelCode = keyof typeof ocrModelCatalog
export const ocrModelCodes = Object.keys(ocrModelCatalog) as OcrModelCode[]
export const defaultOcrLanguages: string[] = ['por', 'eng']
export const maxOcrLanguages = 4

export function isOcrModel(code: unknown): code is OcrModelCode {
  return typeof code === 'string' && Object.hasOwn(ocrModelCatalog, code)
}

export function isOcrLanguageList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= maxOcrLanguages &&
    new Set(value).size === value.length && Array.from(value).every(isOcrModel)
}

export function ocrModelDigest(code: string) {
  if (!isOcrModel(code)) throw new RangeError('Invalid OCR model')
  return ocrModelCatalog[code].sha256
}
