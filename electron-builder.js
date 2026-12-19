import { notices, linuxNotices } from './scripts/package-notices.mjs'
import branding from './config/branding.json' with { type: 'json' }
import identity from './config/identity.json' with { type: 'json' }
import metadata from './package.json' with { type: 'json' }

const { displayName, executableName, icon } = branding

/** @type {import('electron-builder').Configuration} */
export default {
  appId: identity.applicationId,
  productName: displayName,
  copyright: `Copyright © 2026 ${metadata.author}`,
  extraMetadata: {
    productName: displayName,
    desktopName: executableName + '.desktop',
  },
  directories: { output: 'release' },
  files: ['dist/**', 'dist-electron/**', 'package.json', '!node_modules/**'],
  extraResources: notices,
  linux: { extraResources: linuxNotices, executableName, icon, syncDesktopName: true, category: 'Office' },
  win: {
    target: 'zip',
    signExecutable: false,
    artifactName: '${productName}-${version}-windows-${arch}.${ext}',
    icon,
  },
  npmRebuild: false,
}
