import { baseLanguage, type Language } from './languages'
import { displayName } from '../shared/branding'
import appEn from './app/en.json' with { type: 'json' }
import toolsEn from './tools/en.json' with { type: 'json' }
import editorEn from './editor/en.json' with { type: 'json' }
import systemEn from './system/en.json' with { type: 'json' }
import appEs from './app/es.json' with { type: 'json' }
import toolsEs from './tools/es.json' with { type: 'json' }
import editorEs from './editor/es.json' with { type: 'json' }
import systemEs from './system/es.json' with { type: 'json' }
import appZh from './app/zh-Hans.json' with { type: 'json' }
import toolsZh from './tools/zh-Hans.json' with { type: 'json' }
import editorZh from './editor/zh-Hans.json' with { type: 'json' }
import systemZh from './system/zh-Hans.json' with { type: 'json' }
import appHi from './app/hi.json' with { type: 'json' }
import toolsHi from './tools/hi.json' with { type: 'json' }
import editorHi from './editor/hi.json' with { type: 'json' }
import systemHi from './system/hi.json' with { type: 'json' }
import appJa from './app/ja.json' with { type: 'json' }
import toolsJa from './tools/ja.json' with { type: 'json' }
import editorJa from './editor/ja.json' with { type: 'json' }
import systemJa from './system/ja.json' with { type: 'json' }

export * from './languages'

type Messages = Readonly<Record<string, string>>
const catalogs: Record<Language, Messages[]> = {
  'pt-BR': [],
  en: [appEn, toolsEn, editorEn, systemEn],
  es: [appEs, toolsEs, editorEs, systemEs],
  'zh-Hans': [appZh, toolsZh, editorZh, systemZh],
  hi: [appHi, toolsHi, editorHi, systemHi],
  ja: [appJa, toolsJa, editorJa, systemJa],
}

let current = baseLanguage
let dictionary: Messages = {}
let rules = new Intl.PluralRules(current)
export function getLanguage(): Language { return current }

// Pick a single language for the entire session, including editor extensions
// with labels constructed on import. Changing a preference never reloads a note.
export function setLanguage(language: Language) {
  current = language
  dictionary = Object.assign(Object.create(null), ...catalogs[language])
  rules = new Intl.PluralRules(current)
}

type Value = string | number
// Only call with application text. Interpolate values once, as text, after
// lookup so names, paths, formulae and user content cannot become messages.
export function t(source: string, ...values: Value[]): string {
  const message = Object.hasOwn(dictionary, source) && dictionary[source] || source.replace(/^[a-z-]+::/, '')
  if (!message.includes('{')) return message
  return message.replace(/\{(app|\d+)\}/g, (token, key) =>
    key === 'app' ? displayName : String(values[Number(key)] ?? token))
}

export function plural(count: number, one: string, other: string, ...values: Value[]): string {
  const singular = rules.select(count) === 'one' && !(current === 'pt-BR' && count === 0)
  return t(singular ? one : other, count, ...values)
}
