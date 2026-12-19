// @vitest-environment node
import { raster } from './synthetic/images'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ImageOCR, imageReviewKey, OCRUnavailableError } from '../electron/image-ocr'
import type { OcrEngine } from '../electron/ocr-engine'
import * as models from '../src/shared/ocr-models'

const name = '9b34f563-aa96-4749-b81b-4e9af3c8330e.png'
const src = '../assets/' + name
const png = raster('png')
const result = {
  text: 'Validar',
  words: [{ from: 0, to: 7, x: 0.1, y: 0.2, width: 0.3, height: 0.4, confidence: 0.95 }],
}
let root: string
let service: ImageOCR

function start(version = 'test-v1', languages?: string[]) {
  const recognize = vi.fn<OcrEngine['recognize']>().mockResolvedValue(result)
  service = new ImageOCR(root, { version, recognize, close: vi.fn() }, languages)
  return recognize
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-ocr-'))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'assets', name), png)
})
afterEach(async () => {
  service?.close()
  await rm(root, { recursive: true, force: true })
})

it('reutiliza o conteúdo entre consultas simultâneas, anexos diferentes e reaberturas, mesmo se mudar a data', async () => {
  const copy = name.replace('9b34', '9b35')
  await writeFile(join(root, 'assets', copy), png)
  const run = start()
  expect(await Promise.all([service.recognize(src), service.recognize('../assets/' + copy)])).toEqual(['Validar', 'Validar'])
  expect(run).toHaveBeenCalledTimes(1)
  expect(run.mock.calls[0][1]).toEqual(['por', 'eng'])
  expect(run.mock.calls[0][3]).toBe('image')
  service.close()
  await utimes(join(root, 'assets', name), new Date(0), new Date(0))
  const reopened = start()
  expect(await service.recognize(src)).toBe('Validar')
  expect(reopened).not.toHaveBeenCalled()
})

it('reprocessa quando mudam os bytes do anexo, a versão do motor ou os idiomas', async () => {
  const run = start()
  await service.recognize(src)
  await writeFile(join(root, 'assets', name), Buffer.concat([png, Buffer.of(0)]))
  run.mockResolvedValueOnce({ text: 'Alterado', words: [] })
  expect(await service.recognize(src)).toBe('Alterado')
  expect(run).toHaveBeenCalledTimes(2)
  service.close()
  const upgraded = start('test-v2')
  await service.recognize(src)
  expect(upgraded).toHaveBeenCalledTimes(1)
  service.close()
  const english = start('test-v2', ['eng'])
  await service.recognize(src)
  expect(english.mock.calls[0][1]).toEqual(['eng'])
})

it('invalida a transcrição após atualizar os pesos mesmo sem mudar o código do idioma', async () => {
  start()
  await service.recognize(src)
  service.close()
  const replacement = models.ocrModelDigest('spa')
  const digest = vi.spyOn(models, 'ocrModelDigest').mockReturnValueOnce(replacement)
  try {
    const upgraded = start()
    await service.recognize(src)
    expect(upgraded).toHaveBeenCalledTimes(1)
  } finally { digest.mockRestore() }
})

it('descarta o texto anterior se a imagem for substituída durante a leitura', async () => {
  const run = start().mockImplementationOnce(async () => {
    await writeFile(join(root, 'assets', name), Buffer.concat([png, Buffer.of(1)]))
    return { text: 'Anterior', words: [] }
  })
  await expect(service.recognize(src)).rejects.toThrow('Anexo de imagem inválido')
  expect(await service.recognize(src)).toBe('Validar')
  expect(run).toHaveBeenCalledTimes(2)
})

it('mantém caixas e confiança de páginas ao reabrir, sem confundir o resultado com o de uma imagem idêntica', async () => {
  const signal = new AbortController().signal
  const run = start().mockResolvedValueOnce({ text: 'Imagem', words: [] })
  expect(await service.recognize(src)).toBe('Imagem')
  expect(await service.recognizePage(png, signal)).toEqual(result)
  expect(run.mock.calls[1][3]).toBe('page')
  service.close()
  const reopened = start()
  expect(await service.recognizePage(png, signal)).toEqual({ ...result, cached: true })
  expect(await service.recognize(src)).toBe('Imagem')
  expect(reopened).not.toHaveBeenCalled()
})

