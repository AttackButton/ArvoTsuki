import { dialog, type BrowserWindow } from 'electron'
import { isAbsolute } from 'node:path'
import { t } from '../src/i18n'
import type { FileChoice, FileDecision, FileQuestion } from './project-file'

type Answer = FileDecision | { split: true; remember: boolean } | null

export function fileChoices(win: BrowserWindow): FileChoice {
  const ask = async ({ paths, extensions, unknown, canLink }: FileQuestion, remember = false): Promise<Answer> => {
    const actions: ('link' | 'copy' | 'split' | 'cancel')[] = []
    const labels = {
      link: t('Vincular ao original'), copy: t('Copiar para o {app}'),
      split: t('Escolher por extensão…'), cancel: t('Cancelar'),
    }
    if (canLink) actions.push('link')
    actions.push('copy')
    if (extensions.length > 1) actions.push('split')
    actions.push('cancel')
    const projects = extensions.every(ext => ['ase', 'aseprite', 'ldtk'].includes(ext))
    const list = (keys: string[]) => keys.map(ext => '.' + ext).join(', ')
    const question = unknown.length ? t('Como inserir arquivos sem associação?') : t('Como inserir os arquivos externos?')
    const { response, checkboxChecked } = await dialog.showMessageBox(win, {
      type: 'question', title: t('Arquivos e anexos'), message: question,
      detail: [
        unknown.length ? t('Sem associação no {app}: {0}', list(unknown)) : '',
        paths.slice(0, 5).join('\n') + (paths.length > 5 ? '\n…' : ''),
        !canLink ? t('Sem um caminho de origem, só é possível criar uma cópia.') :
          extensions.includes('ldtk') ? t('O vínculo usa o arquivo original. A cópia é independente e inclui apenas o arquivo selecionado. Para manter recursos externos do LDtk, prefira o vínculo.') :
          t('O vínculo usa o arquivo original. A cópia fica na biblioteca e preserva o original.'),
        extensions.length > 1 ? t('Ao escolher por extensão, você decide uma vez para cada tipo de arquivo.') : t('Você pode mudar esse comportamento nas Preferências.'),
      ].filter(Boolean).join('\n\n'),
      buttons: actions.map(action => labels[action]),
      checkboxLabel: t('Associar no {app} e lembrar a escolha para {0}', list(extensions)),
      checkboxChecked: remember, defaultId: canLink && !projects ? 1 : 0, cancelId: actions.indexOf('cancel'), noLink: true,
    })
    const mode = actions[response]
    if (mode === 'split') return { split: true, remember: checkboxChecked }
    if (mode === 'copy' || mode === 'link') return { mode, remember: checkboxChecked }
    return null
  }
  return async request => {
    const choice = await ask(request)
    if (!choice || !('split' in choice)) return choice
    const byExtension: Record<string, FileDecision> = {}
    for (const ext of request.extensions) {
      const paths = request.paths.filter(path => path.toLowerCase().endsWith('.' + ext))
      const decision = await ask({ paths, extensions: [ext], unknown: request.unknown.includes(ext) ? [ext] : [],
        canLink: paths.every(path => isAbsolute(path)) }, choice.remember)
      if (!decision || 'split' in decision) return null
      byExtension[ext] = decision
    }
    return { byExtension }
  }
}
