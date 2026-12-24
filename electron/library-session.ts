import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { getLanguage, t } from '../src/i18n'
import type { LibraryAction, LibraryActionResult, LibraryEntry } from '../src/shared/api'
import type { LibraryCatalog } from './library-catalog'
import { RestoreSession } from './restore-session'
import { Library } from './storage'

// Electron locks the profile directory. A second profile (or a CLI import)
// can still point at the same library. A separate SQLite lock lives only as
// long as this process, without locking library.sqlite or copying a PID.
export async function lockLibrary(root: string) {
  const file = join(root, 'library-session.sqlite')
  const info = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  if (info && (!info.isFile() || info.nlink !== 1)) throw Error(t('Pasta da biblioteca inválida.'))
  const lock = new DatabaseSync(file)
  try {
    lock.exec('BEGIN EXCLUSIVE')
  } catch (error) {
    lock.close()
    if ((error as { errcode?: number }).errcode === 5)
      throw Error(t('Esta biblioteca já está aberta em outra janela. Feche-a e tente novamente.'))
    throw error
  }
  return () => lock.close()
}

export async function openLibrarySession(entry: LibraryEntry, reviewingBackup = false, cacheRoot?: string) {
  const release = await lockLibrary(entry.path)
  try {
    const library = await Library.open(entry.path, getLanguage(), { examples: entry.original, reviewingBackup, cacheRoot })
    return {
      library,
      async close(interactive: boolean) {
        try { await library.close(interactive) }
        finally { release() }
      },
    }
  } catch (error) {
    release()
    throw error
  }
}

export type LibrarySession = Awaited<ReturnType<typeof openLibrarySession>>

interface Picker {
  chooseFolder(create: boolean | 'restore'): Promise<string | undefined>
  confirmOpen(path: string): Promise<boolean>
  showFolder(path: string): Promise<void>
  switchTo(entry: LibraryEntry, reviewingBackup: boolean): Promise<void>
  checkReady(switching: boolean): void
}

// Never accept a path from the renderer. List actions refer to an existing ID,
// and creating/opening an external directory requires a fresh native choice.
export function libraryActions(catalog: LibraryCatalog, picker: Picker,
  restores = new RestoreSession(catalog, () => () => {})) {
  let busy = false
  return async (action: LibraryAction): Promise<LibraryActionResult | null> => {
    if (!action || typeof action !== 'object') throw Error(t('Operação inválida.'))
    if (action.type === 'cancelRestore') {
      restores.cancel(action.token)
      return null
    }
    if (busy) throw Error(t('Aguarde a troca de biblioteca.'))
    const switching = action.type === 'create' || action.type === 'open' || action.type === 'switch' || action.type === 'restoreBackup'
    picker.checkReady(switching)
    busy = true
    try {
      let entry: LibraryEntry
      switch (action.type) {
        case 'rename':
          await catalog.rename(action.id, action.name)
          return catalog.state()
        case 'forget':
          await catalog.forget(action.id)
          return catalog.state()
        case 'show':
          await picker.showFolder((await catalog.resolve(action.id)).path)
          return catalog.state()
        case 'create': {
          const parent = action.chooseParent ? await picker.chooseFolder(true) : undefined
          if (action.chooseParent && !parent) return null
          picker.checkReady(true)
          entry = await catalog.create(action.name, parent)
          break
        }
        case 'restoreBackup': {
          const restored = await restores.restore(action.token, action.name, action.trusted)
          if (!restored) return null
          entry = restored
          break
        }
        case 'previewBackup':
        case 'open': {
          const opening = action.type === 'open'
          const path = await picker.chooseFolder(opening ? false : 'restore')
          if (!path) return null
          picker.checkReady(opening)
          const restore = await restores.preview(path, opening)
          if (restore) return { ...catalog.state(), restore }
          if (!opening) return null
          const selected = await catalog.register(path, async folder => {
            if (!await picker.confirmOpen(folder)) return false
            picker.checkReady(true)
            return true
          })
          if (!selected) return null
          entry = selected
          break
        }
        case 'switch':
          entry = await catalog.resolve(action.id)
          break
        default: throw Error(t('Operação inválida.'))
      }
      picker.checkReady(true)
      if (entry.id !== catalog.current.id) await picker.switchTo(entry, action.type === 'restoreBackup')
      return catalog.state()
    } finally {
      busy = false
    }
  }
}
