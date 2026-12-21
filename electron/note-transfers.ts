import { t } from '../src/i18n'
import { randomUUID } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, relative, sep } from 'node:path'
import type { OpenDialogOptions } from 'electron'
import { isLibraryId } from '../src/shared/note-link'
import type { TransferPreview, TransferRequest, TransferResult } from '../src/shared/note-transfer'
import { importNotebookName } from './import-metadata'
import { planNoteImport } from './note-import'
import { planNoteExport } from './note-export'
import type { Library } from './storage'
import { findNativeLibrary } from './backup-restore'

export class NativeLibrarySource extends Error {
  constructor(readonly root: string) {
    super(t('Escolha uma pasta de backup completa do {app}.'))
  }
}

function inside(root: string, file: string) {
  const diff = relative(root, file)
  return diff !== '..' && !diff.startsWith('..' + sep) && !isAbsolute(diff)
}

type Choose = (options: OpenDialogOptions) => Promise<string[]>
type Pending = { token: string; confirm(): Promise<TransferResult | null> }

// A preview grants access only to the paths chosen in the native dialogs.
// Neither a path nor any proposed Markdown can be supplied at confirmation.
export class NoteTransfers {
  private pending?: Pending
  private busy = false

  constructor(private library: Library, private choose: Choose) {}

  async preview(request: TransferRequest): Promise<TransferPreview | null> {
    if (this.busy) throw Error(t('Aguarde a transferência em andamento.'))
    this.pending = undefined
    this.busy = true
    const token = randomUUID()
    try {
      if (request?.type === 'export') {
        if (request.id !== null && !isLibraryId(request.id)) throw Error(t('Destino de exportação inválido.'))
        const plan = await this.exportPlan(request.id)
        this.pending = { token, confirm: async () => {
          const [parent] = await this.choose({
            title: t('Onde criar a pasta de exportação?'), buttonLabel: t('Exportar aqui'),
            properties: ['openDirectory', 'createDirectory'],
          })
          if (!parent) return null
          await plan.check()
          return { type: 'export', path: await plan.commit(parent) }
        } }
        return { ...plan.summary, token }
      }
      if (request?.type !== 'import' || typeof request.includeSubfolders !== 'boolean' ||
        !['folder', 'files'].includes(request.source)) throw Error(t('Escolha arquivos ou uma pasta de notas.'))
      const folder = request.source === 'folder'
      const paths = await this.choose(folder ? {
        title: t('Escolher pasta de notas'), buttonLabel: t('Conferir pasta'), properties: ['openDirectory'],
      } : {
        title: t('Escolher notas'), buttonLabel: t('Conferir arquivos'), properties: ['openFile', 'multiSelections'],
        filters: [{ name: t('Notas em Markdown, HTML ou texto'), extensions: ['md', 'markdown', 'html', 'htm', 'txt'] }],
      })
      if (!paths.length) return null
      const profile = await realpath(this.library.root)
      const sources: string[] = []
      for (const file of paths) {
        const path = await realpath(file)
        const stat = await lstat(file)
        if ((folder ? !stat.isDirectory() : !stat.isFile()) || inside(profile, path) || inside(path, profile))
          throw Error(t('Escolha uma origem fora da biblioteca em uso, sem atalhos simbólicos.'))
        sources.push(path)
      }
      const nativeRoots = new Set<string>()
      let ordinary = false
      for (const path of sources) {
        const native = await findNativeLibrary(path)
        if (native) nativeRoots.add(native)
        else ordinary = true
      }
      if (nativeRoots.size) {
        if (nativeRoots.size > 1 || ordinary) throw Error(t('Escolha um único backup, separado das outras notas.'))
        throw new NativeLibrarySource([...nativeRoots][0])
      }
      const plan = await planNoteImport(sources, folder && request.includeSubfolders, path => !inside(profile, path))
      const { summary } = plan
      const name = importNotebookName(summary.name, await this.library.list())
      if (name !== summary.name) summary.warnings.unshift({
        path: summary.name, message: t('Já existe um item com este nome. A importação criará outro caderno, sem mesclar notas.'),
      })
      this.pending = { token, confirm: async () => {
        const created = await plan.commit(this.library.root, entries => this.library.importNotes(entries, name))
        return { type: 'import', ...created }
      } }
      return { ...summary, name, token }
    } finally { this.busy = false }
  }

  async finish(token: string, confirm: boolean): Promise<TransferResult | null> {
    if (this.busy || !this.pending || token !== this.pending.token || typeof confirm !== 'boolean')
      throw Error(t('A prévia expirou. Confira os arquivos novamente.'))
    const plan = this.pending
    this.pending = undefined
    if (!confirm) return null
    this.busy = true
    try {
      const result = await plan.confirm()
      if (!result) this.pending = plan // The destination dialog was cancelled.
      return result
    } finally { this.busy = false }
  }

  private async exportPlan(id: string | null) {
    const library = this.library
    const items = await library.list()
    const headers = await library.headers()
    const tags = await library.tags()
    const versions = new Map<string, string>()
    const changed = t('O conteúdo mudou. Gere outra prévia antes de exportar.')
    const plan = await planNoteExport(library.root, {
      items, headers, tags,
      async readPage(pageId) {
        const page = await library.readPageForExport(pageId)
        versions.set(pageId, page.revision)
        return page.markdown
      },
    }, id)
    return {
      ...plan,
      async check() {
        if (JSON.stringify(await library.list()) !== JSON.stringify(items) ||
          (await library.headers()).revision !== headers.revision || (await library.tags()).revision !== tags.revision)
          throw Error(changed)
        for (const [pageId, version] of versions)
          if ((await library.readPageForExport(pageId)).revision !== version) throw Error(changed)
      },
    }
  }
}