it.each(['image', 'page'])('refaz a leitura de %s mesmo após reabrir e atualiza o cache da próxima consulta', async layout => {
  const signal = new AbortController().signal
  const read = (rescan = false) => layout === 'image'
    ? service.read(src, signal, true, rescan)
    : service.recognizePage(png, signal, rescan)
  start()
  expect(await read()).toEqual(result)
  service.close()
  const replacement = { text: 'Resultado novo', words: [] }
  const run = start().mockResolvedValueOnce(replacement)
  expect(await Promise.all([read(true), read()])).toEqual([replacement, { ...replacement, cached: true }])
  expect(run).toHaveBeenCalledTimes(1)
  service.close()
  const db = new DatabaseSync(join(root, 'ocr-cache', 'text.sqlite'), { readOnly: true })
  try {
    const rows = db.prepare('SELECT value FROM recognition').all()
    expect(rows.map(row => JSON.parse(String(row.value)))).toEqual([replacement])
  } finally { db.close() }
  const reopened = start()
  expect(await read()).toEqual({ ...replacement, cached: true })
  expect(reopened).not.toHaveBeenCalled()
})

it.each(['image', 'page'])('mantém o texto de %s após releitura vazia, falha ou cancelamento', async layout => {
  const read = (rescan = false, signal = new AbortController().signal) => layout === 'image'
    ? service.read(src, signal, true, rescan)
    : service.recognizePage(png, signal, rescan)
  const run = start()
  await read()
  const empty = { text: '  ', words: [] }
  run.mockResolvedValueOnce(empty)
  expect(await read(true)).toEqual(empty)
  expect(await read()).toEqual({ ...result, cached: true })
  run.mockRejectedValueOnce(Error('Falha do motor'))
  await expect(read(true)).rejects.toThrow('Falha do motor')
  expect(await read()).toEqual({ ...result, cached: true })
  const controller = new AbortController()
  run.mockImplementationOnce(async () => {
    controller.abort()
    return { text: 'Descartar', words: [] }
  })
  await expect(read(true, controller.signal)).rejects.toHaveProperty('name', 'AbortError')
  expect(await read()).toEqual({ ...result, cached: true })
  expect(run).toHaveBeenCalledTimes(4)
})

it('preserva o cache de outro anexo idêntico se a imagem mudar durante a releitura', async () => {
  const copy = name.replace('9b34', '9b35')
  await writeFile(join(root, 'assets', copy), png)
  const run = start()
  await service.read(src)
  run.mockImplementationOnce(async () => {
    await writeFile(join(root, 'assets', name), Buffer.concat([png, Buffer.of(1)]))
    return { text: 'Descartar', words: [] }
  })
  await expect(service.read(src, undefined, true, true)).rejects.toThrow('Anexo de imagem inválido')
  expect(await service.read('../assets/' + copy)).toEqual({ ...result, cached: true })
  expect(run).toHaveBeenCalledTimes(2)
})

it('reabre ambas as ordens com uma única leitura e rejeita intervalos inválidos na alternativa', async () => {
  const both = { ...result, byRow: { text: 'Por linha', words: result.words } }
  const run = start().mockResolvedValue(both)
  expect(await service.recognize(src)).toBe(result.text)
  expect(await service.read(src)).toEqual({ ...both, cached: true })
  expect(run).toHaveBeenCalledTimes(1)
  service.close()
  const reopened = start()
  expect(await service.read(src)).toEqual({ ...both, cached: true })
  expect(reopened).not.toHaveBeenCalled()
  service.close()
  const db = new DatabaseSync(join(root, 'ocr-cache', 'text.sqlite'))
  try {
    db.prepare('UPDATE recognition SET value=?').run(JSON.stringify({
      ...result, byRow: { text: 'X', words: result.words },
    }))
  } finally { db.close() }
  const retry = start()
  expect(await service.read(src)).toEqual(result)
  expect(retry).toHaveBeenCalledTimes(1)
})

