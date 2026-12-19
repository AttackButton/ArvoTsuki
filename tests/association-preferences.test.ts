// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { Library } from '../electron/storage'
import { defaultFileAssociations, fileExtension, normalizeExtension } from '../src/shared/file-associations'

it('aceita extensões simples e identifica arquivos locais sem confundir pastas, URLs ou scripts', () => {
  expect(normalizeExtension('  .PSD ')).toBe('psd')
  expect(normalizeExtension('3d_v2-1+')).toBe('3d_v2-1+')
  expect(fileExtension('C:\\Arte\\estudo.V2.PSD')).toBe('psd')
  expect(fileExtension('file:///Projetos/Meu%20jogo%2eBLEND#arquivo')).toBe('blend')
  expect(fileExtension('Minhas contas.XLSX')).toBe('xlsx')
  for (const text of ['', '.', '.tar.gz', 'x'.repeat(25), 'p/q', 'p\\q', '../psd', '-ab', '__proto__',
    'prototype', 'constructor', 'CMD', 'exe', 'lnk', 'desktop', 'js', 'ps1', 'sh', 'url']) {
    expect(normalizeExtension(text)).toBeUndefined()
  }
  for (const name of ['.psd', 'sem extensão', '/pasta.psd/arquivo', 'a.exe', 'a.pdf.lnk', 'código.JS',
    'arquivo.pdf ', 'file:///a%ZZ.pdf', 'file:///a.%6AnLp', 'https://site.com/a.pdf', 'folio-local://project/a.pdf']) {
    expect(fileExtension(name)).toBeUndefined()
  }
})

describe('associações de arquivos da biblioteca', () => {
  let root: string, lib: Library
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'folio-associations-'))
    lib = await Library.open(root)
  })
  afterEach(async () => {
    await lib.close()
    await rm(root, { recursive: true, force: true })
  })
  async function restart() {
    await lib.close()
    lib = await Library.open(root)
  }

  it('mostra vínculos externos por padrão e preserva o modo ao editar as regras da biblioteca', async () => {
    expect((await lib.preferences()).storageIndicators).toBe('external')
    await lib.close()
    await writeFile(join(root, 'file-associations.json'), JSON.stringify({ fileAssociations: { psd: 'link' } }))
    lib = await Library.open(root)
    expect(await lib.preferences()).toMatchObject({ storageIndicators: 'external', fileAssociations: { psd: 'link' } })
    for (const storageIndicators of ['always', 'hover', 'hidden', 'external'] as const) {
      await lib.setPreferences({ storageIndicators })
      await lib.rememberFileAssociations({ xls: 'copy' })
      await restart()
      expect(await lib.preferences()).toMatchObject({ storageIndicators, fileAssociations: { psd: 'link', xls: 'copy' } })
      expect(JSON.parse(await readFile(join(root, 'file-associations.json'), 'utf8')).storageIndicators).toBe(storageIndicators)
    }
    await expect(lib.setPreferences({ storageIndicators: 'show' as never })).rejects.toThrow('storageIndicators')
  })

  it('serializa as escolhas simultâneas sem expor o estado da biblioteca ao chamador', async () => {
    await lib.setPreferences({ fileAssociations: { psd: 'ask' } })
    const [, saved] = await Promise.all([
      lib.rememberFileAssociations({ xls: 'copy', ods: 'link' }),
      lib.rememberFileAssociations({ xcf: 'link' }),
    ])
    const expected = { psd: 'ask', xls: 'copy', ods: 'link', xcf: 'link' }
    expect(saved).toEqual(expected)
    delete saved.psd
    await expect(lib.rememberFileAssociations({ abc: 'copy', ['__proto__']: 'copy' })).rejects.toThrow('fileAssociations')
    expect((await lib.projectPreferences()).fileAssociations).toEqual(expected)
    await restart()
    expect((await lib.projectPreferences()).fileAssociations).toEqual(expected)
  })

  it('migra a escolha de projetos antigos, mantém remoções e restaura os padrões somente quando solicitado', async () => {
    const defaults = defaultFileAssociations()
    expect((await lib.preferences()).fileAssociations).toEqual(defaults)
    expect(defaults).toMatchObject({ pdf: 'copy', jpg: 'copy', mp4: 'copy', md: 'copy', ase: 'ask', psd: 'ask', xls: 'ask' })
    await writeFile(join(root, 'project-files.json'), JSON.stringify({ previewAseprite: false, projectImport: 'link' }))
    await restart()
    expect(await lib.projectPreferences()).toEqual({
      previewAseprite: false, projectImport: 'link',
      fileAssociations: { ...defaults, ase: 'link', aseprite: 'link', ldtk: 'link' },
    })
    await lib.setPreferences({ fileAssociations: { tif: 'copy', ldtk: 'ask' }, projectImport: 'copy' })
    await restart()
    expect((await lib.projectPreferences()).fileAssociations).toEqual({ tif: 'copy', ldtk: 'ask' })
    await lib.setPreferences({ projectImport: 'copy' })
    expect((await lib.preferences()).fileAssociations).toEqual({ tif: 'copy', ase: 'copy', aseprite: 'copy', ldtk: 'copy' })
    await lib.setPreferences({ fileAssociations: {} })
    await restart()
    expect((await lib.preferences()).fileAssociations).toEqual({})
    await lib.setPreferences({ fileAssociations: defaultFileAssociations() })
    await restart()
    expect((await lib.preferences()).fileAssociations).toEqual(defaults)
  })

  it('valida as regras, preserva o perfil anterior e recupera a cópia válida inclusive no backup', async () => {
    const rules = { tif: 'link', xls: 'copy', odt: 'ask' } as const
    await lib.setPreferences({ fileAssociations: rules, theme: 'light', previewAseprite: false })
    for (const file of ['preferences.json', 'project-files.json'])
      expect(JSON.parse(await readFile(join(root, file), 'utf8'))).not.toHaveProperty('fileAssociations')
    for (const invalid of [null, [], 'copy', { tif: 'auto' }, { '.tif': 'link' }, { TIF: 'ask' }, { 'a/b': 'copy' },
      { constructor: 'copy' }, JSON.parse('{"__proto__":"ask"}'), { js: 'copy' }, { exe: 'link' }]) {
      await expect(lib.setPreferences({ fileAssociations: invalid })).rejects.toThrow('fileAssociations')
    }
    await writeFile(join(root, 'file-associations.json'), '{"fileAssociations":{"exe":"link"}}')
    await restart()
    expect(lib.preferenceWarning).toContain('file-associations.json')
    expect((await lib.preferences()).fileAssociations).toEqual(rules)
    const capture = await lib.captureBackup(new AbortController().signal)
    try {
      const restored = await Library.open(capture.directory)
      try {
        expect((await restored.projectPreferences()).fileAssociations).toEqual(rules)
      } finally { await restored.close() }
    } finally { await capture.dispose() }
  })
})
