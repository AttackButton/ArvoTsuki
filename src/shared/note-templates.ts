import { t } from '../i18n'
import { validateHeaderLayout, type HeaderLayout } from './headers'
import { isLibraryId } from './note-link'
import { searchable } from './search-text'

export interface NoteTemplate {
  id: string
  name: string
  markdown: string
  header?: HeaderLayout
  tagIds: string[]
}

export interface NoteTemplateState {
  revision: number
  templates: NoteTemplate[]
  /** '*' is the library default. A missing notebook inherits it, '' opts out. */
  defaults: Record<string, string>
}

/** Text variables have been expanded for this specific destination. */
export interface TemplateUse {
  parentId: string | null
  id: string
  revision: number
  markdown?: string
}

export type NoteTemplateAction =
  | { type: 'save'; template: NoteTemplate }
  | { type: 'delete'; id: string }
  | { type: 'defaults'; globalId: string | null; notebookId: string | null; localId: string | null }

function included(id: string, name: string, markdown: string): NoteTemplate {
  return { id: 'builtin:' + id, get name() { return t(name) }, get markdown() { return t(markdown) + '\n' }, tagIds: [] }
}

export const builtinNoteTemplates = [
  included('reading', 'Ficha de leitura', `## Obra

Título e autoria

## Ideia central

Em uma frase, o que a obra defende?

## Citações

| Página | Trecho | Comentário |
| --- | --- | --- |
| | | |

## Para rever

- [ ] Conferir as referências`),
  included('class', 'Resumo de aula', `**{{caderno}}** · {{data}}

## Conceitos principais

- Conceito
    - Exemplo

## Dúvidas

- [ ] Perguntar na próxima aula`),
  included('meeting', 'Reunião', `{{data}} · {{hora}}

## Participantes

- Nome

## Pauta

- Assunto

## Decisões

O que ficou combinado?

## Próximos passos

- [ ] Ação, responsável e prazo`),
  included('daily', 'Diário', `## {{data}}

Como foi o meu dia?

## Quero lembrar

- Um momento

## Para amanhã

- [ ] Minha prioridade`),
]

export function findNoteTemplate(state: NoteTemplateState, id: string): NoteTemplate | undefined {
  return state.templates.find(t => t.id === id) ?? builtinNoteTemplates.find(t => t.id === id)
}

export function defaultNoteTemplate(state: NoteTemplateState, notebookId: string | null) {
  const id = state.defaults[notebookId ?? '*'] ?? state.defaults['*']
  return id ? findNoteTemplate(state, id) : undefined
}

export function validateNoteTemplate(template: NoteTemplate) {
  if (!template || !isLibraryId(template.id)) throw Error(t('Identificador de template inválido.'))
  const { name, markdown, header, tagIds } = template
  if (typeof name !== 'string' || !searchable(name.trim()) || name !== name.trim() ||
    name.length > 100 || /[\x00-\x1f\x7f\u2028\u2029]/.test(name))
    throw Error(t('Use um nome de até 100 caracteres para o template.'))
  const key = searchable(name).replace(/\s+/g, ' ')
  if (key === 'nota em branco' || builtinNoteTemplates.some(t => searchable(t.name) === key))
    throw Error(t('Este nome já existe na galeria. Escolha outro nome para o template.'))
  if (typeof markdown !== 'string' || markdown.includes('\0'))
    throw Error(t('Conteúdo do template inválido.'))
  if (header !== undefined) validateHeaderLayout(header)
  if (!Array.isArray(tagIds) || !tagIds.every(isLibraryId) || new Set(tagIds).size !== tagIds.length)
    throw Error(t('Lista de tags do template inválida.'))
  if (!markdown.trim() && !header && !tagIds.length)
    throw Error(t('Inclua texto, propriedades ou tags antes de salvar o template.'))
}
