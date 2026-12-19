import { t } from '../i18n'
import { projectExtension } from './project-file'

/** Shared by the note card, property thumbnails and header search. */
export function projectLabel(src: string) {
  const extension = projectExtension(src)
  if (extension === 'aseprite' || extension === 'ase') return 'Aseprite'
  if (extension === 'ldtk') return 'LDtk'
  return extension?.toUpperCase() || t('Arquivo')
}
