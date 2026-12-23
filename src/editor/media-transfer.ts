import { t } from '../i18n'
import { editorBindings, keyboardAction } from './shortcut-map'
import { Extension } from '@tiptap/core'
import { DOMSerializer, type Node as PMNode, type Slice } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { __pastedCells, CellSelection, findTable, isInTable, selectedRect } from '@tiptap/pm/tables'
import { insertPastedCells, tablePasteFits } from './tables'
import { imageFromWeb, importedFilesSlice, mediaInput, type MediaInputOptions, type ReadSlice } from './media-input'
import { structuredTextSlice } from './clipboard-structured-text'
import { resolvePastedFootnotes } from './footnote-reference'
import { indentPastedTables, measureTablePaste } from './table-paste-width'
import { beginOutlinePaste } from './pending-list'
import { isMovableHead } from './list-depth'
import { imageClipboardEvent } from './copy-image'
import { pasteRequest, requestedSlice, subtopicTransaction, type PasteRequest } from './paste-request'
import { defaultPasteOptions } from './paste-settings'
import { savedConversationInput } from './saved-conversation'
import { attachmentNodeType } from './attachment-node'
import { assetPath } from '../shared/image-asset'
import { documentFormat } from '../shared/document-file'
import type { ImportedImage } from '../shared/api'
import type { ImportedMedia } from '../shared/av-media'
import { webAddress } from '../shared/web-links'

interface Destination {
  id: number
  from: number
  to: number
  follow: boolean
  copy?: boolean
}

export interface MediaCopy { done: Promise<void>; cancel(): void }

const transfers = new PluginKey<Destination[]>('folioMediaTransfers')

type Change = { add: Destination } | { finish: number } | { remove: number }
export function isMediaTransferTransaction(tr: Transaction) {
  return tr.getMeta(transfers)?.finish !== undefined
}

function loading() {
  const status = document.createElement('span')
  status.className = 'media-import-status'
  status.setAttribute('role', 'status')
  status.contentEditable = 'false'
  status.textContent = t('Inserindo conteúdo…')
  return status
}

// ProseMirror infers plain paste from Shift. A customized shortcut may
// include Shift even when the user asked to keep links and formatting.
function formattedPaste(view: EditorView, data: DataTransfer, event: ClipboardEvent) {
  const html = data.getData('text/html')
  if (html) return view.pasteHTML(html, event)
  const text = data.getData('text/plain')
  if (!text) return false
  // Build the same paragraphs as a text-only clipboard, with the caret's
  // marks. Use the HTML parser so the normal link conversion still runs.
  const { schema, selection } = view.state
  const serializer = DOMSerializer.fromSchema(schema)
  const marks = selection.$from.marks()
  const container = view.dom.ownerDocument.createElement('div')
  for (const line of text.split(/(?:\r\n?|\n)+/)) {
    const p = container.appendChild(view.dom.ownerDocument.createElement('p'))
    if (line) p.append(serializer.serializeNode(schema.text(line, marks)))
  }
  return view.pasteHTML(container.innerHTML, event)
}

// replaceRange can lift a lone block out of an empty list, or discard the
// paragraph's indent. Use the same logical row as an explicitly indented PDF.
function pastePdfOnEmptyLine(state: EditorState, at: number, slice: Slice) {
  const pdf = slice.content.firstChild
  if (slice.content.childCount !== 1 || pdf?.type.name !== 'documentFile' || documentFormat(pdf.attrs.src) !== 'pdf') return
  const line = state.doc.resolve(at).parent
  if (line.type.name !== 'paragraph' || line.content.size) return

  const tr = state.selection.empty && state.selection.from === at ? beginOutlinePaste(state) : state.tr
  const $line = tr.doc.resolve(tr.mapping.map(at))
  const owner = $line.node(-1)
  if ($line.index(-1) === 0 && ['listItem', 'taskItem', 'unmarkedItem'].includes(owner.type.name)) {
    if (isMovableHead(owner, 1)) return
    return tr.replaceWith($line.before(), $line.after(), [$line.parent, pdf])
  }
  if (!line.attrs.indent) return
  const head = line.type.create({ ...line.attrs, indent: 0 })
  const row = state.schema.nodes.unmarkedItem.create({ itemIndent: line.attrs.indent }, [head, pdf])
  return tr.replaceWith($line.before(), $line.after(), row)
}

