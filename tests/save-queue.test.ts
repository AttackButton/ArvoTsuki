// @vitest-environment node
import { expect, test, vi } from 'vitest'
import { SaveQueue } from '../src/ui/SaveQueue'

test('edição durante a gravação usa a revisão confirmada, mesmo com dois pedidos de salvar', async () => {
  let snapshot = 'A'
  let commit!: (revision: string) => void
  const write = vi
    .fn<(md: string | null, rev: string) => Promise<string>>()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          commit = resolve
        }),
    )
    .mockResolvedValueOnce('r2')
  const queue = new SaveQueue(
    'r0',
    () => snapshot,
    write,
    () => {},
  )
  queue.markChanged()
  const first = queue.flush()
  snapshot = 'B'
  queue.markChanged()
  const second = queue.flush()
  commit('r1')
  await Promise.all([first, second])
  expect(write.mock.calls).toEqual([
    ['A', 'r0'],
    ['B', 'r1'],
  ])
  expect(queue.savedRevision).toBe('r2')
})

test('uma falha mantém a revisão e permite repetir a gravação', async () => {
  const write = vi.fn().mockRejectedValueOnce(Error('disco cheio')).mockResolvedValueOnce('r1')
  const report = vi.fn()
  const queue = new SaveQueue('r0', () => 'nota', write, report)
  queue.markChanged()
  await expect(queue.flush()).rejects.toThrow('disco cheio')
  expect(queue.savedRevision).toBeNull()
  await queue.flush()
  expect(write.mock.calls).toEqual([
    ['nota', 'r0'],
    ['nota', 'r0'],
  ])
  expect(report).toHaveBeenLastCalledWith('saved')
})

test('salvar sem edição usa o corpo em disco mesmo junto de um flush ou de uma nova edição', async () => {
  const snapshot = vi.fn(() => 'Texto editado')
  let finishHeader!: (revision: string) => void
  const write = vi.fn<(md: string | null, revision: string) => Promise<string>>()
    .mockImplementationOnce(() => new Promise((resolve) => { finishHeader = resolve }))
    .mockResolvedValueOnce('r2')
  const queue = new SaveQueue('r0', snapshot, write, () => {})
  const idle = queue.flush()
  const manual = queue.save()
  expect(write.mock.calls).toEqual([[null, 'r0']])
  expect(snapshot).not.toHaveBeenCalled()
  queue.markChanged()
  const autosave = queue.flush()
  finishHeader('r1')
  await Promise.all([idle, manual, autosave])
  expect(write.mock.calls).toEqual([[null, 'r0'], ['Texto editado', 'r1']])
  expect(queue.savedRevision).toBe('r2')
})

function autosaving(checkpoint?: (markdown: string, revision: string) => Promise<void>) {
  let content = ''
  let revision = 0
  const snapshot = vi.fn(() => content)
  const report = vi.fn()
  const write = vi.fn(async (_md: string | null, _revision: string) => 'r' + (++revision))
  const writer = new SaveQueue('r0', snapshot, write, report, checkpoint)
  function edit(text: string, kind?: Parameters<SaveQueue['markChanged']>[0]) {
    content = text
    writer.markChanged(kind)
  }
  return { snapshot, write, writer, edit, report }
}

