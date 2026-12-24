import { act, type PropsWithChildren } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { defaults } from '../electron/preferences'
import { WorkspaceDialog } from '../src/ui/WorkspaceDialog'
import { nightOptions, palettePreferences, preferenceFields } from '../src/ui/palette-preferences'

vi.mock(import('../src/ui/Controls'), async original => ({
  ...await original(),
  Dialog: ({ children }: PropsWithChildren) => <section>{children}</section>,
}))

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function open(initialQuery?: string, submit = vi.fn(), ocrApi = {
  ocrModels: vi.fn().mockResolvedValue(['por', 'eng']), changeOcrModel: vi.fn(), clearOcrCache: vi.fn(),
}) {
  const manager = {
    api: { listPlugins: vi.fn(), installPlugin: vi.fn(), uninstallPlugin: vi.fn() },
    catalog: { packages: [], errors: [] }, update: vi.fn(),
  }
  await act(() => root.render(<WorkspaceDialog form={{ type: 'preferences', initialQuery }}
    settingsApi={{ exportSettings: vi.fn(), importSettings: vi.fn() }}
    youtubeApi={{ fetchYoutubeTitle: vi.fn() }}
    prefs={defaults} items={[]} busy={false} formError="" pluginManager={manager} ocrApi={ocrApi} submit={submit} close={vi.fn()} />))
  return host.querySelector<HTMLInputElement>('input[type=search]')!
}

test('cada preferência da paleta identifica um controle ou grupo do formulário', async () => {
  const search = await open()
  expect(search.value).toBe('')
  const labels = [...host.querySelectorAll('.preference-results :is(label, legend, summary)')]
    .map(field => field.textContent.trim())
  expect(new Set(palettePreferences.map(pref => pref.query)).size).toBe(palettePreferences.length)
  for (const entry of palettePreferences) {
    if (entry.query === entry.label) expect(labels.some(label => label.includes(entry.label)), entry.label).toBe(true)
  }
})

test('a paleta abre uma seção recolhida e a limpeza volta ao formulário completo', async () => {
  const { query } = preferenceFields.pageDateFormat
  const search = await open(query)
  expect(search.value).toBe(query)
  const section = host.querySelector<HTMLDetailsElement>('.page-date-preferences')!
  expect(section.open).toBe(true)
  expect(section.hasAttribute('data-preference-filtered')).toBe(false)
  const trash = host.querySelector('#pref-use-trash')!.closest('label')!
  expect(trash.hasAttribute('data-preference-filtered')).toBe(true)
  await act(() => host.querySelector<HTMLButtonElement>('[aria-label="Limpar pesquisa"]')!.click())
  expect(search.value).toBe('')
  expect(section.open).toBe(false)
  expect(trash.hasAttribute('data-preference-filtered')).toBe(false)
})

test('a busca por cores dos links mostra os dois controles do tema atual', async () => {
  await open(preferenceFields.linkColors.query)
  expect(host.querySelectorAll('.link-color-option:not([data-preference-filtered]) input[type=color]')).toHaveLength(2)
})

test('a busca por Shorts permite desligar a consulta de título sem mudar a miniatura', async () => {
  const submit = vi.fn()
  await open('Shorts', submit)
  const toggle = host.querySelector<HTMLInputElement>('label:not([data-preference-filtered]) [aria-describedby="youtube-title-lookup-hint"]')!
  expect(toggle.checked).toBe(true)
  const hint = host.querySelector('#youtube-title-lookup-hint')!
  expect(hint.hasAttribute('data-preference-filtered')).toBe(false)
  expect(hint.textContent).toContain('uma vez por inserção')
  await act(() => toggle.click())
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences).toMatchObject({ fetchYoutubeTitleOnInsert: false, pasteYoutubeCards: true })
})

test('edição e salvamento de Markdown são independentes e preservam as escolhas ao desligar a prévia', async () => {
  const submit = vi.fn()
  await open('Markdown', submit)
  const preview = host.querySelector<HTMLInputElement>('#pref-preview-markdown')!
  const edit = host.querySelector<HTMLInputElement>('[aria-describedby="markdown-auto-edit-hint"]')!
  const save = host.querySelector<HTMLInputElement>('[aria-describedby="markdown-auto-save-hint"]')!
  expect(edit.checked).toBe(true)
  expect(save.checked).toBe(false)
  await act(() => edit.click())
  expect(save.disabled).toBe(false)
  await act(() => save.click())
  await act(() => preview.click())
  expect(edit.disabled).toBe(true)
  expect(save.disabled).toBe(true)
  await act(() => preview.click())
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences).toMatchObject({
    previewMarkdown: true, markdownAutoEdit: false, markdownAutoSaveLinked: true,
  })
})

