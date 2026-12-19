import { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { inlineTagIds } from '../electron/inline-tags'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { documentLinks } from '../src/editor/link-occurrences'
import { editorExtensions, safeLink } from '../src/editor/schema'
import { PlainWebLinks } from '../src/editor/plain-web-links'
import { avFormat } from '../src/shared/av-media'
import { documentFormat } from '../src/shared/document-file'
import { destinationKey, resolveOccurrence } from '../src/shared/link-occurrences'
import { headingLink, libraryDestination, notebookLink, noteLink, tableLink } from '../src/shared/note-link'
import { pdfDestination, pdfHref, type PdfDestination } from '../src/shared/pdf-link'
import { externalProjectPath, projectExtension, projectSource } from '../src/shared/project-file'
import { findTextLinks } from '../src/shared/web-links'

const id = '736e6d0f-bdb3-4178-b1df-2ca6910f6dcc'
const anchorId = '1648bcfe-0252-45d7-ad8a-ff3856b469b4'
const protocols = ['notarium', 'arvotsuki', 'folio-local']

it.each(protocols)('classifica links %s para exibição sem gravar atributos visuais', protocol => {
  const prefix = protocol + '://'
  const note = prefix + 'note/' + id
  const source = [
    note, '[Tabela](' + note + '#table-' + anchorId + ')',
    '[Pasta](' + prefix + 'notebook/' + id + ')',
    '[PDF](' + prefix + 'pdf/' + [id, id, id, id, id, 1, 'panel', 'none'].join('/') + ')',
    '[Site](https://example.org/)',
  ].join(' ')
  const editor = new Editor({ extensions: [...editorExtensions(), PlainWebLinks], content: parseDocument(source).toJSON() })
  try {
    const kinds = Array.from(editor.view.dom.querySelectorAll('a'), link => link.dataset.libraryLink)
    expect(kinds).toEqual(['note', 'table', 'notebook', 'pdf', undefined])
    expect(serializeMarkdown(editor.state.doc).trim()).toBe(source)
  } finally { editor.destroy() }
})

it.each([
  [noteLink(id), 'note/' + id, { kind: 'note', id }],
  [notebookLink(id), 'notebook/' + id, { kind: 'notebook', id }],
  [headingLink(id, anchorId), 'note/' + id + '#heading-' + anchorId, { kind: 'heading', id, anchorId }],
  [tableLink(id, anchorId), 'note/' + id + '#table-' + anchorId, { kind: 'table', id, anchorId }],
] as const)('cria %s e reabre o destino antigo na mesma nota', (href, path, target) => {
  const addresses = protocols.map(protocol => protocol + '://' + path)
  expect(href).toBe('folio-local://' + path)
  expect(findTextLinks(addresses.join(', ')).map(link => link.href)).toEqual(addresses)
  for (const address of addresses) {
    expect(libraryDestination(address)).toEqual(target)
    expect(destinationKey(address.toUpperCase())).toBe(href)
  }
  const doc = parseDocument(addresses.map(address => '[Ver](' + address + ')').join(' e '))
  const links = documentLinks(parseDocument(serializeMarkdown(doc)))
  expect(links.map(link => link.href)).toEqual(addresses)
})

it('reencontra uma ocorrência indexada pelo endereço antigo sem confundir âncoras ou URLs externas', () => {
  const legacy = 'notarium://note/' + id + '#heading-' + anchorId
  const [old] = documentLinks(parseDocument('[Trecho](' + legacy + ')'))
  const current = documentLinks(parseDocument('[Trecho](' + tableLink(id, anchorId) + ') e [Trecho](' + headingLink(id, anchorId) + ')'))
  const row = { ...old, pageId: id, revision: 'r1', sourcePath: 'Nota', occurrenceNumber: 1, repetitions: 1 }
  expect(resolveOccurrence(current, row, 'r2')).toBe(current[1])
  const web = 'https://example.org/Notas?origem=notarium://note/' + id
  expect(destinationKey(web)).toBe(web)
})

it.each(protocols)('indexa e reabre a tag %s sem perder seu caminho', scheme => {
  const source = '[#Estudos/Leitura](' + scheme + '://tag/' + id + ')'
  expect(inlineTagIds(source)).toEqual(new Set([id]))
  const doc = parseDocument(source)
  expect(doc.firstChild!.firstChild!.type.name).toBe('inlineTag')
  expect(doc.firstChild!.firstChild!.attrs).toEqual({ id, path: 'Estudos/Leitura' })
  const saved = serializeMarkdown(doc)
  expect(saved).toContain('folio-local://tag/' + id)
  expect(parseDocument(saved).eq(doc)).toBe(true)
})

it('preserva a leitura, o arquivo e a marcação em citações de PDF de todas as versões', () => {
  const dest: PdfDestination = {
    origin: id, mark: anchorId, reading: crypto.randomUUID(), file: crypto.randomUUID(),
    occurrence: crypto.randomUUID(), page: 7, format: 'panel', color: 'baccff',
  }
  const href = pdfHref(dest)
  expect(href).toMatch(/^folio-local:\/\/pdf\//)
  for (const protocol of protocols) {
    const url = href.replace('folio-local:', protocol + ':')
    expect(destinationKey(url)).toBe(destinationKey(href))
    const doc = parseDocument('[Trecho](' + url + ')')
    const [link] = documentLinks(parseDocument(serializeMarkdown(doc)))
    expect(pdfDestination(link.href)).toEqual(dest)
    expect(safeLink(url + '/extra')).toBe(false)
  }
})

it.each(protocols)('preserva arquivos de projeto %s sem interpretar vínculos como anexos locais', scheme => {
  const prefix = scheme + '://project/'
  for (const ext of ['aseprite', 'pdf', 'mp4']) {
    const file = id + '.' + ext
    const href = prefix + file
    expect(destinationKey(href)).toBe('folio-local://project/' + file)
    expect(externalProjectPath.exec(href)?.[1]).toBe(file)
    expect(projectExtension(href)).toBe(ext)
    expect(avFormat(href)).toBeUndefined()
    expect(documentFormat(href)).toBeUndefined()
    const figure = '<figure data-notarium="document"><a href="' + href + '">Estudo</a></figure>'
    const doc = parseDocument(figure)
    expect(doc.firstChild!.type.name).toBe('documentFile')
    expect(serializeMarkdown(doc)).toBe(figure + '\n')
  }
  expect(projectSource(prefix + '../' + id + '.aseprite')).toBe(false)
  expect(projectSource(prefix + id + '.exe')).toBe(false)
  expect(safeLink(scheme + '://notebook/' + id + '#heading-' + anchorId)).toBe(false)
})
