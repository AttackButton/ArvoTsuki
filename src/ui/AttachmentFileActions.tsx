import { Copy, FilePlus2, FileSearch, Link2, ListPlus } from 'lucide-react'
import { t } from '../i18n'
import type { ProjectAction } from '../editor/project-card'
import { externalProjectPath, projectExtension } from '../shared/project-file'
import { useFileLocation } from './StorageIndicator'
import { MenuItem } from './Controls'

export function AttachmentFileActions({ src, readOnly, unavailable, run }: {
  src: string; readOnly: boolean; unavailable?: boolean; run(action: ProjectAction): void
}) {
  const location = useFileLocation(src)
  const missing = location?.available === undefined ? unavailable : !location.available
  const extension = externalProjectPath.test(src) && projectExtension(src)
  return <>
    <MenuItem label={t('Copiar caminho')} icon={<Copy />} onClick={() => run('copy')} />
    {extension && !readOnly && <>
      <MenuItem label={t('Associar .{0} e copiar para a biblioteca', extension)} icon={<ListPlus />}
        title={t('Copiar este arquivo e os próximos com esta extensão para o {app}')}
        disabled={missing} onClick={() => run('associate')} />
      <MenuItem label={t('Copiar só este arquivo para a biblioteca')} icon={<FilePlus2 />}
        disabled={missing} onClick={() => run('embed')} />
      <MenuItem label={missing ? t('Localizar arquivo…') : t('Alterar vínculo…')}
        icon={missing ? <FileSearch /> : <Link2 />} onClick={() => run('relink')} />
    </>}
  </>
}
