import type { ProjectImport } from './project-file'

// Associations can launch the system's default application. Keep scripts
// (including JS, which has a separate text importer) and launchers out of it.
const blocked = [
  'constructor', 'prototype',
  'exe', 'com', 'bat', 'cmd', 'scr', 'pif', 'cpl', 'dll', 'ocx', 'sys', 'msc', 'reg', 'inf',
  'lnk', 'url', 'scf', 'website', 'desktop', 'webloc', 'library-ms', 'search-ms', 'settingcontent-ms',
  'msi', 'msp', 'mst', 'msu', 'appx', 'appxbundle', 'msix', 'msixbundle', 'appinstaller', 'application',
  'app', 'appimage', 'run', 'bin', 'elf', 'so', 'dylib', 'deb', 'rpm', 'pkg', 'dmg', 'apk', 'jar', 'jnlp',
  'ps1', 'ps1xml', 'ps2', 'psc1', 'psc2', 'psm1', 'psd1', 'vbs', 'vbe', 'vb', 'wsf', 'wsh', 'wsc',
  'js', 'jse', 'mjs', 'cjs', 'hta', 'sct', 'sh', 'bash', 'zsh', 'fish', 'ksh', 'csh', 'command',
  'py', 'pyw', 'pyc', 'pl', 'rb', 'php', 'lua', 'scpt', 'applescript', 'workflow', 'action',
]
// Embed at the very end of a managed filename, just before the end anchor.
export const safeExtensionPattern = '(?!(?:' + blocked.join('|') + ')$)[a-z0-9][a-z0-9_+-]{0,23}'
const validExtension = new RegExp('^' + safeExtensionPattern + '$', 'i')

export function normalizeExtension(text: string): string | undefined {
  if (typeof text !== 'string') return
  const ext = text.trim().replace(/^\./, '')
  if (validExtension.test(ext)) return ext.toLowerCase()
}

export function fileExtension(name: string): string | undefined {
  if (typeof name !== 'string' || /[\0\r\n]/.test(name)) return
  if (/^file:\/\//i.test(name)) {
    try {
      name = decodeURIComponent(new URL(name).pathname)
    } catch { return }
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(name) && !/^[a-z]:[\\/]/i.test(name)) return
  const filename = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1)
  const dot = filename.lastIndexOf('.')
  if (dot < 1 || /[\0\r\n:]/.test(filename)) return
  const ext = filename.slice(dot + 1)
  if (ext === ext.trim()) return normalizeExtension(ext)
}

export function projectAssociations(mode: ProjectImport) {
  return { ase: mode, aseprite: mode, ldtk: mode }
}

export function defaultFileAssociations(): Record<string, ProjectImport> {
  return {
    jpg: 'copy', jpeg: 'copy', png: 'copy', webp: 'copy', gif: 'copy', svg: 'copy',
    pdf: 'copy', txt: 'copy', md: 'copy', markdown: 'copy',
    mp3: 'copy', m4a: 'copy', mkv: 'copy', mp4: 'copy', webm: 'copy',
    ...projectAssociations('ask'),
    psd: 'ask', xls: 'ask', xlsx: 'ask', blend: 'ask', kra: 'ask',
    odt: 'ask', ods: 'ask', docx: 'ask', pptx: 'ask',
  }
}
