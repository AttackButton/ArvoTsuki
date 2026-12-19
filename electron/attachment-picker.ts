import { t } from '../src/i18n'
import type { OpenDialogOptions } from 'electron'
import { availableFormats, type AttachmentFormat } from '../src/shared/attachment-formats'

export function selectedExtensions(formats: readonly AttachmentFormat[], rules: Record<string, unknown> = {}) {
  const attachmentFormats = availableFormats(rules)
  if (!Array.isArray(formats) || !formats.length || formats.some(format => !attachmentFormats.includes(format)))
    throw Error(t('Selecione pelo menos um formato de arquivo compatível.'))
  return attachmentFormats.filter(format => formats.includes(format)).flatMap(format =>
    format === 'jpeg' ? ['jpg', 'jpeg'] : format === 'md' ? ['md', 'markdown'] :
      format === 'aseprite' ? ['aseprite', 'ase'] : [format.replace(/^\./, '')])
}

export function attachmentDialog(home: string, extensions: string[]): OpenDialogOptions {
  return {
    title: t('Inserir arquivos'), defaultPath: home, properties: ['openFile', 'multiSelections'],
    filters: [{ name: t('Formatos selecionados'), extensions }],
  }
}
