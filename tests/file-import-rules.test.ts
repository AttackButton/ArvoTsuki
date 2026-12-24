// @vitest-environment node
import { mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { changeAttachmentFile, importLocalFiles, localFilePath } from '../electron/project-file'
import { Library } from '../electron/storage'
import { externalProjectPath, projectAssetPath } from '../src/shared/project-file'

let dir: string, lib: Library
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'folio-import-rules-'))
  lib = await Library.open(join(dir, 'biblioteca'))
})
afterEach(async () => {
  await lib.close()
  await rm(dir, { recursive: true, force: true })
})
async function source(name: string) {
  const path = join(dir, name)
  await writeFile(path, name)
  return path
}

it('a escolha avulsa vale para o lote inteiro e preserva as regras e os arquivos de origem', async () => {
  const rules = { txt: 'link', psd: 'ask', xls: 'copy' } as const
  await lib.setPreferences({ fileAssociations: rules })
  const paths = await Promise.all(['Anotação.txt', 'arte.psd', 'pasta.xls', 'novo.xcf'].map(source))
  const choose = vi.fn()
  const notify = vi.fn()
  const linked = await importLocalFiles(lib, paths, choose, notify, undefined, 'link')
  expect(await readdir(join(lib.root, 'assets'))).toEqual([])
  const copied = await importLocalFiles(lib, paths, choose, notify, undefined, 'copy')
  for (const [i, path] of paths.entries()) {
    expect(linked[i].src).toMatch(externalProjectPath)
    expect(await localFilePath(lib, linked[i].src)).toBe(path)
    const copy = await localFilePath(lib, copied[i].src)
    expect(copy).toBe(join(lib.root, 'assets', basename(copied[i].src)))
    expect(await readFile(copy, 'utf8')).toBe(basename(path))
    expect(await readFile(path, 'utf8')).toBe(basename(path))
  }
  expect(choose).not.toHaveBeenCalled()
  expect(notify).not.toHaveBeenCalled()
  expect((await lib.preferences()).fileAssociations).toEqual(rules)
})

it('vincular não grava lotes parciais nem transforma páginas ou dados sem origem em vínculos', async () => {
  const original = await source('externo.txt')
  const page = (await lib.list()).find(item => item.kind === 'page')!
  const commit = vi.spyOn(lib, 'commitFileImport')
  const ask = vi.fn()
  const link = (file: Parameters<typeof importLocalFiles>[1][number], allowed?: Set<string>) =>
    importLocalFiles(lib, [original, file], ask, undefined, allowed, 'link')
  await expect(link(join(lib.root, 'pages', page.id + '.md'))).rejects.toThrow('vincular')
  await expect(link({ name: 'olá.txt', bytes: Buffer.from('olá') })).rejects.toThrow('vincular')
  await expect(link(join(lib.root, 'library.sqlite'))).rejects.toThrow()
  await expect(link(await source('teste.exe'))).rejects.toThrow()
  await expect(link(await source('fora.md'), new Set(['txt']))).rejects.toThrow('fora dos formatos')
  await expect(link(join(dir, 'ausente.txt'))).rejects.toThrow()
  expect(commit).not.toHaveBeenCalled()
  expect(ask).not.toHaveBeenCalled()
  expect(await readdir(join(lib.root, 'assets'))).toEqual([])
})

it('mantém a ordem de um lote misto e pergunta uma só vez pelos arquivos sem decisão automática', async () => {
  const files = await Promise.all(['texto.txt', 'mapa.PSD', 'contas.xls', 'A.tif', 'B.TIF'].map(source))
  const rules = { txt: 'copy', xls: 'link', psd: 'ask' } as const
  await lib.setPreferences({ fileAssociations: rules })
  const choose = vi.fn(async () => ({ mode: 'copy', remember: false } as const))
  const imported = await importLocalFiles(lib, files, choose)
  expect(choose).toHaveBeenCalledExactlyOnceWith({
    paths: [files[1], files[3], files[4]], extensions: ['psd', 'tif'], unknown: ['tif'], canLink: true,
  })
  expect(imported).toMatchObject(files.map(path => ({ name: basename(path) })))
  for (const [i, entry] of imported.entries()) {
    const path = await localFilePath(lib, entry.src)
    if (i === 2) expect(path).toBe(files[i])
    else expect(path).toBe(join(lib.root, 'assets', basename(entry.src)))
    expect(await readFile(path, 'utf8')).toBe(basename(files[i]))
  }
  expect((await lib.preferences()).fileAssociations).toEqual(rules)
})