it('guarda e valida os ruídos e as duas ordens completas para revisão após reabrir', async () => {
  const item = { x: .01, y: .05, width: .08, height: .1, confidence: .57, text: 'ay' }
  const original = { ...result, text: 'Validar\n\nay' }
  const both = { ...result, noise: [item], unfiltered: { ...original, byRow: original } }
  start().mockResolvedValue(both)
  expect(await service.recognize(src)).toBe('Validar')
  service.close()
  const reopened = start()
  expect(await service.read(src)).toEqual({ ...both, cached: true })
  expect(reopened).not.toHaveBeenCalled()
  service.close()
  for (const corrupted of [
    { ...both, noise: [{ ...item, width: 1 }] },
    { ...both, noise: [{ ...item, text: '' }] },
    { ...both, noise: Array(65).fill(item) },
    { ...both, unfiltered: undefined },
    { ...both, unfiltered: { ...original, byRow: { ...result, text: '' } } },
  ]) {
    const db = new DatabaseSync(join(root, 'ocr-cache', 'text.sqlite'))
    try { db.prepare('UPDATE recognition SET value=?').run(JSON.stringify(corrupted)) }
    finally { db.close() }
    const retry = start()
    expect(await service.read(src)).toEqual(result)
    expect(retry).toHaveBeenCalledTimes(1)
    service.close()
  }
})

it('relê imagens e páginas de layouts anteriores e mantém a limpeza por origem', async () => {
  const signal = new AbortController().signal
  start()
  await service.recognizePage(png, signal)
  service.close()
  const db = new DatabaseSync(join(root, 'ocr-cache', 'text.sqlite'))
  try {
    for (const layout of [':image:', ':image:orders-v1:', ':image:orders-v2:', ':image:orders-v3:', ':image:orders-v4:', ':page:']) {
      const copied = db.prepare(`INSERT INTO recognition (key, value, bytes)
        SELECT replace(key, ':page:layout-v3:', ?), value, bytes FROM recognition WHERE key LIKE '%:page:layout-v3:%'`).run(layout)
      expect(copied.changes).toBe(1)
    }
    db.exec("UPDATE recognition SET key=replace(key, ':page:layout-v3:', ':page:layout-v2:')")
  } finally { db.close() }
  const run = start().mockResolvedValue({ text: 'Nova ordem', words: [] })
  expect(await service.recognize(src)).toBe('Nova ordem')
  const page = { text: 'Nova ordem', words: [] }
  expect(await service.recognizePage(png, signal)).toEqual(page)
  expect(run).toHaveBeenCalledTimes(2)
  expect(await service.clearSources([src], [])).toBe(6)
  expect(await service.recognizePage(png, signal)).toEqual({ ...page, cached: true })
  expect(await service.clearSources([], [createHash('sha256').update(png).digest('hex')])).toBe(3)
})

it('lê áreas sem consultar nem substituir o reconhecimento completo no cache e na busca', async () => {
  const run = start()
  const areas = [{ kind: 'include', x: .25, y: .1, width: .5, height: .8 }] as const
  const partial = { text: 'Parte', words: [] }
  run.mockResolvedValueOnce(partial)
  expect(await service.read(src, undefined, true, false, [...areas])).toEqual(partial)
  expect(run.mock.calls[0][4]).toEqual(areas)
  expect(await service.inspectImage(src)).toBe(false)
  expect(await readdir(root)).toEqual(['assets'])
  expect(await service.recognize(src)).toBe(result.text)
  run.mockResolvedValueOnce(partial)
  expect(await service.read(src, undefined, true, true, [...areas])).toEqual(partial)
  expect(await service.read(src, undefined, true, false, [])).toEqual({ ...result, cached: true })
  expect(await service.recognize(src)).toBe(result.text)
  expect(run).toHaveBeenCalledTimes(3)
})

it('rejeita áreas fora dos limites e tipos desconhecidos antes de iniciar o reconhecimento', async () => {
  const run = start()
  const area = { kind: 'include', x: .25, y: .1, width: .5, height: .8 } as const
  for (const regions of [
    [{ ...area, x: Number.NaN }], [{ ...area, height: 0 }], [{ ...area, width: 1 }], [{ ...area, y: -.1 }],
    [{ ...area, kind: 'other' as 'include' }], Array(17).fill(area), Array(1),
  ]) await expect(service.read(src, undefined, true, false, regions)).rejects.toThrow('Operação inválida')
  expect(run).not.toHaveBeenCalled()
})