test('a busca por salvamento de arquivos vinculados mostra o alcance e a permissão de abrir Markdown', async () => {
  await open(preferenceFields.markdownAutoSaveLinked.query)
  const preview = host.querySelector<HTMLInputElement>('#pref-preview-markdown')!
  expect(preview.closest('label')!.hasAttribute('data-preference-filtered')).toBe(false)
  const hint = host.querySelector('#markdown-auto-save-hint')!
  expect(hint.hasAttribute('data-preference-filtered')).toBe(false)
  expect(hint.textContent).toContain('arquivo original')
})

test('a busca por colar www encontra os links automáticos e explica a diferença para a digitação', async () => {
  await open('colar www.')
  const control = host.querySelector<HTMLInputElement>('label:not([data-preference-filtered]) [aria-describedby="web-url-linking-hint"]')!
  expect(control.checked).toBe(true)
  const hint = host.querySelector('#web-url-linking-hint')!
  expect(hint.hasAttribute('data-preference-filtered')).toBe(false)
  expect(hint.textContent).toMatch(/Ao digitar.*http:.*https:.*Ao colar texto.*www\./)
})

test('o OCR usa idiomas locais, baixa modelos sob demanda e aplica a seleção ao salvar', async () => {
  const api = {
    ocrModels: vi.fn().mockResolvedValue(['por', 'eng']),
    changeOcrModel: vi.fn().mockResolvedValue(['por', 'eng', 'spa']),
    clearOcrCache: vi.fn().mockResolvedValue(undefined),
  }
  const submit = vi.fn()
  await open('OCR', submit, api)
  const group = host.querySelector('.ocr-preferences')!
  const details = group.querySelector('details')!
  expect(details.open).toBe(true)
  await act(() => { details.dispatchEvent(new Event('toggle')) })
  const [images, auto, pdf] = group.querySelectorAll<HTMLInputElement>(':scope > label input')
  expect(auto.disabled).toBe(true)
  await act(() => images.click())
  expect(auto.disabled).toBe(false)
  await act(() => auto.click())
  await act(() => pdf.click())
  const language = (code: string) => group.querySelector<HTMLInputElement>('[data-preference-keywords="' + code + '"] input')!
  expect(language('spa').disabled).toBe(true)
  await act(() => group.querySelector<HTMLButtonElement>('[aria-label="Baixar Espanhol"]')!.click())
  expect(api.changeOcrModel).toHaveBeenCalledWith('spa', true)
  expect(language('spa').disabled).toBe(false)
  await act(() => language('spa').click())
  expect(group.querySelector<HTMLButtonElement>('[aria-label="Remover Espanhol"]')!.disabled).toBe(true)
  await act(() => group.querySelector<HTMLButtonElement>('.ocr-cache button')!.click())
  expect(api.clearOcrCache).not.toHaveBeenCalled()
  await act(() => document.body.querySelector<HTMLButtonElement>('section > .dialog-actions button.danger')!.click())
  expect(api.clearOcrCache).toHaveBeenCalledTimes(1)
  expect(submit).not.toHaveBeenCalled()
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences).toMatchObject({
    enableImageOCR: true, autoImageOCR: true, enablePdfOCR: true, ocrLanguages: ['por', 'eng', 'spa'],
  })
})

test('configura a paleta e confirmações do leitor de PDF sem alterar as marcações existentes', async () => {
  const submit = vi.fn()
  await open('Leitor de PDF', submit)
  const colors = [...host.querySelectorAll<HTMLInputElement>('.pref-pdf-colors:not([data-preference-filtered]) input[type=color]')]
  expect(colors.map(input => input.value)).toEqual(defaults.pdfColors)
  const group = colors[0].closest('fieldset')!
  const choices = [...group.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
  expect(choices.map(input => input.checked)).toEqual([true, false, false, false, true])
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(colors[2], '#ff0000')
    colors[2].dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(() => choices[2].click())
  await act(() => choices[3].click())
  await act(() => choices[4].click())
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences).toMatchObject({
    pdfColors: defaults.pdfColors.with(2, '#ff0000'), pdfConfirmDelete: true, pdfExpand: false, pdfResume: true, pdfSelectionLinks: true,
    showPdfOccurrences: false,
  })
})

