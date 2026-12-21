import { t } from '../src/i18n'
import { createHash, randomUUID } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { copyFile as cloneFile, type FileHandle, lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm, statfs } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import identity from '../config/identity.json' with { type: 'json' }
import { executableName } from '../src/shared/branding'
import { profileNames } from './profile'
import { syncDirectory, writeExclusive } from './recovery'

const stats = (path: string) => lstat(path, { bigint: true })
const margin = 64n * 1024n * 1024n
export const backupFormat = executableName + '-backup'
export const backupManifest = backupFormat + '.json'
export const desktopMetadata = (name: string) => /^(?:desktop\.ini|thumbs\.db|\.ds_store)$/i.test(name)

async function freeSpace(folder: string) {
  try {
    const fs = await statfs(folder, { bigint: true })
    const block = fs.frsize || fs.bsize
    if (fs.blocks > 0n && block > 0n) return { bytes: fs.bavail * block, block }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOSYS' && code !== 'ENOTSUP' && code !== 'EOPNOTSUPP') throw error
  }
}

function checkSpace(available: bigint, required: bigint) {
  if (available < required + margin) throw Error(t('O backup precisa de espaço para os arquivos e de uma reserva de 64 MiB livres.'))
}

type Transfer = { folder: string; buffer: Buffer; signal: AbortSignal; remaining: bigint; nextCheck: bigint; clonable: bigint }
type Entry = { path: string; entry: BigIntStats; candidate?: string }
type Include = (path: string, entry: BigIntStats) => boolean

async function previousAssets(folder: string, previous?: string | null) {
  if (!previous || dirname(previous) !== folder) return
  const name = basename(previous)
  if (!profileNames.some(prefix => name.startsWith(prefix + '-'))) return
  const assets = join(previous, 'assets')
  try {
    if ((await stats(previous)).isDirectory() && (await stats(assets)).isDirectory() &&
        !relative(assets, await realpath(assets))) return assets
  } catch { /* The previous snapshot is optional. */ }
}

// Build the manifest before creating any partial files. Parents precede
// children so directories can be created in order and synced in reverse.
async function plan(source: string, root: BigIntStats, folder: string | undefined, signal: AbortSignal, previous?: string | null, include?: Include) {
  const space = folder && await freeSpace(folder)
  const assets = folder && await previousAssets(folder, previous)
  const entries: Entry[] = [{ path: '', entry: root }]
  let size = 0n
  let clonable = 0n
  let required = 0n
  for (const item of entries) {
    const { path, entry } = item
    signal.throwIfAborted()
    if (entry.isDirectory()) {
      const directory = join(source, path)
      if (relative(directory, await realpath(directory))) throw Error(t('Pasta inválida ou link simbólico no backup.'))
      for (const name of await readdir(directory)) {
        signal.throwIfAborted()
        const child = { path: join(path, name), entry: await stats(join(directory, name)) }
        if (!include || include(child.path, child.entry)) entries.push(child)
      }
      if (space) required += space.block
    } else {
      if (!entry.isFile() || !Number.isSafeInteger(Number(entry.size))) throw Error(t('Arquivo inválido ou link simbólico no backup.'))
      if (assets && dirname(path) === 'assets') {
        const candidate = join(assets, basename(path))
        const prior = await stats(candidate).catch(() => undefined)
        if (prior?.isFile() && prior.size === entry.size && prior.size && (prior.mode & 0o600n) === 0o600n) {
          item.candidate = candidate
          clonable += entry.size
          // Reserve metadata now and check for a full copy before any fallback.
          if (space) required += space.block
          continue
        }
      }
      size += entry.size
      if (space) required += (entry.size + space.block - 1n) / space.block * space.block
    }
  }
  if (space) checkSpace(space.bytes, required)
  return { entries, size, clonable }
}

function unchanged(before: BigIntStats, after: BigIntStats) {
  // A page may have been detached from its temporary hard link by a normal
  // atomic save. That changes ctime and nlink, but not the captured bytes.
  if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs || before.isFile() !== after.isFile() || before.isDirectory() !== after.isDirectory())
    throw Error(t('Um arquivo ou pasta mudou durante o backup.'))
}

async function sameFolder(path: string, before: BigIntStats) {
  const after = await stats(path).catch(() => undefined)
  return after?.isDirectory() && before.dev === after.dev && before.ino === after.ino && before.birthtimeNs === after.birthtimeNs
}