it('ignora o cache em modo manual privado e permite limpar o índice sem apagar o anexo', async () => {
  const run = start()
  await service.recognize(src, undefined, false)
  expect(await service.read(src, undefined, false, true)).toEqual(result)
  expect(await readdir(root)).toEqual(['assets'])
  await service.recognize(src)
  run.mockResolvedValueOnce({ text: 'Privado', words: [] })
  expect(await service.read(src, undefined, false, true)).toEqual({ text: 'Privado', words: [] })
  expect(await service.recognize(src)).toBe('Validar')
  expect(run).toHaveBeenCalledTimes(4)
  await service.clear()
  const reopened = start()
  expect(await service.recognize(src)).toBe('Validar')
  expect(reopened).toHaveBeenCalledTimes(1)
})

it('mantém no cache uma captura sem texto e rejeita uma imagem acima do limite antes da decodificação', async () => {
  const run = start().mockResolvedValue({ text: '', words: [] })
  expect(await service.recognize(src)).toBe('')
  expect(await service.recognize(src)).toBe('')
  const wide = Buffer.from(png)
  wide.writeUInt32BE(4096, 16)
  wide.writeUInt32BE(4096, 20)
  await writeFile(join(root, 'assets', name), wide)
  await expect(service.recognize(src)).rejects.toThrow('16 megapixels')
  expect(run).toHaveBeenCalledTimes(1)
})

it('recusa endereços remotos, caminhos externos, SVG e GIF antes de iniciar o motor', async () => {
  const run = start()
  for (const source of ['https://example.org/imagem.png', '/tmp/teste.png', src + '/../../teste.png', src.replace('.png', '.svg'), src.replace('.png', '.gif')]) {
    await expect(service.recognize(source)).rejects.toThrow('anexo local')
  }
  expect(run).not.toHaveBeenCalled()
})

it('interrompe a busca cancelada e permite que outro leitor do mesmo anexo termine', async () => {
  const controller = new AbortController()
  const run = start().mockImplementationOnce(async (_bytes, _languages, signal) => {
    controller.abort()
    signal.throwIfAborted()
    return result
  })
  const canceled = service.recognize(src, controller.signal)
  const copy = service.recognize(src)
  await expect(canceled).rejects.toHaveProperty('name', 'AbortError')
  expect(await copy).toBe('Validar')
  expect(run).toHaveBeenCalledTimes(2)
})

it('cancela páginas na fila sem esperar a imagem em curso e sem interromper as demais leituras', async () => {
  let started!: () => void, release!: () => void
  const active = new Promise<void>(resolve => { started = resolve })
  const finish = new Promise<void>(resolve => { release = resolve })
  const run = start().mockImplementationOnce(async () => {
    started()
    await finish
    return result
  })
  const slow = service.read(src)
  await active
  const abort = new AbortController()
  const queued = service.recognizePage(png, abort.signal)
  const next = service.recognizePage(png, new AbortController().signal)
  try {
    abort.abort()
    await expect(queued).rejects.toHaveProperty('name', 'AbortError')
    expect(run).toHaveBeenCalledTimes(1)
    expect(run.mock.calls[0][2].aborted).toBe(false)
  } finally { release() }
  expect(await slow).toEqual(result)
  expect(await next).toEqual(result)
  expect(run).toHaveBeenCalledTimes(2)
})

it('preserva quebras de linha no cache e descarta separadores inválidos', async () => {
  const sample = {
    text: 'Validar texto',
    words: [...result.words, { ...result.words[0], from: 8, to: 13, breakBefore: '\n' as const }],
  }
  start().mockResolvedValueOnce(sample)
  await service.read(src)
  expect(await service.read(src)).toEqual({ ...sample, cached: true })
  service.close()
  const db = new DatabaseSync(join(root, 'ocr-cache', 'text.sqlite'))
  try {
    db.prepare('UPDATE recognition SET value=?').run(JSON.stringify({
      ...sample, words: [{ ...result.words[0], breakBefore: 'inválido' }],
    }))
  } finally { db.close() }
  const run = start()
  expect(await service.read(src)).toEqual(result)
  expect(run).toHaveBeenCalledTimes(1)
})