test('a busca encontra o número de ocorrências no cartão do PDF', async () => {
  await open('contagem PDF')
  const labels = [...host.querySelectorAll('.pref-check:not([data-preference-filtered])')]
  expect(labels.map(label => label.textContent.trim())).toContain(preferenceFields.showPdfOccurrences.label)
})

const mediaCounts = ['showImageOccurrences', 'showVideoOccurrences', 'showAudioOccurrences'] as const
test.each(mediaCounts)('a busca encontra as contagens locais e permite desativar só %s', async key => {
  const submit = vi.fn()
  await open('contagem locais', submit)
  const media = host.querySelector('#selected-image-info-hint')!.closest('fieldset')!
  expect(media.querySelector('legend')!.textContent).toBe('Imagens, vídeos e áudios')
  const labels = [...media.querySelectorAll('.pref-check')].filter(label => !label.closest('[data-preference-filtered]'))
  expect(labels.map(label => label.textContent.trim())).toEqual(mediaCounts.map(field => preferenceFields[field].label))
  const toggles = labels.map(label => label.querySelector<HTMLInputElement>('input[type=checkbox]')!)
  expect(toggles.map(input => input.checked)).toEqual([true, true, true])
  await act(() => toggles[mediaCounts.indexOf(key)].click())
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences).toMatchObject({
    showImageOccurrences: true, showVideoOccurrences: true, showAudioOccurrences: true, showPdfOccurrences: true,
    [key]: false,
  })
})

test('a paleta permite ajustar os indicadores de armazenamento sem mudar as associações', async () => {
  const submit = vi.fn()
  await open(preferenceFields.storageIndicators.query, submit)
  const section = host.querySelector<HTMLDetailsElement>('.file-associations')!
  expect(section.open).toBe(true)
  const select = section.querySelector<HTMLSelectElement>('label:not([data-preference-filtered]) select')!
  expect(select.value).toBe('external')
  expect([...select.options].map(option => option.value)).toEqual(['always', 'external', 'hover', 'hidden'])
  const hint = host.querySelector('#' + select.getAttribute('aria-describedby'))!
  expect(hint.textContent).toContain('aviso de arquivo indisponível')
  expect(hint.hasAttribute('data-preference-filtered')).toBe(false)
  await act(() => {
    select.value = 'hidden'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(submit).not.toHaveBeenCalled()
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  const preferences = submit.mock.calls[0][1].preferences
  expect(preferences.storageIndicators).toBe('hidden')
  expect(preferences.fileAssociations).toEqual(defaults.fileAssociations)
})

test('regras por extensão são editadas em lote e só substituem as preferências ao salvar', async () => {
  const submit = vi.fn()
  await open('psd', submit)
  const section = host.querySelector<HTMLDetailsElement>('.file-associations')!
  expect(section.open).toBe(true)
  const choose = async (label: string, value: string) => act(() => {
    const select = section.querySelector<HTMLSelectElement>('[aria-label="' + label + '"]')!
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await choose('Ao inserir .psd', 'link')
  const input = section.querySelector<HTMLInputElement>('[aria-label="Adicionar extensões"]')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '.XCF, dwg; xcf .psd .exe')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(() => {
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    input.dispatchEvent(enter)
    expect(enter.defaultPrevented).toBe(true)
  })
  expect(section.querySelector('[role=alert]')).toBeTruthy()
  expect(section.querySelectorAll('.association-row input:checked')).toHaveLength(3)
  expect(section.querySelector<HTMLSelectElement>('[aria-label="Ao inserir .psd"]')!.value).toBe('link')
  await choose('Aplicar à seleção', 'copy')
  await act(() => section.querySelector<HTMLButtonElement>('[aria-label="Desassociar .xls"]')!.click())
  expect(submit).not.toHaveBeenCalled()
  expect(defaults.fileAssociations.psd).toBe('ask')
  const { xls, ...kept } = defaults.fileAssociations
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  const preferences = submit.mock.calls[0][1].preferences
  expect(preferences.fileAssociations).toEqual({ ...kept, psd: 'copy', xcf: 'copy', dwg: 'copy' })
  expect(preferences).not.toHaveProperty('projectImport')
})

test('colar, soltar e escolher exemplos usa só a extensão e permite restaurar os padrões', async () => {
  const submit = vi.fn()
  await open(preferenceFields.fileAssociations.query, submit)
  const section = host.querySelector<HTMLDetailsElement>('.file-associations')!
  const transfer = async (type: 'paste' | 'drop', files: File[], text = '') => act(() => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, type === 'drop' ? 'dataTransfer' : 'clipboardData', { value: { files, getData: () => text } })
    section.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })
  await transfer('paste', [], 'file:///tmp/minha%20arte.AI\nfile:///tmp/mapa.tmx')
  await transfer('paste', [new File([], 'Fonte.ttf')])
  await transfer('drop', [new File([], 'Desenho.XCF'), new File([], 'Cópia.xcf')])
  const picker = section.querySelector<HTMLInputElement>('input[type=file]')!
  expect(picker.multiple).toBe(true)
  Object.defineProperty(picker, 'files', { value: [new File([], 'modelo.step'), new File([], 'mapa.tsx')] })
  await act(() => { picker.dispatchEvent(new Event('change', { bubbles: true })) })
  for (const ext of ['ai', 'tmx', 'ttf', 'xcf', 'step', 'tsx']) {
    expect(section.querySelectorAll('[aria-label="Ao inserir .' + ext + '"]')).toHaveLength(1)
  }
  const restore = () => section.querySelector<HTMLButtonElement>('.association-reset button:last-child')!.click()
  await act(restore)
  expect(section.querySelector('[aria-label="Ao inserir .step"]')).toBeTruthy()
  await act(restore)
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences.fileAssociations).toEqual(defaults.fileAssociations)
})

