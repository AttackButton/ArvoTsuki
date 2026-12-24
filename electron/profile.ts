import { isAbsolute, join, resolve } from 'node:path'
import identity from '../config/identity.json' with { type: 'json' }

export function profileEnvironment(env: NodeJS.ProcessEnv, key: 'DATA_DIR' | 'LANGUAGE') {
  return env[identity.environmentPrefix + '_' + key] || undefined
}

interface ProfileLayout {
  userData: string
  data: string
  xdg?: { state: string; cache: string }
}

// The desktop and CLI resolve one profile before acquiring the instance lock.
// An explicit path always selects a self-contained profile, including on Linux.
export function profileLayout(appData: string, home: string, env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform): ProfileLayout {
  const override = profileEnvironment(env, 'DATA_DIR')
  const name = platform === 'win32' ? identity.windowsProfileDirectory : identity.profileDirectory
  if (override || platform !== 'linux') {
    const directory = override ? resolve(override) : join(appData, name)
    return { userData: directory, data: directory }
  }

  function directory(value: string | undefined, fallback: string) {
    return join(value && isAbsolute(value) ? value : join(home, fallback), name)
  }
  return {
    userData: directory(env.XDG_CONFIG_HOME, '.config'),
    data: directory(env.XDG_DATA_HOME, '.local/share'),
    xdg: {
      state: directory(env.XDG_STATE_HOME, '.local/state'),
      cache: directory(env.XDG_CACHE_HOME, '.cache'),
    },
  }
}
