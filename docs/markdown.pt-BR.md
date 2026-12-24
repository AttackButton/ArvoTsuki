# Markdown no ArvoTsuki

[English](markdown.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

O ArvoTsuki usa apenas `arvotsuki://` para links internos de notas, cadernos, títulos, tabelas, tags, citações de PDF e arquivos vinculados. Links da RC2 com `folio-local://` não abrem. O ArvoTsuki preserva esses endereços ao [restaurar um backup](your-files.pt-BR.md#antes-de-abrir-a-rc3). Os atributos `data-notarium` e `data-notarium-*` e os comentários `notarium:` fazem parte do formato do documento. Veja o [guia da identidade do aplicativo](branding.pt-BR.md).

Cada nota ocupa um arquivo Markdown UTF-8 em `pages/<id>.md`. Ao abrir a nota, o editor interpreta a estrutura do arquivo e cria um documento ProseMirror em memória. Ao salvar, o ArvoTsuki produz Markdown, lê o resultado de volta e compara as duas árvores. Se o conteúdo, as marcas ou a hierarquia divergirem mesmo após a tentativa com HTML controlado, a gravação falha e o arquivo anterior permanece disponível.

Quando a inclusão da data de criação está ativa nas preferências, o arquivo recebe uma linha com a data formatada e um comentário HTML reservado ao final. Ele contém `notarium:created-at=` e os primeiros 16 caracteres hexadecimais do SHA-256 do texto da data. O editor reconhece a linha pela posição e pela correspondência desse valor. O corpo, inclusive os metadados YAML ou TOML iniciais, conserva sua posição relativa e seu conteúdo ao salvar somente a mudança de formato. [Configuração da data](page-date.pt-BR.md)

O [histórico de versões](manual.pt-BR.md#histórico-de-versões-por-nota) guarda o corpo Markdown sem a linha de data gerenciada pelo aplicativo. A restauração usa o texto armazenado diretamente, atribui novo UUID e aplica a data de criação da cópia conforme as preferências atuais. Consultar a prévia ou comparar versões preserva o Markdown gravado.

Ao copiar parte de um parágrafo ou título dentro do editor, os espaços permanecem no texto. Ao colar, a preferência [Impedir espaços no início do texto](lists.pt-BR.md#impedir-espaços-no-início-do-texto) pode remover os espaços iniciais da linha de destino. O recuo e os espaços entre palavras permanecem intactos.

## Formatos editáveis

A [largura e a posição da nota](manual.pt-BR.md#largura-e-posição-da-nota) e a entrelinha são preferências locais de leitura. Bibliotecas novas começam com a nota centralizada em 700 px e entrelinha de 1,60. Ao redimensionar a nota, o editor recalcula as quebras visuais. A gravação mantém os mesmos parágrafos e as quebras explícitas inseridas com Shift+Enter.

A rolagem horizontal de um ramo profundo é um recurso da tela. Ela não altera o arquivo nem aparece na impressão ou no PDF. O recuo aplicado com Tab faz parte da estrutura da nota e é salvo.

| Recurso | Representação no arquivo |
| --- | --- |
| Parágrafos e títulos | Linhas em branco e títulos ATX de 1 a 6 |
| Negrito, itálico, tachado e código | Delimitadores CommonMark e tachado GFM |
| Quebra dentro de um item ou parágrafo | Quebra explícita do Markdown ou elemento `br` |
| Listas | Marcador com hífen, numeração decimal e tarefas GFM com caixas `[ ]` ou `[x]` |
| Tarefa com marcador | `1. [ ] Revisar` mantém número e caixa. Em `- [x] <!--notarium:bullet-->Revisada`, o comentário indica que o autor também aplicou um bullet à linha. |
| Tabela com cabeçalho | Tabela GFM com barras verticais. O separador do cabeçalho guarda o alinhamento de cada coluna. |
| Tabela com dimensões, formatação de células, agrupamento visual, identificador de link ou vários blocos por célula | Tabela HTML com `table`, `tr`, `th` e `td`. Tabelas sem cabeçalho, mescladas ou aninhadas também usam HTML. |
| Formato explícito de numeração | Lista HTML com o atributo controlado `data-list-format` |
| Sequência ou glifo escolhido para uma linha | Atributo `data-marker-style` no `li`, por exemplo `<li data-marker-style="lower-roman"><p>Tema</p></li>` |
| Citação, linha horizontal, bloco de código | Citações com `>`, regra temática e cercas de código com linguagem opcional |
| Link | Link Markdown com endereço HTTP, HTTPS, mailto ou `arvotsuki://note/<uuid>` para outra nota da biblioteca |
| Tag no texto | `[#Estudos/Direito](arvotsuki://tag/<uuid>)` ou, em HTML, `<span data-notarium-tag="<uuid>">#Estudos/Direito</span>` |
| Fórmula em linha | `$x^2 + y^2$` |
| Fórmula em bloco | `$$` em uma linha antes do TeX e em outra depois dele. A leitura também aceita `$$y=x^2$$` em linha própria. |
| Site incorporado | `<figure data-notarium="website"><a href="https://exemplo.org/">Exemplo</a></figure>`. A nota guarda o endereço HTTP ou HTTPS e o nome do link. Ao iniciar uma nova sessão do aplicativo, o cartão aguarda um clique para carregar o site. A navegação e a tela cheia preservam o endereço original. |
| Imagem local | `![descrição](../assets/<uuid>.png)` com título opcional. JPEG, GIF, WebP e SVG também são aceitos |
| Cópia independente de anexo | O `img` ou `figure` de um anexo local recebe `data-document-id="<uuid>"`. O caminho em `src` ou `href` continua apontando para os mesmos bytes. Sem o atributo, a identidade do documento vem do UUID no caminho. |
| Cópia local com origem | A ação **Guardar cópia na nota** guarda o endereço HTTP(S) em `data-source-url` no `<img>` ou no cartão de mídia ou documento (`figure`). O caminho relativo do anexo permite reabrir a nota offline. O menu de contexto permite abrir ou copiar o endereço de origem. |
| Imagem por link direto | `![Mapa](https://exemplo.org/mapa.png)`. A nota conserva o endereço de imagens PNG, JPEG, GIF e WebP. |
| Áudio ou vídeo | `<figure data-notarium="media"><a href="../assets/<uuid>.mp3">Entrevista.mp3</a></figure>`. O destino pode ser também uma URL direta HTTP ou HTTPS. A repetição vem ativada para cada cartão. Ao desativá-la, o editor guarda `data-loop="false"` no `figure`. |
| Documento PDF, Markdown ou TXT | `<figure data-notarium="document"><a href="../assets/<uuid>.pdf">Apostila.pdf</a></figure>`. Também aceita links diretos HTTP e HTTPS e arquivos com extensão `.md`, `.markdown` ou `.txt`. O nome e a referência ficam na nota. Abrir ou recolher a prévia preserva o Markdown salvo. |
| [Citação de PDF](#citações-de-pdf) | Um link Markdown com endereço `arvotsuki://pdf/…` identifica a leitura, a marcação e o formato daquela citação. |
| [Projeto do Aseprite ou LDtk](manual.pt-BR.md#projetos-do-aseprite-e-ldtk) | `<figure data-notarium="document"><a href="../assets/<uuid>.aseprite">Planeta.aseprite</a></figure>` para uma cópia ou `<figure data-notarium="document"><a href="arvotsuki://project/<uuid>.ldtk">Mundos.ldtk</a></figure>` para um vínculo. Ambas as formas aceitam `.aseprite`, `.ase` e `.ldtk`. O endereço externo depende do registro na biblioteca de origem. A prévia e o caminho absoluto ficam fora do Markdown. |
| [Outros arquivos e vínculos](manual.pt-BR.md#arquivos-e-anexos) | Uma cópia de um arquivo sem leitor interno usa `<figure data-notarium="document"><a href="../assets/<uuid>.psd">Capa.psd</a></figure>`. Todo vínculo externo usa `arvotsuki://project/<uuid>.<ext>`, inclusive para PDF, imagens, áudio ou vídeo. Só a biblioteca que conhece esse identificador pode resolver o caminho. Desassociar uma extensão preserva a leitura dos cartões. |
| Site ou PDF em meia largura | O atributo `data-half-size="true"` no `figure` reduz a largura e a altura da prévia à metade. A escolha vale só para aquele cartão e é mantida ao recolher a prévia ou guardar uma cópia do PDF. Restaurar o tamanho normal remove o atributo. |
| Área de navegação de um site ou PDF | O `figure` pode guardar `data-width="480"` ou `data-width-percent="75"`, com ou sem `data-height="320"`. Também aceita apenas a altura. Essas medidas substituem a opção de meia largura. |
| Exibição de uma mídia na nota | **Exibição na nota…** guarda `data-playback-mode="auto"`, `"click"` ou `"file"` no `figure` de áudio ou vídeo ou no `img` de uma imagem com controles de exibição. **Usar preferências do aplicativo** remove o atributo. Duas ocorrências do mesmo arquivo podem ter escolhas diferentes. |
| Imagem redimensionada | `<img src="../assets/<uuid>.png" alt="Descrição" width="320">`. Para ajustar pela altura, use `height`. Para largura relativa, use `data-width-percent`. A outra dimensão acompanha a proporção original. |
| Cartão do YouTube | Miniatura em uma imagem Markdown que aponta para o vídeo, com o título no texto alternativo |
| YouTube redimensionado ou com início fixo | Um `<figure data-video-id="…">` contém o link e a miniatura `img` com tamanho opcional. O atributo `data-resume="false"` no `figure` desativa a retomada. |
| Vídeo MP4, MKV ou WebM redimensionado | O `figure` do vídeo pode guardar `data-width="480"`, `data-height="270"` ou `data-width-percent="75"`. |
| Sublinhado | `<u>texto</u>` |
| Cor de marca-texto | `<mark style="background-color:#ffe082">texto</mark>` |
| Fonte, tamanho e cor | `<span style="font-family:Georgia;font-size:18pt;color:#664422">texto</span>` |
| Recuo e alinhamento | `<p data-indent="2" style="text-align:center">texto</p>` e atributos equivalentes para títulos |
| Grupo de parágrafos de uma versão anterior | `<p data-fold-group="0edba6a3-d4bf-499e-8791-000000000009">Tema</p>`. Parágrafos consecutivos podem usar o mesmo UUID. |
| Recuo de um item sem irmão anterior | `<li data-item-indent="1"><p>Texto</p></li>` dentro de uma lista HTML controlada |
| Recuo apenas da linha de um item com descendentes | `<li data-line-indent="1"><p>Tema</p><ul><li><p>Detalhe</p></li></ul></li>` dentro de uma lista HTML controlada |
| Parágrafo vazio explícito | `<p></p>` |

O ArvoTsuki continua lendo e gravando o atributo `data-fold-group` válido nos parágrafos. O grupo fica visível por inteiro, exceto quando faz parte de uma [seção recolhida pelo título](manual.pt-BR.md#títulos-e-listas).

A biblioteca registra a posição de cada título recolhido por revisão da nota e, quando necessário, onde termina o conteúdo oculto. Assim, escrever no espaço entre seções fechadas mantém o novo texto visível ao reabrir a nota. O Markdown conserva os parágrafos vazios explícitos e todo o texto na ordem de leitura.

Os valores de fonte e de tamanho seguem as opções da barra do editor. As cores de texto aceitam RGB hexadecimal. O marca-texto aceita as dez cores da barra e os sete tons suaves de OCR da [lista de cores permitidas](../src/shared/highlights.ts). A extração de imagens usa o mesmo elemento `mark` para parágrafos e textos de células. O comando **Remover marca-texto** preserva o fundo da célula e as demais formatações. O alinhamento pode ser `left`, `center`, `right` ou `justify`. O atributo `data-indent` guarda um número inteiro de incrementos visuais. Outros leitores de Markdown precisam de suporte próprio para exibir esse recuo.

A extração em tabela usa a cor de fundo comum das células. **Uma célula por coluna** gera uma tabela com uma linha, com quebras simples dentro de cada célula. A conversão de marcadores gera os mesmos nós de listas, alíneas e tarefas do editor. O restante do texto extraído continua literal, inclusive quando contém sintaxe de HTML ou Markdown.

O editor trata cada tag inserida no texto como uma unidade. O UUID identifica a tag e o rótulo registra o caminho na hora da inserção, com até seis níveis separados por `/`. A biblioteca fornece o caminho e a cor atuais, inclusive depois de renomear, mover ou mesclar tags. Essas mudanças de exibição preservam o arquivo da nota e seu histórico. Se a biblioteca não reconhecer o UUID, o editor mostra o rótulo salvo. A cópia em HTML preserva o UUID e o rótulo. Ao colar como texto simples, resta apenas o rótulo.

O link de tag aceita um único rótulo de texto iniciado por `#`, sem título de link. Em HTML, o `span` contém apenas esse texto e o atributo `data-notarium-tag`. O nome da tag pode conter acentos, espaços e pontuação. O editor escapa os caracteres especiais ao gravar. Ao abrir um arquivo, textos como `#Estudos` sem o link e exemplos dentro de código Markdown permanecem literais.

Uma lista numerada pode intercalar itens com e sem caixa, conservando a contagem. Em uma lista com hífens, `- [ ] Revisar` e `- [x] Feita` representam tarefas simples. O comentário reservado `<!--notarium:bullet-->` permite ao ArvoTsuki reabrir uma tarefa com bullet explícito. Mudar a preferência de exibição preserva o arquivo. Ao editar com o padrão **Somente bullets**, o comando de tarefa troca o bullet por uma caixa e o comando de bullet faz a troca inversa. Um item numerado conserva seu número durante todo o ciclo da tarefa. No arquivo, o marcador da lista vem antes de `[ ]` ou `[x]`, conforme a [especificação de tarefas GFM](https://github.github.com/gfm/#task-list-items-extension-).

Tarefas sem texto podem ter um `<span></span>` depois da caixa para que um leitor GFM reconheça o item vazio. Em células com listas e em listas com formatação especial, o ArvoTsuki salva HTML com um `<input type="checkbox" disabled>` no início da tarefa. O atributo `checked` identifica uma tarefa concluída.

Em uma tabela HTML, `align` em `th` ou `td` pode valer `left`, `center` ou `right`. Por exemplo, `<th align="center">Total</th>` e `<td align="right">150</td>` podem ocupar a mesma coluna. Um parágrafo com `text-align` próprio tem precedência sobre a célula. Quando os alinhamentos voltam a ser uniformes por coluna e o restante da tabela é compatível com GFM, a gravação volta a usar barras verticais.

O alinhamento vertical posiciona juntos os blocos da célula e pode ser combinado com o horizontal. O topo é o padrão. O centro e a base usam `data-valign="middle"` e `data-valign="bottom"`, acompanhados do estilo `vertical-align` para outros leitores. A colagem de HTML também reconhece `valign`. A rotação do texto fica em `data-cell-rotation`, com valor `90` ou `270` em graus.

As células de um agrupamento visual mantêm seus próprios elementos `th` ou `td`. O atributo `data-visual-group` guarda o mesmo UUID em todas elas, com prefixo `h-` para um grupo horizontal ou `v-` para um vertical. O atributo `data-hidden-borders` guarda a soma das bordas ocultas (superior 1, direita 2, inferior 4 e esquerda 8). Por exemplo, `data-hidden-borders="10"` oculta as duas laterais. Leitores que ignoram esses atributos ainda podem ler cada célula separadamente.

No menu de contexto de uma tabela, **Ocultar divisórias entre linhas** e **Ocultar divisórias entre colunas** agem na tabela inteira e conservam seu contorno. O elemento `table` guarda a escolha em `data-hidden-dividers` com valor `rows`, `columns` ou `both`. O comando **Mostrar divisórias** de cada direção volta a respeitar as bordas definidas nas células. Quando as duas direções voltam ao padrão, o atributo é removido e tabelas simples podem voltar ao formato GFM.

Ao alinhar uma lista separadamente na célula, o ArvoTsuki grava o mesmo `text-align` nos parágrafos e títulos dos itens e subitens. O editor usa esse valor para posicionar o conjunto. Outros leitores podem aplicar o alinhamento ao texto de cada item individualmente.

Uma tabela pode ter uma única célula. Ao redimensionar uma coluna ou linha, o ArvoTsuki guarda as medidas em pixels antes do zoom. Por exemplo, `<tr data-row-height="48"><td data-colwidth="160"><p>Observação</p></td></tr>` representa uma célula com 160 px de largura e uma linha com 48 px de altura mínima. O conteúdo pode aumentar a altura da linha. O leitor externo precisa reconhecer esses atributos para reproduzir as medidas. Células mescladas usam os atributos HTML `colspan` e `rowspan`.

O fundo é salvo em cada célula, por exemplo `<th style="background-color:#dbeafe"><p>Prazo</p></th>`. Cores semitransparentes usam os dois últimos dígitos de `#rrggbbaa` para indicar a opacidade. O editor escolhe texto claro ou escuro sobre o fundo, mantendo as cores de texto aplicadas manualmente. Ao remover todos os fundos, tabelas que cabem no formato GFM voltam a usar a sintaxe com barras verticais.

Uma tabela colada em um parágrafo recuado guarda o nível de recuo em `data-table-indent`, de 1 a 16. Por exemplo, `<table data-table-indent="2">` desloca o bloco dois passos a partir da margem disponível. Quando a nota fica estreita, o editor reduz o deslocamento visual para dar espaço às colunas. O recuo escolhido volta a aparecer quando a nota ganha largura.

As colunas de uma tabela recuada também se ajustam proporcionalmente ao espaço disponível. As larguras gravadas voltam a aparecer quando há espaço ou quando o recuo é removido. Se nem as colunas reduzidas couberem, a tabela permite rolagem horizontal. Arrastar uma divisória altera a largura gravada da coluna correspondente.

Na colagem de HTML, larguras das colunas ou células e alturas das linhas podem vir como atributos ou estilos. O ArvoTsuki usa a largura disponível da nota para resolver proporções e acomodar tabelas largas. As alturas permanecem mínimas para permitir que o texto quebre. Quando a origem indica apenas a largura total, por exemplo 420 px, o ArvoTsuki guarda essa medida e o editor distribui o espaço conforme o conteúdo de cada coluna. Uma tabela Markdown simples continua em GFM até receber uma alteração que precise de HTML, como uma dimensão manual. [Tabelas na especificação GFM](https://github.github.com/gfm/#tables-extension-)

O editor converte marcadores de lista em estruturas ProseMirror aninhadas. O recuo no arquivo depende da largura do marcador pai, inclusive na passagem de 9 para 10. O início da numeração pertence à lista correspondente. Um comentário reservado, `<!-- notarium:list-boundary -->`, separa listas contíguas independentes quando o Markdown poderia juntá-las. Quando se remove o marcador de um item com vários blocos, um agrupamento HTML controlado, `<div data-notarium="unmarked-item">`, mantém o parágrafo e os descendentes juntos até a próxima edição.

Ao usar Backspace no início do texto para remover um marcador, o agrupamento pode guardar a posição horizontal do texto em `data-marker-gutter`, inclusive em itens de um só parágrafo. Em `<div data-notarium="unmarked-item" data-marker-gutter="3.57 0.2"><p>Texto</p></div>`, a coluna do marcador ocupa 3,57 em e a distância até o texto é 0,2 cm. O atributo aceita larguras de 0 a 9 em e distâncias de 0 a 1 cm, com até três casas decimais e ponto como separador decimal. O ArvoTsuki reaplica essas medidas ao reabrir a nota.

Ao remover o número ou bullet pelo botão, menu ou atalho, o parágrafo ou título recupera seu próprio recuo. Se o bloco já tinha um nível de recuo, ele conserva `data-indent="1"` mesmo enquanto exibe o marcador. No agrupamento, `data-marker-gutter="children 3.57 0.2"` reserva a coluna apenas para subitens e continuações. As unidades e os limites são os mesmos da forma sem `children`.

Se o marcador removido era o mais largo da lista, os trechos restantes podem guardar a largura mínima da coluna em `<ol data-marker-width="3.57">` ou `<ul data-marker-width="3.57">`. Isso mantém os textos dos itens vizinhos alinhados na posição anterior. A medida segue o mesmo intervalo de 0 a 9 em.

Ao dispensar uma sugestão com um número largo ou uma caixa, o agrupamento pode guardar o espaço adicional da primeira linha em `data-head-marker-space`. Por exemplo, `data-head-marker-space="2 1.125 0"` reserva mais 1,125 em para o texto quando a linha está no segundo nível de recuo. Os dois últimos valores expressam a largura em em e em centímetros, como em `data-marker-gutter`. Os filhos conservam suas próprias colunas.

As listas Markdown usam o modelo de numeração e de glifos das preferências locais. Escolher um modelo para a lista inteira na seta da barra grava a hierarquia, os glifos, o alinhamento e a distância do marcador no atributo `data-list-format` da lista. Sublistas herdam o modelo do ancestral mais próximo que tenha essa configuração.

**Marcadores por nível** é uma preferência da biblioteca. Quando está desmarcada, o editor usa o primeiro estilo do modelo em todos os recuos. Alternar a caixa preserva o Markdown da nota, incluindo a hierarquia e os estilos explícitos de cada item.

O [modelo de bullets **Padrão**](lists.pt-BR.md#marcadores) tem onze níveis. A escolha do modelo de bullets preserva as três sequências de numeração em `data-list-format`. Listas antigas com um modelo explícito de quatro, seis, dez ou onze níveis conservam o ciclo original ao salvar e reabrir a nota.

**Xadrez (só cheias)** mantém a sequência `chess-king chess-queen chess-rook chess-bishop chess-knight chess-pawn` (♚ ♛ ♜ ♝ ♞ ♟). **Xadrez 2** acrescenta `hollow-chess-king hollow-chess-queen hollow-chess-rook hollow-chess-bishop hollow-chess-knight hollow-chess-pawn` (♔ ♕ ♖ ♗ ♘ ♙), completando doze níveis.

**Xadrez** preserva a ordem de **Xadrez 2** e troca apenas o rei, a dama e o peão. Os níveis 1, 2 e 6 usam `chess-king-2`, `chess-queen-2` e `chess-pawn-2`. Os níveis 7, 8 e 12 usam `hollow-chess-king-2`, `hollow-chess-queen-2` e `hollow-chess-pawn-2`. Os identificadores dos glifos permanecem estáveis mesmo quando o nome do modelo muda.

**Xadrez e naipes** combina as seis peças cheias de **Xadrez** com `spade heart club diamond` (♠ ♥ ♣ ♦), completando dez níveis. A sequência anterior com as peças originais continua válida nas notas existentes.

Os losangos usam `diamond` (♦) e `hollow-diamond` (♢). Os triângulos usam `triangle-right` (▶), `hollow-triangle-right` (▷), `triangle-up` (▲) e `hollow-triangle-up` (△). O traço usa `dash` (–). Esses nomes valem tanto em `data-list-format` quanto em `data-marker-style`. Por exemplo, `<li data-marker-style="dash"><p>Tema</p></li>` fixa o traço nessa linha. O hífen de uma lista Markdown comum continua seguindo o modelo do nível.

Ao inserir, alterar ou remover um número ou mudar o recuo de um item numerado, o ArvoTsuki pode recalcular a contagem dos itens seguintes conforme a preferência **Atualizar a numeração dos itens seguintes**. O editor guarda os inícios de sequência necessários para conservar os números das outras linhas. O valor inicial fica no primeiro marcador decimal do segmento Markdown ou no atributo `start` de uma lista HTML. Ao corrigir uma contagem descontínua, segmentos contíguos do mesmo modelo podem voltar a formar uma única lista.

Escolher uma sequência ou um glifo no mesmo menu fixa o estilo do item onde está o cursor. Com vários marcadores selecionados, cada item escolhido recebe seu próprio `data-marker-style`. Por exemplo, mudar o segundo item de uma lista decimal para alfabético exibe **1., B., 3.**. O editor aceita sequências de numeração em `ol` e glifos em `ul`, e valida os atributos na abertura e na colagem. Outros leitores com suporte a HTML podem exibir os marcadores nativos de `ol` e `ul`.

Ao quebrar a linha ou mudar o recuo, a sugestão continua a sequência acima no mesmo nível. Quando falta essa referência, o editor procura o próximo marcador do mesmo nível abaixo, atravessando os subitens preenchidos. Uma linha vazia em qualquer recuo ou uma linha menos recuada que o nível procurado encerra a busca. Sem essas referências, a sugestão pode herdar o tipo de origem e usar o estilo do nível alcançado. Ctrl+; escolhe numeração e Ctrl+. escolhe bullet. Digitar ou colar texto confirma a sugestão e inclui o marcador na nota salva.

Ao mudar, desfazer ou refazer o recuo de uma linha sem marcador, o editor também pode sugerir o bullet ou o próximo número daquele nível. A sugestão é visual até a confirmação. Um clique na sugestão confirma o marcador. Fora das tabelas, Ctrl+Enter também confirma. Em uma linha preenchida, editar o texto ou sair da linha também confirma. O marcador digitado ou colado no início tem prioridade sobre o sugerido.

Esc dispensa a sugestão e mantém o recuo. Enter no fim do texto abre outra linha sem marcador, no mesmo recuo. No início ou no meio do texto e em linhas vazias, Enter dispensa a sugestão na própria linha. Backspace no início faz o mesmo. Toques seguintes reduzem um nível por vez e exibem a sugestão correspondente quando há um marcador de referência.

Quando falta um irmão anterior para receber uma sublista, o deslocamento adicional do item usa `data-item-indent`. Em itens com marcador, o valor é um número inteiro não negativo de passos de recuo. No agrupamento `<div data-notarium="unmarked-item">`, um valor negativo desconta passos herdados de um pai. Isso permite recuar um ramo sem marcador entre duas sublistas, preservando os irmãos e suas sequências. O deslocamento termina na margem do documento. Leitores externos que ignoram esse atributo podem exibir o item na margem normal da lista. Listas com aninhamento comum continuam usando os marcadores Markdown.

Com **Incluir subitens** desmarcada, um item com blocos dependentes pode ter seu próprio marcador e primeira linha deslocados em relação ao restante do ramo. O atributo `data-line-indent` registra esse ajuste em passos inteiros, positivos para a direita e negativos para a esquerda. Também pode aparecer em um grupo `unmarked-item` quando se desliga o marcador. Um ajuste zero dispensa o atributo. Outros leitores que aceitem o HTML podem exibir o conteúdo com o recuo normal da lista. A preferência da barra fica nas configurações locais e o ajuste já aplicado fica no arquivo da nota.

Ao digitar ou abrir uma nota, o editor realça endereços literais iniciados por `http://` ou `https://` sem alterar o Markdown. Ao colar texto, cria links explícitos e também aceita endereços iniciados por `www.`, que recebem HTTPS. Colar um endereço sobre um trecho selecionado permite usar esse texto como rótulo. Trechos de código exibem os endereços literalmente.

Em **Preferências → Links**, a opção **Converter endereços da web em links automaticamente** controla o reconhecimento de endereços literais e a criação de links ao colar texto. Alternar essa opção mantém o conteúdo salvo e os links explícitos de HTML e Markdown. O atalho `[rótulo](https://exemplo.org)` tem controle independente em **Preferências → Markdown ao digitar**.

**Converter endereços em links da web** cria links explícitos para endereços completos com `http://`, `https://` ou `www.` na seleção. O editor valida a sintaxe localmente. A conversão também funciona com a detecção automática desligada.

Ao escolher **Converter links da web em texto comum** na seleção, um rótulo como “Manual” conserva o texto e os estilos. Para impedir que o editor reconheça de novo um endereço visível, o formato admite `<span data-notarium-no-auto-link="true">www.exemplo.org</span>`. O atributo só é aceito em `span` com o valor `true`. O endereço continua pesquisável como texto. Criar um link explícito sobre ele remove essa exceção no trecho vinculado.

Em **Ferramentas → Preferências → Incorporação ao colar links**, escolha se um endereço colado sozinho deve entrar como cartão. A opção começa desativada para sites e ativada para links diretos de PDF. Para mudar uma ou ambas as escolhas só na nota em uso, abra **Opções da nota → Incorporação de sites e PDFs…**. Se preferir incorporar um link já inserido, clique nele com o botão direito. Essas preferências ficam no perfil local e se aplicam a novas colagens.

O cartão de site conserva um link de texto simples para leitores externos. A busca na nota encontra o rótulo e o painel de links indexa o endereço salvo. Confirmar **Atualizar link original…** substitui o `href` desse cartão pela URL da página visitada. Se o rótulo mostrava o próprio endereço, ele acompanha a mudança. Títulos personalizados são mantidos.

O arquivo Markdown não inclui o conteúdo visitado, o histórico de navegação ou elementos `iframe`. A leitura aceita um único link HTTP ou HTTPS sem credenciais dentro do `figure`. Estruturas incompatíveis permanecem como fonte Markdown recuperável.

Um link interno usa a sintaxe `[Plano do nível](arvotsuki://note/0edba6a3-d4bf-499e-8791-000000000008)`. O UUID identifica a nota na biblioteca. Renomear ou mover o destino preserva o vínculo e o texto escolhido como rótulo. Se o destino for enviado à lixeira, restaurar a mesma nota permite abrir o link novamente.

O endereço de um caderno tem a forma `arvotsuki://notebook/<uuid>`. Um link para um título usa `arvotsuki://note/<uuid-da-nota>#heading-<uuid-do-título>`. Ao receber seu primeiro link, o título ganha um identificador no documento, por exemplo `<h2 data-heading-id="0edba6a3-d4bf-499e-8791-000000000009">Edital</h2>`. Títulos comuns continuam usando a sintaxe Markdown habitual. Renomear, reordenar ou recortar e mover a seção na mesma nota preserva seu identificador. Uma seção copiada recebe um identificador próprio.

Um link para uma tabela usa `arvotsuki://note/<uuid-da-nota>#table-<uuid-da-tabela>`. A nota de destino guarda o UUID em `<table data-table-id="0edba6a3-d4bf-499e-8791-000000000010">`. A tabela de destino passa a usar HTML para preservar o endereço. O link pode ficar dentro de outra célula e leva à tabela original.

Escolher uma sugestão após `[[` insere um link Markdown com texto e destino. O alias integra o texto daquela ocorrência. Nomes alternativos usados para pesquisar destinos ficam nos metadados da biblioteca. O contador e o glifo externo são desenhados pelo editor e ficam fora do documento.

Fechar `[[Nome]]` sem um destino correspondente gera um link comum para `arvotsuki://note/<uuid>`. A biblioteca [reserva esse UUID](storage.pt-BR.md#links-pendentes) até a criação da nota. O editor sinaliza a pendência com um sublinhado tracejado e um botão com elos separados. Se a nota referenciada estiver indisponível, o editor mostra um sublinhado ondulado e um elo com uma barra diagonal. Criar a nota reservada, excluir o destino ou restaurá-lo da Lixeira preserva o Markdown e a revisão das notas de origem.

Ao [recuperar um link](storage.pt-BR.md#recuperação-de-links-e-renomeação) escolhendo outra nota ou criando uma substituta, o editor troca o endereço e conserva o rótulo e a formatação. A opção **Atualizar também…** inclui as demais ocorrências do mesmo endereço. Se o link apontava para um título ou uma tabela, o novo endereço abre a nota escolhida sem a âncora anterior.

**Atualizar nome do link** e **Ferramentas → Revisar links… → Atualizar nomes** substituem o texto das ocorrências escolhidas e preservam os endereços. **Excluir link pendente** e **Excluir link quebrado** removem o vínculo da ocorrência, conservando o texto e sua formatação. **Ctrl+Z** desfaz essa remoção.

Uma conversa copiada em HTML pode incluir links com nomes e imagens clicáveis. O ArvoTsuki mantém o destino de cada link e guarda a imagem como anexo local quando a área de transferência inclui seus dados ou um endereço de imagem acessível. Ao colar a resposta em Markdown, tanto `[Manual](https://exemplo.org/guia)` quanto uma referência como `[Manual][1]` com a definição correspondente conservam o rótulo e o endereço.

As imagens copiadas para a biblioteca ficam na pasta `assets`. Ao colar, arrastar ou selecionar vários arquivos em **Inserir imagem**, a nota conserva a ordem das imagens. GIF e WebP mantêm os bytes originais e funcionam offline. Para transportar os anexos junto com o Markdown, conserve a pasta `assets` ao lado de `pages`.

Para inserir imagens, áudio e vídeo juntos, clique com o botão direito no ponto desejado da nota e escolha **Inserir arquivos…**. Todos os formatos começam marcados. Desmarque os que quiser ocultar e clique em **Escolher arquivos…** para selecionar um ou vários arquivos. O filtro JPEG inclui as extensões `.jpg` e `.jpeg`. A lista também inclui as extensões cadastradas nas preferências. Para incluir um formato novo, use **Outros arquivos…**. Pelo teclado, use **Shift+F10** no ponto de inserção.

Em [**Inserir arquivos…**](manual.pt-BR.md#inserir-arquivos-na-nota), a cópia é o padrão. Se escolher **Vincular ao original**, o Markdown guarda o nome do arquivo e uma referência com identificador e extensão. O caminho local fica no catálogo da biblioteca. O backup da biblioteca inclui apenas o vínculo.

Para acrescentar vídeo MP4, MKV ou WebM e áudio MP3 ou M4A, cole os arquivos, arraste-os para a nota ou use **Mais formatação → Inserir áudio ou vídeo…**. A nota guarda o nome e o caminho relativo da cópia local. Colar um endereço direto com uma dessas extensões conserva a URL, incluindo os parâmetros de consulta. Cada item tem seu próprio cartão. Em **Ferramentas → Preferências → Arquivos de áudio e vídeo**, você pode escolher a reprodução ao clicar, a reprodução automática ou a exibição como arquivo ou link.

Em **Arquivos de áudio e vídeo**, **Mostrar miniaturas de vídeos anexados** vem ativada. Os cartões de MP4, WebM e MKV exibem um quadro do vídeo quando entram na área visível da nota. Clique na miniatura para iniciar a reprodução. **Carregar miniaturas de vídeos por link** permite buscar esse quadro no site e começa desativada. Os modos **Mostrar como arquivo** e **Mostrar como link** exibem o nome do item.

Em **Ferramentas → Preferências → Imagens, vídeos e áudios**, escolha como exibir os GIFs e WebPs anexados. As animações começam a tocar ao abrir a nota por padrão. Também é possível exibir uma miniatura com botão de reprodução ou mostrar o arquivo pelo nome.

Ao colar ou arrastar um endereço HTTP ou HTTPS de PNG, JPEG, GIF ou WebP, a nota guarda o endereço. O formato pode aparecer no fim do caminho (`.png`, `.jpg`, `.jpeg`, `.gif` ou `.webp`) ou no parâmetro `format` da consulta. Isso também vale para imagens `.gifv` de `media.tumblr.com` e seus subdomínios. A preferência **Links diretos de imagens** começa em **Carregar ao clicar**. Use **Mostrar imagem** para PNG e JPEG ou **Reproduzir** para GIF e WebP. Também é possível carregar automaticamente ou só exibir o link.

Em **Ferramentas → Preferências → Imagens, vídeos e áudios**, ative **Mostrar informações da imagem selecionada** para ver o formato e as dimensões originais em pixels. A opção começa desativada. Essas informações aparecem apenas durante a seleção e ficam fora do Markdown, mesmo quando a imagem é redimensionada.

Para usar a imagem offline, escolha **Guardar cópia na nota** no cartão ou informe o endereço em **Mais formatação → Imagem por endereço…**. A preferência de incluir a origem acrescenta um link editável abaixo da imagem ao inseri-la.

Um desenho SVG recebido no HTML de uma conversa é salvo em um anexo `.svg`. A nota guarda a referência Markdown e o hiperlink da imagem, quando houver. O vetor permanece nítido ao ampliar a nota. **Copiar arquivo de imagem** e **Salvar imagem como…** entregam o vetor. **Ctrl+C** também oferece uma versão PNG para editores de pixels.

Ative **Importar conversas salvas em HTML** em **Ferramentas → Preferências** para exibir **Arquivo → Inserir conversa de arquivo HTML…**. O ArvoTsuki importa as mensagens na ordem do documento. Quando o HTML identifica o papel de quem escreveu cada mensagem, o ArvoTsuki usa os rótulos **Você** e **Assistente**. As figuras incluídas no HTML ou na pasta auxiliar da página passam a ser anexos da nota. A opção separada **Baixar imagens externas ao importar HTML** permite recuperar também figuras disponíveis por HTTP ou HTTPS. Ambas começam desativadas. Com o download desativado, a página vinculada à miniatura ou à sua legenda continua acessível. A preferência **Colar o endereço da web abaixo da imagem** permite incluir também **Abrir imagem** quando há uma página de destino. Se o HTML trouxer somente a imagem, **Abrir imagem** conserva seu endereço original. Um painel dinâmico precisa fornecer o desenho no arquivo, uma imagem ou uma captura para que sua aparência possa ser reproduzida.

O tamanho pertence a cada ocorrência na nota. As dimensões em pixels são inteiros de 1 a 6000 antes do zoom. O intervalo permite reabrir medidas pequenas gravadas em versões anteriores. A largura relativa usa um inteiro de 1 a 100, sem o sinal de porcentagem, e acompanha a largura disponível na coluna. A largura em pixels e a relativa são alternativas. Imagens e vídeos guardam apenas uma medida para conservar as proporções. Sites e PDFs permitem definir também a altura da área de navegação. Restaurar o tamanho automático remove os atributos de tamanho. Os arquivos originais permanecem intactos.

O tamanho automático respeita a largura da coluna e, na tela, limita a altura da imagem a 75% da altura da janela antes do zoom. As alças e os comandos de igualar tamanhos usam as medidas exibidas na nota. O editor arredonda a dimensão escolhida para o pixel lógico mais próximo. Ajustes temporários para acomodar uma coluna estreita preservam o tamanho escolhido.

Ao reduzir uma imagem, o lado maior para em 64 px. Quando o próprio arquivo é menor, o limite é seu tamanho original. Imagens salvas em versões anteriores com medidas menores ficam visíveis nesse limite. Abrir a nota conserva a medida gravada até que você escolha um novo tamanho.

Ao colar uma nota do Joplin, o ArvoTsuki procura cada referência de imagem no perfil local ativo, copia seus bytes para `assets` e grava o caminho relativo na nota. Se a área de transferência contiver apenas o nome hexadecimal da imagem, o editor também pode recuperá-la quando esse nome identifica um único anexo no catálogo local do Joplin. Na colagem de conteúdo misto, um recurso ausente mantém sua descrição disponível no texto e gera um aviso.

A preferência **Mostrar miniatura ao colar links do YouTube** vem ativada. Ao colar um link de vídeo em linha própria, o editor cria um cartão. Com a preferência desativada, o endereço permanece como hiperlink. Links em frases preservam seu lugar no texto. A miniatura é carregada de `i.ytimg.com` quando há conexão. Offline, o cartão mostra um ícone de vídeo. Clicar no play expande o cartão para assistir dentro da nota. O título permite assistir no navegador, inclusive quando o autor do vídeo restringe a incorporação.

O Markdown guarda o título, a miniatura e o endereço do vídeo no formato da tabela acima. O tamanho personalizado vale tanto para a miniatura quanto para o player e acompanha a cópia do cartão. O player também funciona nos cartões criados em versões anteriores. O tempo assistido, o estado expandido e a posição de leitura ficam no perfil local.

**Editar título…** altera o texto alternativo da miniatura, inclusive no atributo `alt` dos cartões em HTML. **Buscar título no YouTube** usa o ID do vídeo, inclusive em links de Shorts, e preenche o campo para revisão. Ao salvar, o título daquele cartão fica disponível para a busca offline. Os demais cartões do mesmo vídeo mantêm os próprios títulos.

Ao inserir um link sem título, a busca automática usa esse mesmo campo. Ela pode ser desligada em **Imagens, vídeos e áudios**. Abrir uma nota preserva as legendas que já estavam gravadas, inclusive “Vídeo do YouTube”. Para atualizar essas legendas, use **Ferramentas → Buscar títulos do YouTube…** e revise a prévia. As reticências que ajustam o texto à largura do cartão aparecem apenas na tela. O Markdown guarda o nome completo.

Ao colar ou inserir um link com `t=191`, `t=191s`, `t=3m11s`, `start=191` ou `#t=191`, o cartão guarda o instante de **3:11** no endereço de destino como `&t=191s`. A mesma regra vale para o link dentro de um cartão redimensionado, com `&amp;` no HTML. Copiar o cartão leva o instante original. Assistir ao vídeo preserva o link da nota. O perfil identifica a retomada pela nota, pelo vídeo, pelo instante do link e pela ordem entre cartões iguais. Ao terminar a reprodução, o play volta a usar o instante do link.

**Editar início…** altera o tempo no endereço do cartão. O instante zero remove o parâmetro de tempo. A opção **Retomar de onde parei** vem ativada, inclusive em notas antigas. Desmarcá-la grava `data-resume="false"` e faz o cartão abrir sempre no instante do link, sem ler nem atualizar o progresso local. **Sempre do início** combina a marca zero com a retomada desativada. Ao copiar o cartão, essas escolhas acompanham a cópia. Ao copiar só o link, o destino conserva apenas o instante.

Os [controles de velocidade e precisão](manual.pt-BR.md#velocidade-e-quadros) são recursos de reprodução. Abrir a barra, mostrar a posição atual, alterar a velocidade ou percorrer os quadros de um arquivo anexado preserva o documento. O backup da biblioteca inclui a preferência de velocidade por mídia, os marcadores com milissegundos e, em GIFs e WebPs animados, os [marcadores por número do quadro](manual.pt-BR.md#marcar-um-quadro-de-gif-ou-webp).

Os **Marcadores desta mídia** ficam no banco de dados da biblioteca e acompanham o backup. Adicionar, editar ou excluir um marcador preserva o Markdown da nota. Nos áudios, vídeos e animações locais, o atributo `data-document-id` identifica a lista de cada [cópia independente](manual.pt-BR.md#anexos-compartilhados-e-cópias-independentes). Sem esse atributo, o anexo usa a lista do arquivo original. Na web, o ArvoTsuki agrupa os marcadores pelo vídeo do YouTube, pelo episódio do Spotify ou pelo endereço do arquivo direto sem o fragmento de tempo. Dois cartões do mesmo vídeo do YouTube podem começar em momentos diferentes e compartilhar a lista. Exportar apenas o Markdown leva o início do cartão, sem a lista de marcadores.

Uma miniatura em linha própria pode identificar o vídeo pelo link que envolve a imagem ou pelo ID presente no endereço oficial da miniatura, como `https://i.ytimg.com/vi/ID_DO_VIDEO/hqdefault.jpg`. Com **Mostrar miniatura ao colar links do YouTube** ativada, ela entra como cartão. Com a opção desativada, uma imagem fornecida com hiperlink conserva a imagem e o destino. Um endereço de vídeo fornecido sozinho entra como link de texto.

## Arquivos Markdown em cartões

Ao [editar um arquivo Markdown](manual.pt-BR.md#editar-um-arquivo-markdown), o texto continua no arquivo. A nota guarda a referência. Salvar uma cópia da biblioteca atualiza só o endereço do cartão editado. Para um arquivo vinculado, o endereço permanece o mesmo. **Transformar em nota** cria um documento independente com o texto atual.

Um link para um título do próprio arquivo usa um fragmento como `[Citações](#citações)`. Clique com o botão direito no título e escolha **Copiar link da seção** para obter o fragmento com os acentos e a numeração dos títulos repetidos. No cartão, clique no link em modo de leitura ou use **Ctrl+clique** durante a edição. A seta de retorno ao lado do título não é gravada no arquivo.

O cartão e o modo **Visual** da janela **Editar** conservam os metadados iniciais e a sintaxe dos blocos intactos. Trechos que o editor não consegue representar com segurança aparecem como código. Em mudanças simples, o editor tenta substituir só o texto alterado, preservando a marcação ao redor. Por exemplo, ao marcar uma tarefa, pode trocar apenas `[ ]` por `[x]` sem reescrever os demais itens da lista.

Ao mover itens com **Alt+↑** ou **Alt+↓** no editor visual, a numeração permanece em cada posição. Por exemplo, uma lista escrita com `3)`, `4)` e `5)` mantém esses números nessa ordem. As marcações e os subitens acompanham o texto. Dentro de um bloco de código, o movimento fica entre os delimitadores.

Em alterações mais amplas, o editor pode padronizar espaços e delimitadores ou usar HTML para um destaque ou parágrafo vazio. Antes de salvar, ele lê o Markdown gerado e verifica se a estrutura corresponde à edição. Se a conversão falhar, desfaça a alteração. Para controlar a sintaxe exata, abra **Editar** e altere o texto em **Código-fonte** ou **Lado a lado**.

## Citações de PDF

Uma citação de um PDF anexado é um link Markdown. Mesmo quando o texto mostra apenas a página, o UUID da marcação distingue dois trechos da mesma página.

```markdown
[Pág. 12](arvotsuki://pdf/0edba6a3-d4bf-499e-8791-000000000001/0edba6a3-d4bf-499e-8791-000000000002/0edba6a3-d4bf-499e-8791-000000000003/0edba6a3-d4bf-499e-8791-000000000001/0edba6a3-d4bf-499e-8791-000000000004/12/page/ffe596 "Apostila · Pág. 12 · Definição")
```

O endereço segue a ordem `arvotsuki://pdf/<leitura>/<marcação>/<nota-de-origem>/<arquivo>/<ocorrência>/<página>/<formato>/<cor>`. Os cinco primeiros campos são UUIDs. Na leitura original, o UUID da leitura coincide com o do arquivo em `assets/`. Uma cópia independente usa seu próprio UUID de leitura. Cada envio gera um UUID de ocorrência para cada citação criada. Colar o mesmo link mais de uma vez pode repetir esse identificador.

A nota de origem indica onde procurar primeiro. O leitor confere o arquivo, a leitura e a marcação nos cartões e nas propriedades de arquivo das notas ativas. Mover um cartão preserva o endereço da citação. Se houver vários destinos fora da origem e nenhum na origem, o leitor pede que você escolha a nota. Uma propriedade sem cartão abre em um leitor separado.

A página no endereço começa em 1 e registra onde a marcação estava ao criar a citação. Se a leitura ou a marcação desaparecer, o texto e o endereço permanecem no Markdown e o link fica indisponível, mesmo que o arquivo ainda exista em `assets/`.

| Formato | Rótulo gerado |
| --- | --- |
| `panel` | Painel com o trecho, o título e a página |
| `text` | Trecho de até 100 caracteres, com reticências se houver corte, e página |
| `page` | Página |
| `title` | Título do arquivo |
| `dots` | Reticências |

A cor é um valor hexadecimal de seis dígitos sem `#`, ou `none`. Alterar o formato de uma ocorrência atualiza o rótulo, o título do link e o campo de formato. Expandir o painel ou consultar a prévia preserva o Markdown. As [posições, os retângulos e os comentários das marcações](storage.pt-BR.md#leitura-e-marcações-de-pdf) ficam no banco da biblioteca. Um leitor externo pode exibir o texto salvo na nota, mas precisa do ArvoTsuki e da biblioteca correspondente para abrir o trecho.

## Fórmulas matemáticas

Escreva o TeX entre cifrões, como em `A área é $A = \pi r^2$.` Deixe os cifrões encostados na expressão. Para mostrar um cifrão literal no Markdown, use `\$`. Preços como `R$ 12,50` e exemplos em código continuam como texto. O ArvoTsuki mantém a expressão original mesmo se houver um erro de TeX.

Para destacar uma fórmula ou escrever várias linhas, use um bloco.

```tex
$$
\begin{pmatrix}
  a & b \\
  c & d
\end{pmatrix}
$$
```

Por padrão, a fórmula em bloco fica centralizada a 100%. Você pode escolher entre cinco alinhamentos e ajustar o tamanho de 50% a 400% (4×). Esses ajustes preservam o TeX. O ArvoTsuki guarda as opções personalizadas em comentários consecutivos logo após o fechamento do bloco, nesta ordem.

- `<!-- notarium:graph=… -->` guarda as opções do gráfico em JSON codificado para URL.
- `<!-- notarium:math-size=150 -->` indica o tamanho de 150%. Voltar a 100% remove esse comentário.
- `<!-- notarium:math-align=left -->` alinha a fórmula à esquerda. O valor `right` alinha à direita. As posições intermediárias `center-left` e `center-right` deixam 25% e 75% do espaço horizontal livre à esquerda da expressão, respectivamente. Centralizar remove esse comentário.
- `<!-- notarium:math-background=#ffcc00 -->` define a cor de fundo da fórmula. A cor usa seis dígitos hexadecimais após o sinal `#`. Restaurar o fundo padrão remove o comentário.

A fórmula continua legível em outros editores. Comentários desconhecidos são preservados como fonte.

Quando a formatação exige HTML ou os cifrões ficariam ambíguos, o arquivo usa `<span data-notarium-math="inline" data-tex="x^2">x^2</span>` ou `<div data-notarium-math="block" data-tex="y=x">y=x</div>`. O texto deve coincidir com `data-tex` após a leitura das entidades HTML. Os atributos opcionais `data-graph`, `data-math-size`, `data-math-align` e `data-math-background` guardam as opções do gráfico em JSON, o percentual, o alinhamento e a cor de fundo.

Ao passar uma fórmula de bloco para a linha, ela acompanha o tamanho e o alinhamento do texto. O ArvoTsuki guarda os ajustes personalizados no `span` para recuperá-los ao voltar ao bloco. As fórmulas em linha sem esses ajustes continuam usando `$…$`.

## Aplicar títulos no editor

A seta de **Estilo do parágrafo** mostra o estilo da seleção atual. Escolha **Parágrafo** ou **Título 1** a **Título 6** para aplicar o estilo. O botão à esquerda da seta guarda a escolha para reaplicá-la a outras linhas. Quando a seleção inclui estilos diferentes, a seta indica **Misto**.

Com o cursor dentro de uma palavra, o título se aplica ao seu parágrafo inteiro. Arrastar ou estender uma seleção com Shift abrange os parágrafos entre as extremidades. Para escolher linhas separadas, clique na primeira e depois use Ctrl+clique para acrescentar ou retirar linhas. O editor destaca as linhas escolhidas para títulos e marcadores de lista. Esc ou um clique simples no editor encerra essa escolha. O gesto sobre um link mantém a abertura do endereço.

Uma aplicação de título cria uma única operação de histórico. O comando troca o tipo dos parágrafos e títulos atingidos, inclusive dentro de listas, e mantém o recuo, o alinhamento e a formatação dos caracteres. As quebras de linha com Shift+Enter pertencem ao mesmo parágrafo. Blocos de código e de fonte Markdown preservada mantêm seu tipo.

## Blocos de código

No começo de um parágrafo, digite três crases ou três tils, a linguagem opcional e **Enter** ou **Espaço**. O seletor no rodapé permite mudar a linguagem depois. O editor preserva o nome original, inclusive abreviações como `js` e linguagens desconhecidas, até você escolher outro. **Texto simples** retira a indicação de linguagem.

O arquivo guarda apenas o código e a linguagem. Em um bloco dentro de uma tabela HTML, a linguagem fica em `data-language` no elemento `code`. Os controles e as cores pertencem à interface. O realce funciona offline e pode ser omitido em blocos muito grandes. A edição e a cópia continuam disponíveis.

## Conversões durante a digitação

Abra **Ferramentas → Preferências → Markdown ao digitar**. O controle geral suspende ou reativa as conversões preservando a escolha de cada regra. As mudanças valem nas abas já abertas. A leitura de uma nota continua a interpretar o Markdown do arquivo, e os comandos da barra continuam disponíveis.

| Para criar | Digite |
| --- | --- |
| Negrito ou itálico | `**palavra**` ou `__palavra__` para negrito, `*palavra*` ou `_palavra_` para itálico |
| Sublinhado, tachado ou marca-texto | `++palavra++`, `~~palavra~~` ou `==palavra==` |
| Título | Um a seis sinais `#` e um espaço no início do parágrafo |
| Lista com marcadores | `-`, `+` ou `*` seguido de espaço no início da linha |
| Numeração decimal | No início da linha, digite de um a nove algarismos, um ponto e um espaço. Por exemplo, `13. ` inicia a contagem em treze, usando o estilo definido para o nível |
| Numeração romana | Digite um romano de I a MMMCMXCIX, ponto e espaço. `IX. ` inicia em nove com romanos maiúsculos, e `ix. ` usa minúsculos. A lista conserva o estilo ao salvar, reabrir e continuar com Enter |
| Numeração alfabética | Uma letra de a a z, ponto e espaço, como `b. ` ou `B. `. Com letra minúscula, também vale fechar parêntese, como em `b) `. A contagem começa na letra digitada. |
| Bullet com ponto | Digite `.` e um espaço no início da linha. A opção vem ativada e usa o mesmo marcador por nível de recuo que `- `. |
| Tarefa | Digite `- [ ]`, `- []` ou `- [x]` e espaço. Em um bullet existente, basta a parte entre colchetes e o espaço final. Em um parágrafo simples, `[ ]` e `[x]` também funcionam e `[]` permanece literal. Uma tarefa numerada conserva o número. |
| Citação ou linha horizontal | `>` e espaço para citação, ou `---` para a linha |
| Código inline ou bloco | Use uma crase em cada extremidade do trecho inline. Para um bloco, inicie um parágrafo com três crases e pressione Enter. Pode incluir a linguagem após as três crases |
| Link ou imagem | `[nome](https://exemplo.org)` ou `![descrição](endereço)` |

O editor aplica a formatação quando você fecha o par de sinais. Ao digitar `* texto *`, os asteriscos desaparecem, os dois espaços continuam na nota e só a palavra *texto* fica em itálico. Também vale colocar espaço em apenas uma extremidade. Os espaços entre palavras recebem a mesma formatação do trecho.

Em **Markdown ao digitar**, você pode escolher se os espaços das extremidades recebem negrito, itálico, sublinhado, tachado, marca-texto ou código. Por padrão, só o marca-texto inclui esses espaços. Ao selecionar o texto e usar a barra de ferramentas ou um atalho como Ctrl+B, toda a seleção recebe a formatação, inclusive os espaços selecionados.

Em um parágrafo sem marcador ou em uma continuação após Shift+Enter, o prefixo cria um marcador naquela linha. No início do texto de um item que já tem número, bullet ou caixa de tarefa, digitar um numeral muda o estilo e o valor daquele item. A contagem dos itens seguintes acompanha a mudança enquanto o formato coincidir e a renumeração automática estiver ligada.

Algumas letras também representam números romanos. Para interpretar `d. `, o editor procura a sequência no mesmo recuo visível, inclusive quando o arquivo guarda os itens em listas aninhadas. Depois de `a., b., c.`, o marcador `d.` representa o quarto item. Se você retirou a primeira letra de uma sequência, a letra do item seguinte também pode indicar como restaurá-la. Fora de uma sequência alfabética compatível, `d.` representa o romano 500. Com `d) `, a letra sempre representa o quarto item. [Alterar marcador numérico](lists.pt-BR.md#alterar-marcador-numérico)

O sublinhado com `++` é uma convenção de digitação do ArvoTsuki. A nota salva o sublinhado como `<u>texto</u>`. Um arquivo externo que já contenha `++texto++` exibe esses caracteres literalmente. Sublinhados duplos continuam disponíveis para negrito. Dentro de um bloco de código, os exemplos de sintaxe podem ser escritos literalmente.

## Notas de rodapé

Uma referência como `Terceira edição[^fonte].` aponta para a definição `[^fonte]: Publicada em 2024.` no fim da nota. O número sobrescrito acompanha a ordem das referências no texto. O rótulo no arquivo identifica o rodapé mesmo depois de renumerado. As referências criadas no ArvoTsuki usam `fn-` seguido de um UUID. Várias chamadas para a mesma definição compartilham o texto e o número.

O editor lê definições GFM com texto simples, inclusive vários parágrafos, e rótulos compostos por letras ASCII, números, hífens ou sublinhados. Os caracteres de formatação digitados na caixa de rodapé são gravados como texto literal. A cópia em HTML leva o identificador e o conteúdo em `<sup data-footnote-id="…" data-footnote-text="…"></sup>`. Blocos ricos também podem usar essa representação para conservar a referência junto da formatação do parágrafo.

## Interoperabilidade e limites

A integração usa o analisador CommonMark com as extensões GFM do ecossistema mdast, um mapeamento explícito para o esquema Tiptap e o serializador mdast. A extensão Markdown oficial do Tiptap é distribuída como beta. O mapeamento explícito permite validar a representação das marcas próprias, preservar blocos desconhecidos e testar diretamente o resultado após vários ciclos. [Documentação do Tiptap](https://tiptap.dev/docs/editor/markdown) · [mdast-util-from-markdown](https://github.com/syntax-tree/mdast-util-from-markdown) · [mdast-util-to-markdown](https://github.com/syntax-tree/mdast-util-to-markdown)

O primeiro salvamento de uma edição pode normalizar marcadores, escapes, delimitadores e separadores entre blocos. Por exemplo, um título Setext pode passar a usar `#`. As verificações comparam a estrutura e o texto. Para combinações de marcas ou espaços nas bordas de uma seleção que os delimitadores Markdown não reproduzam, o gravador usa um bloco HTML com texto escapado, elementos semânticos e estilos permitidos. Leitores que desabilitam HTML podem ocultar esses blocos ou ignorar sua formatação.

Definições de rodapé sem chamada, duplicadas ou com formatação incompatível ficam em blocos de fonte preservada. O mesmo tratamento se aplica a definições de links por referência, metadados entre cercas YAML ou TOML, HTML fora da lista permitida e tabelas incompatíveis ou que excedam 200 linhas, 50 colunas ou 4.000 posições na grade. Esses blocos aparecem como texto literal e podem ser selecionados, movidos pelo editor quando a seleção permitir, ou excluídos. Para editar sua sintaxe, use um editor Markdown externo. O limite de edição visual vale para o bloco que contém a estrutura incompatível.

A importação de HTML do clipboard usa DOMPurify e uma lista de elementos, atributos, estilos e destinos permitidos. Elementos executáveis, atributos de evento e caminhos de arquivo externos são descartados na colagem. Ao abrir Markdown já existente, um trecho incompatível é representado como fonte inerte. O carregamento de uma nota nunca executa o HTML contido no documento.

Ao copiar uma hierarquia de lista, o ArvoTsuki registra o início de cada sequência e o estilo visível de cada marcador na cópia. Assim, a colagem em outro nível conserva a numeração e os glifos. O arquivo Markdown guarda esses detalhes nos atributos de lista já aceitos pelo editor. [Copiar e colar uma hierarquia](lists.pt-BR.md#copiar-e-colar-uma-hierarquia)

## Desempenho da conversão

O salvamento reaproveita o Markdown dos blocos ProseMirror imutáveis que permaneceram iguais entre transações. A verificação semântica lê novamente a nota inteira a cada gravação, inclusive quando todos os blocos salvo um foram reaproveitados.

Em uma medição local com Node 24 no Linux, uma nota sintética de 500 parágrafos, cada um com duas frases e uma palavra em negrito, levou aproximadamente 28–32 ms para leitura e 31–32 ms para salvamento subsequente após editar um parágrafo. Com 1.000 parágrafos e cerca de 148 mil caracteres, a leitura levou 62–67 ms e o salvamento subsequente 63–75 ms. A primeira serialização dos 1.000 parágrafos levou cerca de 105 ms. Os números medem o codec em memória, excluindo layout, IPC e disco, e variam com o equipamento e o conteúdo. A conversão síncrona ainda pode atrasar um quadro da interface em notas longas.