it('aplica escolhas distintas por extensão no mesmo lote e só memoriza as regras marcadas', async () => {
  const files = await Promise.all(['mapa.PSD', 'A.xcf', 'folha.ods', 'B.XCF'].map(source))
  await lib.setPreferences({ fileAssociations: { psd: 'ask', txt: 'copy' } })
  const notify = vi.fn()
  const choose = vi.fn(async () => ({ byExtension: {
    psd: { mode: 'copy', remember: true },
    xcf: { mode: 'link', remember: true },
    ods: { mode: 'link', remember: false },
  } } as const))
  const imported = await importLocalFiles(lib, files, choose, notify)
  expect(choose).toHaveBeenCalledExactlyOnceWith({
    paths: files, extensions: ['psd', 'xcf', 'ods'], unknown: ['xcf', 'ods'], canLink: true,
  })
  expect(imported[0].src).toMatch(projectAssetPath)
  for (const i of [1, 2, 3]) expect(await localFilePath(lib, imported[i].src)).toBe(files[i])
  const expected = { psd: 'copy', xcf: 'link', txt: 'copy' }
  expect(notify).toHaveBeenCalledExactlyOnceWith(expected)
  expect((await lib.preferences()).fileAssociations).toEqual(expected)
})

it('lembra a escolha por extensão, inclusive após reiniciar, e permite desassociar sem quebrar o vínculo anterior', async () => {
  const original = await source('Trabalho 01.AfDesign')
  const choose = vi.fn(async () => ({ mode: 'link', remember: true } as const))
  const notify = vi.fn()
  const [linked] = await importLocalFiles(lib, [pathToFileURL(original).href], choose, notify)
  expect(notify).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ afdesign: 'link' }))
  expect(linked.src).toMatch(externalProjectPath)
  expect(linked.src).not.toContain(dir)
  await lib.close()
  lib = await Library.open(join(dir, 'biblioteca'))
  const { fileAssociations } = await lib.preferences()
  expect(fileAssociations).toMatchObject({ afdesign: 'link', pdf: 'copy', xls: 'ask' })
  const [again] = await importLocalFiles(lib, [original], choose)
  expect(again.src).toBe(linked.src)
  expect(choose).toHaveBeenCalledTimes(1)
  delete fileAssociations.afdesign
  await lib.setPreferences({ fileAssociations })
  const cancel = vi.fn(async () => null)
  expect(await importLocalFiles(lib, [original], cancel)).toEqual([])
  expect(cancel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ unknown: ['afdesign'] }))
  expect(await localFilePath(lib, linked.src)).toBe(original)
})

it('cancela o lote inteiro antes de copiar os anexos ou registrar novas associações', async () => {
  const files = await Promise.all(['A.psd', 'B.xls', 'C.gdres'].map(source))
  const rules = { psd: 'copy', xls: 'link' } as const
  await lib.setPreferences({ fileAssociations: rules })
  const register = vi.spyOn(lib, 'commitFileImport')
  const choose = vi.fn(async () => null)
  expect(await importLocalFiles(lib, files, choose)).toEqual([])
  expect(choose).toHaveBeenCalledExactlyOnceWith({
    paths: [files[2]], extensions: ['gdres'], unknown: ['gdres'], canLink: true,
  })
  expect(register).not.toHaveBeenCalled()
  expect(await readdir(join(lib.root, 'assets'))).toEqual([])
  expect((await lib.preferences()).fileAssociations).toEqual(rules)
})

it('oferece apenas a cópia para uma extensão desconhecida sem caminho de origem', async () => {
  const bytes = Buffer.from('conteúdo do arquivo')
  const choose = vi.fn(async () => ({ mode: 'copy', remember: false } as const))
  const [item] = await importLocalFiles(lib, [{ name: 'arte.xcf', bytes }], choose)
  expect(choose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ canLink: false, unknown: ['xcf'] }))
  expect(item.src).toMatch(projectAssetPath)
  expect(await readFile(await localFilePath(lib, item.src))).toEqual(bytes)
  expect((await lib.preferences()).fileAssociations).not.toHaveProperty('xcf')
  await expect(importLocalFiles(lib, [{ name: 'arte.xcf', bytes }],
    async () => ({ mode: 'link', remember: true }))).rejects.toThrow()
  expect((await lib.preferences()).fileAssociations).not.toHaveProperty('xcf')
})

