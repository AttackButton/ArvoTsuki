import { getSchema } from '@tiptap/core'
import { expect, it, vi } from 'vitest'
import type { ImageImportSource } from '../src/shared/api'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { savedConversationInput } from '../src/editor/saved-conversation'
import { editorExtensions } from '../src/editor/schema'

const schema = getSchema(editorExtensions())
const local = '../assets/11111111-1111-1111-1111-111111111111.svg'
const asset = { src: local, alt: 'Imagem' }
async function read(html: string, onLocal = async (_src: string) => asset, downloadExternal = false, includeImageSourceLink = false) {
  const relative = vi.fn(onLocal)
  const importImage = vi.fn(async (_src: ImageImportSource) => asset)
  const notify = vi.fn()
  const read = savedConversationInput(html, { importImage, notify, preferences: () => ({ includeImageSourceLink }) }, relative, downloadExternal)
  const slice = await read(parseDocument('', schema).resolve(1))
  const doc = schema.topNodeType.create(null, slice!.content)
  doc.check()
  return { markdown: serializeMarkdown(doc), doc, relative, importImage, notify }
}

it('insere os turnos em ordem com imagens vizinhas, tabela, figura externa ao corpo da resposta e links', async () => {
  const html = '<!doctype html><html><head><base href="https://exemplo.org/conversas/"><title>Nome no navegador</title></head>'
    + '<body><nav>Outros chats</nav><main><article data-testid="conversation-turn-1"><div data-message-author-role="user">'
    + '<div class="whitespace-pre-wrap">Traçar\num mapa?</div></div></article><article data-testid="conversation-turn-2">'
    + '<div data-message-author-role="assistant"><p>Veja a <a href="fonte">referência</a>.</p>'
    + '<table><tr><td>Distância</td><td>3 km</td></tr></table></div><figure><picture>'
    + '<source type="image/svg+xml" srcset="./Conversa_files/Mapa%201.svg 1x"><img alt="Mapa" src="https://cdn.exemplo.org/mapa.png">'
    + '</picture><figcaption>Trajetória</figcaption></figure><button>Copiar resposta</button></article></main></body></html>'
  const { markdown, relative, importImage } = await read(html)
  expect(relative.mock.calls).toEqual([['./Conversa_files/Mapa%201.svg']])
  expect(importImage).not.toHaveBeenCalled()
  expect(markdown).toMatch(/Você[\s\S]*Traçar[\s\S]*um mapa\?[\s\S]*Assistente[\s\S]*referência[\s\S]*Distância[\s\S]*3 km[\s\S]*Mapa[\s\S]*Trajetória/)
  expect(markdown).toContain('https://exemplo.org/conversas/fonte')
  expect(markdown).toContain(local)
  expect(markdown).not.toMatch(/Copiar resposta|Outros chats|Nome no navegador/)
})

it('reconhece os autores em HTML que identifica a mensagem ou o turno pelo papel do participante', async () => {
  const { markdown } = await read('<main><section data-author-role="user"><p>Pergunta</p></section>'
    + '<section data-turn-id="2"><div data-turn="assistant"><p>Resposta</p></div></section></main>')
  expect(markdown.trim()).toBe('**Você**\n\nPergunta\n\n**Assistente**\n\nResposta')
})

it('mantém srcdoc estático e as referências dos painéis remotos na ordem original', async () => {
  const html = '<main><p>Antes</p><iframe srcdoc="&lt;p>Quadro interno&lt;/p>&lt;svg viewBox=\'0 0 4 4\'>&lt;rect width=\'4\' height=\'4\'/>&lt;/svg>">'
    + '</iframe><iframe title="Abrir painel" src="https://exemplo.org/painel"></iframe><iframe title="Aula" src="https://www.youtube.com/embed/aqz-KE-bpKQ"></iframe>'
    + '<script>texto que não pertence à conversa</script><p>Depois</p></main>'
  const { markdown, importImage } = await read(html)
  expect(importImage.mock.calls.map(([input]) => input.kind)).toEqual(['bytes'])
  expect(markdown).toMatch(/Antes[\s\S]*Quadro interno[\s\S]*\.svg[\s\S]*Abrir painel[\s\S]*Aula[\s\S]*Depois/)
  expect(markdown).toContain('https://exemplo.org/painel')
  expect(markdown).not.toContain('pertence à conversa')
})

