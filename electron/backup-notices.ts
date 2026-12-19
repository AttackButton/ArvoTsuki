import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BackupNotice } from '../src/shared/api'
import type { BackupDriveRelation } from './backup-drives'
import { atomicWrite, type Library } from './storage'

// The reminder clock is local to this profile. It is neither a backup setting
// to restore on another computer nor a change that should trigger a new copy.
type Clock = { configured: boolean; last: number; shownCount: number }
const path = (root: string) => join(root, 'backup-notice.json')

async function readClock(root: string, now: number): Promise<Clock | null> {
  try {
    const value = JSON.parse(await readFile(path(root), 'utf8'))
    if (typeof value?.configured === 'boolean' &&
      Number.isSafeInteger(value.last) && value.last >= 0 && value.last <= now &&
      Number.isSafeInteger(value.shownCount) && value.shownCount >= 0) return value
  } catch (error) {
    if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return null
}

export function saveBackupNoticeClock(root: string, configured: boolean, now = Date.now(), shownCount = 0) {
  return atomicWrite(path(root), JSON.stringify({ configured, last: now, shownCount }) + '\n')
}

// Clamp to the last day of the target month, e.g. December 31 → February 28.
function dueAt(last: number, months: number) {
  const date = new Date(last)
  const day = date.getDate()
  date.setMonth(date.getMonth() + months + 1, 0)
  return date.setDate(Math.min(day, date.getDate()))
}

export async function startupBackupNotice(
  library: Library,
  checkDrive: (() => Promise<BackupDriveRelation>) | null,
  now = Date.now(),
): Promise<BackupNotice | null> {
  const clock = await readClock(library.root, now)
  const prefs = await library.backupReminderPreferences()
  if (!clock || clock.configured !== !!checkDrive) {
    await saveBackupNoticeClock(library.root, !!checkDrive, now)
    return !clock && library.newProfile && !checkDrive && prefs.backupSetupReminder ? 'intro' : null
  }
  if (checkDrive ? !prefs.backupDriveReminder : !prefs.backupSetupReminder) return null
  const setting = checkDrive ? prefs.backupDriveMonths : prefs.backupSetupMonths
  const months = setting === 'auto' ? (clock.shownCount >= 2 ? 6 : 2) : setting
  if (now < dueAt(clock.last, months)) return null

  const kind = checkDrive ? await checkDrive() : 'setup'
  if (kind === 'unknown') return null
  if (kind === 'different') {
    await saveBackupNoticeClock(library.root, true, now)
    return null
  }
  // Ignoring the banner counts as postponing it. Never show it on every launch.
  await saveBackupNoticeClock(library.root, !!checkDrive, now, clock.shownCount + 1)
  return kind
}
