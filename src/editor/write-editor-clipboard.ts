/** Deliver a native copy event without selecting temporary DOM or moving the caret. */
export function runClipboardCopy(doc: Document, fill: (event: ClipboardEvent) => void): boolean {
  let copied = false
  function write(event: ClipboardEvent) {
    if (!event.clipboardData) return
    fill(event)
    event.preventDefault()
    event.stopImmediatePropagation()
    copied = true
  }
  doc.addEventListener('copy', write, true)
  try {
    return doc.execCommand('copy') && copied
  } finally {
    doc.removeEventListener('copy', write, true)
  }
}

export function writeEditorClipboard(doc: Document, html: string, text: string): boolean {
  return runClipboardCopy(doc, event => {
    event.clipboardData!.setData('text/html', html)
    event.clipboardData!.setData('text/plain', text)
  })
}
