import { statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import compatibility from '../config/compatibility.json' with { type: 'json' }
import identity from '../config/identity.json' with { type: 'json' }

// These names also identify completed backups, independently of the UI brand.
export const profileNames = [identity.profileDirectory, ...compatibility.profiles] as const

export function profileEnvironment(env: NodeJS.ProcessEnv, key: 'DATA_DIR' | 'LANGUAGE') {
  for (const prefix of [identity.environmentPrefix, ...compatibility.environmentPrefixes]) {
    const value = env[prefix + '_' + key]
    if (value) return value
  }
}

// Resolve the profile before Electron locks the instance, including CLI imports.
// Keep an existing library in place so backups and absolute paths remain valid.
export function profileDirectory(appData: string, env: NodeJS.ProcessEnv) {
  const override = profileEnvironment(env, 'DATA_DIR')
  if (override) return resolve(override)

  // Electron can create an empty directory for the new name during startup.
  // Propagate access errors instead of silently opening an empty library.
  // Prefer any existing catalog. If all catalogs are missing, retain the
  // profile with pages (including .recovery) or other surviving user data.
  for (const marker of ['library.sqlite', 'pages', 'assets', 'trash', 'preferences.json']) {
    for (const name of profileNames) {
      const directory = join(appData, name)
      if (statSync(join(directory, marker), { throwIfNoEntry: false })) return directory
    }
  }
  return join(appData, identity.profileDirectory)
}
