import { t } from '../i18n'
import { useEffectEvent, useLayoutEffect, useRef } from 'react'
import type { EditorView } from '@tiptap/pm/view'
import { ArrowLeft, Check, CopyPlus, ExternalLink, FolderOpen, Info, MousePointer2, Repeat, Scaling, SquarePlay, Trash2 } from 'lucide-react'
import { runProjectAction } from '../editor/project-card'
import { AttachmentFileActions } from './AttachmentFileActions'
import { attachmentReference } from '../editor/attachment-reading'
import {
  changeContextMedia, changeNoteMedia, removeMediaTooltip, selectMediaTooltip, supportsDisplayMode,
  type MediaChange, type MediaOccurrence,
} from '../editor/media-actions'
import { bindSizeMenu, contextSizeActions } from '../editor/object-size-menu'
import { objectKind } from '../editor/object-size'
import type { PlaybackMode } from '../shared/api'
import { canOpenDefaultMedia } from '../shared/default-media'
import { canShowInFolder, projectSource } from '../shared/project-file'
import { documentFormat } from '../shared/document-file'
import { MenuItem } from './Controls'

const mediaCount = (count: number) => count + (count === 1 ? ' ' + t('mídia') : ' ' + t('mídias'))

export function ResizeMenu({ view, target, close }: { view: EditorView; target?: Element; close: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  const choose = useEffectEvent((run: () => void) => { close(); run() })
  useLayoutEffect(() => bindSizeMenu(button.current!, () => contextSizeActions(view, target), choose), [view, target])
  return <div><button ref={button} type="button" className="menu-item"><Scaling />{t('Redimensionar')}</button></div>
}

export function ContextMediaActions({ view, target, items, modes, switchMenu, close, openFile, showOpenFile, showInFolder, showAttachment }: {
  view: EditorView; target?: Element; items: MediaOccurrence[]; modes: boolean; switchMenu: () => void; close: () => void
  openFile(src: string): void
  showOpenFile: boolean
  showInFolder(src: string): void
  showAttachment?: (item: MediaOccurrence, copy: boolean) => void
}) {
  const group = items.length > 1
  const playable = items.filter(supportsDisplayMode)
  const av = items.filter(({ node }) => node.type.name === 'mediaFile')
  const loops = av.filter(({ node }) => node.attrs.loop !== false).length
  const resizable = items.some(({ node }) => objectKind(node))
  const single = items.length === 1 ? items[0] : undefined
  const src = single?.node.attrs.src
  const project = projectSource(src)
  const projectCard = project && single ? view.nodeDOM(single.pos) : null
  const documentCount = items.filter(({ node }) => node.type.name === 'documentFile').length
  const removeLabel = group
    ? documentCount ? t('Remover {0} arquivos da seleção', items.length) : t('Remover {0} mídias da seleção', items.length)
    : documentCount ? t('Remover documento da nota') : t('Remover')
  const apply = (change: MediaChange) => {
    close()
    changeContextMedia(view, target, change)
  }
  if (modes) {
    const choices: [string, PlaybackMode | null, string][] = [
      [t('Usar preferências do aplicativo'), null, t('Voltar a usar as preferências do {app} para cada tipo de mídia')],
      [t('Exibir automaticamente'), 'auto', av.length
        ? t('Ao abrir a nota, apenas o primeiro áudio ou vídeo em modo automático começa a tocar.')
        : t('Exibir a imagem ao abrir a nota, sem precisar clicar')],
      [t('Exibir ao clicar'), 'click', t('Mostrar um botão para abrir ou reproduzir a mídia na nota')],
      [t('Mostrar como arquivo ou link'), 'file', t('Mostrar o nome do arquivo ou o link sem abrir a mídia na nota')],
    ]
    return <>
      <MenuItem label={t('Voltar')} title={t('Voltar ao menu da nota')} icon={<ArrowLeft />} onClick={switchMenu} /><hr />
      {choices.map(([label, mode, title]) => {
        const active = playable.length > 0 && playable.every(({ node }) => node.attrs.playbackMode === mode)
        return <MenuItem key={label} label={label} title={title} icon={active ? <Check /> : undefined} pressed={active}
          onClick={() => apply({ type: 'display', mode })} />
      })}
    </>
  }
  return <>
    {single && <MenuItem label={documentCount ? t('Selecionar documento') : t('Selecionar mídia')} title={selectMediaTooltip} icon={<MousePointer2 />} onClick={() => {
      close()
      const dom = target ?? view.nodeDOM(single.pos)
      if (dom instanceof Element) changeNoteMedia(view, dom, 'select')
    }} />}
    {single && single.node.type.name !== 'websiteCard' && (project || showOpenFile && canOpenDefaultMedia(src)) && <MenuItem label={t('Abrir no aplicativo padrão')}
      title={!project && single.node.type.name !== 'mediaFile' && attachmentReference(single.node)
        ? t('Abrir uma cópia temporária para leitura. Use Salvar como no outro aplicativo para guardar alterações.')
        : documentFormat(src) === 'pdf'
        ? t('Abrir PDF no aplicativo padrão do sistema')
        : t('Abrir este arquivo no aplicativo padrão do sistema')}
      icon={<ExternalLink />} onClick={() => { close(); openFile(src) }} />}
    {canShowInFolder(src) && <MenuItem label={t('Mostrar na pasta')} icon={<FolderOpen />}
      onClick={() => { close(); showInFolder(src) }} />}
    {single && project && <AttachmentFileActions src={src} readOnly={!view.editable}
      unavailable={projectCard instanceof Element && projectCard.hasAttribute('data-unavailable')}
      run={action => { close(); runProjectAction(view, single, action) }} />}
    {single && showAttachment && attachmentReference(single.node) && <>
      {view.editable && <MenuItem label={t('Criar cópia independente…')} icon={<CopyPlus />}
        title={t('Inserir outra versão com dados próprios sem duplicar o arquivo')} onClick={() => showAttachment(single, true)} />}
      <MenuItem label={t('Detalhes do anexo')} icon={<Info />} onClick={() => showAttachment(single, false)} />
    </>}
    {view.editable && <>
    {!!playable.length && <MenuItem label={t('Exibição na nota…')} icon={<SquarePlay />} onClick={switchMenu}
      title={group ? t('Escolher como as mídias selecionadas aparecem nesta nota') : t('Escolher como esta mídia aparece na nota')}
      hint={group ? mediaCount(playable.length) : undefined} />}
    {!!av.length && (group ? <>
      <MenuItem label={t('Ativar loop na seleção')} icon={<Repeat />} hint={mediaCount(av.length)} disabled={loops === av.length}
        title={t('Reiniciar automaticamente cada áudio ou vídeo selecionado ao chegar ao fim')}
        onClick={() => apply({ type: 'loop', enabled: true })} />
      <MenuItem label={t('Desativar loop na seleção')} icon={<Repeat />} hint={mediaCount(av.length)} disabled={!loops}
        title={t('Parar cada áudio ou vídeo selecionado ao chegar ao fim')}
        onClick={() => apply({ type: 'loop', enabled: false })} />
    </> : <MenuItem label={t('Repetir em loop')} icon={<Repeat />} pressed={loops === 1}
      title={t('Com o loop ativado, a reprodução recomeça automaticamente ao chegar ao fim.')}
      hint={loops ? t('Ativado') : t('Desativado')} onClick={() => apply({ type: 'loop', enabled: !loops })} />)}
    {resizable && <ResizeMenu view={view} target={target} close={close} />}
    <MenuItem label={removeLabel}
      title={group ? t('Remover os itens selecionados e manter o texto entre eles') : removeMediaTooltip}
      icon={<Trash2 />} danger onClick={() => apply({ type: 'remove' })} />
    </>}
    <hr />
  </>
}
