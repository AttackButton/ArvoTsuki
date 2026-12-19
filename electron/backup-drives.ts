import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { posix, win32 } from 'node:path'

export type BackupDriveRelation = 'same-disk' | 'same-volume' | 'different' | 'unknown'

async function linuxDisk(device: bigint) {
  // Linux encodes the low 8 bits of the minor number below the 12-bit
  // major number, with the other minor bits above it.
  const major = (device >> 8n) & 0xfffn
  const minor = (device & 0xffn) | ((device >> 12n) & 0xfff00n)
  if (!major || device > 0xffffffffn) return
  let path = await realpath(`/sys/dev/block/${major}:${minor}`)
  // Follow a single backing device (e.g. encrypted partitions). A composite
  // volume, a loop device or an unsupported layout gives no clear answer.
  for (let depth = 0; depth < 8; depth++) {
    if (!path.startsWith('/sys/devices/')) return
    const info = await readFile(posix.join(path, 'uevent'), 'utf8')
    if (/^DEVTYPE=partition$/m.test(info)) {
      path = posix.dirname(path)
      continue
    }
    if (!/^DEVTYPE=disk$/m.test(info)) return
    if (!path.startsWith('/sys/devices/virtual/')) return path
    const slaves = posix.join(path, 'slaves')
    const backing = await readdir(slaves)
    if (backing.length !== 1) return
    path = await realpath(posix.join(slaves, backing[0]))
  }
}

/** Advisory only. An unavailable disk must not prevent configuring a backup. */
export async function compareBackupDrives(library: string, folder: string): Promise<BackupDriveRelation> {
  try {
    const [a, b] = await Promise.all([stat(library, { bigint: true }), stat(folder, { bigint: true })])
    if (!a.isDirectory() || !b.isDirectory() || !a.dev || !b.dev) return 'unknown'
    if (a.dev === b.dev) {
      // On Windows dev is a volume serial number. Cloned drives can share it.
      if (process.platform === 'win32') {
        const [left, right] = await Promise.all([realpath(library), realpath(folder)])
        if (win32.parse(left).root.toLowerCase() !== win32.parse(right).root.toLowerCase()) return 'unknown'
      }
      return 'same-volume'
    }
    if (process.platform !== 'linux') return 'unknown'
    const [left, right] = await Promise.all([linuxDisk(a.dev), linuxDisk(b.dev)])
    if (!left || !right) return 'unknown'
    return left === right ? 'same-disk' : 'different'
  } catch {
    return 'unknown'
  }
}