it('desfaz cópias, vínculos e decisões quando um arquivo do lote falha na validação', async () => {
  const files = await Promise.all(['privado.xls', 'novo.xcf', 'inválido.pdf'].map(source))
  await lib.setPreferences({ fileAssociations: { xls: 'link', pdf: 'copy' } })
  const before = await lib.backupMetadataDigest()
  const choose = vi.fn(async () => ({ mode: 'copy', remember: true } as const))
  const notify = vi.fn()
  await expect(importLocalFiles(lib, files, choose, notify)).rejects.toThrow('PDF')
  expect(choose).toHaveBeenCalledOnce()
  expect(notify).not.toHaveBeenCalled()
  expect(await lib.backupMetadataDigest()).toBe(before)
  expect((await lib.preferences()).fileAssociations).not.toHaveProperty('xcf')
  expect(await readdir(join(lib.root, 'assets'))).toEqual([])
})

it('reverte o lote se falhar o último vínculo, inclusive as regras e sem remover vínculos anteriores', async () => {
  const files = await Promise.all(['anterior.psd', 'anexo.txt', 'novo.xcf', 'falha.xls'].map(source))
  const rules = { txt: 'copy', psd: 'link' } as const
  await lib.setPreferences({ fileAssociations: rules })
  const [prior] = await importLocalFiles(lib, files.slice(0, 1), vi.fn())
  const before = await lib.backupMetadataDigest()
  const db = new DatabaseSync(join(lib.root, 'library.sqlite'))
  try {
    db.exec(`CREATE TRIGGER abort_link BEFORE INSERT ON project_links WHEN NEW.path LIKE '%.xls'
      BEGIN SELECT RAISE(ABORT, 'falha no vínculo'); END`)
  } finally { db.close() }
  const notify = vi.fn()
  await expect(importLocalFiles(lib, files, async () => ({ mode: 'link', remember: true }), notify))
    .rejects.toThrow('falha no vínculo')
  expect(notify).not.toHaveBeenCalled()
  expect(await lib.backupMetadataDigest()).toBe(before)
  expect(await localFilePath(lib, prior.src)).toBe(files[0])
  expect((await lib.preferences()).fileAssociations).toEqual(rules)
  expect(await readdir(join(lib.root, 'assets'))).toEqual([])
  await lib.close()
  lib = await Library.open(join(dir, 'biblioteca'))
  expect((await lib.preferences()).fileAssociations).toEqual(rules)
})

it('incorpora um vínculo por vez e só muda a regra nas preferências quando solicitado', async () => {
  const path = await source('documento.txt')
  await lib.setPreferences({ fileAssociations: { txt: 'link', psd: 'ask' } })
  const [link] = await importLocalFiles(lib, [path], vi.fn())
  const pick = vi.fn(), notify = vi.fn()
  const one = await changeAttachmentFile(lib, link.src, 'embed', pick, notify)
  expect(one?.src).toMatch(/^\.\.\/assets\/.*\.txt$/)
  expect((await lib.preferences()).fileAssociations.txt).toBe('link')
  expect(notify).not.toHaveBeenCalled()
  await writeFile(path, 'versão atualizada')
  const next = await changeAttachmentFile(lib, link.src, 'associate', pick, notify)
  expect(await readFile(await localFilePath(lib, one!.src), 'utf8')).toBe('documento.txt')
  expect(await readFile(await localFilePath(lib, next!.src), 'utf8')).toBe('versão atualizada')
  expect(await localFilePath(lib, link.src)).toBe(path)
  expect(pick).not.toHaveBeenCalled()
  expect(notify).toHaveBeenCalledExactlyOnceWith({ txt: 'copy', psd: 'ask' })
  expect((await lib.preferences()).fileAssociations.txt).toBe('copy')
  await expect(changeAttachmentFile(lib, one!.src, 'relink', pick)).rejects.toThrow()
})

