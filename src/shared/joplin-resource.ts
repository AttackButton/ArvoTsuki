const idPattern = '[0-9a-f]{32}'
const idOrAttachment = new RegExp('^(?::/)?(' + idPattern + ')(?:\\.(?:png|jpe?g|gif|webp|svg))?$', 'i')
const resourcePath = new RegExp('(?:^|/)resources/(' + idPattern + ')(?:\\.(?:png|jpe?g|gif|webp|svg))?$', 'i')

/** Returns only the attachment ID. Clipboard paths never select a local directory. */
export function joplinResourceId(value: string): string | null {
  const ref = value.trim()
  if (!ref || ref.length > 4096) return null
  try {
    const path = decodeURIComponent(ref.split(/[?#]/, 1)[0]).replaceAll('\\', '/')
    if (path.includes('\0') || path.split('/').includes('..')) return null
    const direct = idOrAttachment.exec(path.replace(/^\.\//, ''))
    if (direct) return direct[1].toLowerCase()
    if (/^[a-z][\w+.-]*:/i.test(path) && !/^[a-z]:\//i.test(path)) {
      const url = new URL(ref)
      if (url.username || url.password || url.port) return null
      if (url.protocol === 'file:') {
        if (url.hostname && url.hostname !== 'localhost') return null
      } else if (url.protocol !== 'joplin-content:' || !['note-viewer', 'file-media'].includes(url.hostname)) return null
    } else if (path.startsWith('//') || !/^(?:\/|[a-z]:\/|(?:\.\/)?resources\/)/i.test(path)) return null
    return resourcePath.exec(path)?.[1].toLowerCase() ?? null
  } catch { return null }
}
