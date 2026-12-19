import { realpath } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { Worker } from 'node:worker_threads'
import { t } from '../src/i18n'
import type { AttachmentReference, ReadingMark } from '../src/shared/attachment-state'
import { documentAssetPath, documentFormat } from '../src/shared/document-file'
import { attachmentFilename } from './av-file'
import type { DocumentReads } from './document-file'
import { atomicWrite, type Library } from './storage'

export interface PdfExportJob {
  bytes: Uint8Array<ArrayBuffer>
  marks: ReadingMark[]
  includeComments: boolean
}

// A slow or malformed document must not block editing or the library's save queue.
function render(job: PdfExportJob) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'pdf-export-worker.cjs'), {
      workerData: job, transferList: [job.bytes.buffer], resourceLimits: { maxOldGenerationSizeMb: 512 },
    })
    const fail = () => reject(Error(t('Não foi possível exportar o PDF anotado.')))
    const timer = setTimeout(() => { void worker.terminate() }, 120_000)
    worker.once('error', fail)
    worker.once('exit', () => clearTimeout(timer))
    worker.once('exit', fail)
    worker.once('message', result => {
      worker.off('exit', fail)
      if (result instanceof Uint8Array) resolve(result)
      else if (result === 'signed') reject(Error(t('Não é possível exportar anotações em um PDF assinado digitalmente.')))
      else if (result === 'encrypted') reject(Error(t('Este PDF exige uma senha. Você pode abri-lo no aplicativo padrão.')))
      else fail()
    })
  })
}

export class AnnotatedPdfExporter {
  private busy = false
  constructor(private library: Library, private reads: DocumentReads,
    private choose: (filename: string) => Promise<string | undefined>, private generate = render) {}

  async save(ref: AttachmentReference, includeComments: boolean) {
    if (typeof includeComments !== 'boolean' || documentFormat(ref?.src) !== 'pdf' || !documentAssetPath.test(ref.src))
      throw Error(t('Anexo de documento inválido.'))
    if (this.busy) throw Error(t('Aguarde a transferência em andamento.'))
    this.busy = true
    try {
      // The renderer cannot supply arbitrary annotation data, input bytes or an output path.
      const { name, marks } = await this.library.attachmentDocument(ref)
      const filename = t('{0} — anotado.pdf', attachmentFilename(name, 'pdf').slice(0, -4))
      const target = await this.choose(filename)
      if (!target) return false
      if (extname(target).toLowerCase() !== '.pdf') throw Error(t('Salve a cópia com a extensão .pdf.'))
      const [root, folder] = await Promise.all([realpath(this.library.root), realpath(dirname(target))])
      const diff = relative(root, folder)
      if (!isAbsolute(diff) && diff !== '..' && !diff.startsWith('..' + sep))
        throw Error(t('Escolha uma pasta fora da biblioteca do {app}.'))
      const file = await this.reads.read(ref.src)
      if (file.format !== 'pdf') throw Error(t('Anexo de documento inválido.'))
      const data = await this.generate({ bytes: file.bytes, marks, includeComments })
      // Replace the chosen directory entry atomically, never writing through a link.
      await atomicWrite(join(folder, basename(target)), Buffer.from(data.buffer, data.byteOffset, data.byteLength))
      return true
    } finally { this.busy = false }
  }
}