it('permite reparar um vínculo movido sem trocar a extensão nem alterar outras referências', async () => {
  const original = await source('antigo.psd')
  const [link] = await importLocalFiles(lib, [original], async () => ({ mode: 'link', remember: false }))
  const moved = join(dir, 'novo.PSD')
  await rename(original, moved)
  const pick = vi.fn(async () => moved)
  expect(await changeAttachmentFile(lib, link.src, 'relink', async () => undefined)).toBeNull()
  await expect(changeAttachmentFile(lib, link.src, 'relink', () => source('outro.xls'))).rejects.toThrow()
  const replacement = await changeAttachmentFile(lib, link.src, 'relink', pick)
  expect(pick).toHaveBeenCalledExactlyOnceWith('psd')
  expect(await localFilePath(lib, replacement!.src)).toBe(moved)
  await expect(localFilePath(lib, link.src)).rejects.toThrow()
  expect((await lib.preferences()).fileAssociations.psd).toBe('ask')
})

it('bloqueia executáveis, referências forjadas, caminhos remotos e links simbólicos', async () => {
  const choose = vi.fn(async () => null)
  const unsafe = [await source('imagem.psd.EXE'), await source('arquivo.desktop'), 'https://exemplo.org/arte.psd', '../arte.psd']
  if (process.platform !== 'win32') {
    const link = join(dir, 'atalho.psd')
    await symlink(unsafe[0], link)
    unsafe.push(link)
  }
  for (const name of unsafe) await expect(importLocalFiles(lib, [name], choose)).rejects.toThrow()
  expect(choose).not.toHaveBeenCalled()
  const id = crypto.randomUUID()
  for (const ext of ['exe', 'js', 'lnk', 'sh', 'constructor', 'txt.exe', 'psd/../../pages/a.md']) {
    const local = '../assets/' + id + '.' + ext
    const remote = 'arvotsuki://project/' + id + '.' + ext
    expect(projectAssetPath.test(local)).toBe(false)
    expect(externalProjectPath.test(remote)).toBe(false)
    await expect(localFilePath(lib, local)).rejects.toThrow()
    await expect(localFilePath(lib, remote)).rejects.toThrow()
  }
})

it('preserva cópias e vínculos no backup e reutiliza um arquivo já gerenciado pela biblioteca', async () => {
  const files = await Promise.all(['mapa.stage_v1', 'modelo.blend'].map(source))
  await lib.setPreferences({ fileAssociations: { stage_v1: 'copy', blend: 'link' } })
  const choose = vi.fn(async () => null)
  const [copy, link] = await importLocalFiles(lib, files, choose)
  const path = await localFilePath(lib, copy.src)
  const [again] = await importLocalFiles(lib, [path], choose)
  expect(again.src).toBe(copy.src)
  expect(choose).not.toHaveBeenCalled()
  await writeFile(files[0], 'alteração externa')
  await expect(localFilePath(lib, link.src.replace('.blend', '.psd'))).rejects.toThrow()
  const capture = await lib.captureBackup(new AbortController().signal)
  try {
    const restored = await Library.open(capture.directory)
    try {
      expect(await localFilePath(restored, link.src)).toBe(files[1])
      expect(await readFile(await localFilePath(restored, copy.src), 'utf8')).toBe('mapa.stage_v1')
      expect(await readdir(join(restored.root, 'assets'))).toEqual([basename(path)])
    } finally { await restored.close() }
  } finally { await capture.dispose() }
})

it('evita vincular o catálogo ou o Markdown canônico e reutiliza um anexo ao reparar um vínculo', async () => {
  await lib.setPreferences({ fileAssociations: { md: 'link', sqlite: 'link' } })
  const ask = vi.fn()
  await expect(importLocalFiles(lib, [join(lib.root, 'library.sqlite')], ask)).rejects.toThrow()
  const page = (await lib.list()).find(item => item.kind === 'page')!
  const path = join(lib.root, 'pages', page.id + '.md')
  const [copy, link] = await importLocalFiles(lib, [path, await source('original.md')], ask)
  expect(copy.src).toMatch(/^\.\.\/assets\//)
  expect(link.src).toMatch(externalProjectPath)
  await expect(changeAttachmentFile(lib, link.src, 'relink', async () => path)).rejects.toThrow()
  const result = await changeAttachmentFile(lib, link.src, 'relink', () => localFilePath(lib, copy.src))
  expect(result?.src).toBe(copy.src)
  expect(ask).not.toHaveBeenCalled()
})