test('a seleção dos resultados alcança só as extensões visíveis', async () => {
  const submit = vi.fn()
  await open(preferenceFields.fileAssociations.query, submit)
  const section = host.querySelector<HTMLDetailsElement>('.file-associations')!
  const filter = section.querySelector<HTMLInputElement>('input[type=search]')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(filter, '.XLS')
    filter.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(() => section.querySelector<HTMLInputElement>('[aria-label="Selecionar todos os resultados"]')!.click())
  expect(section.querySelectorAll('.association-row input:checked')).toHaveLength(2)
  await act(() => {
    const bulk = section.querySelector<HTMLSelectElement>('[aria-label="Aplicar à seleção"]')!
    bulk.value = 'link'
    bulk.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences.fileAssociations).toEqual({ ...defaults.fileAssociations, xls: 'link', xlsx: 'link' })
})

test('a busca pela cor da primeira divisão mostra a opção de ativar cores e oculta o ajuste de ícones', async () => {
  await open(preferenceFields.splitFirstColor.query)
  const input = host.querySelector<HTMLInputElement>('#pref-split-colors')!
  const group = input.closest('fieldset')!
  const visible = [...group.querySelectorAll('label:not([data-preference-filtered])')].map(label => label.textContent.trim())
  expect(visible).toEqual([preferenceFields.splitColors.label, preferenceFields.splitFirstColor.label])
  expect(group.querySelector('input[type=color]')!.getAttribute('aria-describedby')).toBe('split-color-hint')
  expect(host.querySelector('#split-color-hint')!.hasAttribute('data-preference-filtered')).toBe(false)
})

test('a paleta reúne as três opções independentes para impedir espaços iniciais', async () => {
  const submit = vi.fn()
  await open(preferenceFields.leadingSpaces.query, submit)
  const hint = host.querySelector('#leading-spaces-hint')!
  expect(hint.hasAttribute('data-preference-filtered')).toBe(false)
  const options = [...hint.closest('fieldset')!.querySelectorAll<HTMLInputElement>('label:not([data-preference-filtered]) input')]
  expect(options.map(option => option.checked)).toEqual([false, false, false])
  await act(() => options[1].click())
  expect(submit).not.toHaveBeenCalled()
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences).toMatchObject({
    preventHeadingLeadingSpaces: false, preventBulletLeadingSpaces: true, preventNumberLeadingSpaces: false,
  })
})

