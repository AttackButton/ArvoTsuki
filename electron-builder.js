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
  fileOptions: {
    files: ['dist/**', 'dist-electron/**', 'package.json', '!node_modules/**'],
    extraResources: notices,
  },
  // Match the AppImage runtime and libraries credited in build/notices/linux.
  toolsets: { appimage: '1.2.1' },
  linux: { fileOptions: { extraResources: linuxNotices }, executableName, icon, category: 'Office' },
  win: {
    target: 'zip',
    sign: false,
    artifactName: '${productName}-${version}-windows-${arch}.${ext}',
    icon,
  },
  nativeModules: { npmRebuild: false },
}