it('HTML vindo do disco só pode pedir arquivos relativos autorizados pelo seletor', async () => {
  const refs = [local, 'folio-asset://local/' + local.split('/').at(-1), 'file:///etc/dado.png', '/pasta/dado.png',
    '../fora/dado.svg', ':/' + 'a'.repeat(32), '%2e%2e/dado.svg']
  const html = '<article data-pm-slice="0 0 []">' + refs.map((src, i) =>
    '<p><img data-resource-id="' + 'a'.repeat(32) + '" src="' + src + '" alt="Rótulo ' + i + '"></p>').join('')
    + '<img src="Conversa_arquivos/vizinha.svg" alt="Vizinha"></article>'
  const { relative, importImage, markdown } = await read(html)
  expect(relative.mock.calls).toEqual([['Conversa_arquivos/vizinha.svg']])
  expect(importImage).not.toHaveBeenCalled()
  expect(markdown.match(/\.\.\/assets\//g)).toHaveLength(1)
  expect(markdown).toContain('Rótulo 2')
})

it('retém a legenda de um arquivo ausente e continua com as demais mensagens', async () => {
  const { markdown, notify } = await read('<article><img alt="Mapa perdido" src="./Chat_files/map.svg"><p>Mensagem seguinte</p></article>',
    async () => { throw Error('Recurso não disponível.') })
  expect(markdown).toMatch(/Mapa perdido[\s\S]*Mensagem seguinte/)
  expect(notify).toHaveBeenCalledTimes(1)
  await expect(read('<html><script>carregarAplicativo()</script></html>')).rejects.toThrow('não contém mensagens')
})

it('a importação local preserva URLs de painéis e do YouTube sem baixar nem exibir imagens remotas', async () => {
  const html = '<main><p><a href="https://exemplo.org/fonte"><img alt="Foto" src="https://cdn.exemplo.org/foto.webp"></a></p>'
    + '<p><a href="https://youtu.be/aqz-KE-bpKQ"><img alt="Aula" src="https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg"></a></p>'
    + '<picture><source type="image/svg+xml" srcset="https://cdn.exemplo.org/desenho.svg"><img src="./Chat_files/desenho.svg" alt="Desenho"></picture>'
    + '<p><code><img src="https://cdn.exemplo.org/codigo.png" alt="Exemplo"></code></p></main>'
  const { doc, relative, importImage, markdown, notify } = await read(html)
  expect(importImage).not.toHaveBeenCalled()
  expect(relative.mock.calls).toEqual([['./Chat_files/desenho.svg']])
  expect(markdown).toContain('[Foto](https://exemplo.org/fonte)')
  expect(markdown).not.toContain('https://cdn.exemplo.org/foto.webp')
  expect(markdown).toContain('[Aula](https://youtu.be/aqz-KE-bpKQ)')
  doc.descendants(node => {
    if (node.type.name === 'image') expect(node.attrs.src).toBe(local)
    expect(node.type.name).not.toBe('youtubeCard')
  })
  expect(notify).not.toHaveBeenCalled()
})

it('a importação com download autorizado guarda a imagem externa e cria o cartão do YouTube', async () => {
  const url = 'https://cdn.exemplo.org/foto.svg'
  const html = '<article><img alt="Foto" src="' + url + '"><p><a href="https://youtu.be/aqz-KE-bpKQ">Aula</a></p></article>'
  const { doc, importImage, relative } = await read(html, undefined, true)
  expect(importImage.mock.calls).toEqual([[{ kind: 'url', url }]])
  expect(relative).not.toHaveBeenCalled()
  expect(doc.lastChild?.type.name).toBe('youtubeCard')
})

it('distingue a imagem de prévia do destino que a conversa declara, inclusive após reabrir a nota', async () => {
  const poster = 'https://cdn.example.org/previews/miniatura?size=small'
  const article = 'https://example.org/referencia'
  const watch = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
  const mail = 'mailto:contato@example.org'
  const html = '<main><p><img alt="YouTube" src="' + poster + '"></p><p>Contexto</p>'
    + '<p><a href="' + poster + '"><img alt="Outra prévia" src="' + poster + '"></a></p>'
    + '<p><a role="button" href="' + watch + '"><img alt="Assistir" src="' + poster + '"></a></p>'
    + '<p><a role="button" href="' + article + '"><img alt="Referência" src="' + poster + '"></a></p>'
    + '<div role="button"><a href="' + article + '">Consultar referência</a></div>'
    + '<p><a href="' + mail + '"><img alt="Equipe" src="' + poster + '"></a></p></main>'
  const { markdown, importImage } = await read(html)
  expect(importImage).not.toHaveBeenCalled()
  const reopened = parseDocument(markdown, schema)
  const links: [string, string][] = []
  reopened.descendants(node => {
    const href = node.marks.find(mark => mark.type.name === 'link')?.attrs.href
    if (href && node.isText) links.push([node.text!, href])
  })
  expect(links.filter(([, href]) => href === poster).map(([label]) => label)).toEqual(['Abrir imagem', 'Abrir imagem'])
  expect(links).toContainEqual(['Assistir', watch])
  expect(links).toContainEqual(['Referência', article])
  expect(links).toContainEqual(['Consultar referência', article])
  expect(links).toContainEqual(['Equipe', mail])
  expect(reopened.textContent).toContain('YouTube')
  expect(reopened.textContent).toContain('Outra prévia')
})

it('mantém o destino da legenda da figura e identifica um acesso explícito ao arquivo da prévia', async () => {
  const cdn = 'https://cdn.example.org/previews/123'
  const page = 'https://example.org/tileset'
  const html = '<main><figure><img alt="Tileset" src="' + cdn + '"><figcaption><a href="' + page + '">Tileset</a></figcaption></figure>'
    + '<figure><a href="' + cdn + '"><img alt="Detalhe da textura" src="' + cdn + '"><em>Exemplo</em></a>'
    + '<figcaption><a href="' + page + '">Página do projeto</a></figcaption></figure>'
    + '<p><a href="' + cdn + '"><img src="' + cdn + '" alt="Capa"><strong>Amostra</strong></a></p></main>'
  for (const sources of [false, true]) {
    const { markdown, importImage } = await read(html, undefined, false, sources)
    const links: [string, string][] = []
    parseDocument(markdown, schema).descendants(node => {
      const href = node.marks.find(mark => mark.type.name === 'link')?.attrs.href
      if (href && node.isText) links.push([node.text!, href])
    })
    expect(links.filter(([, href]) => href === page)).toEqual([['Tileset', page], ['Página do projeto', page]])
    expect(links.filter(([, href]) => href === cdn)).toEqual(Array(sources ? 3 : 1).fill(['Abrir imagem', cdn]))
    expect(markdown).toContain('Detalhe da textura')
    expect(markdown).toContain('*Exemplo*')
    expect(markdown).toContain('**Amostra**')
    expect(importImage).not.toHaveBeenCalled()
  }
})

it('preserva a origem de uma imagem avulsa quando a legenda tem várias referências', async () => {
  const html = '<figure><img alt="Mapa" src="https://cdn.example.org/miniatura">'
    + '<figcaption><a href="https://example.org/autor">Autor</a> e <a href="https://example.org/licenca">Licença</a></figcaption></figure>'
  const { markdown } = await read(html)
  expect(markdown).toContain('[Abrir imagem](https://cdn.example.org/miniatura)')
  expect(markdown).toContain('[Autor](https://example.org/autor)')
  expect(markdown).toContain('[Licença](https://example.org/licenca)')
})