export async function checkDestination(path: string, expected: BigIntStats) {
  if (!await sameFolder(path, expected) || relative(path, await realpath(path)))
    throw Error(t('A pasta de destino mudou. Verifique a unidade ou escolha a pasta novamente.'))
}

// Bound memory and cancellation latency even for large videos. Read back the
// new file with the same buffer and compare it with the bytes actually copied.
async function digest(file: FileHandle, size: number, transfer: Transfer, output?: FileHandle) {
  const { buffer, signal } = transfer
  const hash = createHash('sha256')
  let offset = 0
  while (offset < size) {
    signal.throwIfAborted()
    const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, size - offset), offset)
    if (!bytesRead) throw Error(t('Leitura incompleta durante o backup.'))
    const chunk = buffer.subarray(0, bytesRead)
    hash.update(chunk)
    if (output) {
      if (transfer.remaining <= transfer.nextCheck) {
        const space = await freeSpace(transfer.folder)
        if (space) checkSpace(space.bytes, transfer.remaining)
        transfer.nextCheck = transfer.remaining - margin
      }
      await output.writeFile(chunk, { signal })
      transfer.remaining -= BigInt(bytesRead)
    }
    offset += bytesRead
  }
  signal.throwIfAborted()
  return hash.digest('hex')
}

async function tryClone(candidate: string, target: string, transfer: Transfer) {
  try {
    // A reflink is independent even if the user edits or deletes a backup.
    // Never fall back to a permanent hard link between dated snapshots.
    await cloneFile(candidate, target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE_FORCE)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EEXIST') throw error
    if (code && ['ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'ENOTTY', 'EXDEV'].includes(code)) {
      // Account for all remaining files at once on disks without reflinks.
      transfer.remaining += transfer.clonable
      transfer.clonable = 0n
      transfer.nextCheck = transfer.remaining
    }
    return false
  }
}

async function copyFile(source: string, target: string, { entry, candidate }: Entry, transfer: Transfer) {
  const size = Number(entry.size)
  const input = await open(source, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    unchanged(entry, await input.stat({ bigint: true }))
    const cloned = candidate && transfer.clonable > 0n && await tryClone(candidate, target, transfer)
    const output = await open(target, cloned ? constants.O_RDWR | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0) : 'wx+', 0o600)
    try {
      let written: BigIntStats | undefined
      const verified = async (expected: string) => {
        // Recovery copies use their modification time to calculate expiration.
        await output.utimes(entry.atime, entry.mtime)
        await output.sync()
        written = await output.stat({ bigint: true })
        if (written.size !== entry.size || await digest(output, size, transfer) !== expected) return false
        unchanged(written, await stats(target))
        return true
      }
      let digestHex = ''
      let reused = false
      if (cloned) {
        const info = await output.stat({ bigint: true })
        if (!info.isFile() || info.nlink !== 1n) throw Error(t('Arquivo clonado inválido no backup.'))
        if (process.platform !== 'win32') await output.chmod(0o600)
        // Even when the name and size match, the previous backup may have
        // been edited. Compare against the live snapshot before reusing it.
        digestHex = await digest(input, size, transfer)
        reused = await verified(digestHex)
        if (!reused) await output.truncate(0)
      }
      if (candidate && transfer.clonable > 0n) {
        transfer.clonable -= entry.size
        if (!reused) {
          transfer.remaining += entry.size
          transfer.nextCheck = transfer.remaining
        }
      }
      if (!reused) {
        digestHex = await digest(input, size, transfer, output)
        if (!await verified(digestHex))
          throw Error(t('O conteúdo gravado no backup não confere com o original.'))
      }
      unchanged(entry, await input.stat({ bigint: true }))
      unchanged(entry, await stats(source))
      return { digest: digestHex, written: written! }
    } finally { await output.close() }
  } finally { await input.close() }
}

export async function planRestore(source: string, signal: AbortSignal, include: Include, destination?: string) {
  return plan(source, await stats(source), destination, signal, null, include)
}