export function createMediaTransfer(options: MediaInputOptions) {
  const jobs = new Set<Promise<void>>()
  const copies = new Map<number, { src: string; handle: MediaCopy }>()
  let tail = Promise.resolve()
  let nextId = 0
  let pasteMode: 'plain' | 'formatted' | undefined
  const cancelPaste = () => { pasteMode = undefined; return false }

  // Both card actions report errors in place. Let navigation wait for the
  // action, but allow the unchanged reference to be saved if the copy fails.
  function trackCopy(done: Promise<void>) {
    const settled = done.catch(() => {})
    jobs.add(settled)
    void settled.then(() => jobs.delete(settled))
  }

  function replaceAttachment(view: EditorView, pos: number, node: PMNode, pick: () => Promise<ImportedMedia | null>) {
    if (!view.editable || view.state.doc.nodeAt(pos) !== node) return Promise.resolve()
    const id = ++nextId
    view.dispatch(view.state.tr.setMeta(transfers, { add: { id, from: pos, to: pos + node.nodeSize, follow: false, copy: true } }))
    const done = (async () => {
      const file = await pick()
      if (!file || view.isDestroyed) return
      const { state } = view
      const target = transfers.getState(state)?.find(item => item.id === id)
      // A card can be deleted, pasted again, or changed from another split
      // during the file picker. Never replace another occurrence of the link.
      if (!target || target.to !== target.from + node.nodeSize || state.doc.nodeAt(target.from) !== node) return
      const { nodes } = state.schema
      const image = assetPath.test(file.src)
      const type = attachmentNodeType(file.src)
      if (!image && !type) throw Error(t('Formato de anexo incompatível:') + ' ' + file.name)
      const next = image
        ? nodes.paragraph.create(null, nodes.image.create({ src: file.src, alt: file.name }))
        : nodes[type!].create(file)
      const tr = state.tr.replaceWith(target.from, target.to, next)
      if (state.selection instanceof NodeSelection && state.selection.from === target.from)
        tr.setSelection(NodeSelection.create(tr.doc, target.from + (image ? 1 : 0)))
      view.dispatch(closeHistory(tr).setMeta(transfers, { finish: id }))
    })().finally(() => {
      if (!view.isDestroyed && transfers.getState(view.state)?.some(item => item.id === id))
        view.dispatch(view.state.tr.setMeta(transfers, { remove: id }))
    })
    trackCopy(done)
    return done
  }

  function pendingCopy(view: EditorView, pos: number, node: PMNode) {
    const item = transfers.getState(view.state)?.find(item => item.copy && item.from === pos && item.to === pos + node.nodeSize)
    const copy = item && copies.get(item.id)
    return copy?.src === node.attrs.src ? copy?.handle : undefined
  }

  function keepCopy(view: EditorView, pos: number, node: PMNode): MediaCopy {
    const existing = pendingCopy(view, pos, node)
    if (existing) return existing
    const src: string = node.attrs.src
    const cache = options.cacheMedia
    if (!cache || !view.editable || !view.state.doc.nodeAt(pos)?.eq(node) ||
        !['image', 'mediaFile', 'documentFile'].includes(node.type.name) || !webAddress(src))
      throw Error(t('Selecione uma mídia da web para guardar na nota.'))
    const id = ++nextId
    const request = crypto.randomUUID()
    let cancelled = false
    let started = false
    let adopted = false
    let cleanup: Promise<void> | undefined
    const discard = () => cleanup ??= options.cancelMediaCache?.(request).catch(options.notify)
    const done = Promise.resolve().then(async () => {
      if (cancelled) return
      started = true
      const file = await cache(src, request)
      if (cancelled || view.isDestroyed) return
      const target = transfers.getState(view.state)?.find(item => item.id === id)
      const current = target && view.state.doc.nodeAt(target.from)
      if (!target || !current || current.type !== node.type || current.attrs.src !== src ||
          target.to !== target.from + current.nodeSize) return
      copies.delete(id)
      const { state } = view
      const tr = state.tr.setNodeMarkup(target.from, undefined, { ...current.attrs, src: file.src, sourceUrl: src }, current.marks)
      if (state.selection instanceof NodeSelection && state.selection.from === target.from)
        tr.setSelection(NodeSelection.create(tr.doc, target.from))
      view.dispatch(closeHistory(tr).setMeta(transfers, { finish: id }))
      adopted = view.state.doc.nodeAt(target.from)?.attrs.src === file.src
      if (adopted) await options.finishMediaCache?.(request)
    }).catch(error => {
      if (!cancelled) throw error
    }).finally(async () => {
      if (started && !adopted) await discard()
      copies.delete(id)
      if (!view.isDestroyed && transfers.getState(view.state)?.some(item => item.id === id))
        view.dispatch(view.state.tr.setMeta(transfers, { remove: id }))
    })
    const handle = { done, cancel() {
      if (cancelled || adopted) return
      cancelled = true
      if (started) void discard()
    } }
    copies.set(id, { src, handle })
    trackCopy(done)
    view.dispatch(view.state.tr.setMeta(transfers, { add: { id, from: pos, to: pos + node.nodeSize, follow: false, copy: true } }))
    return handle
  }

  function enqueue(view: EditorView, from: number, to: number, read: ReadSlice, drop: boolean, report: boolean,
    request?: PasteRequest) {
    const destination = view.state
    const context = destination.doc.resolve(from)

    const id = ++nextId
    const original = view.state.doc.slice(from, to)
    const gridState = !drop && isInTable(view.state) ? view.state : null
    view.dispatch(view.state.tr.setMeta(transfers, { add: { id, from, to, follow: true } }))
    const work = tail.then(async () => {
      if (view.isDestroyed || !transfers.getState(view.state)?.some(item => item.id === id)) return
      const incoming = await read(context)
      if (view.isDestroyed) return
      const target = transfers.getState(view.state)?.find(item => item.id === id)
      if (!target || !incoming) return
      const { state } = view
      // The user may have typed elsewhere while files were imported. Use
      // the formatting of the original destination and its mapped position.
      const selected = request ? requestedSlice(request, incoming, destination) : incoming
      if (!selected) return
      const slice = resolvePastedFootnotes(selected, state.doc)
      // A paste can finish while the user is editing elsewhere. Replace only
      // the original selected content; newly typed words must survive.
      const until = target.to > target.from && state.doc.slice(target.from, target.to).eq(original)
        ? target.to : target.from
      const follow = target.follow
      function commit(tr: Transaction, grid: boolean) {
        if (!tr.docChanged) throw Error(t('Não foi possível inserir a mídia nesta posição.'))
        closeHistory(tr).setMeta(transfers, { finish: id }).setMeta('uiEvent', drop ? 'drop' : 'paste')
        if (!drop) tr.setMeta('paste', true)
        if (follow) {
          if (!grid && !tr.selectionSet) tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(until, 1)), -1))
          if (view.editable) tr.scrollIntoView()
        } else if (grid || tr.selectionSet) tr.setSelection(state.selection.map(tr.doc, tr.mapping))
        view.dispatch(tr)
      }
      if (request?.options.subtopic) {
        commit(subtopicTransaction(state, target.from, slice), false)
      } else if (gridState && slice.content.childCount === 1 && slice.content.firstChild?.type.spec.tableRole === 'table') {
        const initialGrid = selectedRect(gridState)
        const destination = findTable(state.doc.resolve(target.from))
        if (!destination || !destination.node.eq(initialGrid.table))
          throw Error(t('A tabela de destino foi editada durante a importação. Cole o conteúdo novamente.'))
        const cells = __pastedCells(slice)!
        if (!tablePasteFits(gridState, cells.height, cells.width))
          throw Error(t('A colagem ultrapassa o limite de tamanho da tabela.'))
        insertPastedCells(state, { ...initialGrid, tableStart: destination.pos + 1 }, slice, cells,
          gridState.selection instanceof CellSelection, tr => commit(tr, true))
      } else {
        const custom = request && request.options !== defaultPasteOptions
        const pdf = !drop && !custom && target.from === until
          ? pastePdfOnEmptyLine(state, target.from, slice) : undefined
        commit(pdf ?? state.tr.replaceRange(target.from, until, custom ? slice : indentPastedTables(slice, context)), false)
      }
    }).finally(() => {
      if (!view.isDestroyed && transfers.getState(view.state)?.some(item => item.id === id))
        view.dispatch(view.state.tr.setMeta(transfers, { remove: id }))
    })
    // Serial application keeps consecutive imports in clipboard order. A failed
    // job reaches an in-flight save/close and does not prevent a later import.
    jobs.add(work)
    tail = work.catch(error => { if (report) options.notify(error) }).finally(() => { jobs.delete(work) })
    return work
  }

  function receive(view: EditorView, data: DataTransfer, from: number, to: number, nativePaste: boolean, drop: boolean,
    request?: PasteRequest) {
    const context = view.state.doc.resolve(from)
    if (!view.editable || context.parent.type.spec.code || context.marks().some(mark => mark.type.spec.code)) return false
    const overText = from !== to && view.state.selection instanceof TextSelection && view.state.selection.$from.sameParent(view.state.selection.$to)
    const read = mediaInput(data, options, nativePaste, () => measureTablePaste(view, from, drop), overText)
    if (!read) return false
    void enqueue(view, from, to, read, drop, true, request)
    return true
  }

  const extension = Extension.create({
    name: 'mediaTransfer',
    priority: 1300,
    addProseMirrorPlugins() {
      return [new Plugin<Destination[]>({
        key: transfers,
        view: view => ({
          update(view) {
            const targets = transfers.getState(view.state)
            for (const [id, copy] of copies) {
              const target = targets?.find(item => item.id === id)
              if (!target || target.to <= target.from || view.state.doc.nodeAt(target.from)?.attrs.src !== copy.src)
                copy.handle.cancel()
            }
          },
          destroy() {
            // Reconfiguring plugins also destroys their views on a live editor.
            queueMicrotask(() => { if (view.isDestroyed) for (const copy of copies.values()) copy.handle.cancel() })
          },
        }),
        state: {
          init: () => [],
          apply(tr, previous) {
            const meta = tr.getMeta(transfers) as Change | undefined
            if (!meta && !tr.docChanged && !tr.selectionSet) return previous
            const next: Destination[] = []
            for (const item of previous) {
              if (meta && (('finish' in meta && meta.finish === item.id) || ('remove' in meta && meta.remove === item.id))) continue
              const collapsed = item.from === item.to
              const from = tr.mapping.mapResult(item.from, collapsed && !isMediaTransferTransaction(tr) ? -1 : 1)
              const to = collapsed ? from : tr.mapping.mapResult(item.to, -1)
              if (from.deletedAcross && to.deletedAcross) continue
              const follow = item.follow && (isMediaTransferTransaction(tr) || (!tr.docChanged && !tr.selectionSet))
              next.push({ ...item, from: from.pos, to: Math.max(from.pos, to.pos), follow })
            }
            if (meta && 'add' in meta) next.push(meta.add)
            return next
          },
        },
        props: {
          decorations(state) {
            const pending = transfers.getState(state)?.filter(item => !item.copy) ?? []
            if (!pending.length) return null
            return DecorationSet.create(state.doc, pending.map(item =>
              Decoration.widget(item.from, loading, { key: 'media-' + item.id, side: -1, ignoreSelection: true })))
          },
          handleDOMEvents: {
            copy: (view, event) => imageClipboardEvent(view, event, options.copyNoteImage, options.notify),
            cut: (view, event) => imageClipboardEvent(view, event, options.copyNoteImage, options.notify),
            keydown(view, event) {
              if (!view.editable) return cancelPaste()
              const action = keyboardAction(event, editorBindings(view.state))
              // Electron may send the native paste event after keyup.
              pasteMode = action === 'pastePlain' ? 'plain' : action === 'paste' && event.shiftKey ? 'formatted' : undefined
              if (action === 'undo') {
                const last = transfers.getState(view.state)?.findLast(item => !item.copy)
                if (last) {
                  event.preventDefault()
                  view.dispatch(view.state.tr.setMeta(transfers, { remove: last.id }))
                  return true
                }
              }
              return false
            },
            blur: cancelPaste,
            pointerdown: cancelPaste,
            paste(view, event) {
              // Shift+F10 may open the menu before ProseMirror sees Shift
              // released. A menu action must still parse the rich clipboard.
              const request = pasteRequest(event)
              const mode = request ? (event.clipboardData?.getData('text/html') ? 'formatted' : undefined) : pasteMode
              pasteMode = undefined
              if (!event.clipboardData || !view.editable || view.composing) return false
              if (mode === 'plain') {
                const text = event.clipboardData.getData('text/plain')
                event.preventDefault()
                if (text) view.pasteText(text, event)
                return true
              }
              const { from, to, $from } = view.state.selection
              if ($from.parent.type.spec.code ||
                  (view.state.storedMarks ?? $from.marks()).some(mark => mark.type.spec.code)) return false
              if (!receive(view, event.clipboardData, from, to, event.isTrusted, false, request)) {
                const incoming = structuredTextSlice(event.clipboardData, $from, options.preferences(), () => measureTablePaste(view))
                if (!incoming) {
                  if (mode !== 'formatted' || !formattedPaste(view, event.clipboardData, event)) return false
                  event.preventDefault()
                  return true
                }
                const slice = resolvePastedFootnotes(incoming, view.state.doc)
                // Give the table editing plugin a chance to paste a rectangle into existing cells.
                if (!view.someProp('handlePaste', handle => handle(view, event, slice))) {
                  view.dispatch(closeHistory(view.state.tr).replaceSelection(indentPastedTables(slice, $from))
                    .setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
                }
              }
              event.preventDefault()
              return true
            },
            dragstart(view, event) {
              // ProseMirror normally starts native drags even in a read-only view.
              if (view.editable) return false
              event.preventDefault()
              return true
            },
            drop(view, event) {
              if (!view.editable) {
                event.preventDefault()
                return true
              }
              if (!event.dataTransfer || view.dragging) return false
              const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
              if (pos === undefined || !receive(view, event.dataTransfer, pos, pos, false, true)) return false
              event.preventDefault()
              view.focus()
              return true
            },
          },
        },
      })]
    },
  })
  return {
    extension,
    keepCopy,
    replaceAttachment,
    pendingCopy,
    async flush() { await Promise.all([...jobs]) },
    async insertFiles(view: EditorView, pick: () => Promise<(ImportedImage | ImportedMedia)[]>, pos?: number) {
      const selection = view.state.selection
      const $from = pos === undefined ? selection.$from : view.state.doc.resolve(pos)
      if (!view.editable || $from.parent.type.spec.code) throw Error(t('Selecione uma linha editável para inserir o arquivo.'))
      await enqueue(view, $from.pos, pos ?? selection.to, importedFilesSlice(pick), false, false)
    },
    async insertWebImage(view: EditorView, url: string) {
      const { from, to, $from } = view.state.selection
      if (!view.editable || $from.parent.type.spec.code) throw Error(t('Selecione uma linha editável para inserir a imagem.'))
      await enqueue(view, from, to, imageFromWeb(url, options), false, false)
    },
    async insertConversation(view: EditorView, html: string, importLocal: (reference: string) => Promise<ImportedImage>,
      downloadExternal: boolean) {
      const { from, to, $from } = view.state.selection
      if (!view.editable || $from.parent.type.spec.code) throw Error(t('Selecione uma linha editável para inserir a conversa.'))
      await enqueue(view, from, to, savedConversationInput(html, options, importLocal, downloadExternal), false, false)
    },
  }
}