test('a cópia pendente inclui teclas recentes, não antecipa o estado Salvo e evita serializar a nota duas vezes', async () => {
  vi.useFakeTimers()
  try {
    const checkpoint = vi.fn().mockResolvedValue(undefined)
    const { edit, write, writer, report, snapshot } = autosaving(checkpoint)
    edit('A')
    await vi.advanceTimersByTimeAsync(0)
    expect(checkpoint).not.toHaveBeenCalled()
    edit('AB')
    await vi.advanceTimersByTimeAsync(80)
    edit('ABC')
    await vi.advanceTimersByTimeAsync(39)
    expect(checkpoint).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(checkpoint.mock.calls).toEqual([['ABC', 'r1']])
    expect(writer.savedRevision).toBeNull()
    expect(report).toHaveBeenLastCalledWith('pending')
    expect(write.mock.calls).toEqual([['A', 'r0']])
    await vi.advanceTimersByTimeAsync(280)
    expect(write.mock.calls).toEqual([['A', 'r0'], ['ABC', 'r1']])
    expect(writer.savedRevision).toBe('r2')
    expect(snapshot).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('limita as cópias a uma por segundo na digitação contínua e descarta a amostra ao editar de novo', async () => {
  vi.useFakeTimers()
  try {
    const times: number[] = []
    const { edit, write, writer } = autosaving(async () => { times.push(performance.now()) })
    for (let i = 1; i <= 100; i++) {
      edit('x'.repeat(i))
      await vi.advanceTimersByTimeAsync(50)
    }
    expect(times.length).toBeLessThanOrEqual(5)
    await vi.advanceTimersByTimeAsync(60000)
    expect(times[0]).toBe(170)
    expect(times.length).toBeGreaterThan(1)
    // The final group can still be pending for part of the sixth second.
    expect(times.length).toBeLessThanOrEqual(6)
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(1000)
    expect(write.mock.calls.at(-1)![0]).toBe('x'.repeat(100))
    expect(write.mock.calls.length).toBeLessThanOrEqual(8)
    expect(writer.savedRevision).not.toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('salvar, limpar, cancelar e colar cancelam o agendamento da cópia de digitação', async () => {
  vi.useFakeTimers()
  try {
    const checkpoint = vi.fn()
    const { edit, writer } = autosaving(checkpoint)
    edit('A')
    await vi.advanceTimersByTimeAsync(0)
    edit('AB')
    await writer.flush()
    edit('ABC')
    edit('', 'empty')
    await vi.advanceTimersByTimeAsync(500)
    edit('Colado', 'immediate')
    await vi.advanceTimersByTimeAsync(0)
    edit('Colado.')
    writer.cancelScheduled()
    await vi.advanceTimersByTimeAsync(500)
    expect(checkpoint).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('a falha na cópia auxiliar adianta a gravação normal sem impedir o salvamento', async () => {
  vi.useFakeTimers()
  try {
    const checkpoint = vi.fn().mockRejectedValue(Error('Falha ao criar cópia'))
    const { edit, write, writer, report, snapshot } = autosaving(checkpoint)
    edit('A')
    await vi.advanceTimersByTimeAsync(0)
    edit('AB')
    await vi.advanceTimersByTimeAsync(120)
    expect(checkpoint.mock.calls).toEqual([['AB', 'r1']])
    expect(write.mock.calls).toEqual([['A', 'r0'], ['AB', 'r1']])
    expect(writer.savedRevision).toBe('r2')
    expect(report).toHaveBeenLastCalledWith('saved')
    expect(snapshot).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('grava a primeira alteração sem aguardar o temporizador e só volta a trabalhar com edição', async () => {
  vi.useFakeTimers()
  try {
    const { edit, write, writer, snapshot } = autosaving()
    edit('Primeiro trecho')
    expect(snapshot).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(0)
    expect(write.mock.calls).toEqual([['Primeiro trecho', 'r0']])
    expect(writer.savedRevision).toBe('r1')
    await vi.advanceTimersByTimeAsync(60000)
    await writer.flush()
    expect(snapshot).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    edit('Outro trecho')
    await vi.advanceTimersByTimeAsync(0)
    expect(write).toHaveBeenLastCalledWith('Outro trecho', 'r1')
  } finally { vi.useRealTimers() }
})

test('agrupa as teclas durante a digitação contínua e esvazia a fila depois da última pausa', async () => {
  vi.useFakeTimers()
  try {
    const { edit, write, writer, snapshot } = autosaving()
    for (let i = 1; i <= 100; i++) {
      edit('a'.repeat(i))
      await vi.advanceTimersByTimeAsync(50)
      const last = write.mock.calls.at(-1)![0]!
      expect(i - last.length).toBeLessThanOrEqual(16)
    }
    await vi.advanceTimersByTimeAsync(400)
    expect(write.mock.calls.at(-1)![0]).toBe('a'.repeat(100))
    expect(write.mock.calls.length).toBeLessThanOrEqual(8)
    expect(snapshot.mock.calls.length).toBe(write.mock.calls.length)
    expect(writer.savedRevision).not.toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('uma substituição rápida evita gravar o vazio intermediário e a limpeza intencional é persistida', async () => {
  vi.useFakeTimers()
  try {
    const { edit, write } = autosaving()
    edit('', 'empty')
    await vi.advanceTimersByTimeAsync(120)
    edit('Novo texto', 'immediate')
    await vi.advanceTimersByTimeAsync(0)
    expect(write.mock.calls).toEqual([['Novo texto', 'r0']])
    edit('', 'empty')
    await vi.advanceTimersByTimeAsync(500)
    expect(write).toHaveBeenLastCalledWith('', 'r1')
    edit('Outra versão', 'immediate')
    await vi.advanceTimersByTimeAsync(0)
    expect(write).toHaveBeenLastCalledWith('Outra versão', 'r2')
  } finally { vi.useRealTimers() }
})

test('protege o recorte imediatamente durante um salvamento e usa a última colagem após confirmar a cópia', async () => {
  vi.useFakeTimers()
  try {
    const write = vi.fn<(md: string | null, revision: string) => Promise<string>>()
    let saved!: (revision: string) => void
    let protectedCopy!: () => void
    write.mockImplementationOnce(() => new Promise(resolve => { saved = resolve })).mockResolvedValue('r2')
    const protect = vi.fn(() => new Promise<void>(resolve => { protectedCopy = resolve }))
    let text = 'Primeiro'
    const snapshot = vi.fn(() => text)
    const writer = new SaveQueue('r0', snapshot, write, vi.fn())
    writer.markChanged()
    await vi.advanceTimersByTimeAsync(0)
    text = ''
    writer.markChanged('empty', protect)
    expect(protect).toHaveBeenCalledWith('r0')
    saved('r1')
    await vi.advanceTimersByTimeAsync(1000)
    expect(writer.savedRevision).toBeNull()
    expect(snapshot).toHaveBeenCalledTimes(1)
    text = 'Colado de volta'
    writer.markChanged('immediate')
    const flushing = writer.flush()
    protectedCopy()
    await flushing
    expect(write.mock.calls).toEqual([['Primeiro', 'r0'], ['Colado de volta', 'r1']])
    expect(protect).toHaveBeenCalledTimes(1)
    expect(writer.savedRevision).toBe('r2')
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('uma falha na proteção impede a substituição até o usuário repetir o salvamento', async () => {
  vi.useFakeTimers()
  try {
    const { writer, report, write, snapshot } = autosaving()
    const failure = Error('Sem espaço para a cópia de recuperação.')
    const protect = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(undefined)
    writer.markChanged('empty', protect)
    await vi.advanceTimersByTimeAsync(10000)
    expect(protect).toHaveBeenCalledTimes(1)
    expect(write).not.toHaveBeenCalled()
    expect(snapshot).not.toHaveBeenCalled()
    expect(report).toHaveBeenLastCalledWith('failed', failure)
    expect(writer.savedRevision).toBeNull()
    await writer.save()
    expect(protect.mock.calls).toEqual([['r0'], ['r0']])
    expect(write.mock.calls).toEqual([['', 'r0']])
    expect(writer.savedRevision).toBe('r1')
  } finally { vi.useRealTimers() }
})

test('uma segunda colagem aguarda só a confirmação da gravação anterior e inclui as teclas pendentes', async () => {
  vi.useFakeTimers()
  try {
    const { edit, write, writer, report } = autosaving()
    let finish!: (revision: string) => void
    write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValueOnce('r2')
    edit('Vídeo', 'immediate')
    await vi.advanceTimersByTimeAsync(20)
    edit('Vídeo e ')
    edit('Vídeo e texto', 'immediate')
    edit('Vídeo e texto.')
    await vi.advanceTimersByTimeAsync(10)
    expect(write.mock.calls).toEqual([['Vídeo', 'r0']])
    expect(report).not.toHaveBeenCalledWith('saved')
    finish('r1')
    await vi.advanceTimersByTimeAsync(0)
    expect(write.mock.calls).toEqual([['Vídeo', 'r0'], ['Vídeo e texto.', 'r1']])
    expect(writer.savedRevision).toBe('r2')
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('continua agrupando edições durante uma gravação demorada sem anunciar salvo cedo demais', async () => {
  vi.useFakeTimers()
  try {
    const { edit, write, writer, report } = autosaving()
    let finish!: (revision: string) => void
    write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    edit('A')
    await vi.advanceTimersByTimeAsync(50)
    edit('B')
    await vi.advanceTimersByTimeAsync(50)
    finish('r1')
    await vi.advanceTimersByTimeAsync(0)
    expect(report).not.toHaveBeenCalledWith('saved')
    expect(writer.savedRevision).toBeNull()
    expect(write).toHaveBeenCalledTimes(1)
    edit('C')
    await writer.flush()
    await vi.advanceTimersByTimeAsync(2000)
    expect(write.mock.calls).toEqual([['A', 'r0'], ['C', 'r1']])
    expect(report).toHaveBeenLastCalledWith('saved')
  } finally { vi.useRealTimers() }
})

test('um salvamento que falha mantém a edição disponível e não entra em repetição automática', async () => {
  vi.useFakeTimers()
  try {
    const { edit, write, writer, report } = autosaving()
    const failure = Error('disco cheio')
    write.mockRejectedValueOnce(failure)
    edit('Texto')
    await vi.advanceTimersByTimeAsync(30000)
    expect(writer.savedRevision).toBeNull()
    expect(report).toHaveBeenLastCalledWith('failed', failure)
    expect(write).toHaveBeenCalledTimes(1)
    await writer.flush()
    expect(write).toHaveBeenLastCalledWith('Texto', 'r0')
    expect(writer.savedRevision).toBe('r1')
  } finally { vi.useRealTimers() }
})

test('avisa uma única vez quando a gravação para de avançar, mesmo enquanto se digita e pede para salvar', async () => {
  vi.useFakeTimers()
  try {
    const { edit, write, writer, report } = autosaving()
    let finish!: (revision: string) => void
    write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValueOnce('r2')
    edit('A')
    await vi.advanceTimersByTimeAsync(3000)
    edit('AB')
    const manual = writer.save()
    await vi.advanceTimersByTimeAsync(1999)
    expect(report).not.toHaveBeenCalledWith('slow')
    await vi.advanceTimersByTimeAsync(1)
    expect(report).toHaveBeenLastCalledWith('slow')
    edit('ABC')
    await vi.advanceTimersByTimeAsync(60000)
    expect(report).toHaveBeenLastCalledWith('slow')
    expect(report.mock.calls.filter(([state]) => state === 'slow')).toHaveLength(1)
    expect(write).toHaveBeenCalledTimes(1)
    expect(writer.savedRevision).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    finish('r1')
    await manual
    expect(write.mock.calls).toEqual([['A', 'r0'], ['ABC', 'r1']])
    expect(report).toHaveBeenLastCalledWith('saved')
    expect(writer.savedRevision).toBe('r2')
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('uma proteção demorada tem seu próprio aviso e a gravação seguinte recebe um novo prazo', async () => {
  vi.useFakeTimers()
  try {
    const { writer, report, write, edit } = autosaving()
    let protectedCopy!: () => void
    let committed!: (revision: string) => void
    const protect = vi.fn(() => new Promise<void>(resolve => { protectedCopy = resolve }))
    write.mockImplementationOnce(() => new Promise(resolve => { committed = resolve }))
    writer.markChanged('empty', protect)
    await vi.advanceTimersByTimeAsync(4999)
    expect(report).not.toHaveBeenCalledWith('slow')
    await vi.advanceTimersByTimeAsync(1)
    expect(report).toHaveBeenLastCalledWith('slow')
    edit('Colado de volta', 'immediate')
    expect(report).toHaveBeenLastCalledWith('slow')
    expect(write).not.toHaveBeenCalled()
    protectedCopy()
    await vi.advanceTimersByTimeAsync(4999)
    expect(write.mock.calls).toEqual([['Colado de volta', 'r0']])
    expect(report).toHaveBeenLastCalledWith('saving')
    await vi.advanceTimersByTimeAsync(1)
    expect(report).toHaveBeenLastCalledWith('slow')
    expect(report.mock.calls.filter(([state]) => state === 'slow')).toHaveLength(2)
    committed('r1')
    await writer.flush()
    expect(report).toHaveBeenLastCalledWith('saved')
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('uma falha após o aviso preserva o erro e permite repetir sem reaproveitar o aviso anterior', async () => {
  vi.useFakeTimers()
  try {
    const { writer, report, write, edit } = autosaving()
    const error = Error('Falha no disco')
    let fail!: (error: Error) => void
    write.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
    edit('Nota')
    await vi.advanceTimersByTimeAsync(5000)
    expect(report).toHaveBeenLastCalledWith('slow')
    fail(error)
    await vi.advanceTimersByTimeAsync(0)
    expect(report).toHaveBeenLastCalledWith('failed', error)
    expect(writer.savedRevision).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    edit('Nota corrigida')
    expect(report).toHaveBeenLastCalledWith('pending')
    await writer.flush()
    expect(write).toHaveBeenLastCalledWith('Nota corrigida', 'r0')
    expect(report).toHaveBeenLastCalledWith('saved')
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('a proteção da substituição em lote é solicitada somente para a gravação preparada correspondente', async () => {
  const { writer, write } = autosaving()
  const apply = vi.fn()
  await writer.writePrepared('Substituição', 'r0', apply, true)
  await writer.writePrepared('Formatação', 'r1', apply)
  expect(write.mock.calls).toEqual([['Substituição', 'r0', true], ['Formatação', 'r1']])
  expect(apply).toHaveBeenCalledTimes(2)
})
