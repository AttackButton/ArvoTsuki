// Use each language's own name so people can always find their way back.
export const languages = {
  'pt-BR': 'Português (Brasil)',
  en: 'English',
  'zh-Hans': '简体中文',
  hi: 'हिन्दी',
  es: 'Español',
  ja: '日本語',
} as const

export type Language = keyof typeof languages
export const baseLanguage: Language = 'pt-BR'

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(languages, value)
}

export function languageForLocale(locale: string): Language {
  try {
    const tag = new Intl.Locale(locale.replaceAll('_', '-'))
    if (isLanguage(tag.baseName)) return tag.baseName
    if (tag.language === 'zh' && tag.maximize().script === 'Hans') return 'zh-Hans'
    if (isLanguage(tag.language)) return tag.language
  } catch { /* Unknown system locale. */ }
  return baseLanguage
}
