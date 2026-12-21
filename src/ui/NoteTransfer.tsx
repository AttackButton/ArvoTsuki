import { getLanguage, t } from '../i18n'
import { useMemo, useState } from 'react'
import { ArrowRight, BookOpen, CheckCircle2, FileText, Files, FolderTree, LibraryBig, LoaderCircle } from 'lucide-react'
import type { BackupPreview, DesktopAPI, TreeItem } from '../shared/api'
import type { TransferPreview, TransferRequest, TransferResult } from '../shared/note-transfer'
import { Dialog } from './Controls'
import { itemPathLabel } from './Library'
import { namesakeLabels } from '../shared/tree'
import './note-transfer.css'

interface Props {
  api: DesktopAPI
  items: TreeItem[]
  direction: 'import' | 'export'
  page?: TreeItem
  notebook?: TreeItem
  useTrash: boolean
  run(work: () => Promise<void>): void
  refresh(): Promise<void>
  open(id: string): void
  restore(preview: BackupPreview): void
  close(): void
}

const sizeLabel = (bytes: number) => {
  const unit = bytes < 1024 ? 0 : bytes < 1024 ** 2 ? 1 : bytes < 1024 ** 3 ? 2 : 3
  return (bytes / 1024 ** unit).toLocaleString(getLanguage(), { maximumFractionDigits: 1 }) + ' ' + ['B', 'KB', 'MB', 'GB'][unit]
}

function Report({ preview, importing }: { preview: TransferPreview; importing: boolean }) {
  const [limit, setLimit] = useState(50)
  const count = preview.warnings.length
  return <>
    <dl className="transfer-counts">
      <div><dt>{t('Notas')}</dt><dd>{preview.notes}</dd></div>
      <div><dt>{t('Cadernos')}</dt><dd>{preview.notebooks}</dd></div>
      <div><dt>{t('Anexos')}</dt><dd>{preview.assets}</dd></div>
      <div><dt>{t('Links internos')}</dt><dd>{preview.links}</dd></div>
      <div><dt>{importing ? t('Em anexos') : 'Total'}</dt><dd>{sizeLabel(preview.bytes)}</dd></div>
    </dl>
    {!!preview.examples?.length && <ul className="transfer-examples">
      {preview.examples.map((path, i) => <li key={i}><FileText />{path}</li>)}
      {preview.examples.length < preview.notes && <li>{t('… e mais')} {preview.notes - preview.examples.length}</li>}
    </ul>}
    {count > 0 && <details className="transfer-warnings" open={count <= 3}>
      <summary>{count === 1 ? t('1 aviso') : t('{0} avisos', count)} {t('sobre a conversão')}</summary>
      <ul>{preview.warnings.slice(0, limit).map(({ path, message }, index) =>
        <li key={index}><b>{path}</b> · {message}</li>)}</ul>
      {limit < count && <button type="button" onClick={() => setLimit(limit + 50)}>{t('Mostrar mais')}</button>}
    </details>}
  </>
}

