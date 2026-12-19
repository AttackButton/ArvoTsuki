// @vitest-environment node
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { examples, firstPage } from '../electron/example'
import { Library } from '../electron/storage'
import { baseLanguage, getLanguage, isLanguage, languageForLocale, plural, setLanguage, t, type Language } from '../src/i18n'
import { noteLink } from '../src/shared/note-link'
import { displayName } from '../src/shared/branding'
import { builtinNoteTemplates } from '../src/shared/note-templates'
import { defaultPageDateFormat } from '../src/shared/page-date'

describe('idioma da interface', () => {
  afterEach(() => setLanguage(baseLanguage))

  it.each([
    ['pt-BR', 'pt-BR'], ['en_US', 'en'], ['es-MX', 'es'], ['hi-IN', 'hi'],
    ['zh-CN', 'zh-Hans'], ['zh-SG', 'zh-Hans'], ['zh-Hans-HK', 'zh-Hans'],
    ['ja', 'ja'], ['ja_JP', 'ja'], ['ja-JP-u-ca-japanese', 'ja'],
    ['zh-Hant', 'pt-BR'], ['zh-TW', 'pt-BR'], ['fr-FR', 'pt-BR'], ['?', 'pt-BR'],
  ])('resolve a localidade %s para %s', (locale, language) => {
    expect(languageForLocale(locale)).toBe(language)
  })

  it('aceita apenas os códigos registrados como preferência', () => {
    expect(isLanguage('zh-Hans')).toBe(true)
    for (const value of [null, 'en-US', 'constructor', '__proto__', 'toString', ''])
      expect(isLanguage(value)).toBe(false)
  })

  it('usa a mensagem de base sem o contexto e mantém argumentos como texto literal', () => {
    expect(t('pdf::Remover marcador')).toBe('Remover marcador')
    setLanguage('en')
    expect(t('teste::Exemplo ausente {0}')).toBe('Exemplo ausente {0}')
    expect(t('Nota {0}', 'Salvar {0} $&')).toBe('Note Salvar {0} $&')
    expect(t('Sem associação no {app}: {0}', '{app} {0} $&')).toBe('No association in ' + displayName + ' for {app} {0} $&')
    expect(t('constructor')).toBe('constructor')
    expect(getLanguage()).toBe('en')
  })

  it.each([
    ['pt-BR', ['other', 'one', 'other']],
    ['en', ['other', 'one', 'other']],
    ['es', ['other', 'one', 'other']],
    ['hi', ['one', 'one', 'other']],
    ['zh-Hans', ['other', 'other', 'other']],
    ['ja', ['other', 'other', 'other']],
  ] as const)('seleciona plurais em %s e interpola os argumentos uma única vez', (language, forms) => {
    setLanguage(language)
    for (const count of [0, 1, 2])
      expect(plural(count, 'one {0} {1}', 'other {0} {1}', '{0}')).toBe(forms[count] + ' ' + count + ' {0}')
  })

  it('traduz os templates incluídos preservando os IDs e as variáveis de expansão', () => {
    const source = builtinNoteTemplates.map(({ id, name, markdown }) => ({ id, name, markdown }))
    setLanguage('hi')
    for (const { id, name, markdown } of builtinNoteTemplates) {
      const original = source.find(template => template.id === id)!
      expect(name).not.toBe(original.name)
      expect(markdown).not.toBe(original.markdown)
      expect(markdown.match(/\{\{\w+\}\}/g)).toEqual(original.markdown.match(/\{\{\w+\}\}/g))
    }
  })
})

describe('idioma da biblioteca', () => {
  let root: string
  let lib: Library | undefined

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'folio-language-'))
  })
  async function open(language: Language) {
    await lib?.close()
    lib = undefined
    return lib = await Library.open(root, language)
  }
  afterEach(async () => {
    await lib?.close()
    lib = undefined
    await rm(root, { recursive: true, force: true })
  })

  it.each([
    ['pt-BR', 'Comece por aqui'], ['en', 'Start here'], ['es', 'Empieza aquí'],
    ['zh-Hans', '从这里开始'], ['hi', 'यहाँ से शुरू करें'],
    ['ja', 'はじめに'],
  ] as const)('cria e preserva os dois exemplos em %s, mesmo após mudar o idioma do sistema', async (language, title) => {
    const library = await open(language)
    const items = await library.list()
    expect(items).toContainEqual(expect.objectContaining({ id: firstPage, name: title }))
    const notes = items.filter(item => item.kind === 'page')
    expect(notes).toHaveLength(2)
    const list = notes.find(note => note.id !== firstPage)!
    const { examplePages } = examples(language)
    expect(items.find(item => item.parentId === null)?.name).toContain(displayName)
    expect(examplePages[firstPage]).toContain('**' + displayName + '**')
    expect(examplePages[firstPage]).not.toContain('{app}')
    for (const note of notes) expect((await library.readPage(note.id)).markdown).toBe(examplePages[note.id])
    expect(examplePages[firstPage]).toContain(noteLink(list.id))
    expect(examplePages[firstPage]).not.toContain('{listLink}')
    const reopened = await open(language === 'en' ? 'es' : 'en')
    expect((await reopened.preferences()).language).toBe(language)
    expect(await reopened.list()).toEqual(items)
  })

  it('mantém o português em bibliotecas anteriores, sem regravar as preferências gerais', async () => {
    await open('pt-BR')
    await lib!.close()
    lib = undefined
    const db = new DatabaseSync(join(root, 'library.sqlite'))
    try { db.exec('UPDATE initialization SET version=1') } finally { db.close() }
    const general = join(root, 'preferences.json')
    await writeFile(general, '{"theme":"light"}')
    const existing = await open('hi')
    expect(await existing.preferences()).toMatchObject({ language: 'pt-BR', theme: 'light' })
    await existing.setPreferences({ language: 'es' })
    await expect(existing.setPreferences({ language: 'es-MX' as Language })).rejects.toThrow('language')
    expect(await readFile(general, 'utf8')).toBe('{"theme":"light"}')
    expect(await (await open('en')).preferences()).toMatchObject({ language: 'es', theme: 'light' })
  })

  it('troca de idioma sem reescrever notas e links nem recriar exemplos excluídos', async () => {
    const library = await open('zh-Hans')
    const original = await library.readPage(firstPage)
    const guide = (await library.list()).find(note => note.id === firstPage)!
    const mine = await library.create('page', guide.parentId, 'Salvar', '打开 · नमस्ते\n')
    const edited = '[Salvar](' + noteLink(mine.id) + ')\n\n' + original.markdown
    await library.rename(firstPage, 'Minha leitura')
    await library.savePage(firstPage, edited, original.revision)
    const otherId = Object.keys(examples('zh-Hans').examplePages).find(id => id !== firstPage)!
    await library.remove(otherId)
    const before = await library.list()
    const saved = await library.readPage(firstPage)
    const pageDateFormat = { ...defaultPageDateFormat, locale: 'en-GB' as const }
    await library.setPreferences({ pageDateFormat, enableImageOCR: true })
    await library.setPreferences({ language: 'hi' })
    const reopened = await open('es')
    expect(await reopened.preferences()).toMatchObject({ language: 'hi', pageDateFormat, enableImageOCR: true })
    expect(await reopened.list()).toEqual(before)
    expect(await reopened.readPage(firstPage)).toEqual(saved)
    expect((await reopened.readPage(mine.id)).markdown).toBe('打开 · नमस्ते\n')
    expect(await readdir(join(root, 'pages'))).not.toContain(otherId + '.md')
  })
})
