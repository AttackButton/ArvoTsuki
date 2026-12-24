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
const prefix = 'arvotsuki://'

it('classifica os links internos para exibição sem gravar atributos visuais', () => {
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
] as const)('cria %s e preserva o destino ao salvar e reabrir', (href, path, target) => {
  expect(href).toBe(prefix + path)
  expect(findTextLinks('Veja ' + href + '.').map(link => link.href)).toEqual([href])
  expect(libraryDestination(href)).toEqual(target)
  expect(destinationKey(href.toUpperCase())).toBe(href)
  const doc = parseDocument('[Ver](' + href + ')')
  const links = documentLinks(parseDocument(serializeMarkdown(doc)))
  expect(links.map(link => link.href)).toEqual([href])
})

it('reencontra a ocorrência após uma edição sem confundir âncoras ou URLs externas', () => {
  const [old] = documentLinks(parseDocument('[Trecho](' + headingLink(id, anchorId).toUpperCase() + ')'))
  const current = documentLinks(parseDocument('[Trecho](' + tableLink(id, anchorId) + ') e [Trecho](' + headingLink(id, anchorId) + ')'))
  const row = { ...old, pageId: id, revision: 'r1', sourcePath: 'Nota', occurrenceNumber: 1, repetitions: 1 }
  expect(resolveOccurrence(current, row, 'r2')).toBe(current[1])
  const web = 'https://example.org/Notas?origem=' + noteLink(id)
  expect(destinationKey(web)).toBe(web)
})

it('indexa e reabre a tag sem perder seu caminho', () => {
  const source = '[#Estudos/Leitura](' + prefix + 'tag/' + id + ')'
  expect(inlineTagIds(source)).toEqual(new Set([id]))
  const doc = parseDocument(source)
  expect(doc.firstChild!.firstChild!.type.name).toBe('inlineTag')
  expect(doc.firstChild!.firstChild!.attrs).toEqual({ id, path: 'Estudos/Leitura' })
  const saved = serializeMarkdown(doc)
  expect(saved).toContain(prefix + 'tag/' + id)
  expect(parseDocument(saved).eq(doc)).toBe(true)
})

it('preserva a leitura, o arquivo e a marcação em citações de PDF', () => {
  const dest: PdfDestination = {
    origin: id, mark: anchorId, reading: crypto.randomUUID(), file: crypto.randomUUID(),
    occurrence: crypto.randomUUID(), page: 7, format: 'panel', color: 'baccff',
  }
  const href = pdfHref(dest)
  expect(href).toMatch(/^arvotsuki:\/\/pdf\//)
  const doc = parseDocument('[Trecho](' + href + ')')
  const [link] = documentLinks(parseDocument(serializeMarkdown(doc)))
  expect(pdfDestination(link.href)).toEqual(dest)
  expect(safeLink(href + '/extra')).toBe(false)
})

it('preserva arquivos de projeto sem interpretar vínculos como anexos locais', () => {
  const project = prefix + 'project/'
  for (const ext of ['aseprite', 'pdf', 'mp4']) {
    const file = id + '.' + ext
    const href = project + file
    expect(destinationKey(href)).toBe(href)
    expect(externalProjectPath.exec(href)?.[1]).toBe(file)
    expect(projectExtension(href)).toBe(ext)
    expect(avFormat(href)).toBeUndefined()
    expect(documentFormat(href)).toBeUndefined()
    const figure = '<figure data-notarium="document"><a href="' + href + '">Estudo</a></figure>'
    const doc = parseDocument(figure)
    expect(doc.firstChild!.type.name).toBe('documentFile')
    expect(serializeMarkdown(doc)).toBe(figure + '\n')
  }
  expect(projectSource(project + '../' + id + '.aseprite')).toBe(false)
  expect(projectSource(project + id + '.exe')).toBe(false)
  expect(safeLink(prefix + 'notebook/' + id + '#heading-' + anchorId)).toBe(false)
})

it('mantém endereços de protocolos desconhecidos como texto sem ativar links ou cartões', () => {
  const unknown = 'outro-app://'
  const note = unknown + 'note/' + id
  const pdf = unknown + 'pdf/' + [id, id, id, id, id, 1, 'panel', 'none'].join('/')
  const project = unknown + 'project/' + id + '.ase'
  const sources = [
    '[Trecho](' + note + '#heading-' + anchorId + ')',
    '[Tabela](' + note + '#table-' + anchorId + ')',
    '[Caderno](' + unknown + 'notebook/' + id + ')',
    '[#Estudos](' + unknown + 'tag/' + id + ')',
    '[PDF](' + pdf + ')',
    '<p><a href="' + note + '">Nota</a></p>',
    '<figure data-notarium="document"><a href="' + project + '">Projeto</a></figure>',
  ]
  expect(libraryDestination(note)).toBeNull()
  expect(findTextLinks(note)).toEqual([])
  expect(pdfDestination(pdf)).toBeUndefined()
  expect(projectSource(project)).toBe(false)
  expect(inlineTagIds(sources.join('\n\n'))).toEqual(new Set())
  for (const source of sources) {
    const doc = parseDocument(source)
    expect(doc.firstChild?.type.name).toBe('rawMarkdown')
    expect(documentLinks(doc)).toEqual([])
    expect(serializeMarkdown(doc)).toBe(source + '\n')
  }
  const text = [note, ...sources, '[Ativo](' + noteLink(id) + ')'].join('\n\n') + '\n'
  const doc = parseDocument(text)
  expect(documentLinks(doc).map(link => link.href)).toEqual([noteLink(id)])
  const reopened = parseDocument(serializeMarkdown(doc))
  expect(reopened.firstChild?.textContent).toBe(note)
  expect(reopened.eq(doc)).toBe(true)
})