it('distingue motor indisponível de falha pontual e não memoriza os erros', async () => {
  start().mockRejectedValueOnce(Object.assign(Error('Modelo ausente'), { name: 'OCRUnavailableError' }))
    .mockRejectedValueOnce(Error('Falha de leitura'))
  await expect(service.recognize(src)).rejects.toBeInstanceOf(OCRUnavailableError)
  await expect(service.recognize(src)).rejects.toThrow('Falha de leitura')
  await expect(service.recognize(src)).resolves.toBe('Validar')
})

it('usa cache em memória quando o índice derivado no disco está corrompido', async () => {
  await mkdir(join(root, 'ocr-cache'))
  await writeFile(join(root, 'ocr-cache', 'text.sqlite'), 'cache inválido')
  const run = start()
  expect(await service.recognize(src)).toBe('Validar')
  expect(await service.recognize(src)).toBe('Validar')
  expect(run).toHaveBeenCalledTimes(1)
})

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const signal = new AbortController().signal

it('usa o conteúdo do anexo validado como chave das revisões manuais sem abrir o cache de OCR', async () => {
  expect(await imageReviewKey(root, src)).toBe(hash(png))
  await expect(imageReviewKey(root, 'https://example.org/test.png')).rejects.toThrow()
  const changed = Buffer.concat([png, Buffer.of(2)])
  await writeFile(join(root, 'assets', name), changed)
  expect(await imageReviewKey(root, src)).toBe(hash(changed))
  expect(await readdir(root)).toEqual(['assets'])
})

it('inspeciona anexos sem iniciar o OCR nem criar um índice e considera a leitura sem texto concluída', async () => {
  const run = start().mockResolvedValue({ text: '', words: [] })
  expect(await service.inspectImage(src)).toBe(false)
  expect(await service.inspectPages([hash(png)])).toEqual([false])
  expect(await service.clearSources([src], [hash(png)])).toBe(0)
  expect(await readdir(root)).toEqual(['assets'])
  expect(run).not.toHaveBeenCalled()
  await service.read(src)
  expect(await service.inspectImage(src)).toBe(true)
  expect(await service.inspectPages([hash(png)])).toEqual([false])
  await writeFile(join(root, 'assets', name), Buffer.concat([png, Buffer.of(1)]))
  expect(await service.inspectImage(src)).toBe(false)
  expect(run).toHaveBeenCalledTimes(1)
})

it('consulta lotes de páginas pelo índice e ainda valida resultados, duplicatas e versões', async () => {
  const list = Array.from({ length: 500 }, (_, i) => hash(Buffer.from(String(i))))
  list[12] = list[200] = hash(png)
  start()
  await service.recognizePage(png, signal)
  const expected = list.map(value => value === hash(png))
  expect(await service.inspectPages(list)).toEqual(expected)
  await expect(service.inspectPages([...list, 'inválido'])).rejects.toThrow('PDF')
  service.close()
  start('v2')
  expect((await service.inspectPages(list)).some(Boolean)).toBe(false)
  service.close()
  const db = new DatabaseSync(join(root, 'ocr-cache', 'text.sqlite'))
  try { db.exec("UPDATE recognition SET value='{}'") } finally { db.close() }
  const run = start()
  expect((await service.inspectPages(list)).some(Boolean)).toBe(false)
  expect(run).not.toHaveBeenCalled()
})

it('mantém o cache antigo intacto ao inspecionar e só migra no reconhecimento', async () => {
  await mkdir(join(root, 'ocr-cache'))
  const path = join(root, 'ocr-cache', 'text.sqlite')
  const legacy = new DatabaseSync(path)
  legacy.exec('CREATE TABLE results (id TEXT)')
  legacy.close()
  start()
  await service.inspectImage(src)
  await service.inspectPages([hash(png)])
  const tables = () => {
    const db = new DatabaseSync(path, { readOnly: true })
    try { return db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name) }
    finally { db.close() }
  }
  expect(tables()).toEqual(['results'])
  await service.read(src)
  expect(tables()).toEqual(['recognition'])
})