test('a paleta mostra o histórico e desativar as versões automáticas só bloqueia o intervalo', async () => {
  const submit = vi.fn()
  await open(preferenceFields.versionHistoryEnabled.query, submit)
  const toggle = host.querySelector<HTMLInputElement>('#pref-version-history')!
  expect(toggle.checked).toBe(true)
  const group = toggle.closest('fieldset')!
  const limits = [...group.querySelectorAll<HTMLSelectElement>('label:not([data-preference-filtered]) select')]
  expect(limits.map(select => select.value)).toEqual(['5', '90', '256'])
  expect(limits.map(select => [...select.options].map(option => Number(option.value)))).toEqual([
    [1, 5, 10, 15, 30, 60], [7, 30, 90, 180, 365], [64, 128, 256, 512, 1024],
  ])
  for (const [index, select] of limits.entries()) {
    await act(() => {
      select.value = ['10', '365', '512'][index]
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  await act(() => toggle.click())
  expect(limits.map(select => select.disabled)).toEqual([true, false, false])
  expect(submit).not.toHaveBeenCalled()
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences).toMatchObject({
    versionHistoryEnabled: false, versionIntervalMinutes: 10, versionRetentionDays: 365, versionStorageMB: 512,
  })
})

test('a busca pela frequência das versões mostra a opção que permite alterar o intervalo', async () => {
  await open('frequencia versao')
  const parent = host.querySelector('#pref-version-history')!.closest('label')!
  expect(parent.hasAttribute('data-preference-filtered')).toBe(false)
  const limits = parent.closest('fieldset')!.querySelectorAll('label:not([data-preference-filtered]) select')
  expect(limits).toHaveLength(1)
  expect(limits[0].closest('label')!.textContent).toContain(preferenceFields.versionIntervalMinutes.label)
})

test('abrir o modo noturno pela paleta revela as opções e só aplica as escolhas ao salvar', async () => {
  const submit = vi.fn()
  await open(preferenceFields.nightMode.query, submit)
  const group = host.querySelector('#pref-night-mode')!.closest('fieldset')!
  const controls = [...group.querySelectorAll<HTMLInputElement>('label:not([data-preference-filtered]) input')]
  expect(controls.map(input => input.checked)).toEqual([false, true, false])
  const scope = group.querySelector<HTMLSelectElement>('label:not([data-preference-filtered]) select')!
  expect(scope.selectedOptions[0].textContent).toBe('Notas e PDFs')
  await act(() => {
    scope.value = 'pdf'
    scope.dispatchEvent(new Event('change', { bubbles: true }))
  })
  for (const input of controls) await act(() => input.click())
  expect(submit).not.toHaveBeenCalled()
  await act(() => host.querySelector<HTMLButtonElement>('button.primary')!.click())
  expect(submit.mock.calls[0][1].preferences).toMatchObject({
    nightMode: true, nightPreserveImages: false, nightMonochrome: true, nightScope: 'pdf',
  })
})

test('buscar Somente PDFs nas preferências mostra o escopo e o interruptor do modo noturno', async () => {
  await open('Somente PDFs')
  const parent = host.querySelector('#pref-night-mode')!.closest('label')!
  expect(parent.hasAttribute('data-preference-filtered')).toBe(false)
  const select = parent.closest('fieldset')!.querySelector('label:not([data-preference-filtered]) select')!
  expect(select.closest('label')!.textContent).toContain(preferenceFields.nightScope.label)
})

test.each(nightOptions)('buscar $label também mostra o controle do modo noturno', async ({ key, label, hint }) => {
  await open(preferenceFields[key].query)
  const parent = host.querySelector('#pref-night-mode')!.closest('label')!
  expect(parent.hasAttribute('data-preference-filtered')).toBe(false)
  const group = parent.closest('fieldset')!
  const child = group.querySelector('label[data-preference-parent]:not([data-preference-filtered])')!
  expect(child.textContent).toContain(label)
  expect(group.querySelector('.pref-note:not([data-preference-filtered])#' + key + '-hint')!.textContent).toBe(hint)
})