export function NoteTransfer({ api, direction, page, notebook, items, useTrash, run, refresh, open, restore, close }: Props) {
  const importing = direction === 'import'
  const title = importing ? t('Importar notas') : t('Exportar notas')
  const [subfolders, setSubfolders] = useState(true)
  const books = useMemo(() => {
    if (importing) return []
    const labels = namesakeLabels(items)
    const byId = new Map(items.map(item => [item.id, item]))
    return items.filter(i => i.kind === 'notebook').map(item => ({ item, path: itemPathLabel(item, byId, labels, ' › ') }))
      .sort((a, b) => a.path.localeCompare(b.path, getLanguage()))
  }, [items, importing])
  const [bookId, setBookId] = useState(notebook?.id ?? books[0]?.item.id)
  const [id, setId] = useState(page?.id ?? notebook?.id ?? null)
  const [preview, setPreview] = useState<TransferPreview>()
  const [result, setResult] = useState<TransferResult>()
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const [undo, setUndo] = useState(false)
  function perform(message: string, work: () => Promise<void>) {
    if (working) return
    run(async () => {
      setWorking(message)
      setError('')
      try { await work() }
      catch (e) { setError((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method .*?: Error: /, '')) }
      finally { setWorking('') }
    })
  }
  function start(request: TransferRequest) {
    perform(t('Conferindo as notas e os anexos…'), async () => {
      const next = await api.previewNoteTransfer(request)
      if (next && 'restore' in next) return restore(next.restore)
      setPreview(next ?? undefined)
    })
  }
  function back() {
    if (preview && !result) void api.finishNoteTransfer(preview.token, false).catch(() => {})
    setPreview(undefined)
    setError('')
  }
  function exit() {
    if (working) return
    if (undo) { setUndo(false); return }
    back()
    close()
  }
  function confirm() {
    if (!preview) return
    perform(importing ? t('Criando o caderno…') : t('Preparando a pasta de exportação…'), async () => {
      let next: TransferResult | null
      try { next = await api.finishNoteTransfer(preview.token, true) }
      catch (e) { setPreview(undefined); throw e }
      if (!next) return
      setResult(next)
      if (next.type === 'import') await refresh()
    })
  }
  function scope(item: TreeItem | undefined, label: string) {
    const Icon = !item ? LibraryBig : item.kind === 'page' ? FileText : BookOpen
    return <label className="transfer-choice">
      <Icon /><span>{label}{item && <small>{item.name}</small>}</span>
      <input type="radio" name="scope" aria-label={label} checked={id === (item?.id ?? null)}
        onChange={() => setId(item?.id ?? null)} />
    </label>
  }

  return <Dialog title={title} close={exit}>
    <fieldset className="note-transfer" disabled={!!working}>
      {undo && result?.type === 'import' ? <>
        <h3>{t('Desfazer importação?')}</h3>
        <p>{t('O caderno “{0}” e suas notas vão para a Lixeira. Os arquivos de origem permanecem intactos.', result.notebook.name)}</p>
        <div className="dialog-actions">
          <button onClick={exit}>{t('Cancelar')}</button>
          <button className="destructive" onClick={() => perform(t('Movendo para a Lixeira…'), async () => {
            await api.removeMany([result.notebook.id], true)
            await refresh()
            close()
          })}>{t('Mover para a Lixeira')}</button>
        </div>
      </> : preview ? <>
        {result ? <h3 className="transfer-done"><CheckCircle2 />{importing ? t('Importação concluída') : t('Exportação concluída')}</h3> :
          <h3>{importing ? t('Novo caderno na biblioteca') : t('Nova pasta de exportação')}</h3>}
        <p className="transfer-name">{result?.type === 'export' ? result.path : preview.name}</p>
        <Report preview={preview} importing={importing} />
        {!result && <p className="transfer-hint">{importing
          ? t('O {app} fará cópias locais. Seus arquivos e notas atuais permanecerão intactos.')
          : t('Escolha onde criar a nova pasta. Uma pasta existente com o mesmo nome será preservada.')}</p>}
        <div className="dialog-actions">
          {result?.type === 'import' && useTrash && <button className="transfer-undo" onClick={() => setUndo(true)}>{t('Desfazer importação')}</button>}
          {result ? <button onClick={exit}>{t('Concluir')}</button> : <button onClick={back}>{t('Voltar')}</button>}
          {result?.type === 'import' && <button className="primary" onClick={() => open(result.firstPageId)}>{t('Abrir primeira nota')}</button>}
          {!result && <button className="primary" onClick={confirm}>{importing ? t('Importar notas') : t('Escolher pasta e exportar')}</button>}
        </div>
      </> : importing ? <>
        <p>{t('Escolha a origem para conferir o que será importado. As notas vão para um caderno novo.')}</p>
        <button className="transfer-choice" aria-label={t('Escolher pasta')} onClick={() =>
          start({ type: 'import', source: 'folder', includeSubfolders: subfolders })}>
          <FolderTree /><span>{t('Escolher pasta')}<small>{t('Notas, links e anexos locais')}</small></span><ArrowRight />
        </button>
        <label className="transfer-subfolders"><input type="checkbox" checked={subfolders}
          onChange={e => setSubfolders(e.target.checked)} />{t('Incluir subpastas como cadernos')}</label>
        <button className="transfer-choice" aria-label={t('Escolher arquivos')} onClick={() =>
          start({ type: 'import', source: 'files', includeSubfolders: false })}>
          <Files /><span>{t('Escolher arquivos')}<small>{t('Markdown, HTML ou texto simples')}</small></span><ArrowRight />
        </button>
        <details>
          <summary>{t('Como trazer notas de outro aplicativo?')}</summary>
          <p><b>Obsidian</b> {t('· Escolha a pasta do cofre. Inclua as subpastas para manter os links entre notas.')}</p>
          <p><b>Joplin</b> {t('· Exporte para Markdown com metadados e mantenha a pasta _resources junto das notas.')}</p>
          <p><b>Evernote</b> {t('· Exporte em HTML com uma página por nota. Mantenha as pastas de anexos ao lado dos arquivos.')}</p>
          <p><b>OneNote</b> {t('· Use as páginas já convertidas para Markdown ou HTML.')}</p>
          <p>{t('Descompacte arquivos ZIP antes de escolher a pasta. Arquivos ENEX, JEX e ONE precisam de conversão prévia.')}</p>
        </details>
        <p className="transfer-hint">{t('Mantenha os anexos na pasta de origem. Conteúdo específico de plugins pode ficar como texto.')}</p>
      </> : <>
        <p>{t('Escolha o que levar em Markdown. A exportação inclui subcadernos, links relativos e os anexos locais disponíveis.')}</p>
        {page && scope(page, t('Uma nota'))}
        {books.length > 0 && scope(books.find(b => b.item.id === bookId)?.item, t('Um caderno'))}
        {id === bookId && <select aria-label={t('Caderno a exportar')} value={bookId}
          onChange={e => { setBookId(e.target.value); setId(e.target.value) }}>
          {books.map(b => <option value={b.item.id} key={b.item.id}>{b.path}</option>)}
        </select>}
        {scope(undefined, t('Biblioteca inteira'))}
        <p className="transfer-hint">{t('Para guardar preferências, histórico e dados do leitor, use o backup da biblioteca.')}</p>
        <div className="dialog-actions">
          <button onClick={exit}>{t('Cancelar')}</button>
          <button className="primary" onClick={() => start({ type: 'export', id })}>{t('Conferir exportação')}</button>
        </div>
      </>}
      {working && <p className="transfer-progress" role="status"><LoaderCircle />{working}</p>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </Dialog>
}
