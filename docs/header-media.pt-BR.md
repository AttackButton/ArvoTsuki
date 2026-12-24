# Mídia, documentos e fórmulas no cabeçalho

[English](header-media.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

O [plugin Propriedades](page-date.pt-BR.md#propriedades-e-modelos) vem ativo por padrão. Você pode consultar uma apostila ao lado dos exercícios, guardar o minuto de uma aula e reunir anotações sobre o mesmo material em uma nota de referência.

## Adicionar e editar um material

No cabeçalho, clique em **+ Adicionar propriedade**, dê um nome ao campo e escolha o **Tipo**. Preencha o valor, ajuste a **Legenda** e a **Exibição** se quiser e clique em **Salvar**.

| Tipo | Como preencher | Ao clicar no valor |
| --- | --- | --- |
| **Arquivo** | Use **Escolher arquivo…**, arraste ou cole um arquivo na área de importação. **Reutilizar anexo** permite escolher um material já disponível na nota ou em uma propriedade. | Abre a imagem, o documento, o áudio ou o vídeo no leitor lateral. |
| **Link** | Cole um endereço HTTP ou HTTPS de site, vídeo do YouTube, episódio do Spotify ou arquivo direto. | Abre o site ou o leitor compatível. **Abrir no navegador** continua disponível. |
| **Fórmula** | Escreva em TeX, por exemplo `f = \frac{v}{\lambda}`. Confira a prévia local. Se houver erro, a expressão original permanece editável. | Mostra a fórmula ampliada e o código, com a ação **Copiar TeX**. |
| **Nota** | Selecione a **Nota de destino** pelo caminho na biblioteca. | Abre a nota em outra aba. O vínculo acompanha a mudança de nome da nota. |

Clique no **nome** da propriedade para editá-la. Se o campo estiver vazio, clicar no valor também abre a edição. Use o seletor ao lado do valor para alternar entre **Link** e **Miniatura** sem perder a marca.

Para ocultar ou exibir os seletores, clique com o **botão direito** no cabeçalho e escolha **Mostrar seletores de miniatura ou link**. O comando fica disponível no título, nas tags, nas propriedades, nos espaços livres e na barra de adição. A mesma opção aparece no menu **Cabeçalho**. Ela vale para todas as notas e preserva a apresentação de cada material.

Mesmo com os seletores ocultos, clique com o botão direito na propriedade ou clique no glifo para mudar a exibição, editar o campo ou escolher **Ver notas com este material**. Essa busca reconhece o destino independentemente da legenda, do nome do campo e da marca.

Em **Ctrl+Shift+F → Buscar em → Cabeçalho** e nos [filtros de links](tag-links.pt-BR.md#encontrar-notas-pelos-campos-do-cabeçalho), experimente pesquisar pela legenda, endereço, formato, serviço ou expressão em TeX.

## Ler ao lado da nota

Use **Ampliar leitor** para ocupar a área de trabalho ou **Fechar leitor** para voltar à nota. Em janelas estreitas, o painel se sobrepõe à nota. As miniaturas de imagens, PDFs e vídeos locais podem mostrar uma prévia. Materiais externos exibem uma identificação do tipo no cabeçalho, sem carregar o site para obter uma capa.

- **Imagens e GIFs** abrem com controle de zoom.
- **PDFs** têm navegação por página. A prévia aceita até 128 MB.
- **TXT, Markdown e JavaScript** abrem como texto, com busca e **Copiar texto**. Em **Buscar no arquivo**, use **Enter** e **Shift+Enter** para percorrer as ocorrências. A prévia de texto aceita até 2 MB. Ao importar um arquivo local `.js`, o ArvoTsuki guarda uma cópia em texto simples e nunca executa o código.
- **Áudio e vídeo** usam os controles de reprodução. A disponibilidade depende do formato e dos codecs. Um link direto precisa fornecer o arquivo para o leitor conseguir abri-lo.
- **Sites** abrem em uma sessão isolada e temporária. Edite o endereço e pressione **Enter** para navegar. Fechar o painel conserva o link original. Para substituí-lo, escolha **Atualizar link original…**, confira os dois endereços e confirme em **Atualizar link**. A substituição remove a marca de tempo do link anterior.
- **YouTube e Spotify** abrem no player. Use **Abrir como site** para navegar ou **Abrir no navegador** se o serviço restringir a reprodução no painel. O Spotify recebe o instante solicitado, mas pode ignorá-lo. Se isso acontecer, procure o trecho nos controles do episódio.

## Página ou instante por propriedade

**Enunciado** pode abrir a página 12 e **Gabarito** a página 48 do mesmo PDF. Se você avançar até a página 51, as duas marcas continuam independentes.

1. No leitor, digite a página ou o tempo. Use páginas inteiras a partir de 1 e tempos em `mm:ss` ou `h:mm:ss`, como `03:15` ou `1:07:30`. Quando o total de páginas ou a duração estão disponíveis, o leitor verifica os limites.
2. Use **Ir** para consultar um trecho sem alterar a marca. Para definir o ponto de abertura, clique diretamente em **Marcar página** ou **Marcar instante**. Em players externos, salvar a marca preserva a reprodução atual. Use **Ir à marca** para solicitar o salto.
3. Ao reabrir, o leitor prioriza a marca. **Retomar** aparece quando há outra posição disponível. **Remover marca** apaga apenas a indicação desse campo.

Se o link de um vídeo do YouTube ou de um episódio do Spotify indicar `t=191`, o leitor solicita a abertura em **03:11**. Você pode usar **Voltar a 03:11** mesmo depois de consultar outro trecho. Uma marca definida pela opção **Marcar instante** continua tendo prioridade ao abrir a propriedade. Remover a marca conserva o tempo do link original.

A biblioteca guarda o progresso dos anexos locais de PDF, áudio e vídeo. Links diretos para arquivos externos não têm a mesma retomada persistente. No YouTube, a retomada usa a posição informada pelo player durante a sessão. O leitor do Spotify não recebe o progresso do episódio. Nesses serviços, o ArvoTsuki não consegue verificar previamente a duração.

## Vários marcadores de tempo para a mesma mídia

No leitor lateral, abra **⋯ (Marcadores de tempo)** ao lado dos controles de áudio ou vídeo. O menu também está disponível em notas somente leitura.

1. Escolha **Marcar este instante**. O formulário mostra o tempo que aparecia ao abrir o menu. Se precisar, digite outro tempo em segundos, `mm:ss` ou `h:mm:ss`. No Spotify, confira o tempo no player e preencha o campo manualmente.
2. Dê um título ao trecho, se quiser, e clique em **Salvar**.
3. Em **⋯ → Marcadores desta mídia**, clique no tempo ou no título para ir ao trecho. A lista também permite editar e excluir marcadores. Para mídias da web, use **Copiar link** para compartilhar um trecho.

Os marcadores ficam na biblioteca, junto com os demais dados do backup. Você encontra a mesma lista ao abrir o mesmo vídeo do YouTube, episódio do Spotify, anexo ou link direto em outras notas. Por exemplo, os links de uma aula do YouTube em **03:11** e **08:30** compartilham a lista. Cada propriedade conserva a marca de abertura que você definiu com **Marcar instante**.

Em áudios e vídeos locais, a lista acompanha a [cópia independente](manual.pt-BR.md#anexos-compartilhados-e-cópias-independentes) que a propriedade usa. Ao criar uma cópia no cartão da nota, **Copiar marcadores de tempo e progresso** duplica a lista e a posição salva. **Começar em branco** deixa a lista vazia e a reprodução no início. As cópias já existentes mantêm os marcadores que exibiam antes da atualização. As mudanças seguintes valem só para a cópia em uso.

No leitor de áudio, vídeo e YouTube, o menu **⋯** inclui **Velocidade de reprodução** e **Controles de precisão**. Com o vídeo em foco, pressione `[` ou `]` para pausar e mudar de quadro. O passo é aproximado no YouTube e em links diretos de vídeo. Os arquivos de áudio e vídeo aceitam marcadores com milissegundos. **Marcar instante** continua guardando o início da propriedade em segundos inteiros. Os controles do Spotify dependem do próprio serviço.

## Criar ou vincular uma nota de referência

Abra o material e escolha **Criar nota de referência…**. Em **Destino**, selecione uma nota existente ou informe nome e caderno para a nova nota. As opções com **Mesmo material** ajudam a encontrar referências que você já usa. Confirme em **Vincular nota** ou **Criar referência**.

O material também fica no cabeçalho da referência. Uma nova nota recebe um link de volta à origem. Ao vincular uma nota existente, o texto e as outras propriedades são preservados. Cada campo mantém sua própria marca.

Agora, clicar no valor abre a referência junto do material, na posição indicada pela propriedade de origem. Use **Voltar a…** no leitor para retornar. Para consultar o material sem sair da nota de origem, clique com o botão direito e escolha **Abrir no leitor lateral**. Ali você também pode **Trocar referência…** ou **Desvincular sem apagar a nota**.

## Campos em texto e modelos

Em **Cabeçalho → Editar cabeçalho… → Texto**, as linhas recuadas ajustam o campo logo acima. Uma linha com `|` continua a expressão em TeX. Exemplo de uma ficha de aula em que a apostila será escolhida ao preencher a nota.

```text
@nome
@tags
Apostila [arquivo]:
  @exibição: miniatura
Fonte [link]: https://example.org
  @título: Material da aula
  @exibição: link
Fórmula [fórmula]: v = \lambda f
Referência [nota]:
```

O editor preenche o identificador da nota ou o caminho interno do anexo ao escolher um destino em **Campos**. A linha `@marca` guarda um número de página ou a quantidade de segundos desde o início da mídia. Uma marca de `08:30` aparece como `@marca: 510`. Preserve as linhas `@referência` e `@documento` para manter os vínculos.

Em **Modelos**, um novo modelo começa com os campos de material vazios e preserva a apresentação. Para incluir os arquivos, links, fórmulas e destinos da nota, marque **Incluir materiais e destinos desta nota no modelo** antes de editar o texto. A prévia considera as propriedades já existentes na nota, que têm precedência ao aplicar o modelo.
