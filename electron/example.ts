import type { TreeItem } from '../src/shared/api'
import { displayName } from '../src/shared/branding'
import { noteLink } from '../src/shared/note-link'
import type { Language } from '../src/i18n/languages'
import pt from '../src/i18n/examples/pt-BR.json' with { type: 'json' }
import en from '../src/i18n/examples/en.json' with { type: 'json' }
import es from '../src/i18n/examples/es.json' with { type: 'json' }
import zh from '../src/i18n/examples/zh-Hans.json' with { type: 'json' }
import hi from '../src/i18n/examples/hi.json' with { type: 'json' }
import ja from '../src/i18n/examples/ja.json' with { type: 'json' }

const notebooks: Record<Language, typeof pt> = { 'pt-BR': pt, en, es, 'zh-Hans': zh, hi, ja }
const id = (n: number) => '0edba6a3-d4bf-499e-8791-' + String(n).padStart(12, '0')
export const firstPage = id(4)
export const expanded = [id(1), id(2)]

// Seed once. After initialization even an untouched example belongs to the user.
export function examples(language: Language) {
  const text = notebooks[language]
  const branded = (message: string) => message.replaceAll('{app}', () => displayName)
  const exampleItems: TreeItem[] = [
    { id: id(1), parentId: null, kind: 'notebook', name: branded(text.notebook), position: 0 },
    { id: firstPage, parentId: id(1), kind: 'page', name: text.start, position: 0 },
    { id: id(2), parentId: id(1), kind: 'notebook', name: text.folder, position: 1 },
    { id: id(8), parentId: id(2), kind: 'page', name: text.list, position: 0 },
  ]
  const examplePages = {
    [firstPage]: branded(text.welcome.replace('{listLink}', noteLink(id(8)))),
    [id(8)]: text.tasks,
  }
  return { exampleItems, examplePages }
}
