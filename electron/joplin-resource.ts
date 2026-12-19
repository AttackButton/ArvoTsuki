import { t } from '../src/i18n'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'

async function openProfileFile(path: string) {
  // A pasted ID may select a regular file inside resources, never a symlink
  // into a different directory. This also covers platforms without O_NOFOLLOW.
  if (relative(path, await realpath(path))) throw Error(t('O caminho do recurso do Joplin é inválido.'))
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    if (!(await file.stat()).isFile()) throw Error(t('Arquivo de recurso do Joplin inválido.'))
    return file
  } catch (error) {
    await file.close()
    throw error
  }
}

async function activeProfile(root: string) {
  let file
  try {
    file = await openProfileFile(join(root, 'profiles.json'))
    const { size } = await file.stat()
    if (size > 256 * 1024) throw Error(t('A configuração de perfis do Joplin é muito grande.'))
    const config = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      const { bytesRead } = await file.read(config, offset, size - offset, offset)
      if (!bytesRead) throw Error(t('A configuração de perfis do Joplin mudou durante a leitura.'))
      offset += bytesRead
    }
    const { currentProfileId } = JSON.parse(config.toString('utf8'))
    if (currentProfileId === 'default') return root
    if (typeof currentProfileId !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(currentProfileId))
      throw Error(t('O perfil ativo do Joplin é inválido.'))
    return join(root, 'profile-' + currentProfileId)
  } catch (error) {
    if (missing(error)) return root // Single-profile installs don't require profiles.json.
    throw error
  } finally { await file?.close() }
}

async function profileRoot() {
  const conventional = join(homedir(), '.config')
  const xdg = process.env.XDG_CONFIG_HOME
  if (xdg && isAbsolute(xdg) && xdg !== conventional) {
    try {
      const path = join(await realpath(xdg), 'joplin-desktop')
      if (!(await lstat(path)).isDirectory()) throw Error(t('Diretório do perfil do Joplin inválido.'))
      return path
    } catch (error) { if (!missing(error)) throw error }
  }
  return join(await realpath(conventional), 'joplin-desktop')
}

async function attachment(resources: string, id: string) {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '', '.PNG', '.JPG', '.JPEG', '.WEBP', '.GIF', '.SVG']) {
    const name = id.toLowerCase() + ext
    try { return { file: await openProfileFile(join(resources, name)), name } }
    catch (error) { if (!missing(error)) throw error }
  }
}

async function profileFileSize(path: string) {
  try {
    const info = await lstat(path)
    if (!info.isFile() || relative(path, await realpath(path))) throw Error(t('O caminho do catálogo do Joplin é inválido.'))
    return info.size
  } catch (error) { if (!missing(error)) throw error }
}

async function resourceNamed(profile: string, filename: string) {
  const catalog = join(profile, 'database.sqlite')
  if (!await profileFileSize(catalog)) return
  const uri = pathToFileURL(catalog)
  uri.searchParams.set('mode', 'ro')
  if (await profileFileSize(catalog + '-wal')) {
    // An active WAL can contain newer resources or a second match for the
    // same title. Only use the ordinary reader with its existing shared index.
    if (!await profileFileSize(catalog + '-shm')) return
  } else {
    if (await profileFileSize(catalog + '-journal')) return
    uri.searchParams.set('immutable', '1')
  }
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(uri.href, { readOnly: true })
    const rows = db.prepare('SELECT id FROM resources WHERE title = ? OR filename = ? LIMIT 2').all(filename, filename)
    const id = rows[0]?.id
    if (rows.length === 1 && typeof id === 'string' && /^[a-f\d]{32}$/i.test(id)) return id
  } catch {
    // A locked, older or unreadable catalog cannot identify this attachment.
    return
  } finally { db?.close() }
}

export async function openJoplinImage(id: string, filename?: string) {
  if (typeof id !== 'string' || !/^[a-f\d]{32}$/i.test(id)) throw Error(t('Identificador de imagem do Joplin inválido.'))
  try {
    const root = await profileRoot()
    const profile = await activeProfile(root)
    const resources = join(profile, 'resources')
    const direct = await attachment(resources, id)
    if (direct) return direct
    if (typeof filename === 'string' && /^[a-f\d]{32}\.(?:png|jpe?g|gif|webp|svg)$/i.test(filename) &&
        filename.slice(0, 32).toLowerCase() === id.toLowerCase()) {
      const found = await resourceNamed(profile, filename)
      if (found) {
        const image = await attachment(resources, found)
        if (image) return image
      }
    }
  } catch (error) { if (!missing(error)) throw error }
  throw Error(t('A imagem não foi encontrada nos recursos locais do perfil ativo do Joplin.'))
}