it('limpa só os conteúdos escolhidos em todas as versões e mantém PDFs separados das imagens iguais', async () => {
  const other = Buffer.concat([png, Buffer.of(1)])
  const copy = name.replace('9b34', '9b35')
  await writeFile(join(root, 'assets', copy), png)
  const pages = [hash(other), hash(png), hash(other)]
  for (const version of ['a', 'b']) {
    start(version)
    expect(await service.inspectImage(src)).toBe(false)
    expect(await service.inspectPages(pages)).toEqual([false, false, false])
    await service.read(src)
    await service.recognizePage(png, signal)
    await service.recognizePage(other, signal)
    service.close()
  }
  const inspect = start('b')
  expect(await service.inspectImage('../assets/' + copy)).toBe(true)
  expect(await service.inspectPages(pages)).toEqual([true, true, true])
  expect(await service.clearSources([src, src, '../assets/' + copy], [hash(other), hash(other)])).toBe(4)
  expect(await service.inspectImage(src)).toBe(false)
  expect(await service.inspectPages(pages)).toEqual([false, true, false])
  expect(inspect).not.toHaveBeenCalled()
  service.close()
  const run = start('a')
  expect(await service.inspectImage(src)).toBe(false)
  expect(await service.inspectPages(pages)).toEqual([false, true, false])
  expect(await service.recognizePage(png, signal)).toEqual({ ...result, cached: true })
  expect(run).not.toHaveBeenCalled()
  expect(await service.read(src)).toEqual(result)
  expect(run).toHaveBeenCalledTimes(1)
})

it('rejeita origem externa, hash inválido e cancelamento antes de excluir dados de uma seleção', async () => {
  start()
  await service.read(src)
  await service.recognizePage(png, signal)
  await expect(service.clearSources([src, 'https://example.org/image.png'], [hash(png)])).rejects.toThrow('anexo local')
  await expect(service.clearSources([src], [hash(png), '*'])).rejects.toThrow('PDF')
  await expect(service.inspectPages(['X'.repeat(64)])).rejects.toThrow('PDF')
  const stop = new AbortController()
  const pending = service.clearSources([src], [hash(png)], stop.signal)
  stop.abort()
  await expect(pending).rejects.toHaveProperty('name', 'AbortError')
  expect(await service.inspectImage(src)).toBe(true)
  expect(await service.inspectPages([hash(png)])).toEqual([true])
})

it('reverte a seleção inteira quando falha uma exclusão no SQLite e permite tentar de novo', async () => {
  start()
  await service.read(src)
  await service.recognizePage(png, signal)
  const db = new DatabaseSync(join(root, 'ocr-cache', 'text.sqlite'))
  try {
    db.exec(`CREATE TRIGGER fail_second BEFORE DELETE ON recognition
      WHEN (SELECT count(*) FROM recognition) = 1 BEGIN SELECT RAISE(ABORT, 'stop'); END`)
    await expect(service.clearSources([src], [hash(png)])).rejects.toThrow('cache de OCR')
    expect(await service.inspectImage(src)).toBe(true)
    expect(await service.inspectPages([hash(png)])).toEqual([true])
    db.exec('DROP TRIGGER fail_second')
    expect(await service.clearSources([src], [hash(png)])).toBe(2)
  } finally { db.close() }
})

it('descarta o resultado em memória e avisa quando não é possível limpar o disco', async () => {
  await mkdir(join(root, 'ocr-cache'))
  await writeFile(join(root, 'ocr-cache', 'text.sqlite'), 'cache inválido')
  start()
  await service.read(src)
  await service.recognizePage(png, signal)
  await expect(service.clearSources([src], [])).rejects.toThrow('cache de OCR')
  expect(await service.inspectImage(src)).toBe(false)
  expect(await service.inspectPages([hash(png)])).toEqual([true])
})

it('espera as leituras em curso e evita repor o cache por um agendamento automático anterior', async () => {
  const other = name.replace('9b34', '9b35')
  await writeFile(join(root, 'assets', other), Buffer.concat([png, Buffer.of(1)]))
  const run = start()
  service.enqueue([src, '../assets/' + other])
  expect(await service.clearSources([src, '../assets/' + other], [])).toBe(1)
  expect(await service.inspectImage(src)).toBe(false)
  expect(await service.inspectImage('../assets/' + other)).toBe(false)
  expect(run).toHaveBeenCalledTimes(1)
})