// Use the hashes already calculated while verifying the copy. A sorted list
// of portable paths keeps the checksum independent of directory order and OS.
export async function copySnapshot(from: string, folder: string, created: BigIntStats, signal: AbortSignal,
  { entries, size, clonable }: Awaited<ReturnType<typeof plan>>, stagedDatabase?: string) {
  const transfer = { folder, buffer: Buffer.allocUnsafe(512 * 1024), signal, remaining: size, nextCheck: size - margin, clonable }
  const hashes: string[] = []
  const restored = new Map<string, BigIntStats>()
  const parents = new Map<string, BigIntStats>([[folder, created]])
  for (const item of entries) {
    const { path, entry } = item
    signal.throwIfAborted()
    const target = join(folder, path === 'library.sqlite' && stagedDatabase ? stagedDatabase : path)
    if (!path) continue
    const parent = dirname(target)
    await checkDestination(parent, parents.get(parent)!)
    if (entry.isDirectory()) {
      await mkdir(target, { mode: 0o700 })
      parents.set(target, await stats(target))
    } else {
      const { digest, written } = await copyFile(join(from, path), target, item, transfer)
      if (stagedDatabase) restored.set(target, written)
      // File managers may add or remove these while transferring between OSes.
      if (!desktopMetadata(basename(path))) hashes.push(JSON.stringify([path.split(sep).join('/').normalize(), digest]))
    }
  }
  const hash = createHash('sha256')
  for (const line of hashes.sort()) hash.update(line)
  // Commit child directories before their parents.
  for (const { path, entry } of entries.toReversed()) {
    if (!entry.isDirectory()) continue
    signal.throwIfAborted()
    unchanged(entry, await stats(join(from, path)))
    const target = join(folder, path)
    await checkDestination(target, parents.get(target)!)
    if (stagedDatabase) {
      // A new library is visible in the filesystem throughout a long copy.
      // Reject extra files and changes before publishing its catalog.
      for (const name of await readdir(target)) {
        signal.throwIfAborted()
        const child = join(target, name)
        if (parents.has(child)) continue
        const initial = restored.get(child)
        const current = await stats(child)
        if (!initial || current.nlink !== 1n) throw Error(t('A pasta de destino mudou. Verifique a unidade ou escolha a pasta novamente.'))
        unchanged(initial, current)
        restored.delete(child)
      }
    }
    await syncDirectory(target)
  }
  if (restored.size) throw Error(t('A pasta de destino mudou. Verifique a unidade ou escolha a pasta novamente.'))
  return hash.digest('hex')
}

export async function copyBackup(source: string, destination: string, signal: AbortSignal, previous?: string | null): Promise<string> {
  signal.throwIfAborted()
  const root = await stats(source)
  const targetRoot = await stats(destination)
  if (!root.isDirectory() || !targetRoot.isDirectory()) throw Error(t('Pasta de backup inválida.'))
  const from = await realpath(source)
  const folder = await realpath(destination)
  const path = relative(from, folder)
  if (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep))
    throw Error(t('Escolha um destino fora da pasta de origem do backup.'))
  const snapshot = await plan(from, root, folder, signal, previous)
  const now = new Date()
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
    .map(n => String(n).padStart(2, '0')).join('-')
  const complete = join(folder, identity.profileDirectory + '-' + stamp + '-' + randomUUID())
  // Building a large manifest can outlast a drive disconnect or folder move.
  await checkDestination(folder, targetRoot)
  signal.throwIfAborted()
  const partial = await mkdtemp(join(folder, '.' + identity.profileDirectory + '-partial-'))
  const created = await stats(partial)
  if (!created.isDirectory()) throw Error(t('A pasta temporária do backup mudou.'))
  try {
    await checkDestination(folder, targetRoot)
    const sha256 = await copySnapshot(from, partial, created, signal, snapshot)
    if (snapshot.entries.some(item => item.path === 'library.sqlite')) {
      const manifest = { format: backupFormat, version: 1, createdAt: now.toISOString(), sha256 }
      await checkDestination(partial, created)
      await writeExclusive(join(partial, backupManifest), JSON.stringify(manifest) + '\n')
      await syncDirectory(partial)
    }
    await checkDestination(folder, targetRoot)
    if (!await sameFolder(partial, created)) throw Error(t('A pasta temporária do backup mudou.'))
    try {
      await lstat(complete)
      throw Error(t('O destino do backup já existe.'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    signal.throwIfAborted()
    await rename(partial, complete)
  } catch (error) {
    // The target drive may have been unplugged or replaced. Never recurse
    // into a different directory that appeared under the same name.
    if (await sameFolder(folder, targetRoot) && await sameFolder(partial, created))
      await rm(partial, { recursive: true, force: true, maxRetries: 2 })
    throw error
  }
  // A cancellation or an I/O failure after publication never deletes a backup.
  await syncDirectory(folder)
  await checkDestination(folder, targetRoot)
  await checkDestination(complete, created)
  return complete
}
