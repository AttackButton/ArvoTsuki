# Manual do ArvoTsuki

[English](manual.md) · [Início](../README.pt-BR.md) · [Primeiros passos com imagens](getting-started.pt-BR.md) · [Arquivos e recuperação](your-files.pt-BR.md) · [Todos os guias](README.pt-BR.md)

<img align="right" src="../build/icon.png" width="96" height="96" alt="">

O ArvoTsuki é um aplicativo de anotações para Linux e Windows. Você organiza as notas em cadernos, edita o texto na tela e guarda cada nota em um arquivo Markdown no computador.

Para experimentar, [abra o aplicativo](#abrir-o-aplicativo) e [crie sua primeira nota](#primeira-nota). Se já tem notas em outro aplicativo, veja [como importar a pasta com os anexos](#importar-e-exportar-notas).

## Índice por tarefa

| Quero… | Onde encontrar |
| --- | --- |
| Organizar meus estudos | [Bibliotecas](#alternar-bibliotecas) · [Cadernos e notas](#usar-a-biblioteca) · [Templates](#templates-de-notas) · [Tags](#tags-nas-notas) · [Calendário](#calendário) · [Ordenação](#ordenar-notas-e-cadernos) |
| Editar uma nota | [Texto](#selecionar-e-formatar-texto) · [Links e notas de rodapé](#links-e-notas-de-rodapé) · [Tarefas](#listas-de-tarefas) · [Tabelas](#tabelas) · [Seções recolhidas](#editar-e-mover-conteúdo-recolhido) · [Títulos e listas](#títulos-e-listas) · [Fórmulas](#fórmulas-matemáticas) |
| Reunir materiais | [Arquivos e anexos](#arquivos-e-anexos) · [Arquivos Markdown](#editar-um-arquivo-markdown) · [Imagens, áudios e vídeos](#imagens-áudios-e-vídeos) · [Sites](#sites-e-documentos) · [Projetos do Aseprite e LDtk](#projetos-do-aseprite-e-ldtk) |
| Ler e pesquisar | [Leitor de PDF](#leitor-de-pdf) · [Extrair texto de imagens](#recortar-imagens-e-extrair-texto) · [Busca](#buscar-notas-e-trechos) · [OCR](#gerenciar-o-ocr) · [Modo noturno](#modo-noturno) · [Somente leitura](#modo-somente-leitura) |
| Trabalhar com várias notas | [Abas](#abas-e-navegação) · [Divisões da tela](#divisões-de-notas) · [Mover blocos](#mover-blocos-e-colar-tabelas) · [Copiar e colar](#colar-trechos-de-notas) |
| Proteger e recuperar meu trabalho | [Salvamento automático](#salvamento-automático) · [Histórico](#histórico-de-versões-por-nota) · [Lixeira](#exclusão-e-restauração) · [Edições interrompidas](#recuperar-notas) · [Backup da biblioteca](#backup-automático-da-biblioteca) |
| Personalizar o aplicativo | [Idioma](languages.pt-BR.md) · [Teclado](#teclado) · [Paleta de comandos](#paleta-de-comandos) · [Largura da nota](#largura-e-posição-da-nota) · [Plugins](#plugins) · [Exportar e importar configurações](#recuperar-configurações) |
| Conferir a versão instalada | [Versão, licenças e créditos](#consultar-a-versão-do-aplicativo) |
| Automatizar ou desenvolver | [Criar notas por script](#criar-cadernos-e-notas-por-script) · [Arquitetura e dados](#arquitetura-e-dados) · [Testes e pacotes](#testar-e-empacotar) |

## Abrir o aplicativo

[Baixe e confira o pacote para Linux ou Windows](../README.pt-BR.md#instalar-e-atualizar) para abrir o ArvoTsuki sem instalar o Node.js.

**Já usa a RC2?** A RC3 mantém os perfis anteriores no lugar, sem procurá-los nem migrá-los. Links com `folio-local://` não abrem. [Guarde os originais e faça backup das bibliotecas](your-files.pt-BR.md#antes-de-abrir-a-rc3). Use um [perfil de teste separado](getting-started.pt-BR.md#usar-uma-biblioteca-de-teste) para a RC3. A instalação e a execução pelo código-fonte compartilham o mesmo [perfil padrão](storage.pt-BR.md#localização).

### Pelo código-fonte

Com Node.js 24 LTS (24.15.0 ou posterior da série 24) e npm instalados, abra um terminal na pasta do projeto que contém `package.json`. Use uma sessão gráfica e mantenha a conexão com a internet até a primeira abertura. Para testar sem abrir suas notas, defina `ARVOTSUKI_DATA_DIR` com o caminho de uma [pasta de teste vazia](getting-started.pt-BR.md#usar-uma-biblioteca-de-teste) antes de executar `npm run dev`.

```sh
npm ci
npm run dev
```

O primeiro comando instala as dependências. O segundo compila o ArvoTsuki e abre a janela. Use `npm start` para reabrir a última biblioteca do perfil habitual. Para reabrir o [perfil de teste](getting-started.pt-BR.md#usar-uma-biblioteca-de-teste), repita o comando que inclui o caminho da pasta. Se quiser apenas compilar, use `npm run build` depois de `npm ci`.

### Com um pacote local

Se você já tem o pacote do aplicativo, pode abri-lo sem instalar o Node.js. Quem [gera o pacote](#testar-e-empacotar) pelo código-fonte encontra o arquivo na pasta `release/`.

- **Linux x64.** Abra o AppImage. Se necessário, marque **Permitir execução como programa** nas propriedades do arquivo.
- **Windows x64.** Extraia o ZIP completo e abra `ArvoTsuki.exe` na pasta extraída.

### Primeira nota

Na primeira abertura com um perfil novo, escolha uma pasta para o [backup automático](#backup-automático-da-biblioteca) ou clique em **Configurar depois**. Em português, o ArvoTsuki usa o tema escuro e mostra **Comece por aqui**, no caderno **Exemplos do ArvoTsuki**. Em **Modelos → Exemplo de lista**, há um roteiro de leitura para experimentar. Você pode editar ou excluir esse caderno. Os exemplos são criados uma única vez na biblioteca original.

Siga o [exemplo do clube do livro](getting-started.pt-BR.md) para criar um caderno, incluir uma imagem e reencontrar a nota pela busca. Para praticar a recuperação, veja [como restaurar uma nota da Lixeira](your-files.pt-BR.md#restaurar-uma-nota-excluída).

![Caderno de Física com o gráfico de uma onda e a lista de tarefas.](media/notebook.pt-BR.png)

*Na nota “Ondas”, a fórmula, o gráfico interativo e as tarefas do experimento ficam na mesma página.*

Em **Ferramentas → Preferências → Idioma da interface**, escolha Português (Brasil), English, 简体中文, हिन्दी, Español ou 日本語, salve e reabra o ArvoTsuki. As notas e os exemplos existentes ficam como você os deixou. O **Guia rápido** no menu **Ferramentas** funciona offline nos seis idiomas. [Como mudar o idioma ou acrescentar uma tradução](languages.pt-BR.md)

Você pode escrever, pesquisar e consultar os arquivos locais sem internet. As fontes do aplicativo já vêm instaladas com ele. Sites, miniaturas e vídeos do YouTube, mídias por link e o download de idiomas adicionais do OCR usam a rede.

### Alternar bibliotecas

O nome da biblioteca aberta aparece na parte inferior do painel **Cadernos**. Clique nele ou abra **Arquivo → Bibliotecas** e escolha outra biblioteca. O ArvoTsuki salva suas edições antes da troca. Se a gravação falhar, a janela atual fica aberta.

A janela mantém o tamanho e a posição ao trocar de biblioteca. Se estiver maximizada, continua maximizada. Ao iniciar de novo, o ArvoTsuki restaura a janela em uma das telas disponíveis.

- **Nova biblioteca…** cria uma biblioteca vazia dentro de `libraries/` na área de dados do perfil. Marque **Escolher outra pasta** para criar a subpasta com o nome da biblioteca em outro lugar. Depois de abrir a biblioteca, use **Criar primeiro caderno** no painel lateral ou **Criar nota** para começar a escrever.
- **Abrir biblioteca…** permite selecionar uma pasta que já contém uma biblioteca do ArvoTsuki. Confirme apenas se conhecer a origem dos arquivos. Mídias vinculadas podem acessar a internet e backups agendados podem ser retomados.
- **Restaurar backup…** [abre uma cópia datada como nova biblioteca](your-files.pt-BR.md#conferir-um-backup-completo).
- **Gerenciar bibliotecas…** permite mostrar a pasta, alterar o nome exibido ou confirmar **Remover da lista**. Os arquivos permanecem no lugar. A biblioteca original e a atual sempre ficam na lista.

O perfil local guarda a lista e a última biblioteca usada. Se ela estiver indisponível ao iniciar, o ArvoTsuki abre a original e mostra um aviso. Reconecte a unidade e selecione a biblioteca novamente.

O ArvoTsuki usa a conta do sistema operacional, dispensa senha adicional e não criptografa as notas nem os backups. Se várias pessoas usam o computador, cada uma pode entrar com sua própria conta do sistema.

### Consultar a versão do aplicativo

Abra **Ferramentas → Sobre o ArvoTsuki**. Pelo teclado, pressione **Ctrl+P**, digite `versão` e escolha **Sobre o ArvoTsuki**. O número da versão aparece ao lado do ícone. Em inglês, o caminho é **Tools → About ArvoTsuki**.

Em **Licenças e créditos**, expanda **Código do aplicativo** ou **Guias originais** para ler a licença completa em inglês, mesmo sem internet. **Créditos de terceiros** indica onde encontrar os avisos dos componentes instalados.

## Templates de notas

Para experimentar, selecione um caderno e clique no **ícone de layout** ao lado de **Novo caderno**. Também dá para clicar com o botão direito em **Nova nota** ou abrir **Arquivo → Nova nota a partir de template…**. Escolha **Ficha de leitura**, confira a prévia e clique em **Criar nota**. Dê um nome à nota e preencha as seções e a tabela de citações. A galeria inclui também **Resumo de aula**, **Reunião** e **Diário**.

### Usar um padrão

Em **Padrões**, escolha o que acontece ao usar **Nova nota**. Salve uma vez para manter a preferência ao reiniciar.

- **Todas as notas** define o padrão geral da biblioteca. Começa em **Nota em branco**.
- **Neste caderno** tem prioridade sobre o padrão geral. Escolha um template, **Nota em branco** ou **Usar o padrão geral**. A escolha vale para as notas criadas diretamente nesse caderno. Cada subcaderno pode ter sua própria regra.
- **Para uma exceção**, abra a galeria e escolha outra opção. A estrela identifica o template padrão do destino. Escolher um modelo na galeria uma vez mantém os padrões salvos.

Notas novas pelo Calendário ou por links também usam o padrão do destino. Cópias, importações e restaurações mantêm o conteúdo de origem.

### Criar e reutilizar um template

- **A partir da nota aberta**, escolha **Arquivo → Salvar como template…**. Se houver um trecho selecionado, você pode salvar só a **Seleção**. Para a nota inteira, escolha se deseja levar também o cabeçalho com os valores das propriedades e as tags manuais. Tags escritas no corpo acompanham o texto.
- **Do zero**, clique em **Novo template** na galeria. Escreva texto ou Markdown e confira o resultado ao lado. Use `{{data}}`, `{{hora}}` e `{{caderno}}` no texto para preencher a data local, a hora e o nome do caderno de destino. Na raiz aparece o nome da biblioteca atual. Variáveis em código e endereços permanecem literais.
- **Para atualizar**, edite uma cópia como qualquer nota e escolha **Arquivo → Salvar como template…**. Em **Salvar em**, selecione o modelo pessoal a substituir e confirme. Também é possível renomear e excluir modelos pessoais na galeria. As notas anteriores continuam como estavam.
- **Para inserir em uma nota aberta**, use **Editar → Inserir template…**. O corpo entra no cursor ou logo depois do trecho selecionado. O cabeçalho atual permanece intacto. **Esc** cancela e **Ctrl+Z** desfaz uma inserção em um passo. Em modo somente leitura você ainda pode salvar um modelo e criar outra nota.

Essas ações também aparecem na [paleta de comandos](#paleta-de-comandos). Os templates completos funcionam com os plugins desativados. Para editar propriedades personalizadas, ative [Propriedades](#propriedades-e-modelos-de-cabeçalho).

O conteúdo e os campos de cada nota são independentes. Links apontam para os destinos originais e anexos continuam usando os mesmos arquivos da biblioteca. A prévia mostra a estrutura do texto e identifica mídias sem carregar sites ou iniciar a reprodução.

## Plugins

Abra **Ferramentas → Preferências → Plugins** para configurar o calendário, ajustar as estatísticas de leitura, personalizar modelos ou instalar um plugin local. Use **Ctrl+Shift+P** para buscar um comando. [Como instalar e criar plugins, com exemplos](plugins.pt-BR.md)

### Propriedades e modelos de cabeçalho

Para deixar só o corpo da nota à vista, marque **Cabeçalho → Ocultar cabeçalho em todas as notas** na barra de ferramentas. Isso também esconde a faixa **+ Adicionar propriedade**. A escolha vale para todas as abas e continua ao reabrir o aplicativo. Desmarque a opção para recuperar a exibição anterior de cada nota. A paleta (**Ctrl+P**) também permite ocultar e mostrar o cabeçalho.

Clique em **+ Adicionar propriedade** abaixo do cabeçalho. Escolha texto, número, data, caixa de seleção, arquivo, link, fórmula ou nota. Para trocar a ordem, arraste as linhas pelas alças da esquerda ou use as setas em **Cabeçalho → Editar cabeçalho…**.

Clique no material para [ler ao lado da nota](header-media.pt-BR.md), marcar uma página ou instante e criar uma referência. Para deixar o cabeçalho mais compacto, clique com o botão direito nele e desmarque **Mostrar seletores de miniatura ou link**. O botão direito na propriedade continua oferecendo as duas apresentações.

Na aba **Texto**, escreva uma linha por campo, como `Autor: Machado de Assis` ou `Ano [número]: 1881`. Na aba **Modelos**, salve, edite ou reutilize um cabeçalho com texto opcional para a nota. Consulte [os exemplos e a prévia](page-date.pt-BR.md#propriedades-e-modelos).

Clique no [glifo da propriedade](page-date.pt-BR.md#glifos-e-busca-pelo-menu-da-propriedade) ou use o botão direito na linha para procurar todas as notas com o campo ou com o mesmo valor. Em **Escolher glifo…**, personalize o símbolo desse campo na biblioteca ou volte ao padrão do tipo.

Os campos das notas aparecem automaticamente na [busca da biblioteca](#buscar-notas-e-trechos) e na [busca de destinos de links](tag-links.pt-BR.md#encontrar-notas-pelos-campos-do-cabeçalho). Experimente digitar `[[Autor: Machado` em outra nota.

### Calendário

Clique no ícone à direita da **Lixeira** para mostrar ou recolher o [calendário](plugins.pt-BR.md#calendário). O painel lembra sua escolha. Use as setas ao lado do mês e de **Hoje** para mudar o mês ou o dia. Clique no mês e ano para saltar para outra data.

Um ponto marca cada dia com notas. Selecione o dia e clique na contagem de notas para ver a lista ou vincular a nota aberta à data. O botão **+** cria uma nota com o título da data no caderno selecionado. A engrenagem permite escolher o início da semana e os destaques da grade.

## Usar a biblioteca

- No painel **Cadernos**, clique na folha com **+** para criar uma nota ou na pasta com **+** para criar um caderno. Passe o ponteiro sobre o ícone para conferir onde o item será criado.
- **Nova nota** e **Novo caderno** usam a seleção da árvore. Com um caderno selecionado, o novo item fica dentro dele. Com uma nota selecionada, o novo item fica ao lado dela. Para criar no primeiro nível da biblioteca, clique no espaço vazio da árvore ou pressione **Esc** com a árvore em foco. A aba continua aberta. Em uma seleção múltipla, vale o último item selecionado.
- Cada nova nota começa como **Untitled**, com o nome selecionado na árvore. Digite outro nome e pressione **Enter** para confirmar, ou clique novamente em **Nova nota** para criar outra no mesmo local. **Esc** no campo de nome conserva o nome inicial.
- Clique no nome de um caderno para abrir sua última nota visitada. Na primeira visita, abre a primeira nota própria na ordem da árvore. Um caderno sem notas próprias oferece **Criar nota**.
- O ícone de relógio **Recentes**, no topo do painel **Cadernos**, reúne as últimas 30 notas abertas. Reabrir uma nota a traz para o topo. Quando um caderno abre uma nota, é ela que entra no histórico. Passe o ponteiro sobre uma nota para ver o caminho completo ou clique com o botão direito no relógio e marque **Mostrar caminho na lista**.
- A estrela **Favoritos** abre uma árvore de atalhos com pastas próprias. Clique com o botão direito em uma nota ou caderno da biblioteca, ou em uma nota de **Recentes**, e escolha **Adicionar aos favoritos**. Escolha a pasta de destino ou use **Nova pasta…** para criar uma dentro dela. Você também pode arrastar um item para a estrela ou para uma pasta aberta, ou usar **Copiar para Favoritos** e **Colar aqui**.
- Uma pasta de favoritos pode reunir notas de vários cadernos. Arraste pastas e atalhos para reorganizá-los. Um caderno favoritado acompanha as notas que entram ou saem dele. Use a busca no topo para encontrar atalhos e o menu da pasta ou do caderno para abrir todas as notas em abas ou escolher algumas. **Mostrar na biblioteca** localiza o original. No sentido inverso, **Encontrar nos Favoritos** lista cada pasta que contém o atalho e indica quando a nota faz parte de um caderno favoritado.
- Clique em uma nota ou caderno na árvore e pressione **F2** para renomear. Mesmo com vários itens selecionados, o nome editado é o da linha com foco.
- Se o clique devolver o cursor ao texto da nota, **F2** ainda funciona como primeiro comando. Depois de digitar, mover o cursor ou clicar no texto, clique na linha da árvore novamente para renomear. Essa regra também vale se você trocar **F2** por outra tecla de função livre.
- Em **Ferramentas → Preferências → Ícones da biblioteca**, escolha o visual original ou mostre todos os cadernos como pastas. No menu do botão direito de uma nota, caderno ou seleção da árvore, **Cor do ícone…** oferece uma paleta, um seletor visual, um campo hexadecimal e a opção de restaurar a cor padrão.
- Dê dois cliques no título de uma aba para localizar a nota na árvore. O painel abre, expande o caminho e realça a nota sem desfazer uma seleção múltipla. Para localizar uma nota de outra aba sem sair da atual, clique com o botão direito nessa aba e escolha **Mostrar nota na árvore**. Se o sistema usar movimento reduzido ou cores forçadas, um contorno temporário destaca a linha.
- Um caderno expandido com **nove ou mais filhos diretos** mostra uma área de oito linhas com rolagem própria. Notas e subcadernos entram na contagem. Um pai e um filho podem rolar separadamente quando ambos atingem esse tamanho.
- Com o ponteiro parado, giros contínuos na mesma direção movem a mesma lista até o topo ou o fim. Dê mais um giro para passar ao caderno sob o ponteiro ou à lista externa mais próxima com espaço. Ao inverter a direção, a roda segue de imediato o que está sob o ponteiro. Sobre as notas de um caderno, rola a lista interna se houver espaço. Sobre o título do caderno, rola a lista que contém esse título.
- Em **Ferramentas → Preferências → Barras de rolagem**, escolha separadamente se as barras do painel de cadernos e as barras horizontais das ferramentas, das abas e da nota devem se ocultar quando o ponteiro sair da área. As duas opções vêm ativadas. Para acompanhar a extensão dos cadernos enquanto lê, desmarque a primeira. A barra vertical da nota continua visível sempre que houver conteúdo para rolar.
- Ao arrastar uma nota ou um caderno, mantenha o ponteiro na primeira ou na última linha visível da lista principal para rolar. Aproxime o ponteiro da borda para acelerar. Para percorrer uma distância maior, continue até os menus **Arquivo** ou **Editar** para subir, ou até **Lixeira** ou a contagem de palavras para descer.
- As faixas de rolagem também cobrem o espaço à direita do painel até a margem esquerda da nota. Volte ao meio da lista para parar. Soltar sobre a **Lixeira**, os menus, a barra inferior ou o espaço lateral cancela o arraste. A estrela e as pastas de **Favoritos** continuam aceitando atalhos.
- Quando o caderno chega ao limite, a lista externa começa a rolar após uma pausa se o ponteiro também estiver perto da borda dela. As barras continuam visíveis. A roda do mouse assume o controle até você voltar a mover o ponteiro. Confira a linha de inserção e o destino no rodapé antes de soltar. Para abrir um caderno fechado, pare sobre o centro da linha. **Esc** cancela o arraste.
- A seta aparece quando o caderno tem pelo menos uma nota ou um subcaderno. Clique nela para mostrar ou ocultar os filhos. Com o foco no caderno, **→** expande e **←** recolhe. **Recolher tudo** e **Expandir tudo** atuam na árvore inteira. O aplicativo lembra quais cadernos ficaram abertos entre sessões.

### Abas e navegação

A aba atual tem o mesmo fundo da nota e uma linha colorida de ponta a ponta na parte de baixo.

- Na árvore, clique em uma nota para selecioná-la e abri-la na aba atual. O **botão do meio** abre em segundo plano. Para abrir e ativar uma nova aba, use **Ctrl+Enter** ou **Abrir nota em nova aba** no menu do botão direito. Se a nota já estiver aberta, o ArvoTsuki aproveita a aba existente.
- **Ctrl+clique** ou **Ctrl+Espaço** acrescenta ou retira um item da seleção. **Shift+clique** seleciona um intervalo e **Shift+↑/↓** ajusta os limites. Um intervalo entre duas notas inclui apenas as notas visíveis entre elas. Com o foco na árvore, **Ctrl+A** seleciona as notas diretamente no mesmo caderno da nota selecionada, inclusive no primeiro nível da biblioteca. Esses comandos preservam a nota aberta.
- Uma única nota ou caderno selecionado tem fundo verde acinzentado. Com dois ou mais itens selecionados, todos ganham fundo lilás e ✓. Por exemplo, clique em uma nota e use **Ctrl+clique** em outra para selecionar as duas. A barra verde à esquerda e o símbolo ◉ à direita identificam a nota aberta, inclusive quando ela faz parte do grupo. Você pode manter a seleção múltipla enquanto troca de aba ou percorre o histórico.
- Em **Ferramentas → Preferências**, desmarque **Mostrar o símbolo ◉ na nota aberta** para manter apenas o destaque da linha e a barra verde. Essa opção vem ativada e acompanha **Destacar a nota atual na árvore de cadernos**.
- À esquerda das abas, **Voltar** (**Alt+Shift+↑**) e **Avançar** (**Alt+Shift+↓**) percorrem as visitas da sessão, inclusive as trocas de nota dentro da mesma aba. Você pode voltar a uma nota cuja aba já fechou. Visitar outra nota após voltar inicia uma nova sequência e descarta o avanço.
- A seta para baixo abre **Abas recentemente acessadas**. Na lista de notas, a **Atual** aparece primeiro, seguida pelo destino de **Voltar**, quando disponível. As demais notas aparecem uma única vez, da mais recente para a mais antiga. Passe o ponteiro sobre uma nota para ver o caminho completo, como *Estudos › Direito › Constitucional › Artigo 5º*.
- A seta curva **Voltar à última nota acessada** e **Ctrl+Tab** alternam entre as duas últimas notas visitadas, mesmo que tenham ocupado a mesma aba. A dica da seta mostra o destino e o atalho configurado. Ao reiniciar, você pode alternar de imediato se as duas notas voltarem abertas na mesma biblioteca. Se uma delas faltar, a seta fica desativada até você visitar outra nota. Uma aba aberta em segundo plano só conta quando você a acessa.
- **Voltar ao trecho de origem** retoma a leitura no link ou na citação de PDF que levou à nota atual. Quando há um trecho de origem, o comando aparece em **Abas recentemente acessadas** e na [paleta de comandos](#paleta-de-comandos) (**Ctrl+P**).
- Por padrão, ao iniciar, o ArvoTsuki reabre as abas na ordem em que ficaram e volta à nota ativa. Para começar sem abas, desmarque **Reabrir as abas da última sessão ao iniciar** em **Ferramentas → Preferências**. Nesse modo, **Recentes → Abrir notas da última sessão** recupera as notas que ainda estão na biblioteca e mantém abertas as abas que você já estiver usando. Com **Lembrar posição de leitura** ativada, cada nota volta ao trecho lido, inclusive quando aberta individualmente.
- Para abrir várias notas em segundo plano, selecione-as na árvore e clique com o botão do meio em uma delas. A aba ativa, o foco e a seleção são preservados. Se clicar fora da seleção, só a nota apontada abre. Cadernos selecionados não acrescentam outras notas ao grupo.
- Com várias notas selecionadas, **Abrir notas selecionadas em novas abas** aparece no topo do menu do botão direito. Esse comando ativa a primeira nota do grupo se a atual estiver fora dele. Em um caderno, **Abrir todas as notas em novas abas** inclui apenas as notas diretas. Para incluir todos os níveis, escolha **Abrir notas deste caderno e dos subcadernos em abas**.
- O número entre parênteses indica quantas notas o comando abrange. As abas que faltam são acrescentadas na ordem da árvore. Acima de dez abas novas, o ArvoTsuki pede confirmação e mostra quantas vai abrir, inclusive com o botão do meio.
- Para mudar o nome de uma nota sem trocar de aba, clique com o botão direito na aba desejada e escolha **Renomear**. Essa opção fica desativada para notas em modo somente leitura.
- Clique com o botão direito em uma aba para [dividir a área de edição](#divisões-de-notas), fechar outras abas à esquerda, à direita ou dos dois lados, fechar todas ou mostrar aquela nota na árvore. **Ctrl+W** fecha a aba ativa ou a divisão em que você está editando. O clique do meio fecha a aba apontada.
- Quando as abas não couberem na faixa, use a roda do mouse sobre elas ou arraste um título para os lados. A faixa desliza sem trocar de nota ou mudar a ordem das abas. Ao passar o ponteiro, uma barra discreta aparece na borda superior e também pode ser arrastada.
- Passe o ponteiro sobre uma aba para ver o nome e o caminho na dica e a quantidade de abas abertas à direita da faixa. Clique no número ou na seta ao lado e abra **Mostrar quantidade de abas**. Escolha **Automático** (padrão), **Sempre visível**, **Temporário** ou **Oculto**. A mesma escolha fica disponível no menu do botão direito de uma aba e em **Ferramentas → Preferências → Abas → Contador de abas abertas**.
- No **Automático**, o contador permanece visível quando as abas não cabem na faixa. No **Temporário**, aparece por dois segundos ao abrir ou fechar abas. Nos dois modos, também aparece ao passar o ponteiro pela faixa ou ao focar uma aba ou o botão do menu pelo teclado. O contador aparece e desaparece gradualmente, salvo quando a preferência de movimento reduzido do sistema está ativa.
- No menu do botão direito ou no **Menu de abas**, passe o ponteiro sobre **Abas abertas** para ver todas as notas na ordem da faixa. A nota em leitura aparece em verde acinzentado, com o símbolo ◉ se estiver habilitado. Clique na nota desejada para ir até ela. Pelo teclado, use **→** para entrar na lista, **↑** e **↓** para percorrê-la, **Enter** para abrir e **Esc** para voltar ao menu.
- O botão **…** à direita da barra de abas abre **Opções da nota** para a nota atual.
- Fora de tabelas, **Ctrl+Shift+T** reabre a última aba fechada. Pelo **Menu de abas**, você também pode escolher entre as 20 últimas pelo caminho na biblioteca, mesmo depois de fechar todas. Ao fechar um grupo, a aba que estava ativa é a primeira a reabrir se fazia parte dele.
- Em **Menu de abas → Organizar abas**, reúna notas do mesmo **caderno imediato** ou do mesmo **caderno principal**, incluindo seus subcadernos. Os grupos aparecem na ordem em que seus cadernos surgem na faixa, e as notas de cada grupo mantêm a ordem relativa. **Ordenar por nome (A–Z)** coloca todas as abas em ordem alfabética. Esses comandos reorganizam as abas abertas naquele momento.
- Marque **Colorir grupos de abas** para alternar duas cores entre blocos consecutivos. A cor muda quando muda o caderno imediato ou, se você agrupou por caderno principal, quando muda o principal. A opção começa desmarcada e pode ser ligada ou desligada em qualquer ordem de abas.

### Mover notas e cadernos

- Para mover a seleção, arraste o grupo ou escolha **Mover para…** no menu de contexto. Abra esse menu com o botão direito sobre um dos itens selecionados ou com **Shift+F10** quando o item estiver em foco. A confirmação de movimentação em grupo pode ser ajustada em **Ferramentas → Preferências**.
- Um caderno leva suas notas e subcadernos consigo. Se você selecionar também um descendente, ele acompanha seu caderno uma única vez. Os itens chegam na ordem da árvore e o limite é de 10 níveis de cadernos.

### Selecionar e formatar texto

- **Ctrl+T** seleciona a linha do cursor. Pressione de novo para incluir os subitens e as continuações dessa linha. Se a linha for um título, a seleção inclui sua seção. O próximo toque seleciona a nota inteira, como **Ctrl+A**. Quando duas etapas cobririam o mesmo trecho, o atalho pula a repetição.
- Use **Shift+setas** ou arraste o mouse para selecionar nos dois sentidos. Ao atravessar uma seção recolhida, a seleção inclui a seção inteira e ela continua fechada. Para selecionar algumas linhas internas, expanda a seção antes.
- **Ctrl+↓** vai ao começo do próximo parágrafo ou ramo de nível superior. **Ctrl+↑** volta ao início do ramo ou parágrafo atual e, se você já estiver ali, ao anterior. A navegação pula linhas vazias, subitens, células e o conteúdo de seções recolhidas.
- **Ctrl+Home** leva o cursor ao início da nota e **Ctrl+End** ao fim do texto visível. Se a última seção estiver recolhida, o cursor para no fim do título. Se a nota terminar em uma tabela, vai ao fim da célula inferior direita. Dentro de uma tabela, o primeiro toque vai à extremidade da tabela e o seguinte à da nota.
- No texto da nota, **dois cliques** selecionam a palavra e **três cliques** selecionam o texto da linha, sem marcador, caixa de tarefa ou recuo. Com texto já selecionado, use **Ctrl+clique** para acrescentar ou retirar palavras e **Ctrl+duplo clique** para acrescentar ou retirar linhas. Para ficar com apenas uma palavra de uma linha selecionada, use **Ctrl+clique** nela.
- A partir de duas linhas ou dois objetos, a barra de abas mostra a quantidade selecionada. Se houver vários objetos, a contagem considera só os objetos, mesmo quando há texto entre eles. Clique na contagem para ir ao último item escolhido. Pela seta, você também pode ir ao início ou ao fim da seleção e limpá-la. Para ocultar o indicador, desative **Mostrar indicador de seleção** em **Ferramentas → Preferências → Abas**.
- Ao recuar, formatar, recortar ou remover uma seleção, a nota mantém o trecho que você estava lendo, mesmo longe da seleção. Se o trecho desaparecer, a rolagem fica o mais perto possível da posição anterior. **Esc** fecha primeiro o menu ou diálogo aberto. Sem menu ou diálogo, **Esc** limpa a seleção. Recortar também limpa os destaques e a contagem.
- Depois de **Esc** ou **Limpar seleção**, use **Ctrl+Z** para recuperar a seleção. Você pode rolar a nota, clicar em outra linha ou mover o cursor com o teclado antes de desfazer. **Ctrl+Y** ou **Ctrl+Shift+Z** limpa a seleção de novo e devolve o cursor ao ponto onde estava antes do **Ctrl+Z**. Isso vale também para uma única palavra, linha ou imagem, marcadores e células de tabelas.
- Enquanto o ArvoTsuki estiver aberto, cada nota mantém sua seleção de texto, marcadores, objetos ou células. Ao voltar pela árvore, por uma aba, por um link ou pelo histórico, a seleção reaparece automaticamente, mesmo que você tenha fechado e reaberto a aba. Abrir um título, um resultado de busca ou uma mídia específica leva você ao destino escolhido.
- Ao voltar a uma nota com um clique na árvore ou na aba, você pode digitar ou colar com **Ctrl+V** onde deixou o cursor, mesmo no início da primeira linha após pressionar **Home**. Se havia texto selecionado, pode copiar, formatar ou ajustar o trecho pelo teclado. Ao abrir a nota com **Enter** ou **Espaço** na árvore, o foco continua no painel para navegar pelas setas.
- Se você limpou a seleção antes de sair, a nota volta sem destaque e **Ctrl+Z** recupera a seleção, inclusive ao voltar pela árvore. Fazer outra seleção, editar ou formatar a nota de origem descarta essa recuperação. Se a versão salva da nota mudar enquanto você estiver em outra, o ArvoTsuki descarta tanto a seleção ativa quanto a última seleção limpa. O botão **Desfazer** de um aviso no rodapé continua valendo para a edição indicada no aviso.
- Ao copiar, as palavras da mesma linha ficam juntas, separadas por espaço. As linhas escolhidas ficam uma abaixo da outra, na ordem da nota. **Esc** sozinho limpa a seleção. **Ctrl+Esc** a preserva.
- A barra superior formata o texto selecionado ou a digitação seguinte. Para escolher espaços ou parte de uma palavra, arraste sobre o primeiro trecho e use **Ctrl+arraste** nos demais. **Mais formatação** reúne citação, código, linha horizontal, cartão do YouTube e limpeza de formatação.
- Se você selecionar apenas imagens, vídeos ou outros objetos, os botões e as setas de **Cor do texto** e **Marca-texto** ficam acinzentados e as paletas ficam indisponíveis. Clique no texto ou numa linha vazia para voltar a usá-los. Se selecionar texto junto com uma imagem, só o texto recebe a formatação.
- Ao lado do tamanho da fonte, clique no **T** para reaplicar a última cor de texto. A seta abre seis amostras, com as cores usadas mais recentemente na biblioteca em primeiro lugar, sem repetições. Em **Mais cores…**, clique na amostra para abrir o seletor ou digite o código hexadecimal e confirme em **Aplicar**. **Cor do tema** remove a cor personalizada e acompanha o tema claro ou escuro, mantendo a fonte, o tamanho e as outras formatações.
- Clique com o botão direito na nota ou pressione **Shift+F10** e escolha **Cor do texto** ou **Marca-texto**. Ambos valem para as palavras ou linhas selecionadas, inclusive trechos separados. Sem seleção, a cor vale para a linha clicada até a quebra de linha. Numa linha vazia, define a cor da próxima digitação. O cabeçalho da paleta indica o que vai mudar.
- **Marca-texto** oferece as mesmas dez cores da seta da barra. O botão da barra e **Ctrl+Shift+H** usam a última cor escolhida em qualquer uma das duas paletas. Se todo o trecho já tiver essa cor, reaplicá-la remove o realce. Se houver texto sem marcação ou com outra cor, todo o trecho recebe a cor escolhida. Para apagar apenas o realce, mesmo com cores diferentes, escolha **Remover marca-texto**.
- Ao aplicar ou trocar a cor do marca-texto em um trecho de texto comum, a seleção se desfaz e o cursor fica no fim do trecho. A próxima letra sai sem realce. **Ctrl+Z** restaura a seleção e a cor anterior de uma vez. **Ctrl+Y** reaplica a cor e volta ao fim do trecho. Seleções de trechos separados, linhas pelos marcadores e células permanecem ativas.
- Ao digitar `* texto *`, só a palavra fica em itálico e os espaços permanecem na nota. Com `== texto ==`, o marca-texto inclui os espaços e usa a cor atual da paleta. Em **Ferramentas → Preferências → Markdown ao digitar**, você pode escolher esse comportamento para cada estilo. Os botões da barra formatam todos os caracteres selecionados.
- No botão **Maiúsculas e minúsculas** (Aa), escolha entre todas as letras maiúsculas, todas minúsculas, inicial de cada palavra ou inicial de cada linha. Nas duas últimas opções, o restante fica em minúsculas. **Aplicar em** permite usar os caracteres destacados, as linhas que contêm esses caracteres, a nota, a pasta com suas subpastas, o caderno principal, a biblioteca ou notas e cadernos escolhidos. O diálogo mostra quantas notas estão no alcance.

### Blocos de código

No começo de um parágrafo, digite três crases e pressione **Enter**. Para escolher a linguagem já na primeira linha, escreva, por exemplo, ```` ```bash ```` ou ```` ```python ```` antes de pressionar **Enter**. Também vale usar **Ctrl+Alt+C** ou **Mais formatação → Bloco de código**.

No rodapé, clique no nome da linguagem para mudar o realce de sintaxe. **Texto simples** remove as cores. Escolher **Bash** apenas muda a apresentação do código. O ArvoTsuki não abre um terminal nem executa o trecho.

- **Tab** recua o código com quatro espaços. **Shift+Tab** reduz o recuo. Use **Ctrl+Enter** para voltar a escrever abaixo do bloco.
- **Copiar** leva o bloco inteiro como texto, com os recuos e as quebras de linha, sem as crases. Funciona também em modo somente leitura. Para copiar só uma parte, selecione o trecho e use **Ctrl+C**.

### Links e notas de rodapé

- Por padrão, ao digitar, o editor reconhece endereços com `http://` ou `https://`. Ao colar texto, também reconhece `www.` e usa HTTPS. Para desligar essa opção, desmarque **Converter endereços da web em links automaticamente** em **Ferramentas → Preferências → Links**. Links já formatados mantêm seus destinos. As opções de incorporar sites, vídeos e PDFs como cartões são independentes.
- Para escolher o texto do link, digite `[Pesquisar no Google](https://www.google.com)`. Esse atalho tem um ajuste próprio em **Ferramentas → Preferências → Markdown ao digitar**.
- Para criar links em um trecho, selecione os endereços completos, clique com o botão direito e escolha **Converter endereços em links da web**. O comando reconhece `http://`, `https://` e `www.` mesmo com a conversão automática desativada. A verificação é local e ignora código, links existentes e endereços selecionados pela metade. **Ctrl+Z** desfaz o lote.
- Para remover vários links de uma vez, selecione o trecho, clique com o botão direito e escolha **Converter links da web em texto comum**. A opção aparece quando a seleção contém um link da web em texto. Ela mantém os rótulos, a formatação, os links internos, os e-mails e os objetos entre as linhas. Se selecionar só parte de um link, o restante continua abrindo o destino original. Use **Ctrl+Z** para desfazer a conversão inteira.
- Para abrir um link web no navegador padrão, use **Ctrl+clique** (**Cmd+clique** no macOS) ou escolha **Abrir no navegador** no menu do botão direito. Pelo teclado, posicione o cursor no link, pressione **Shift+F10** e escolha a mesma ação. Um clique simples posiciona o cursor para edição. Se preferir abrir diretamente, ative **Ferramentas → Preferências → Abrir links da nota com um clique**.
- Para vincular duas notas, clique com o botão direito na nota de destino, na árvore ou na aba, e escolha **Copiar link da nota**. Cole na nota de origem para inserir o título como link. Para escolher seu próprio rótulo, selecione o texto antes de colar. **Ctrl+clique** ou **Abrir nota vinculada** abre o destino no ArvoTsuki. Para voltar ao link, escolha **Abas recentemente acessadas → Voltar ao trecho de origem**. O vínculo acompanha mudanças de nome e de caderno. O rótulo escrito na nota pode ser editado.
- Digite `[[` e parte de um nome para buscar notas e cadernos. O caminho distingue nomes iguais. **↑/↓** escolhem o destino e **Enter** insere o link. **Esc** mantém o que você digitou.
- Por padrão, as sugestões de links ficam ativas para `[[` e desativadas na escrita comum. Para receber sugestões a partir de três caracteres sem digitar `[[`, marque **Sugerir notas e cadernos durante a escrita** em **Ferramentas → Preferências → Links**. Nesse modo, use **↓** para entrar na lista e **Enter** para confirmar.
- Para citar vários destinos, marque suas caixas e escolha **Inserir links selecionados**. Para criar uma nota durante a escrita, digite `[[` e o nome desejado, escolha **Criar nota…** e confirme o caderno. A escrita continua na nota de origem.
- Para deixar a criação para depois, digite `[[Nome da nota]]` com as sugestões explícitas ativas. Se houver um único destino com esse nome ou alias, o vínculo é imediato. Se houver vários, escolha pelo caminho. Quando ainda não existe destino, o link ganha um **sublinhado tracejado** e um botão com elos separados antes do texto. Links pendentes com o mesmo título compartilham uma nota. Você também pode escolher **Inserir link pendente** nas sugestões ou ao pesquisar em **Ctrl+K**.
- Passe o mouse no link pendente para conferir o destino. Para criar a nota, clique no **botão com elos separados**, use **Ctrl+clique** no texto (**Cmd+clique** no macOS) ou escolha **Shift+F10 → Criar e abrir nota**. Um clique simples no texto posiciona o cursor para edição, mesmo com a abertura por um clique ativada.
- Por padrão, o ArvoTsuki pede confirmação. Confira o título e o destino e escolha **Criar e abrir** para abrir a nova nota em outra aba. Para pular essa etapa nas próximas vezes, marque **Não perguntar novamente** antes de confirmar. **Cancelar** mantém o link pendente e preserva a preferência, mesmo que você tenha marcado a caixa.
- Para voltar a receber a pergunta, ative **Pedir confirmação antes de criar uma nota por um link pendente** em **Ferramentas → Preferências → Links**.
- Por padrão, a nova nota fica no fim do caderno de origem. Em **Ferramentas → Preferências → Links → Destino das notas de links pendentes**, também é possível escolher logo abaixo da origem, a raiz da biblioteca ou um caderno fixo. Se esse caderno estiver indisponível, o aplicativo usa o caderno de origem.
- O **sublinhado ondulado** e o **elo com uma barra diagonal** indicam que a nota está indisponível. Use **Ctrl+clique** (**Cmd+clique** no macOS) ou abra o menu do botão direito para recuperar o link.
  - Se a nota estiver na Lixeira, escolha **Ver na Lixeira** para localizar a entrada ou **Restaurar e abrir** para reativar todos os links originais. Se a nota foi excluída com um caderno, a janela avisa que a restauração inclui o grupo inteiro.
  - Se o destino estiver ausente, escolha **Vincular a uma nota existente…** ou **Criar nova nota…**. O texto do link sugere o nome da nova nota. A criação usa o mesmo destino configurado para links pendentes.
  - Por padrão, só o link clicado muda de destino. Marque **Atualizar também…** para corrigir as outras citações desse endereço, preservando o texto e a formatação de cada uma.

- Para manter o texto e retirar apenas o vínculo, clique com o botão direito e escolha **Excluir link pendente** ou **Excluir link quebrado**. **Ctrl+Z** restaura o vínculo.
- Se o texto de um link para uma nota for diferente do título atual, clique com o botão direito e escolha **Atualizar nome do link**. A opção também funciona com rótulos personalizados. Só a ocorrência escolhida muda. **Ctrl+Z** desfaz a alteração.
- Ao renomear uma nota, **Manter textos** preserva os links como estão. O aviso só aparece se algum link de texto para essa nota exibir um nome diferente do novo título. **Revisar links…** mostra essas ocorrências, todas desmarcadas. A seleção em grupo inclui apenas os textos idênticos ao título anterior. Escolha os possíveis aliases um a um. Depois de **Conferir seleção**, marque a confirmação adicional se houver mais de um link ou algum possível alias e clique em **Atualizar nomes**. Para desativar o aviso, desmarque **Ferramentas → Preferências → Links → Revisar links após renomear**.
- Em **Ferramentas → Revisar links…**, filtre por texto ou caminho em toda a biblioteca ou escolha cadernos e notas de origem. Em **Pendentes** e **Quebrados**, clique numa ocorrência para ir até ela. A revisão também localiza links para títulos e tabelas que saíram de notas ativas. Em **Atualizar nomes**, compare os rótulos com os títulos atuais. A lista inclui aliases personalizados. Marque apenas os que deseja substituir, clique em **Conferir seleção** e confirme em **Atualizar nomes**.
- Abra **Ferramentas → Notas órfãs…** para encontrar notas que não recebem links de outras notas ativas. Pesquise pelo nome ou caminho. Marque **Somente notas isoladas** para ver as que também não apontam para outras notas. Links para títulos e tabelas contam como referências à nota de destino. Links externos, links para cadernos e links para a própria nota ficam fora da contagem.
- **Ctrl+K** permite escolher um destino ou informar um endereço. Selecione antes uma expressão para usá-la como texto do link. **Editar alias…**, no menu do botão direito, troca o rótulo daquela ocorrência. Ao salvar esse nome também no destino, ele passa a aparecer nas buscas por notas e cadernos.
- Para ir a uma seção, digite `[[Nome da nota#` e escolha o título, ou use `[[#` para escolher um título da própria nota. Pelo sumário, você também pode visitar o título ou copiar seu link. Links de caderno mostram o caderno na árvore.
- Por padrão, o número ao lado do link indica quantas vezes a biblioteca cita aquele destino. Em links pendentes ou indisponíveis, o número aparece a partir da segunda citação. Ao criar ou restaurar a nota, o contador volta a mostrar também o número 1. Em **Ferramentas → Preferências → Links**, use **Contagem exibida** para mostrar o total de links da biblioteca ou desmarque **Mostrar contagem de links** para ocultar o número. Nos dois modos de contagem, clicar no número abre **Todos os links da biblioteca**. O título dessa seção mostra o total geral, e **Quem cita este destino** mostra o número de citações do destino escolhido. Mesmo com o número oculto, clique com o botão direito no link e escolha **Explorar na biblioteca… → Quem cita este destino** para consultar todas as citações.
- No painel, clique no texto do link ou no caminho abaixo dele para abrir a nota de origem na citação. A nota posiciona o trecho ou o início do cartão perto do topo da área de leitura, até onde a rolagem permitir. O ícone à direita abre o destino. Os links externos mostram também o domínio. Por exemplo, uma referência à imagem da prévia e um cartão do YouTube aparecem com destinos distintos. Ao navegar para uma nota, o nome dela ganha um breve realce na árvore. Em **Quem cita este destino**, clicar em uma linha marcada **Nota atual** fecha o painel e mantém a leitura no mesmo ponto. Em **Todos os links da biblioteca**, clique em **Todos os links** para alternar entre todos, externos e internos. Use **↓ A/Z** para mudar a ordem. Feche pelo **×**, com **Esc** ou clicando fora do painel.
- Para conferir o endereço antes de abrir um link externo, ative **Pedir confirmação antes de abrir links externos** em **Preferências → Links**. A opção vem desativada. No aviso, escolha **Abrir link** para prosseguir ou **Cancelar** para continuar no ArvoTsuki.
- O glifo **↗** identifica um link externo na nota. Em **Preferências → Links** você pode escolher as cores de links internos e externos para o tema atual.
- Para criar uma nota de rodapé, deixe o cursor no texto ou selecione um trecho e pressione **Ctrl+Shift+N**. **Inserir nota de rodapé…** também fica em **Editar** e no menu do botão direito. Em **Ferramentas → Preferências**, você pode trocar a combinação ou pressionar **Delete** no campo de atalho para removê-la. Escreva a anotação na caixa, amplie-a pelo botão no canto inferior direito se precisar e confirme em **Inserir**. O número aparece após o trecho selecionado. Clique nele para ler o rodapé e clique no número ao lado da anotação para voltar. O menu do botão direito permite editar ou copiar a anotação para outra nota.
- Em **Destinos**, escolha se deseja incluir o rodapé na nota atual e quais outras notas devem receber uma cópia independente. Marque **Usar estes destinos nas próximas inserções** para reutilizar a escolha de outras notas. Em **Ferramentas → Preferências**, você pode trocar o atalho ou desativar a criação de rodapés. Os rodapés existentes continuam disponíveis para leitura e navegação.
- Ao colar uma conversa, os links enviados em HTML ou Markdown conservam o rótulo e o destino. Se a cópia trouxer uma imagem com link, o ArvoTsuki guarda a imagem como anexo e você pode abrir o site a partir dela. Miniaturas de vídeo identificáveis seguem a preferência **Mostrar miniatura ao colar links do YouTube**.

### Listas de tarefas

- **Lista de tarefas** e **Ctrl+L** criam uma caixa pendente, marcam a tarefa como concluída no segundo acionamento e removem a caixa no terceiro. Clicar na própria caixa marca ou desmarca a tarefa. Uma linha ou célula vazia também pode receber uma caixa.
- Na seta ao lado de **Lista de tarefas** ou em **Ferramentas → Preferências → Formato da caixa de tarefa**, escolha **Quadrado** (padrão) ou **Circular**. O formato vale para todas as notas, inclusive as tarefas existentes. No formato circular, a tarefa concluída ganha um círculo verde com ✓. A escolha preserva o Markdown e o estado de cada tarefa.
- A seta ao lado de **Lista de tarefas** oferece **Remover caixa de tarefa**, inclusive para caixas pendentes. Clique com o botão direito em uma linha para adicionar ou remover sua caixa. Ao clicar dentro de uma seleção, o menu oferece as ações de tarefa para as linhas selecionadas. **Ctrl+Z** restaura o estado anterior das caixas, inclusive a marca de conclusão.
- Para **Organizar linhas…** (**Ctrl+Shift+O**), deixe o cursor no pai ou selecione as linhas desejadas, inclusive intercaladas com Ctrl+clique. Escolha o critério no diálogo. **Mover subitens com a linha** começa marcado. Para reunir tarefas ou mídias, escolha o tipo e se deve aparecer no início ou no fim. **Ctrl+Z** desfaz a organização em um passo.
- **Editar → Apagar linhas em branco…** remove linhas vazias, mesmo com recuo, espaços ou tabulações. Mantém os itens com marcador ou caixa de tarefa e conserva as linhas vizinhas separadas, com seus recuos. A janela mostra quantas notas serão examinadas. Você pode escolher a nota atual, as notas diretamente no caderno dela, as notas selecionadas na árvore ou uma combinação de notas e cadernos. [Veja como escolher o alcance e desfazer a limpeza](lists.pt-BR.md#apagar-linhas-em-branco).
- Com o cursor na nota e sem seleção, o mesmo comando oferece **Linhas da nota inteira** e **Títulos da nota inteira**. Em um título pai, escolha **Subtítulos do título atual** para ordenar as seções abaixo dele, com seus textos e mídias. **Data no texto** usa a primeira data válida da linha ou do título (por exemplo, `15/03/2026` ou `2026-03-15`).
- Por padrão, a caixa ocupa o lugar do bullet e o texto conserva seu recuo. Aplicar um bullet a uma tarefa troca a caixa pelo bullet. Nas listas numeradas, o número fica na posição original. A caixa entra onde começava o texto e só o texto daquela linha avança. Em **Ferramentas → Preferências → Substituir pela caixa de tarefa**, você pode escolher **Somente bullets**, **Bullets e numerais** ou **Nenhum**. Quando o numeral é ocultado, a tarefa continua contando.
- Para trabalhar com várias linhas, selecione um intervalo ou acrescente trechos com **Ctrl+arraste**. Acione **Lista de tarefas** para acrescentar caixas nas linhas que ainda precisam delas. As tarefas já concluídas conservam sua marcação. Com caixas em todas as linhas selecionadas, o próximo acionamento conclui as pendentes. Quando todas estão concluídas, o botão remove as caixas.
- Digite `- [ ]` ou `- []` e aperte **Espaço** para criar uma tarefa pendente. Use `- [x]` e **Espaço** para uma concluída. Se a linha já tem um bullet, basta digitar `[ ]`, `[]` ou `[x]` e **Espaço** no início do texto. Em um parágrafo comum, `[]` permanece literal e os atalhos `[ ]` e `[x]` continuam disponíveis.
- Uma tarefa numerada conserva seu número. Digitar `- ` em um item com número e caixa os substitui por um bullet. Em uma tarefa, digitar `1. ` continua a numeração do item anterior no mesmo nível. Quando marcador e caixa estão visíveis, clique entre eles ou pressione **←** no início do texto. **Backspace** apaga o elemento à esquerda, **Delete** apaga o da direita e **Esc** volta ao texto.

### Tabelas

- Para criar uma tabela, clique em **Inserir tabela** na barra ou clique com o botão direito no ponto da nota onde ela deve entrar. Escolha quantas linhas e colunas usar, a partir de **1 × 1**, e se a primeira linha será um cabeçalho. Dentro da tabela, o mesmo botão e o menu do botão direito permitem acrescentar ou excluir linhas e colunas.
- Para [converter blocos da nota em tabela](tables.pt-BR.md#converter-blocos-da-nota-em-tabela), clique com o botão direito no marcador ou no texto da linha que tem subitens e escolha **Converter em tabela…**. Para reunir blocos distantes, clique no primeiro título e use **Ctrl+clique** ou **Ctrl+arraste** nos demais. Cada bloco vira uma coluna com o título no topo e os itens na célula de baixo. Confira a prévia pelo menu de contexto ou em **Editar** e escolha **Converter** ou **Criar cópia**.
- Dentro de uma célula, **Ctrl+T** seleciona a linha de texto atual. O segundo toque inclui todas as linhas da célula, independentemente dos recuos. Os próximos toques selecionam a célula como parte da grade, a linha da tabela, a tabela e a nota inteira. Com uma única linha de texto, o segundo toque já seleciona a célula. Em uma célula vazia, o primeiro toque seleciona a célula. **Ctrl+Shift+T** começa diretamente pela célula e segue pela coluna, tabela e nota.
- Para [alinhar o conteúdo das células](tables.pt-BR.md#alinhamento-das-células), use **Ctrl+Shift+L** (esquerda), **Ctrl+Shift+E** (centro) ou **Ctrl+Shift+R** (direita). O comando vale para a célula do cursor ou para as células selecionadas. Se você selecionar texto, o alinhamento se aplica aos parágrafos e às listas que a seleção alcança. Cada lista se move inteira, com marcadores, caixas de tarefa e subitens. A barra e o menu do botão direito também oferecem **Padrão**.
- A posição vertical do conteúdo pode ser combinada com qualquer alinhamento horizontal. Pelo botão direito, escolha **Alinhar ao topo**, **Centralizar verticalmente** ou **Alinhar à base**. Em **Bordas e orientação…** você também pode girar o texto para os dois lados e escolher os separadores visíveis.
- Para centralizar um título em várias colunas ou linhas, selecione células consecutivas com no máximo uma preenchida e escolha [**Agrupar visualmente**](tables.pt-BR.md#agrupar-visualmente). Para separar as mesclas de uma tabela antiga ou importada, confira a prévia em **Mais ações da tabela → Converter em grade regular…**.
- Para consultar outra tabela, clique com o botão direito nela e escolha [**Copiar link da tabela**](tables.pt-BR.md#links-e-tabelas-internas). Cole o link no texto ou numa célula. Para colocar uma planilha copiada dentro de uma célula, escolha **Colar tabela → Colar como tabela interna**.
- Clique com o botão direito em uma célula ou abra **Opções da tabela** para consultar as dimensões no topo do menu, em **linhas × colunas**.
- Em qualquer célula, **Alt+Delete** exclui a linha e **Alt+Shift+Delete** exclui a coluna. Se você selecionou linhas ou colunas inteiras, o atalho correspondente exclui todas as escolhidas. Por padrão, o ArvoTsuki pede confirmação quando há conteúdo. A última linha e a última coluna ficam protegidas. **Ctrl+Z** desfaz a exclusão.
- Para excluir uma linha vazia, pressione **Delete** duas vezes na célula mais à esquerda. Para excluir uma coluna vazia, pressione **Ctrl+Delete** duas vezes na célula do topo. Os atalhos de dois toques exigem que todas as células da faixa estejam vazias, sem espaços, quebras ou formatação personalizada.
- Dentro da célula, **Enter** desce na mesma coluna e **Tab** avança em ordem de leitura. Na última linha, **Enter** acrescenta outra e mantém a coluna. Na última célula, **Tab** acrescenta uma linha e entra na primeira coluna. **Shift+Tab** volta e, na primeira célula, permite sair pelo início.
- **Shift+Enter** quebra a linha na célula. No fim de um item preenchido, [sugere o próximo marcador](tables.pt-BR.md#listas-dentro-da-célula). Digite, cole texto ou clique no marcador para confirmar. **Esc** dispensa a sugestão. **Ctrl+Shift+Enter** quebra a linha dentro do mesmo item, inclusive no fim do texto.
- **↑/↓** percorrem as linhas visuais e as células da coluna. No topo ou na base da tabela, seguem para o conteúdo vizinho da nota.
- Para recuar uma linha dentro da célula, use **Alt+→** ou **Alt+←**, os botões da barra ou o menu do botão direito. Após **Shift+Enter**, o recuo separa a continuação em um parágrafo próprio. Dentro de uma lista, **Alt+→** pode criar um subitem. Em colunas estreitas, o espaçamento entre níveis se adapta à largura disponível e volta ao normal ao alargar a coluna.
- Em uma célula vazia, **←/→** percorrem a tabela em ordem de leitura. **←** no início da primeira célula e **→** no fim da última saem da tabela, mesmo quando há texto na célula.
- Se a tabela abre ou encerra a nota, as setas mostram um cursor provisório nessa extremidade. Digite, cole texto, pressione **Enter** ou comece uma lista com **Ctrl+.** ou **Ctrl+;** para criar o parágrafo. **Esc** ou a seta de volta retorna à célula sem alterar a nota.
- **Alt+Shift+Enter** insere um parágrafo acima da tabela e **Alt+Enter** insere um abaixo. Os dois comandos ficam no topo do menu de uma célula e sempre criam uma linha em branco, mesmo entre duas tabelas ou junto a um parágrafo vazio.
- Clique com o botão direito em uma célula e escolha **Ocultar divisórias entre linhas** ou **Ocultar divisórias entre colunas**. Cada opção vale para a tabela inteira. Você pode combinar as duas e restaurar cada direção com **Mostrar divisórias**. O contorno externo continua visível e as bordas personalizadas ficam guardadas.
- Na tabela, **Ctrl+Home** vai ao início da primeira célula e **Ctrl+End** ao fim da última. Repita o atalho nesse ponto para chegar ao início ou ao fim da nota. **Alt+Home** e **Alt+End** percorrem apenas a linha atual.
- Na borda superior ou esquerda da tabela, o ponteiro vira uma seta. Clique para selecionar a coluna ou linha. Se ela for a única selecionada, outro clique simples na mesma seta a desmarca. Use **Ctrl+clique** para combinar linhas e colunas ou retirar uma delas, inclusive após selecionar células, linhas ou colunas com **Ctrl+T** ou **Ctrl+Shift+T**. Ao retirar uma faixa, as células escolhidas separadamente ou cobertas por outra faixa continuam selecionadas.
- Um clique duplo na seta seleciona colunas ou linhas alternadas, incluindo a que você clicou. Repita o clique duplo para voltar à seleção individual. Clique no canto superior esquerdo para selecionar a tabela inteira. Também é possível arrastar a partir de uma célula. Cruze a primeira divisória para cima ou para baixo para selecionar linhas, ou para os lados para selecionar colunas.
- Use **Ctrl+duplo clique** para acrescentar linhas ou colunas alternadas à seleção. Repita o gesto para retirar o grupo completo. **Ctrl+Z** desfaz cada gesto de seleção da tabela. **Ctrl+Y** ou **Ctrl+Shift+Z** o refaz.
- Com células selecionadas, pressione **Ctrl+I** ou clique com o botão direito na seleção e escolha **Inverter seleção**. O comando desmarca essas células e seleciona todas as outras da mesma tabela, inclusive no cabeçalho. Se todas já estavam selecionadas, a seleção é desfeita. **Ctrl+Z** a recupera. Com o cursor no texto ou um trecho de texto selecionado, **Ctrl+I** continua alternando o itálico.
- Para unir tabelas, use **Ctrl+clique** no canto superior esquerdo de cada uma, na ordem desejada. Confira os números abaixo das tabelas e clique com o botão direito em qualquer uma das selecionadas. Escolha **Mesclar uma abaixo da outra** ou **Mesclar lado a lado**. O resultado fica no lugar da primeira escolhida. **Ctrl+Z** desfaz a mesclagem em um passo.
- A coluna automática começa com 128 px quando há espaço e cresce conforme o texto chega à margem, até 384 px ou o limite da nota. A quebra automática é apenas visual. O ajuste manual permite larguras de 36 a 4.096 px.
- Para [igualar medidas](tables.pt-BR.md#igualar-medidas-e-restaurar-o-tamanho-automático), clique com o botão direito na célula de referência e escolha **Usar esta largura em todas as colunas** ou **Usar esta altura em todas as linhas**. Para limitar o ajuste, selecione antes as colunas ou linhas desejadas. **Restaurar tamanho automático da tabela** volta a ajustar a tabela inteira ao conteúdo.
- **Ctrl+Enter** insere uma linha abaixo. **Alt+Shift+←/→** insere uma coluna do lado escolhido. No menu de uma célula, **Inserir linhas…** e **Inserir colunas…** permitem escolher quantidade, posição e medidas. **Ctrl+Z** desfaz o lote inteiro. **Ctrl+V** recebe tabelas copiadas como HTML ou Markdown.
- Os botões **+** à direita e abaixo da tabela acrescentam uma coluna ou linha no fim. Use **Shift+clique** para inserir depois da célula ativa ou **Alt+clique** para inserir antes. O botão direito mostra as três opções. Sem uma célula de referência nessa tabela, os botões aparecem ao passar o ponteiro sobre ela e os cliques sempre acrescentam no fim. Para ocultar os dois, desmarque **Mostrar botões para adicionar linhas e colunas** nas **Preferências**.
- Arraste a borda direita de uma célula para ajustar a largura da coluna e a inferior para ajustar a altura mínima da linha. Para alterar várias com um só arraste, use **Selecionar linhas ou colunas…** e escolha todas, intercaladas ou por intervalo. Abra **Mais ações da tabela** para definir medidas, preencher, ordenar e subdividir.
- Para [criar uma cópia abaixo da tabela](tables.pt-BR.md#criar-uma-cópia-abaixo-da-tabela), clique com o botão direito em uma célula selecionada e escolha **Criar tabela a partir da seleção…**. Para copiar as demais células, use **Inverter seleção** antes de abrir a janela. Em **Tamanho da grade**, escolha **Adaptar às células copiadas**, **Compactar à esquerda** ou **Manter todas as linhas e colunas**. Confira a prévia antes de criar.
- Com células selecionadas, **Delete** ou **Apagar conteúdo das células** esvazia a seleção e preserva a grade e a área de transferência. **Ctrl+Z** restaura o conteúdo. Se você usou **Selecionar tabela** ou clicou no canto superior esquerdo, **Delete** exclui a tabela inteira. Para apenas esvaziá-la, use **Apagar conteúdo das células**.
- O editor pede confirmação para excluir tabelas, linhas e colunas com conteúdo. Essa proteção pode ser desligada em **Ferramentas → Preferências → Confirmação de exclusões**. Para remover a última linha ou coluna, use **Excluir tabela**.
- Em **Editar → [Localizar células…](tables.pt-BR.md#localizar-células-por-texto)**, procure parte do texto ou o texto exato nas tabelas da nota. Para pesquisar em uma só tabela, abra o mesmo comando com o botão direito em uma célula. Você pode copiar os resultados como tabela, coluna, linha ou texto em linhas. Limpar o conteúdo ou excluir linhas e colunas pela busca sempre exige confirmação. **Ctrl+Z** desfaz o lote inteiro.
- Clique numa célula ou selecione várias e abra **Fundo da tabela…** na barra de ferramentas ou pelo botão direito. Você pode preencher a seleção, a linha, a coluna, a tabela inteira ou só o cabeçalho. Os modelos de linhas alternadas, colunas alternadas e xadrez usam duas cores à sua escolha. A prévia mostra o padrão antes de aplicar. **Remover cor** limpa o fundo no alcance escolhido.
- **Ctrl+C** copia o texto selecionado ou, se houver apenas o cursor, todo o conteúdo da célula. Com células selecionadas, copia os blocos em ordem de leitura, um abaixo do outro, com formatação, recuos e marcadores. Para manter os recuos e retirar os símbolos de lista, a numeração e as caixas de tarefa, use **Copiar conteúdo sem marcadores**.
- Para levar a grade junto, escolha **Copiar seleção como tabela** no menu do botão direito. **Copiar tabela inteira** também está disponível no ícone de duas folhas que aparece ao manter o ponteiro sobre a tabela por meio segundo. Se selecionar a tabela pelo canto superior esquerdo, **Ctrl+C** copia a grade inteira.
- Tabelas podem acompanhar o recuo da linha onde são coladas. Para deslocar uma tabela existente, escolha **Selecionar tabela** no menu do botão direito e pressione **Tab** ou **Shift+Tab**. Clique em uma célula para voltar à navegação entre células.

### Mover blocos e colar tabelas

Selecione as linhas que deseja mover e arraste a alça de quatro setas. A guia mostra onde o grupo vai ficar. No exemplo, **Saída fotográfica** sobe junto com seus dois subitens. **Ctrl+Z** desfaz o movimento inteiro.

Você pode soltar uma seção recolhida, um objeto ou uma seleção de linhas no espaço livre até a margem inferior da nota. O editor aproveita as linhas existentes e cria apenas as que faltam ao soltar. Com **Alt+↓**, cada passo além da última linha insere uma linha vazia acima do bloco. Se você expandir a seção nesse ponto, a nota cresce para acomodar o conteúdo.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/move-list.pt-BR.png">
  <img src="media/move-list.pt-BR.gif" alt="Saída fotográfica e seus dois subitens passam para antes de Análise das fotos e voltam à posição anterior ao desfazer.">
</picture>

- Para mover uma tabela, imagem, vídeo ou áudio, clique com o botão direito e use **Selecionar tabela** ou **Selecionar mídia**. **Alt+↑/↓** move o elemento para cima ou para baixo na nota. **Alt+←/→** diminui ou aumenta o recuo. Isso vale também para GIFs e WebPs animados, anexados ou por link. Se uma imagem estiver no meio de uma frase, a linha inteira se move com ela.
- Com a mídia selecionada no editor, **Tab** aumenta o recuo da linha e **Shift+Tab** o reduz. Clique na imagem de um GIF ou WebP, na legenda da animação ou no título de um vídeo local ou PDF para selecionar o cartão. Selecione várias linhas para ajustar o recuo em conjunto.
- Com o foco nos controles do player ou do leitor de PDF, **Tab** e **Shift+Tab** percorrem os controles. Se chegar à imagem de uma animação pelo teclado, continue usando essas teclas para navegar. Ao voltar ao editor, elas ajustam o recuo da seleção.
- Pelo mouse, pare o ponteiro sobre o objeto ou uma seleção de várias linhas e arraste a alça de quatro setas que aparece no alto à direita. O retângulo mostra o recuo e a linha com dois círculos indica o local de inserção. Use a roda ou mantenha o ponteiro na borda para rolar. Soltar confirma o destino permitido mais próximo, mesmo fora da nota. **Esc** cancela e **Ctrl+Z** desfaz o arraste completo. Para ocultar a alça, desmarque **Mostrar alças para mover blocos na nota** em **Ferramentas → Preferências**. [Movimentação pelo mouse](lists.pt-BR.md#movimentação-pelo-mouse)
- Use **Ctrl+clique** para selecionar PDFs, imagens e vídeos que ocupam linhas inteiras consecutivas e arraste pela alça **Mover seleção**. Se pular uma linha, use **Alt+↑** ou **Alt+↓** para mover só as linhas escolhidas. Para incluir tudo entre os objetos, clique no primeiro e use **Shift+clique** no último.
- Clique com o botão direito na alça para **Desfazer último movimento**. Após vários arrastes consecutivos do mesmo bloco, **Voltar à posição original** também fica disponível. Outra edição na nota encerra essa sequência. Se você limpar uma seleção com **Esc**, **Ctrl+Z** recupera a seleção e permite acessar o menu de novo.
- Ao colar uma tabela de um site, de uma planilha ou do Joplin, o ArvoTsuki aproveita as dimensões e as cores de fundo que vierem na cópia. Uma célula pode ter cor própria sobre o fundo de uma linha ou coluna. Tabelas largas são ajustadas ao espaço disponível na nota, preservando as proporções informadas. Em uma tabela Markdown simples, a largura acompanha o conteúdo, por isso uma descrição longa pode ocupar mais espaço que uma coluna de códigos. Você pode ajustar as divisórias depois de colar.
- Ao copiar uma grade, **Ctrl+V** cola uma tabela. Clique com o botão direito na nota e abra **Colar tabela** para reunir as células preenchidas em uma única coluna ou linha. Para colar como texto, escolha tabulação, travessão, uma célula por linha, lista hierárquica ou rótulos. Em **Personalizar…**, confira a prévia e escolha separadores, ordem de leitura e formatação. Essas escolhas valem apenas para a colagem personalizada.
- No Obsidian, você pode copiar a tabela renderizada ou as linhas de Markdown com barras verticais. Em PDFs com texto selecionável, tente **Ctrl+V**. Se o leitor copiar as colunas como texto alinhado por espaços, escolha **Colar tabela → Colar como tabela** e confira a contagem de linhas e colunas antes de inserir. **Converter texto em tabela…** abre o mesmo campo vazio. Uma cópia que contenha apenas uma imagem precisa de reconhecimento de texto para produzir células editáveis.

### Imagens, áudios e vídeos

- Cole uma captura de tela ou selecione, cole ou arraste vários arquivos de imagem para a nota. O ArvoTsuki guarda cada anexo no formato original (PNG, JPEG, GIF, WebP ou SVG). Também aceita caminhos de arquivo e endereços diretos de imagem. Para um endereço sem extensão, use **Mais formatação → Imagem por endereço…**.
- Em **Ferramentas → Preferências → Imagens, vídeos e áudios**, escolha como exibir GIFs e WebPs anexados. As animações começam automaticamente por padrão. Você também pode escolher uma miniatura com botão de reprodução ou mostrar o nome do arquivo.
- Ao colar um link direto de GIF, WebP, PNG ou JPEG na nota, clique em **Mostrar imagem** ou **Reproduzir** para carregar a imagem do site. Os links `.gifv` do CDN de imagens do Tumblr também são aceitos. Em **Links diretos de imagens**, você pode habilitar o carregamento automático ou mostrar só o link.
- Para ver o formato e as dimensões originais abaixo da imagem ao selecioná-la, ative **Mostrar informações da imagem selecionada** em **Ferramentas → Preferências → Imagens, vídeos e áudios**. A opção começa desativada.
- Para [encontrar o mesmo anexo em outras partes da biblioteca](#onde-aparecem-as-mídias-locais), clique no número que aparece no canto da imagem ou depois do nome do vídeo ou áudio.
- Para reproduzir vídeos **MP4, WebM e MKV** ou áudios **MP3 e M4A**, cole os arquivos ou os links diretos na nota. Você também pode arrastar vários arquivos ou usar **Mais formatação → Inserir áudio ou vídeo…**. Cada anexo fica disponível offline. Nos cartões da web, **Reproduzir** carrega o arquivo do site.
- Em **Ferramentas → Preferências → Arquivos de áudio e vídeo**, escolha o comportamento dos anexos e o dos links. Ambos começam em **reprodução ao clicar**. No automático, o primeiro item com essa opção começa a tocar ao abrir a nota. Você também pode mostrar o arquivo ou o link pelo nome. A reprodução depende dos codecs das faixas do arquivo. Se uma faixa for incompatível, use **Salvar arquivo** para abrir a cópia em outro reprodutor ou **Abrir link** para acessar a origem.
- Nessa seção, **Mostrar miniaturas de vídeos anexados** vem ativada. Clique na miniatura para reproduzir. Ative **Carregar miniaturas de vídeos por link** para buscar um quadro do site quando o cartão estiver visível.
- Para continuar assistindo enquanto move um vídeo, clique no nome ou no espaço livre do rodapé cinza. Use **Alt+↑/↓** para movimentar o cartão e **Alt+←/→** para mudar o recuo. Com o foco no vídeo, **←/→** continua avançando ou retrocedendo na reprodução.

### Sites e documentos

- Para navegar dentro da nota, cole o endereço de um site, clique com o botão direito no link e escolha **Abrir site na nota**. Use a barra do cartão para voltar, avançar, recarregar, retornar ao endereço original ou digitar outra URL e pressionar **Enter**. Para ampliar, clique com o botão direito dentro do site e escolha **Tela cheia**. **Esc** volta à nota.
- Ao sair da tela cheia de um site ou PDF, a nota volta à posição anterior se o cartão inteiro já estava visível. Se parte dele estava fora da vista, o ArvoTsuki centraliza o cartão. Se ele for mais alto que a área disponível, a nota mostra o cabeçalho no alto. O mesmo vale ao restaurar um PDF que ocupava toda a nota.
- A navegação é temporária. Para guardar a página atual como novo destino do cartão, abra **…** ao lado de **Ir** ou clique com o botão direito na barra de endereço ou na página. Escolha **Atualizar link original…**, confira os dois endereços e confirme em **Atualizar link**. A opção aparece quando a página visitada tem um endereço diferente do salvo, inclusive em tela cheia. O título personalizado é mantido. **Ctrl+Z** desfaz a atualização na nota.
- Para digitar outro endereço ou mudar o título, clique com o botão direito no cabeçalho do cartão e escolha **Editar link original…**. **Mostrar como link** substitui o cartão pelo link salvo. Ao reabrir a nota, clique em **Abrir site na nota** para carregar a página novamente.
- No tamanho automático, o cartão de site recolhido ocupa até 560 px e o site aberto usa a largura disponível. Para escolher uma largura sem carregar o site, arraste a alça da direita ou use **Redimensionar → Tamanho do objeto…**. **Restaurar tamanho automático** recupera as medidas padrão.
- Ao reduzir o cartão recolhido, a alça para quando os botões chegam junto ao endereço. O limite considera o texto e o contador de links. Endereços longos podem aparecer com reticências. Passe o ponteiro sobre o título para ler o endereço completo. Em notas estreitas, alguns botões viram ícones para manter tudo na mesma linha. O site aberto continua usando a largura escolhida para a navegação.
- Clique com o botão direito em um site ou PDF e escolha **Redimensionar → Reduzir largura à metade**. O ajuste reduz a largura e a altura da prévia pela metade, respeitando o tamanho mínimo. Você pode definir o tamanho com o cartão recolhido, antes de carregar o conteúdo. A indicação **50%** identifica essa escolha. Ela vale só para aquele cartão e volta a valer ao sair da tela cheia. Para desfazer a redução, escolha **Redimensionar → Restaurar largura total**. Se usar o submenu em tela cheia, o ArvoTsuki volta à nota para ajustar a prévia.
- Em **Ferramentas → Preferências → Incorporação ao colar links**, escolha como tratar um endereço colado sozinho. Sites começam como links e links diretos de PDF viram cartões. Ao ativar a incorporação de sites, a página carrega assim que você cola o link. Em **Opções da nota → Incorporação de sites e PDFs…**, cada formato pode seguir o padrão, ser incorporado ou ficar como link só nessa nota. Você ainda pode incorporar manualmente um PDF pelo botão direito em **Exibir documento na nota**.
- Para ler um documento na nota, use [**Inserir arquivos… → Copiar para a biblioteca**](#inserir-arquivos-na-nota). Você também pode colar ou arrastar o arquivo com a regra de cópia ativa ou colar um link da web em sua própria linha. No cartão, clique em **Abrir PDF na nota**, **Abrir Markdown na nota** ou **Abrir TXT na nota**. O leitor de PDF tem controles de página e **Tela cheia**. Você pode [editar Markdown diretamente no cartão](#editar-um-arquivo-markdown), inclusive em arquivos locais vinculados. A prévia de TXT preserva os espaços e as quebras de linha. Cada formato vem habilitado em **Ferramentas → Preferências → Documentos na nota**. Um link da web só carrega o documento quando você abre a prévia ou pede uma cópia.
- Para abrir um documento ou uma mídia em outro aplicativo, clique no cartão com o botão direito e escolha **Abrir no aplicativo padrão**. A opção vem ligada em **Ferramentas → Preferências → Imagens, vídeos e áudios**. Para imagens e documentos, o ArvoTsuki entrega uma cópia temporária para leitura. Se quiser editar, use **Salvar como** no outro aplicativo. Áudios e vídeos anexados abrem diretamente do disco. Para conservar um link de documento offline, escolha **Guardar cópia na nota**.
- Quando o reprodutor reconhece só o som de um MKV ou não consegue decodificar o vídeo, o ArvoTsuki usa o FFmpeg disponível no sistema para preparar uma versão temporária com imagem e som. O anexo original é preservado. A preparação de vídeos longos pode levar alguns minutos.
- Áudios e vídeos em arquivo ou por link vêm com **Repetir em loop** ativado. Para mudar a repetição de um item, clique nele com o botão direito. **Remover** retira da nota a ocorrência clicada. Se ela fizer parte de uma seleção de mídias, o comando remove as mídias da seleção e preserva o texto entre elas. Os arquivos anexados continuam na biblioteca.

### Selecionar, copiar e excluir objetos

- Em **Ferramentas → Preferências → Confirmação de exclusões**, as proteções para mídias e documentos e para tabelas com conteúdo vêm ativadas e podem ser ajustadas separadamente. **Remover**, **Delete** e **Backspace** pedem uma única confirmação por operação se alguma proteção aplicável estiver ativa. O aviso informa a quantidade por tipo. **Esc** cancela. **Ctrl+X** recorta diretamente.
- Ao remover uma mídia ou um documento, você pode marcar **Não perguntar novamente ao remover um único item**. A escolha só é salva ao clicar em **Remover**. Seleções com texto ou vários itens continuam pedindo confirmação. Para voltar a ver o aviso, ative **Confirmar também a remoção de um único item** em **Confirmação de exclusões**.
- Se a remoção ocorrer sem pergunta, o rodapé oferece **Desfazer** por seis segundos, até a próxima edição ou troca de nota. **Ctrl+Z** desfaz a operação inteira mesmo depois que o aviso desaparece.
- Para escolher objetos separados, use **Ctrl+clique** (**Cmd+clique** no macOS) em cada imagem ou cartão. Repita para retirar um item. **Shift+clique** estende a seleção até o objeto clicado e inclui o texto entre eles. Um contorno identifica cada objeto selecionado.
- Na seta da contagem, escolha **Copiar objetos selecionados para nota…** ou **Mover objetos selecionados para nota…**. Pesquise a nota de destino e confirme para acrescentar os objetos ao final dela, na ordem em que aparecem na origem. Se o intervalo incluir texto, desmarque **Incluir também as linhas selecionadas** para levar só os objetos. Copiar preserva a seleção. Mover remove os itens da origem depois de salvar o destino. Cada nota mantém seu próprio histórico.
- Para selecionar um vídeo sem alterar a reprodução, use **Ctrl+clique** na imagem do vídeo ou clique no rodapé. Os cliques de seleção também funcionam nas miniaturas, em GIFs e em prévias de PDF e TXT, sem abrir, recolher ou retomar a mídia. Em sites, use o cabeçalho quando o foco estiver dentro da página. Imagens com hiperlink conservam o atalho **Ctrl+clique** para abrir o destino.
- Para mudar várias mídias de uma vez, clique com o botão direito dentro da seleção. **Ativar loop na seleção** e **Desativar loop na seleção** atingem os áudios e vídeos. Em **Exibição na nota…**, escolha como exibir as imagens e mídias compatíveis ou volte às preferências do aplicativo. A escolha fica salva nas ocorrências selecionadas. **Ctrl+Z** desfaz toda a alteração de uma vez.
- Os links de mídia guardam o endereço por padrão. Use **Guardar cópia na nota** no cartão para abrir a mídia mesmo sem internet. O menu do botão direito permite abrir ou copiar o endereço original, inclusive depois de guardar a cópia. Se uma nota antiga já tem um link direto sozinho em um parágrafo, use **Exibir mídia na nota** no menu do link para transformá-lo em cartão.
- Para anexar imagens, áudios e vídeos juntos, clique com o botão direito no ponto da nota e escolha [**Inserir arquivos…**](#inserir-arquivos-na-nota). Você pode copiar o lote para a biblioteca, vincular os originais ou aplicar as regras de cada extensão.
- Para trazer um diagrama de uma conversa, selecione a figura junto com o texto no navegador e copie. O ArvoTsuki pode importar o SVG incluído no HTML. Quando a cópia de um painel contém só o texto, use **Copiar imagem** no navegador ou arraste o arquivo para a nota.
- Para trazer a conversa inteira, ative **Importar conversas salvas em HTML** em **Ferramentas → Preferências**. No navegador, abra as mensagens e os painéis que deseja guardar. No Firefox, pressione **Ctrl+S**, escolha **Página da web, completa** e conserve a pasta auxiliar ao lado do HTML. Na nota de destino, escolha **Arquivo → Inserir conversa de arquivo HTML…**. As mensagens presentes no arquivo entram em ordem na posição do cursor, com tabelas, links e diagramas disponíveis. **Ctrl+Z** desfaz a inserção. [Salvar uma página no Firefox](https://support.mozilla.org/pt-BR/kb/como-salvar-uma-pagina-web)
- Clique em uma imagem e pressione **Ctrl+C** para colar os pixels em um editor de imagens, na resolução original e com transparência. Ao colar de volta no ArvoTsuki, a imagem conserva o tamanho escolhido para a nota e seu hiperlink. Para colar o arquivo original em uma pasta, use o botão direito e escolha **Copiar arquivo de imagem**. **Salvar imagem como…** permite escolher o nome e a pasta de destino.
- Para copiar uma nota do Joplin, selecione o conteúdo e use **Ctrl+C** no Joplin e **Ctrl+V** no ArvoTsuki. A colagem aceita texto formatado e Markdown, mantém as listas e copia as imagens disponíveis no perfil local ativo do Joplin. **Ctrl+Shift+V** cola como texto simples.

### Redimensionar imagens e outros objetos

- Clique em uma imagem ou passe o ponteiro sobre um vídeo, uma miniatura de vídeo, um PDF aberto ou um site aberto. Arraste a alça da direita para ajustar a largura, a de baixo para a altura ou a do canto inferior direito para as duas dimensões. Imagens e vídeos mantêm a proporção. Em PDFs e sites, cada eixo da área de navegação é independente. **Esc** cancela o arraste e **Ctrl+Z** desfaz o ajuste em um passo.
- O lado maior de uma imagem pode ser reduzido até 64 px. Ícones originalmente menores conservam o tamanho natural. As miniaturas de vídeo permitem larguras a partir de 128 px. Ao abrir o vídeo, a largura mínima passa a 240 px para arquivos e 360 px para o YouTube. Ao recolher, a miniatura volta ao tamanho escolhido. A área de navegação de PDFs e sites abertos tem tamanho mínimo de 320 × 240 px. As medidas usam o zoom de 100% da nota como referência.
- Clique com o botão direito em uma imagem, vídeo, site ou PDF e escolha **Redimensionar → Tamanho do objeto…**. Digite a largura ou a altura em pixels ou use uma porcentagem da largura disponível naquele ponto da nota. Há atalhos de **50%**, **75%** e **100%**, além de **25%** para imagens, inclusive GIFs e WebPs. Os campos indicam a unidade e, quando possível, mostram uma estimativa da outra medida para imagens e vídeos. Para sites e PDFs, as medidas ajustam a área de visualização e o zoom interno é independente.
- No painel, **Restaurar tamanho automático** limpa os campos. Escolha **Aplicar** para confirmar ou **Cancelar** para conservar o ajuste anterior. Cada ocorrência guarda o próprio tamanho e preserva o arquivo original.
- Para reduzir uma imagem, GIF ou vídeo, inclusive do YouTube, clique com o botão direito e escolha **Redimensionar → Reduzir largura à metade**. A altura acompanha a largura. A cada uso, o ArvoTsuki divide a largura exibida por dois, respeitando o mínimo. Se a mídia estiver no mínimo ou sem uma prévia que permita medir a largura, a opção fica desativada. Para usar uma fração da largura da nota, escolha **Tamanho do objeto…** e defina a porcentagem.
- Em **Redimensionar**, cada opção de maior medida vem seguida da opção de menor medida. Por exemplo, **Ajustar este objeto à menor largura da nota** altera só o objeto clicado. A referência é a maior ou a menor largura ou altura exibida entre os objetos compatíveis, descontando o zoom da nota e as legendas. A ação fica desativada se o objeto já tem a medida desejada ou atingiu o limite de tamanho.
- **Aplicar esta largura aos demais objetos da nota** ou **Aplicar esta altura aos demais objetos da nota** usa o objeto clicado como modelo e conserva suas medidas. Mesmo que o modelo use uma porcentagem, os demais recebem a medida exibida em pixels.
- Para ajustar objetos distantes sem rolar a nota, clique na seta da contagem ao lado das abas e escolha **Redimensionar**. O comando aparece em modo de edição quando a seleção inclui pelo menos dois objetos compatíveis. Por exemplo, ao selecionar duas imagens e um áudio, só as imagens mudam de tamanho.
- O botão direito sobre a seleção abre o mesmo submenu **Redimensionar**. Use **Ajustar à menor altura desta seleção** para tomar como referência apenas os objetos selecionados. Quem já tem a medida escolhida conserva seu ajuste original, inclusive em caso de empate. Clicar com o botão direito em um objeto fora da seleção abre as opções individuais dele.
- Em **Redimensionar → Tamanho dos objetos…**, escolha uma largura em pixels ou porcentagem, ou uma altura em pixels. O painel começa com os campos vazios. **Aplicar** ajusta a seleção inteira em uma operação. Em geral, a porcentagem acompanha a largura disponível no local de cada objeto. O atalho de **25%** aparece quando todos os objetos selecionados são imagens.
- Selecione imagens em linhas com recuos diferentes e escolha **75%**. A opção **Fixar a mesma largura para todas as imagens** mostra a medida em pixels. O cálculo parte de 75% da linha mais larga e reduz a medida se for preciso para caber em todas. Os recuos e as proporções das imagens ficam intactos. A opção vem marcada quando as imagens já têm a mesma largura visível e nenhuma usa porcentagem. Desmarque para que cada imagem acompanhe a largura da própria linha. Em tabelas, a porcentagem continua relativa ao espaço de cada célula.
- Os ajustes em lote respeitam os limites de cada tipo e o espaço disponível. Imagens, GIFs, WebPs, vídeos e YouTube conservam a proporção. Sites e PDFs mantêm o outro eixo da área de visualização. Cartões recolhidos podem receber medidas e só servem de referência quando há uma prévia que permita medi-los. Áudios, documentos de texto e o texto intercalado ficam intactos.
- Abra **Redimensionar** com o ponteiro, com um clique ou com **→**. **Esc** ou **←** volta ao menu anterior. Pelo menu, **Restaurar tamanho automático** tem efeito imediato. Após um ajuste em lote, o rodapé informa quantos objetos mudaram e oferece **Desfazer** por alguns segundos. **Ctrl+Z** desfaz o lote de uma vez.
- Em **Mais formatação → Tamanho dos objetos**, marque os tipos que deseja ajustar e escolha a menor ou a maior largura ou altura exibida. As legendas e os cartões de sites e PDFs recolhidos ficam fora da medição. O cartão de site já mostra a largura escolhida enquanto está recolhido. A altura da navegação e as medidas da prévia de PDF aparecem ao abrir. **Tamanho das imagens** e **Tamanho dos vídeos** são atalhos para esses grupos. O segundo inclui vídeos em arquivo, links diretos de vídeo e cartões do YouTube. **Restaurar tamanho automático** remove as medidas escolhidas.
- Em **Aplicar em outras notas…**, a referência de tamanho considera toda a seleção, inclusive notas fechadas. Nessas notas, o ArvoTsuki usa as dimensões salvas dos sites e PDFs sem abrir o conteúdo. Depois de aplicar tamanhos ou mudar maiúsculas e minúsculas em lote, o aviso oferece **Desfazer alteração em lote**. Se uma nota recebeu outra edição depois, o aviso identifica o conflito e preserva essa edição.

### YouTube e reprodução de mídias

**Novos vídeos e Shorts.** Se você colar um link ou inserir um cartão sem título, o ArvoTsuki consulta o YouTube uma vez por vídeo nessa inserção. Ele envia o identificador do vídeo e guarda o nome na nota. Reabrir a nota ou pesquisar não repete a consulta. Para desligar a busca automática, desmarque **Buscar o título no YouTube ao inserir um vídeo** em **Ferramentas → Preferências → Imagens, vídeos e áudios**.

**Cartões antigos.** Se a faixa cinza ainda mostrar “Vídeo do YouTube”, clique em **Buscar título**. Revise a sugestão e clique em **Salvar**. Para escolher outro nome, mesmo offline, use **⋯ → Editar título…**. **Cancelar** preserva a legenda anterior e **Ctrl+Z** desfaz a edição. Títulos longos aparecem em uma linha com reticências. Passe o ponteiro sobre o título para lê-lo por inteiro.

**Atualizar vários cartões.** Em **Ferramentas → Buscar títulos do YouTube…**, escolha a nota atual, as abas abertas, a biblioteca inteira ou notas e cadernos específicos.

1. Clique em **Localizar cartões**. A lista mostra os nomes atuais, sem consultar o YouTube. Títulos personalizados e notas em modo somente leitura ficam de fora.
2. Desmarque os cartões que quiser manter e clique em **Buscar títulos**. Cada vídeo marcado é consultado uma vez, mesmo que apareça em várias notas.
3. Revise as sugestões e edite os nomes que quiser. Se faltar algum, use **Tentar novamente** ou digite um nome. Você pode dar títulos diferentes a trechos do mesmo vídeo.
4. Clique em **Salvar selecionados** para confirmar ou em **Cancelar** para descartar a prévia. Para reverter o lote salvo, clique em **Desfazer alteração em lote** no aviso de resultado. Se uma nota mudar depois da prévia, o app conserva a versão mais recente e avisa você.

O título fica na nota e vale para aquele cartão. Com **Ctrl+F**, procure uma palavra do título em **Nota atual** ou **Biblioteca inteira**, mesmo sem internet. Para restringir os resultados a vídeos, use **Filtros → Vídeos**.

- Ao colar, um link do YouTube em linha própria vira um cartão com miniatura, inclusive dentro de uma nota copiada. Links no meio de frases continuam clicáveis. Para manter também os links isolados, desative **Mostrar miniatura ao colar links do YouTube** em **Ferramentas → Preferências → Imagens, vídeos e áudios**. Clique no play para assistir na nota. O título e a opção de assistir no YouTube pausam a reprodução local e abrem o vídeo no navegador a partir do segundo atual. **Recolher vídeo** volta à miniatura. Ao voltar a uma nota, o cartão que você deixou aberto reaparece expandido no ponto salvo.
- Se o link indicar **3:11**, o cartão começa nesse instante. Se você parar em **8:25**, a miniatura mostra **Retomar em 8:25**. Clique no play para continuar ou em **Voltar a 3:11** para rever o trecho. A retomada passa a acompanhar a nova reprodução. Ao terminar o vídeo, a próxima abertura volta aos **3:11**. Você pode colar a mesma aula em vários pontos e acompanhar cada trecho separadamente.
- Os cartões do YouTube usam somente a [contagem de links](#links-e-notas-de-rodapé). Em **Citações deste destino**, o endereço inclui o instante de início. Por exemplo, se três cartões do mesmo vídeo começarem em **15 s**, **60 s** e **15 s**, os números serão **2**, **1** e **2**, respectivamente, desde que não haja outras citações desses endereços.
- Abra o menu **⋯** do cartão ou clique com o botão direito na miniatura ou no título e escolha **Editar início…**. Digite o instante em segundos, em `mm:ss` ou em `h:mm:ss`. Por exemplo, `191` e `3:11` indicam o mesmo ponto. Isso também permite corrigir um cartão antigo sem colar o link novamente. **Salvar** atualiza o link na nota e mantém a reprodução atual. Use **Ctrl+Z** para desfazer.
- Para sempre abrir o cartão no instante do link, desmarque **Retomar de onde parei**. Para sempre abrir em **0:00**, escolha **Sempre do início** e salve. Enquanto a retomada estiver desativada, o ArvoTsuki preserva o progresso anterior de cada trecho. Para recomeçar só desta vez, use **Reproduzir do início** ou **Reproduzir a partir de 3:11** no menu do cartão.
- Para guardar vários trechos de um vídeo do YouTube, áudio ou vídeo local ou link direto de mídia, abra **⋯ → Marcar este instante** no cartão. Você também pode clicar com o botão direito na miniatura ou na legenda. O ArvoTsuki registra o tempo exibido ao abrir o menu. Ajuste o instante se quiser, dê um título opcional e clique em **Salvar**. Em GIFs e WebPs animados, você também pode [marcar um quadro pelo número](#marcar-um-quadro-de-gif-ou-webp).
- **⋯ → Marcadores desta mídia** mostra a lista em ordem de tempo. Clique no instante ou no título para reproduzir o trecho. Você pode editar ou excluir cada marcador e, nas mídias da web, copiar o link do trecho. A lista acompanha a mesma mídia em outras notas da biblioteca. Cada [cópia independente de áudio, vídeo ou animação local](#anexos-compartilhados-e-cópias-independentes) tem sua própria lista. Salvar um marcador preserva o início do cartão e a retomada.
- No [leitor lateral de propriedades](header-media.pt-BR.md#vários-marcadores-de-tempo-para-a-mesma-mídia), use **⋯** para acessar a mesma lista, inclusive em episódios do Spotify. Nesse serviço, confira o tempo no player e preencha o campo manualmente. **Marcar instante** no leitor continua definindo a posição de abertura daquela propriedade.
- O tamanho escolhido acompanha o vídeo ao recolher, mover, copiar ou reabrir a nota. Clique com o botão direito no rodapé e escolha **Redimensionar → Restaurar tamanho automático** para recuperar o ajuste automático.
- **Ferramentas → Preferências → Lembrar posição de leitura** vem ativada. Ao voltar à aba ou reabrir a nota, o editor recupera o trecho visível e a rolagem horizontal. Se o topo da nota mostrava parte de um vídeo, o editor volta ao mesmo ponto do cartão quando a miniatura carrega. Rolar ou editar interrompe esse ajuste. Desativar a opção apaga as posições guardadas.
- Em **Exibir → Mídias abertas…** ou no menu **…** ao lado das abas, consulte o total de mídias abertas em todas as abas. A lista agrupa as ocorrências por nota. Clique no título para ir à posição exata. Use a busca e os filtros por tipo, **Em reprodução** ou **Pausadas**. Miniaturas e imagens estáticas ficam de fora.
- **Pausar** mantém vídeos, áudios, YouTube, GIFs e WebPs animados na lista e preserva o ponto da reprodução. Para agir em grupo, use **Pausar selecionadas**, **Pausar outras** ou **Pausar todas**. Os números indicam quantos itens da lista exibida cada ação afeta. Leitores de documentos e sites continuam abertos.
- Clique no triângulo **Retomar** para continuar sem mudar de aba. Quando a reprodução exige voltar à aba de origem, passe o mouse sobre o triângulo para ver **Retomar na nota**. Use essa opção para um YouTube suspenso ou para um vídeo ou animação cuja continuidade esteja desligada. Ao retomar um vídeo do YouTube na nota, o player anterior para enquanto o escolhido carrega. Para apenas localizar o cartão e manter a pausa, clique no título.
- Em **Mídias abertas**, **Carregando…** indica que o YouTube ainda está preparando a reprodução. Você pode pausar durante a espera. Se o YouTube bloquear o início ou o vídeo ficar dez segundos sem avançar, use **Tentar novamente** no cartão ou no painel. A nova tentativa usa o último segundo registrado para aquele cartão. **Som desativado no YouTube** indica que o player está mudo ou com volume zero. Use os controles do próprio vídeo para voltar a ouvir.
- **Retomar selecionadas**, **Retomar outras** e **Retomar todas** mantêm o que já toca e ignoram os itens que exigem voltar à nota. Os comandos em grupo podem retomar várias animações, o último áudio ou vídeo pausado de cada nota e um único YouTube já carregado e pausado, inclusive no player flutuante.
- Na própria nota, **Pausar** congela o quadro de um GIF ou WebP e **Parar** volta à miniatura. Com a continuidade desligada, trocar de aba preserva o quadro em pausa. Para poupar recursos, a atualização dos quadros fica suspensa enquanto a animação está fora da área visível.
- Para controlar uma nota sem mudar de aba, clique na aba com o botão direito e abra **Mídias desta aba**. Escolha **Pausar todas**, **Retomar todas** ou **Fechar todas**. **Ver mídias desta aba…** abre o painel limitado à nota clicada, com a mesma busca, seleção e filtros.
- Use o **×** de uma linha para fechar só aquele item. Marque as mídias que deseja manter e escolha **Fechar outras**, ou use **Fechar selecionadas** para encerrar as marcadas. **Fechar todas** vale apenas para o resultado da busca e do filtro atual. Por exemplo, filtre por **Sites** para fechar apenas os navegadores. Os objetos permanecem na nota, mas fechar um site pode descartar o preenchimento de um formulário. A reprodução automática volta a seguir as preferências na próxima entrada na nota.
- Em **Ferramentas → Preferências → Ao mudar de aba**, escolha separadamente se PDFs e sites continuam abertos e se vídeos, YouTube e animações continuam em reprodução. As cinco opções vêm ativadas. A continuidade dura enquanto a aba da nota estiver aberta. Se desativar a opção correspondente, o ArvoTsuki recolhe o PDF ou site e pausa vídeos ou animações ao sair da aba.
- Para assistir a uma aula do YouTube enquanto escreve em outra nota, abra a segunda nota em uma nova aba. O vídeo passa para um player flutuante. Use **Ir à nota** para voltar ao cartão original ou **Recolher vídeo** para fechar o player. Os vídeos locais continuam tocando na aba de origem. Você pode pausá-los em **Mídias abertas…**.
- **Abrir outra nota na mesma aba** interrompe a reprodução. Ao voltar, o cartão do YouTube reaparece pausado. Nos vídeos locais, clique em reproduzir para continuar do ponto salvo. Se você configurou um arquivo para tocar automaticamente ao abrir a nota, essa escolha continua valendo.
- **Trocar de janela** mantém o YouTube tocando enquanto o sistema considerar o ArvoTsuki visível. Isso pode ocorrer mesmo quando outra janela cobre o aplicativo inteiro. Minimizar mantém os vídeos locais tocando e pausa o YouTube. Ative **Retomar o vídeo ao voltar à aba** para continuar a reprodução do YouTube quando pelo menos metade do player voltar à área visível. A opção também vale ao trocar de aba com o player flutuante desativado. Se você pausou o vídeo, ele continua pausado.
- **YouTube no Windows.** Com o mesmo vídeo em duas abas, **Retomar na nota** pode mostrar a imagem no instante salvo e continuar carregando sem som. Para evitar isso, reproduza o vídeo em uma única aba e use o player flutuante enquanto escreve na outra. Ao minimizar a janela com a retomada automática desligada, o player flutuante pode se recolher.
- **Reproduzir todos os GIFs ao abrir a nota** vem desligado. Quando ligado, inicia GIFs e WebPs animados ao entrar na nota, inclusive os links com reprodução ao clicar. Isso pode acessar os sites de origem. Itens configurados para aparecer apenas como arquivo ou link ficam fechados. Você ainda pode parar cada animação até a próxima entrada na nota. Ao desligar a opção, volta a valer sua escolha de continuidade das animações.

### Editar e mover conteúdo recolhido

Só os [títulos](#títulos-e-listas) permitem recolher uma seção, inclusive os títulos com números ou bullets. Para agrupar vários parágrafos, insira um título acima deles. Listas e parágrafos que tinham recolhimento próprio em notas antigas ficam visíveis, exceto dentro de uma seção recolhida.

As linhas vazias depois do último conteúdo de uma seção ficam visíveis, inclusive no fim da nota. Nas linhas vazias entre dois títulos fechados, pressione **Enter** quantas vezes quiser para deslocar o segundo título para baixo. As linhas vazias entre parágrafos do corpo ficam recolhidas com eles.

- Com o cursor no início do título fechado, **Enter** cria uma linha acima. No fim do título, **Enter** cria uma linha logo depois de todo o conteúdo recolhido.
- O que você escrever fora da seção continuará visível, inclusive ao reabrir a nota. Ao expandir e recolher o título novamente, o editor inclui o texto e os subtítulos até o próximo título de nível igual ou superior. As linhas vazias finais continuam disponíveis.
- Clique abaixo do último título fechado para posicionar o cursor na linha visível mais próxima. Você pode arrastar a seleção de baixo para cima ou de cima para baixo. Ao atravessar uma seção, a seleção inclui o conteúdo oculto sem abrir o título.
- Para arrastar uma seção fechada, selecione o título inteiro e use a alça. Duas guias laranjas delimitam a prévia. A linha mais grossa marca onde soltar. O contador considera só as linhas visíveis. Para levar linhas vazias junto, inclua essas linhas na seleção.
- Você pode soltar o título entre parágrafos ou em uma sequência de linhas vazias. O conteúdo oculto acompanha o título. Ao expandir, ele abre espaço e desloca as linhas seguintes para baixo. O título e o corpo usam a mesma largura de recuo, independentemente do tamanho da fonte.

Se você selecionar o título inteiro de uma seção recolhida ou incluir linhas ocultas na seleção, o editor protege o texto original.

- **Ctrl+C** copia e **Ctrl+X** recorta a seção inteira de uma só vez, sem abri-la. **Ctrl+Z** desfaz o recorte e recupera a seção com os mesmos recolhimentos.
- **Ctrl+V** preserva os títulos e subtítulos abertos ou fechados, inclusive ao colar em outra nota do ArvoTsuki. Ao expandir o título colado, você verá os mesmos subtítulos que estavam visíveis na origem. O texto que já estava abaixo continua visível.
- Em uma linha vazia, o recuo do destino se soma ao de cada linha colada. Os marcadores automáticos se ajustam ao novo nível e os manuais mantêm o estilo escolhido.
- **Delete**, **Backspace** e **Ctrl+V** sobre uma seleção que inclui conteúdo recolhido primeiro abrem a seção e deixam o conteúdo selecionado. A área de transferência permanece intacta. Solte as teclas e repita o comando para apagar ou colar.
- Ao digitar, você abre o conteúdo e insere o texto no início da seleção. O original fica logo depois. **Ctrl+Z** desfaz a digitação.
- Se selecionar só parte do texto do título, digitar, apagar ou recortar afeta apenas os caracteres selecionados. A seção continua fechada.
- Com o cursor no título recolhido, **Alt+↑** ou **Alt+↓** move a seção uma linha visível por vez. Outro título recolhido conta como uma linha. Os itens de lista permanecem com seus subitens ao atravessar o bloco.
- **Tab** e **Alt+→** aumentam o recuo do conjunto. O limite de 16 níveis inclui os subitens ocultos. O espaço disponível para a linha visível pode limitar o recuo antes disso. Ao expandir, o texto oculto se ajusta à largura disponível.

### Títulos e listas

- Na barra, escolha **Título 1** a **Título 6** na seta do controle de estilo. O botão ao lado reaplica a escolha. Em janelas estreitas, passe o mouse sobre a seta para ver o estilo atual. No texto, arraste ou selecione com Shift para incluir um intervalo. Para títulos em linhas separadas, clique na primeira e use Ctrl+clique nas demais.
- Para conferir o nível de um título, clique nele com o botão direito. O nível aparece no topo do menu, inclusive no modo somente leitura.
- Se a seção tiver subtítulos, use **Expandir subtítulos** ou **Recolher subtítulos** logo abaixo do nível. O comando abre o título clicado e ajusta todos os níveis de subtítulos dessa seção. Se você já estiver vendo o resultado de um dos comandos, ele fica desativado.
- No início de um título com número ou bullet, o primeiro **Backspace** retira o marcador e mantém o estilo do título e a coluna do texto. O segundo revela o nível, sem espaço antes do texto, como em `##Plano`. Sem marcador, a prévia aparece no primeiro toque.
- Para mudar de **Título 2** para **Título 3**, acrescente um `#` à prévia e pressione **Espaço**. O limite é de seis sinais. **Esc** ou **Ctrl+Z** cancela a prévia. Cada **Backspace** retira um sinal. Apagar o último transforma o título em **Parágrafo**. Só então **Backspace** reduz o recuo e, na margem, junta o texto à linha anterior.
- Essa sequência vale só para **Backspace**. Escolher um estilo como **Título 1** ou **Parágrafo** mantém o número ou bullet, o recuo e os subitens. Mudar ou retirar o marcador preserva o estilo do texto.
- Clique na seta ao lado de um título para recolher (▾) ou expandir (▸) a seção. A seta permanece sob o ponteiro para que você possa clicar novamente. Perto do fim da nota, o espaço livre abaixo do texto diminui ao rolar para cima. Com a seta em foco, use **Enter** ou **Espaço**. A seção termina antes do próximo título de nível igual ou superior ou no fim da nota. Cada subtítulo mantém seu próprio estado quando você reabre o pai. A busca abre os títulos que contêm o resultado.
- Para usar um [título com número, letra ou bullet](lists.pt-BR.md#títulos-em-listas), digite `1. `, `a. ` ou `- ` no início da linha e aplique **Título 2**, por exemplo. O nível do título determina até onde a seção se estende, inclusive fora da lista. Um H2 recolhe o texto e os subtítulos até o próximo H2 ou H1, com ou sem marcador. Adicionar, trocar ou retirar o marcador mantém a seção fechada.
- Em **Ferramentas → Preferências → [Impedir espaços no início do texto](lists.pt-BR.md#impedir-espaços-no-início-do-texto)**, escolha **Títulos**, **Itens com bullets** ou **Itens com numeração**. As três opções vêm desativadas. Em um título numerado, por exemplo, basta ativar **Títulos** ou **Itens com numeração**. O editor remove os espaços iniciais só nas linhas que você criar, editar, converter ou colar. Abrir e salvar uma nota preserva as linhas anteriores que você não editou.
- Na barra, clique em **Recolher ou expandir títulos**, ao lado do estilo do parágrafo. O painel também está disponível em modo de leitura. **Recolher todos** e **Expandir todos** atuam nos títulos da nota atual, inclusive nos aninhados.
- Para mudar só um nível, clique na linha dele. O painel mostra os níveis com conteúdo recolhível. Se H2 indica **1 / 3**, um dos três H2 está recolhido. Clique em **Recolher** para fechar os três e clique de novo em **Expandir** para abri-los. Se um H2 estiver dentro de um H1 fechado, a mudança ficará visível quando você abrir esse H1. O painel continua aberto até você clicar fora ou pressionar **Esc**.
- Para ajustar vários níveis de uma vez, abra **Exibir → Expandir ou recolher títulos**. **Recolher a partir de H2**, por exemplo, expande os H1 e recolhe os títulos de H2 a H6 que tenham conteúdo. **Expandir todas as seções** revela a nota inteira.
- Em **Ferramentas → Preferências**, **Expandir ou recolher títulos** vem ativada. Desative a opção para mostrar todas as seções e ocultar as setas. Ao reativá-la, as seções que estavam fechadas voltam a se recolher.
- **Mostrar as setas de recolhimento ao passar o mouse** vem ativada. Passe o ponteiro sobre a linha ou dê foco à seta pelo teclado. Quando há texto oculto, a seta **▸** fica visível. Desmarque a opção para ver todas as setas disponíveis.
- As setas dos títulos ficam na mesma coluna junto à margem esquerda da nota, mesmo quando há recuo, número ou bullet. Dentro de uma tabela, cada célula tem sua própria margem. Se o próximo bloco for outro título de nível igual ou superior, o primeiro não terá conteúdo para recolher e ficará sem seta.
- **Ctrl+.** e **Ctrl+;** alternam bullets e numeração na linha do cursor ou nas linhas escolhidas pelo texto. Com **Ctrl+A**, os mesmos atalhos uniformizam a nota conforme o padrão de cada nível.
- Use a seta ao lado do botão de numeração ou de bullets para escolher o marcador da linha do cursor. Para mudar vários juntos, clique primeiro no marcador. Os marcadores de mesmo recuo ficam destacados até o limite do ramo. **Ctrl+clique** em outro grupo para incluí-lo. Use **Tab** ou **Shift+Tab** para ajustar o recuo da seleção. Em **Personalizar Numeração**, escolha as sequências e os bullets padrão de cada nível. [Listas, atalhos e recuo](lists.pt-BR.md)
- **Marcadores por nível**, na barra de formatação, começa marcado. Por padrão, os bullets seguem um ciclo de onze níveis (• ◦ ▪ ▫ ♦ ♢ ▶ ▷ – ▲ △). Desmarque a opção para usar o estilo do primeiro nível em qualquer recuo. No modelo padrão, cada sublista numerada usa decimais e cada sublista de bullets usa •. Os marcadores escolhidos manualmente continuam valendo.
- Na seta **Escolher bullet**, a seção **Modelo da lista inteira** mostra quatro opções. **Padrão** usa onze níveis. **Xadrez** usa seis peças cheias e seis vazadas, com as coroas mais largas e o novo peão. **Xadrez 2** mantém a sequência com os desenhos originais. **Xadrez e naipes** combina as seis peças cheias de **Xadrez** com ♠ ♥ ♣ ♦. Em **Mais modelos**, você encontra **Xadrez (só cheias)** e as sequências personalizadas nas preferências ou na nota aberta. A numeração permanece como estava.
- Ao selecionar texto ou marcadores, use **Modelo da seleção** para aplicar o glifo correspondente ao recuo de cada linha. Se você incluir todos os itens de uma lista ou sublista e seus descendentes, os próximos itens também seguirão o modelo. Para usar um único glifo em todas as linhas escolhidas, use **Bullet da seleção**.
- Dê dois cliques em um número ou clique nele com o botão direito e escolha **Alterar marcador numérico…**. Digite `a`, `vii` ou `III` para escolher o formato e a posição. Marque **Aplicar o formato e a contagem aos itens numerados seguintes** para continuar nesse formato mesmo quando a numeração abaixo for diferente. O diálogo lembra a escolha. [Marcadores e contagem](lists.pt-BR.md#alterar-marcador-numérico)
- Para retirar o número ou bullet, use o botão da lista, o atalho correspondente ou o menu do marcador. O parágrafo ou título volta ao seu recuo original ou à margem se não tinha recuo. Os subitens e os demais itens do mesmo nível conservam suas colunas.
- No início de um parágrafo comum, **Backspace** retira o número ou bullet e conserva a coluna do texto. Sem marcador, cada **Backspace** reduz um nível de recuo. Na margem esquerda, a tecla apaga a quebra de linha e deixa o cursor no ponto de junção, inclusive quando a linha anterior está vazia. Use **Shift+Tab** para reduzir o recuo de um item que ainda tem marcador.
- Ao quebrar a linha ou mudar seu recuo, o editor sugere a continuação da sequência acima no mesmo nível. Se faltar essa referência, ele procura abaixo o próximo marcador do mesmo nível, mesmo depois de vários subitens. Uma linha em branco ou de nível menos recuado interrompe a procura. Sem essas referências, a sugestão pode herdar o tipo do marcador de origem e usar o estilo do nível alcançado. Desfazer ou refazer o recuo também mostra a sugestão.
- Fora das tabelas, **Ctrl+Enter** confirma a sugestão em qualquer posição da linha, sem mover o cursor. Também é possível clicar no marcador, digitar ou colar texto. Em uma linha preenchida, apagar um caractere ou sair da linha confirma o marcador. Se você digitar ou colar outro marcador no início, o editor adota o que você escolheu.
- **Esc** dispensa a sugestão e mantém o recuo. **Enter** no fim do texto permite continuar escrevendo linhas sem marcador no mesmo recuo. Com a sugestão no início ou no meio do texto, **Enter** dispensa o marcador na própria linha. **Backspace** no início faz o mesmo. Os toques seguintes reduzem um nível por vez e mostram o marcador sugerido quando há uma referência naquele nível.

### Espaçamento, zoom e cabeçalho

- Use **Exibir** para posicionar a nota à esquerda, no centro ou à direita. Em **Ferramentas → Preferências**, você pode desligar separadamente o contorno da nota no editor e o destaque na árvore. Cada aba mostra o nome da nota. Manter o ponteiro sobre ela revela a hierarquia de cadernos.
- Na barra, **Espaçamento entre linhas** e [**Largura do texto**](#largura-e-posição-da-nota) têm controles deslizantes e um botão para restaurar o padrão.
- **Zoom da nota** amplia ou reduz a nota na tela de 50% a 200%, em passos de 10 pontos, começando em 100%. O zoom vale para a biblioteca. Marque **Zoom só nesta nota** para guardar os próximos ajustes de ampliação apenas na nota aberta. Desmarque para voltar ao zoom geral.
- Na barra de ferramentas, abra **Cabeçalho** para escolher o que aparece acima do texto. **Nome da nota**, **Data de criação** e **Tags da nota** começam marcados. Dê dois cliques no nome do cabeçalho para renomear a nota também na árvore e na aba. Marque **Caminho da nota** para ver a localização dentro da biblioteca, como `Projetos › Direito › Direito Administrativo`, abaixo da data. A linha de tags aparece depois desses campos quando a nota tem tags. Ocultá-la mantém os vínculos e o ícone ao lado das abas.
- Em **Ferramentas → Preferências → Formato da data da nota**, escolha a região, o relógio e as partes visíveis. Para incluir a data no arquivo, marque **Incluir a data de criação no arquivo Markdown**. A escolha vale na criação ou no próximo salvamento de cada nota, inclusive com **Ctrl+S**. [Nome e data da nota](page-date.pt-BR.md)
- A barra inferior acompanha o salvamento automático. **Salvo** indica que o arquivo da nota recebeu as alterações. Se o arquivo mudar em outro editor, **Salvar cópia** conserva a edição local em uma nova nota e preserva a versão externa.

### Preferências de edição e tema

- Em **Ferramentas → Preferências → Markdown ao digitar**, escolha quais prefixos converter. No início da linha, `- ` ou `. ` cria um bullet conforme o recuo atual. **Bullet com ponto** vem ativado e pode ser desmarcado separadamente. Use `13. ` para iniciar a contagem em treze e `IX. ` para iniciar uma lista romana em nove. Para letras, use `a. `, `A. ` ou `a) `. As linhas vizinhas conservam o recuo mesmo quando foram separadas por Shift+Enter. As caixas para decimais, romanos e letras são independentes. Para negrito, use `**texto**`, e para um título, `## `. A forma opcional de sublinhar é `++texto++`. Ctrl+U está sempre disponível.
- Mude o tema pelo ícone do sol ou da lua. Em **Ferramentas → Preferências**, escolha a fonte padrão. A borda do painel lateral ajusta sua largura.
- Ao abrir **Ferramentas → Preferências**, digite em **Pesquisar configurações** para filtrar os ajustes. Por exemplo, `relogio` abre o grupo **Formato da data da nota**. Se um ajuste depender de outro, os dois aparecem juntos. Com o foco na busca, **Esc** limpa o filtro e restaura as seções abertas antes da pesquisa.

### Velocidade e quadros

Para usar os controles de reprodução na nota, escolha [**Inserir arquivos… → Copiar para a biblioteca**](#inserir-arquivos-na-nota) e selecione um MP4, MKV, WebM, GIF ou WebP animado. Com as regras padrão, você também pode arrastar ou colar o arquivo na nota.

Na linha do tempo, a ponta da linha branca indica a posição atual do vídeo. Ao passar o mouse sobre a barra, o marcador aparece centrado nessa ponta. A faixa cinza adiante indica o trecho já carregado.

Para acompanhar a posição abaixo de um GIF ou WebP animado, ative **⋯ → Mostrar quadro atual**. O indicador mostra o quadro e o total, por exemplo **Quadro 15 de 48**. Nos demais players com controles de precisão, ative **⋯ → Mostrar tempo atual** para acompanhar o tempo de reprodução.

O menu destaca as opções ativas. O indicador começa desligado e vale só enquanto aquele cartão estiver aberto. Ativá-lo preserva a nota e não carrega mídias da web.

Arraste o marcador para mudar de instante. Clique na imagem para pausar ou continuar. Para mover o cartão, use a alça no rodapé. Para selecionar o vídeo junto com outras linhas, comece o arraste no texto acima ou abaixo dele e atravesse o cartão.

1. Abra **⋯ → Controles de precisão** no cartão. A barra mostra o tempo com milissegundos, a velocidade e botões para controlar a reprodução. Em GIF e WebP, também mostra o número do quadro e o total. Para GIFs de pixel art, ampliar a imagem com essa barra aberta conserva o contorno dos pixels.
2. Com o foco no vídeo ou na animação, use `[` para voltar um quadro e `]` para avançar um quadro. O primeiro toque pausa a reprodução e muda o quadro. No vídeo, você pode usar as teclas logo após clicar na miniatura, em **Reproduzir vídeo**, na imagem ou no botão de reprodução do próprio vídeo. Também pode usar **Tab** para focar a mídia ou **Ctrl+clique** para selecionar um único cartão. Se houver vários objetos selecionados, os colchetes preservam o grupo. Com o cursor no texto, você pode digitar os colchetes normalmente.
3. Para guardar o trecho, use **Marcar este instante** na barra ou no menu. Vídeos e áudios em arquivo, GIF e WebP aceitam milissegundos como `0:01.250`. Em **Marcadores desta mídia**, um marcador de animação volta ao quadro em pausa. Um marcador de áudio ou vídeo na nota inicia a reprodução no instante escolhido.

Use **⋯ → Velocidade de reprodução** para escolher entre **0,1×** e **4×**. Os botões **−** e **+** ajustam a velocidade em 0,10×. **Restaurar velocidade** volta a 1×. O áudio também tem controle de velocidade. Você pode abrir o menu pelo botão direito na miniatura ou na legenda do cartão.

Em **Ferramentas → Preferências → Velocidade e quadros**, ative **Lembrar a velocidade de cada mídia** para guardar o ajuste na biblioteca. Escolha os colchetes, as setas, a vírgula e o ponto ou desative os atalhos. A opção de setas em pausa também aceita **Shift + ←** e **Shift + →** durante a reprodução. A roda do mouse é opcional e pode ter o sentido invertido. Ela muda os quadros de vídeos e animações do ArvoTsuki quando o ponteiro e o foco estão na mídia. Fora dela, continua rolando a nota.

| Mídia | Como funciona o passo |
|---|---|
| MP4, MKV e WebM anexados | Usa os tempos de apresentação dos quadros próximos quando há um `ffprobe` compatível. Se essa consulta falhar, a barra indica **Passo aproximado**. |
| GIF e WebP animados | Usa os quadros e as durações da animação. O primeiro salto distante pode exigir a leitura dos quadros anteriores. |
| Vídeo por link direto | Estima o intervalo pelos quadros exibidos. |
| YouTube | Oferece as velocidades confirmadas pelo player e tenta saltar cerca de 1/30 de segundo por comando. O serviço pode posicionar o vídeo em outro quadro. Os marcadores usam segundos inteiros. |

Ajustar a velocidade, pausar ou mudar de quadro preserva o Markdown e o instante inicial do cartão. A marca de abertura de cada propriedade também continua independente. Veja [como funciona o leitor lateral](header-media.pt-BR.md#vários-marcadores-de-tempo-para-a-mesma-mídia).

#### Marcar um quadro de GIF ou WebP

1. Abra uma animação na nota. Se ela vier da web, carregue-a primeiro. Abra **⋯**. Se a animação estiver no quadro 15, o menu mostra **Marcar este instante (Quadro 15)**. Esse número fica guardado mesmo que a animação continue tocando.
2. Escolha **Marcar este instante** e selecione **Quadro** quando o total de quadros estiver disponível. Em **Número do quadro**, mantenha a sugestão ou digite um número de 1 até o total. Se o quadro ainda não era conhecido ao abrir o menu, a sugestão é 1.
3. O título é opcional. Se você escolheu o quadro 15, por exemplo, pode acrescentar *Início do salto* à indicação **Quadro 15**. Clique em **Salvar**.
4. Abra **⋯ → Marcadores desta mídia** e escolha o marcador. A animação pausa exatamente no quadro escolhido.

Para digitar um instante como `0:01.250`, escolha **Por tempo**. Os marcadores salvos por tempo continuam disponíveis.

### Divisões de notas

Clique com o botão direito em qualquer aba e escolha **Dividir aba**. Selecione **Dividir à direita**, **Dividir à esquerda**, **Dividir acima** ou **Dividir abaixo**. A nota da aba clicada aparece em outro painel. **Navegação por abas** continua mostrando a aba selecionada.

Para montar essa disposição, abra as três notas em abas. Divida a aba **Trilhas** à direita. No painel criado, clique em **Dividir painel** e depois em **Dividir abaixo**. No painel inferior, clique na seta para baixo ao lado do título e escolha **Equipamentos**. Agora você pode navegar pelas abas à esquerda e manter as duas referências visíveis à direita.

- Cada painel tem rolagem e cursor próprios. Ao editar a mesma nota em dois lugares, a alteração aparece em ambos. O histórico de edição e o salvamento são compartilhados. A barra de formatação acompanha o painel em foco.
- Combine as duas orientações até chegar a seis painéis, incluindo o principal. Arraste uma divisória ou use as setas quando ela estiver em foco. **Shift** aumenta o passo. Duplo clique ou **Enter** volta à divisão em partes iguais.
- Clique no título ou no número do painel para voltar ao texto no ponto em que deixou o cursor. A linha colorida indica o painel ativo. A seta para baixo abre a lista de abas, com a nota atual marcada. Escolha outra nota com o mouse ou com as setas e **Enter**. **Esc** fecha a lista sem trocar a nota.
- Para inverter a posição, clique com o botão direito no título. O menu mostra a direção disponível. No exemplo acima, **Mover divisão para cima** em **Equipamentos** troca sua posição com **Trilhas** e mantém a nota à esquerda no lugar.
- Para mudar a orientação, clique com o botão direito no título e escolha **Empilhar painéis** ou **Colocar painéis lado a lado**. O painel da esquerda passa para cima e o da direita passa para baixo. Para reorganizar dois grupos inteiros, clique com o botão direito na linha que os separa.
- Clique com o botão direito no título da divisão e escolha **Ir para a aba de origem**. A aba aparece selecionada na faixa e recebe um breve destaque. Se você já fechou essa aba, a divisão continua aberta e o menu oferece **Abrir nas abas**. A seta diagonal no título faz a mesma coisa.
- Quando houver divisões de notas diferentes, clique com o botão direito em uma aba ou no título de uma divisão e escolha **Isolar divisões desta nota**. As outras divisões ficam ocultas. Você pode navegar pelas abas e continuar vendo as divisões da nota escolhida. Para trocar a nota isolada, use o mesmo comando em outra aba.
- Clique em **Mostrar todas** na faixa de abas ou escolha **Mostrar todas as divisões** no menu para restaurar a disposição anterior. Os ajustes de tamanho, lado e orientação feitos durante o isolamento são temporários. Edições, novas divisões e fechamentos são mantidos.
- O isolamento termina ao trocar a nota de uma divisão, criar uma divisão de outra nota ou fechar a última divisão isolada ou oculta. As divisões ocultas continuam contando para o limite de seis painéis.
- Para fechar só o painel, use o **×** do título ou **Ctrl+W** com o foco no texto dessa divisão.
- Para fechar as divisões de uma nota, clique com o botão direito na aba dela e escolha **Fechar divisões desta nota**. Funciona também em uma aba inativa. A aba e os painéis das outras notas continuam abertos.
- Para manter uma das divisões, clique com o botão direito no título dela e escolha **Fechar outras divisões desta nota**. A opção aparece quando há pelo menos duas divisões dessa nota. A área **Navegação por abas** fica fora da contagem.
- Para voltar à área única, clique com o botão direito em qualquer aba ou em um espaço livre da faixa e escolha **Fechar todas as divisões**. As abas continuam abertas. Ao reiniciar o ArvoTsuki, a restauração das abas segue a preferência existente e a janela começa com um painel.
- Em **Ferramentas → Preferências → Divisões de notas**, altere a cor da primeira divisão ou desligue separadamente as cores e os indicadores com ícone e número. Os números das divisões abertas permanecem estáveis ao fechar uma vizinha.

### Largura e posição da nota

Abra **Largura do texto** na barra de ferramentas, inclusive em modo somente leitura. Escolha **À esquerda**, **Centralizada** ou **À direita** e ajuste a largura. A página encolhe quando falta espaço na janela e recupera a largura escolhida quando há espaço novamente.

Para usar uma largura diferente em uma única nota, marque **Aplicar somente a esta nota** antes de ajustar. Por exemplo, escolha **Largura total** em uma nota com tabelas e preserve a largura de leitura nas demais. Desmarque a opção para voltar à largura e à posição gerais. Em **Ferramentas → Preferências**, os ajustes sempre valem para a biblioteca.

| Opção | Largura | Quando usar |
|---|---|---|
| Leitura | 600 px | Textos longos |
| Equilibrada | 700 px | Uso cotidiano |
| Ampla | 900 px | Listas e fórmulas |
| Largura total | 100% da área disponível | Tabelas, gráficos, PDFs e vídeos, inclusive em telas largas |
| Automática | 600 px com a fonte padrão de 12 pt, 750 px com 15 pt | Acompanhar o tamanho da fonte da biblioteca, entre 320 e 1.600 px |
| Personalizada | 320 a 1.600 px | Digitar uma medida em pixels e confirmar com **Enter**, mover o controle deslizante ou arrastar o contorno |

Para esconder ou exibir as bordas, use **Largura do texto → Mostrar contorno da nota no editor**. Essa opção vale para todas as notas e é a mesma de **Ferramentas → Preferências**. Com o contorno oculto, você ainda pode ajustar a largura pela barra de ferramentas.

Com a nota centralizada, arraste qualquer uma das duas bordas. Com a nota à esquerda, arraste a borda direita. Com a nota à direita, arraste a esquerda. O botão direito na borda abre o mesmo painel. Com a borda em foco, use **←** ou **→** para movê-la e **Shift+F10** para abrir o painel.

O ajuste manual sai do modo **Automática** ou **Largura total**. Para recuperar a última largura fixa, clique em **Personalizada**. O botão de restaurar volta a 700 px e mantém a posição. O zoom amplia a nota inteira de forma independente.

Bibliotecas novas começam com a nota centralizada em 700 px. As anteriores conservam as escolhas salvas ou, na ausência delas, a posição à esquerda e os 780 px originais. Esses ajustes ficam nas preferências e preservam o Markdown.

### Arquivos e anexos

#### Inserir arquivos na nota

Clique com o botão direito onde deseja inserir os arquivos ou pressione **Shift+F10**. Escolha **Inserir arquivos…** e indique como guardar o lote. Você também pode buscar **Inserir arquivos** na paleta de comandos para inserir no ponto em que está o cursor.

- **Copiar para a biblioteca** vem selecionada sempre que você abre a janela, mesmo se a extensão estiver configurada para vincular. A cópia fica em `assets/` e acompanha o backup. Para imagens, áudio, vídeo, PDF, Markdown e TXT, o ArvoTsuki [reutiliza a cópia](#anexos-compartilhados-e-cópias-independentes) se já tiver conteúdo idêntico em formato compatível.
- **Vincular ao original** cria um cartão que abre o arquivo no aplicativo padrão do sistema. Os arquivos Markdown também permitem [leitura e edição dentro do ArvoTsuki](#editar-um-arquivo-markdown). Para ler PDFs e TXT ou reproduzir mídia dentro da nota, escolha a cópia. O backup da biblioteca guarda apenas o vínculo. Mantenha o original acessível e faça um backup dele à parte. Pelo menu do cartão, você pode [corrigir o vínculo ou guardar uma cópia](#corrigir-um-vínculo-ou-copiar-o-arquivo).
- **Usar regras por extensão** aplica as [preferências da biblioteca](#regras-por-extensão). Se faltar uma regra ou ela indicar **Perguntar ao inserir**, você escolhe como guardar esses arquivos antes de inseri-los.

A escolha vale só para este lote e se aplica aos dois botões.

- **Escolher arquivos…** mostra os formatos marcados. Para limitar a lista, clique em **Desmarcar todos** e marque os formatos desejados. **Selecionar todos** restaura a seleção completa.
- **Outros arquivos…** permite procurar arquivos fora desse filtro.

O seletor do sistema abre na pasta pessoal. No Windows e no Linux, use **Ctrl+clique** para arquivos separados, **Shift+clique** para um intervalo ou **Ctrl+A** para todos os arquivos exibidos.

#### Editar um arquivo Markdown

Clique em **Abrir Markdown na nota** e escreva diretamente no cartão de um arquivo local `.md` ou `.markdown`. Isso vale tanto para cópias na biblioteca quanto para vínculos externos. Se o documento veio de um link da web, use **Guardar cópia na nota** antes de editar. O limite é de 2 MiB.

**Ocupar toda a nota**

Clique em **Ocupar toda a nota** no cartão aberto ou recolhido. O Markdown preenche a área da nota e mantém os cadernos e as abas à vista. Com duas notas lado a lado, você pode escrever na outra sem reduzir o Markdown. A barra de formatação acompanha o editor em que você está trabalhando.

Para voltar ao cartão, clique em **Restaurar tamanho** ou pressione **Esc** dentro do Markdown. Se você entrar em **Tela cheia** a partir da nota ampliada, o primeiro **Esc** volta à divisão e o segundo restaura o cartão. Uma busca ou um menu aberto recebe o **Esc** primeiro.

**Editar em tela cheia**

Clique no botão **Tela cheia** do cartão, mesmo com o arquivo recolhido. Você também pode clicar com o botão direito e escolher **Exibir em tela cheia**. A barra de formatação, a busca e os links continuam disponíveis. A tela cheia respeita o modo de leitura e as opções de salvamento do arquivo.

Clique em **Sair da tela cheia** ou pressione **Esc** para voltar à visualização anterior com o cartão aberto. O editor conserva a seleção e o histórico de alterações.

**Buscar neste Markdown**

Clique na lupa do cartão ou pressione **Ctrl+F** dentro do Markdown. Selecione uma palavra antes de abrir a busca para começar com ela. **Enter** avança, **Shift+Enter** volta e **Esc** fecha a busca. Os realces são temporários e acompanham as edições e as mudanças recebidas do arquivo vinculado.

No cartão e em **Visual**, você pesquisa o texto formatado, inclusive no modo de leitura. Na janela de edição, **Código-fonte** e **Lado a lado** pesquisam o código Markdown. Assim, cada ocorrência conta uma vez, mesmo com a prévia ao lado.

**Ir a uma seção e voltar**

Para criar um índice, clique com o botão direito no título e escolha **Copiar link da seção**. Por exemplo, o título `## PDF e citações` gera `[PDF e citações](#pdf-e-citações)`. Cole com **Ctrl+V** no mesmo arquivo. No cartão e em **Visual**, o link aparece pronto para usar. No código-fonte, você verá a sintaxe Markdown.

Na leitura do cartão e na prévia de **Lado a lado**, clique no link para ir ao título. Ao editar no cartão ou em **Visual**, segure **Ctrl**. O ponteiro vira uma mão sobre o link, mesmo se já estiver parado nele. Clique sem soltar **Ctrl** para seguir o link. Você também pode clicar com o botão direito no link e escolher **Ir para a seção**.

Clique na seta **Voltar ao link de origem** ao lado do título para voltar ao link que usou. Se chegou ao título pela rolagem, a seta leva ao primeiro link que aponta para ele. A seta aparece apenas nos títulos que têm um link no arquivo e fica fora do texto salvo.

Ao escrever o destino, mantenha os acentos, use letras minúsculas e troque os espaços por hífens. Para títulos repetidos, use `#resumo`, `#resumo-1`, `#resumo-2` e assim por diante. Se renomear o título, atualize também o link.

**Editar no cartão**

Clique no texto para usar a barra de formatação do Markdown. **Ctrl+A** seleciona o conteúdo do arquivo. **Ctrl+Home** e **Ctrl+End** levam ao início e ao fim do arquivo. Segure **Shift** junto para estender a seleção. **Ctrl+Z** e **Ctrl+Y** percorrem o histórico dessa edição. Para seguir um link da web, use **Ctrl+clique** durante a edição ou clique uma vez no modo de leitura.

Use **Alt+↑** ou **Alt+↓** para mover a linha do cursor. Selecione partes de várias linhas para movê-las juntas. Se a seleção terminar no início da linha seguinte, essa linha fica de fora. No cartão e em **Visual**, um item de lista leva os subitens junto e permanece no mesmo nível. Em **Código-fonte** e **Lado a lado**, o atalho move as linhas do arquivo, incluindo recuos e marcadores. Esses atalhos são independentes dos da nota.

| Onde está o arquivo | O que acontece ao fazer uma pausa ou sair do texto |
| --- | --- |
| Cópia na biblioteca | O ArvoTsuki salva a edição e atualiza apenas este cartão. Outros cartões que usavam o mesmo arquivo mantêm a versão anterior. **Ctrl+S** salva de imediato. |
| Vínculo externo | Por padrão, o ArvoTsuki guarda um rascunho neste dispositivo. Recolha e reabra o cartão para continuar. Para atualizar o arquivo original, clique em **Salvar original** ou pressione **Ctrl+S** com o cursor no texto do cartão. |

Se o mesmo vínculo estiver aberto em mais de um cartão, apenas o primeiro permite editar. Recolha esse cartão para continuar a edição em outro.

Em **Ferramentas → Preferências → Documentos na nota**, mantenha **Permitir abrir Markdown dentro da nota** ativado. As duas opções abaixo controlam a edição no cartão.

- **Abrir Markdown em modo de edição** vem marcada. Desmarque para começar pela leitura. No cartão aberto, use **⋯ → Liberar edição** ou **⋯ → Bloquear edição**. Se a nota estiver em modo somente leitura, a proteção também vale para o cartão.
- **Salvar automaticamente arquivos Markdown vinculados** vem desmarcada. Ative para gravar as edições do cartão diretamente nos originais vinculados desta biblioteca.

**Acompanhar um arquivo vinculado**

Se outro programa salvar o arquivo, o cartão e a janela de edição abertos mostram as mudanças após uma pausa de cerca de meio segundo. Isso funciona mesmo com o salvamento automático desativado. O ArvoTsuki usa os avisos do sistema e confere o arquivo novamente ao recuperar o foco. Se uma pasta compartilhada demorar a entregar as alterações, esse tempo se soma à espera.

Na barra do cartão e no rodapé da janela de edição, o **✓ verde dentro de um círculo** indica que o texto coincide com a última versão verificada do original. Passe o ponteiro sobre o símbolo para ler **Sincronizado com o arquivo original**. Ele desaparece enquanto há uma edição pendente, um rascunho local, uma gravação em andamento, um conflito ou uma falha de acesso.

Quando o ArvoTsuki incorpora uma mudança de texto feita fora do app, aparece em verde **Edição externa recebida às** com o horário local. O aviso permanece até você editar o texto ou fechar o documento. Outra atualização externa muda o horário. Salvar no ArvoTsuki ou gravar de novo o mesmo texto em outro programa não gera esse aviso.

No leitor dentro da nota, clique no aviso sublinhado para ir à primeira mudança visível da última atualização. A linha fica realçada por alguns instantes e sua seleção é preservada. Se um trecho foi apagado, o leitor mostra onde ele estava. Se apenas os metadados ocultos mudaram, o aviso aparece sem sublinhado. Na janela de edição separada, o aviso apenas informa o horário.

O editor procura manter a rolagem, o cursor e a seleção. Ao carregar texto externo, ele reinicia o histórico de desfazer do arquivo para evitar que **Ctrl+Z** reverta o trabalho de outra pessoa. Salvar sua própria edição mantém esse histórico.

Se você também tiver alterações, o ArvoTsuki preserva seu texto e suspende a gravação no original. Ele volta a conferir o arquivo quando detecta uma mudança ou quando você retorna ao aplicativo.

- Se o original voltar ao texto que você começou a editar, sua edição fica disponível para continuar ou salvar.
- Se o conteúdo passar a coincidir com sua edição, o aviso desaparece e o texto já está salvo.
- Se as versões continuarem diferentes, use **Transformar em nota** para guardar sua edição separadamente. Para abandonar o rascunho do cartão e reler o original, escolha **⋯ → Descartar rascunho…** e confirme.

O perfil mantém [os rascunhos do cartão e uma versão anterior de cada original gravado](storage.pt-BR.md#documentos-anexados-e-por-link) fora do backup da biblioteca.

**Editar em uma janela separada**

Clique em **Editar** no cartão ou em **Editar Markdown** junto a uma propriedade de arquivo vinculado no cabeçalho. Essa janela abre o rascunho local, se houver. Para gravar as alterações da janela, use **Salvar** ou **Ctrl+S**, mesmo quando o salvamento automático do cartão estiver ativado. Em um vínculo, essa ação altera o original. Ao fechar com alterações pendentes, você pode salvar, descartar ou continuar editando.

- **Lado a lado** abre o código à esquerda e a prévia à direita. A prévia acompanha a digitação e a rolagem do código. Em janelas estreitas, ela aparece abaixo do texto.
- **Código-fonte** mostra somente o texto do arquivo. Use esse modo para editar metadados, HTML ou sintaxe de outros editores.
- **Visual** permite editar o texto formatado. Se uma mudança puder alterar conteúdo que o editor não consegue representar, desfaça a mudança e edite o trecho no código-fonte.

No cartão e na janela, a barra do Markdown oferece negrito, itálico, tachado, títulos, listas, tarefas, citações, código, links, imagens por endereço e tabelas simples. O marca-texto usa `<mark>`. O editor mostra o texto alternativo das imagens e preserva o endereço no código. Veja [como a edição visual preserva a sintaxe](markdown.pt-BR.md#arquivos-markdown-em-cartões).

**Transformar em nota** cria uma nota independente logo abaixo da atual e abre outra aba. Confira o nome sugerido e clique em **Criar nota**. A nota recebe o conteúdo atual, inclusive edições ainda não salvas. O arquivo e o cartão de origem permanecem intactos. Arquivos vizinhos e imagens externas ficam fora da importação.

#### Regras por extensão

Em **Ferramentas → Preferências → Arquivos e anexos**, defina as regras da biblioteca atual. Elas também valem ao colar ou arrastar arquivos para a nota e ao usar **Inserir imagem** ou **Inserir áudio ou vídeo**.

- **Copiar para o ArvoTsuki** guarda o arquivo na biblioteca. Imagens, áudios, vídeos, PDFs, Markdown e TXT começam com essa opção e usam os leitores do ArvoTsuki.
- **Vincular ao original** mostra um cartão que abre o arquivo da pasta de trabalho. O backup da biblioteca inclui o vínculo. Faça também o backup dos arquivos de origem.
- **Perguntar ao inserir** permite decidir a cada seleção. É a opção inicial para PSD, XLS, XLSX, DOCX, PPTX, ODT, ODS, BLEND, KRA, Aseprite e LDtk. Bibliotecas com uma escolha anterior para Aseprite e LDtk preservam essa escolha.

Digite uma ou mais extensões, como `.xcf, .dwg`, ou escolha, cole ou arraste arquivos para esse painel. Só as extensões entram na lista. Use as caixas de seleção para mudar várias regras de uma vez. A lixeira remove a associação e mantém os anexos já inseridos. **Restaurar padrão** substitui as regras personalizadas.

Quando o ArvoTsuki perguntar como guardar os arquivos, você pode aplicar uma escolha ao lote ou usar **Escolher por extensão…**. Por exemplo, ao inserir dez desenhos e duas planilhas, você pode vincular os desenhos e copiar as planilhas com uma decisão por extensão. Marque a caixa de associação para lembrar a escolha. Cancelar em qualquer etapa preserva a nota e as regras. Arquivos sem caminho de origem só permitem cópia. Extensões de executáveis, scripts e atalhos conhecidos ficam bloqueadas.

#### Corrigir um vínculo ou copiar o arquivo

No cartão de um vínculo, abra **⋯** ou clique com o botão direito.

- **Copiar só este arquivo para a biblioteca** conserva a regra atual.
- **Associar .psd e copiar para a biblioteca**, por exemplo, também define a cópia para os próximos PSDs inseridos pelas regras. As duas ações preservam o arquivo original e os demais vínculos.
- Se você mover o original, use **Localizar arquivo…** ou **Alterar vínculo…** e escolha um arquivo da mesma extensão.

#### Onde o arquivo está guardado

Por padrão, uma corrente âmbar identifica os arquivos vinculados à pasta de origem. Uma corrente rompida em vermelho indica que o arquivo está indisponível. Esse aviso permanece visível em todos os modos.

Em **Ferramentas → Preferências → Arquivos e anexos → Indicadores de armazenamento**, escolha **Sempre visíveis** para identificar também as cópias na biblioteca com uma caixa e o conteúdo da internet com um globo. Você também pode escolher **Ao passar o cursor** ou **Ocultos**.

Nos cartões, nas imagens e nos arquivos do cabeçalho, passe o cursor sobre o ícone para ver o que entra no backup e, nos vínculos, o caminho do original. O menu do botão direito mostra a localização mesmo com os indicadores ocultos. Ao copiar um arquivo para a biblioteca, o indicador acompanha a cópia que a nota passou a usar.

Em **Ctrl+F → Filtros → Localização**, procure arquivos na nota ou na biblioteca, inclusive sem digitar uma palavra. Combine a localização com o tipo de conteúdo e, na biblioteca, com tags. Um vínculo rompido aparece tanto em **Vínculos externos** quanto em **Arquivos indisponíveis**. A verificação de disponibilidade se limita aos arquivos em disco.

### Projetos do Aseprite e LDtk

Para adicionar um arquivo `.aseprite`, `.ase` ou `.ldtk` à nota, use [**Inserir arquivos…**](#inserir-arquivos-na-nota). A janela começa em **Copiar para a biblioteca**. Para decidir conforme a extensão, escolha **Usar regras por extensão**. A regra inicial desses projetos é **Perguntar ao inserir**. Você também pode colar ou arrastar o arquivo para a nota ou selecioná-lo em uma propriedade **Arquivo** do cabeçalho.

- **Vincular ao original** mantém o arquivo na pasta de trabalho. É a melhor escolha para um projeto LDtk com imagens, tilesets ou níveis em arquivos separados. Mover ou renomear o original interrompe o vínculo. Inclua a pasta do projeto no seu próprio backup.
- **Copiar para o ArvoTsuki** cria uma cópia editável e independente de cada arquivo selecionado. Outros recursos da pasta ficam de fora. A cópia acompanha o backup da biblioteca e a exportação da nota com anexos.

**Abrir** usa o aplicativo padrão do sistema para editar o arquivo indicado no cartão. Ao voltar ao ArvoTsuki, a prévia é atualizada. O LDtk mostra um ícone de mapa e, quando disponível, a quantidade de níveis.

Nos arquivos do Aseprite, a prévia combina as camadas visíveis do último quadro salvo, inclusive mapas de tiles com tilesets incorporados. O ArvoTsuki não lê arquivos externos indicados pelo projeto. Quando uma camada depende de um tileset externo, o cartão mostra as demais camadas disponíveis com o aviso **Prévia parcial**. Arquivos acima de 32 MiB ou sem imagem disponível mantêm o ícone e os botões.

A prévia do Aseprite vem ativada em **Ferramentas → Preferências → Documentos na nota**. Configure a inserção de cada extensão em **Arquivos e anexos**.

### Mostrar na pasta

Os cartões e as propriedades de arquivos externos têm um botão **Mostrar na pasta**. Ele também aparece no editor de Markdown vinculado. O gerenciador de arquivos do sistema abre a localização do original. Para outros anexos locais ou um link para uma nota, clique com o botão direito e escolha **Mostrar na pasta**. Links da web sem arquivo local e cadernos virtuais ficam sem essa ação.

### Anexos compartilhados e cópias independentes

Ao [copiar um arquivo para a biblioteca](#inserir-arquivos-na-nota), o original no computador continua independente. Para imagens, áudio, vídeo, PDF, Markdown e TXT, inserir novamente o mesmo conteúdo em formato compatível reaproveita o arquivo, inclusive com outro nome. Cada imagem pode ter um tamanho diferente em cada ponto da nota. Projetos editáveis, como os do Aseprite e do LDtk, recebem cópias separadas.

- **Ctrl+C** e **Ctrl+V** entre notas da biblioteca mantêm o vínculo com o documento, inclusive se ele próprio for uma cópia independente.
- Para estudar o mesmo PDF duas vezes, clique com o botão direito no cartão e escolha **Criar cópia independente…**. Dê um nome diferente. Por padrão, a cópia recebe os marcadores, os destaques, os comentários e a última página. **Começar em branco** deixa esses dados de fora. As marcações já gravadas no arquivo PDF continuam visíveis.
- A cópia aparece depois do anexo. **Ctrl+Z** desfaz a inserção. Em **Detalhes do anexo**, consulte a origem, as datas e o identificador. Para voltar a usar uma leitura removida da nota, abra os detalhes de outra ocorrência do mesmo arquivo, escolha o documento e clique em **Inserir referência**.
- Os cartões vinculados ao mesmo áudio ou vídeo local compartilham uma posição salva. Se um estiver tocando e você iniciar outro cartão ainda recolhido na mesma nota, o primeiro pausa e o segundo continua desse ponto. Um player já aberto mantém a posição que você vê nele.

Para manter listas de marcadores de tempo separadas, clique com o botão direito no anexo local e escolha **Criar cópia independente…**.

- Em **áudios** (MP3 e M4A) e **vídeos** (MP4, MKV e WebM), **Copiar marcadores de tempo e progresso** duplica a lista e a posição salva. Cada cópia guarda seu próprio progresso.
- Em **GIFs e WebPs animados**, **Copiar marcadores de tempo** duplica apenas a lista. Imagens estáticas não exibem essa escolha.
- **Começar em branco** cria uma lista vazia. Nos áudios e vídeos, a reprodução começa do início.

Cada cópia já existente conserva os marcadores que exibia antes da atualização. Adicionar, editar ou excluir um marcador só afeta a cópia em uso. Os links diretos e as mídias da web continuam compartilhando os marcadores como antes.

#### Onde aparece o mesmo PDF

Quando dois ou mais cartões compartilham a mesma leitura de um PDF local, cada um mostra o total dentro de um círculo. Por exemplo, dois cartões em *Aula* e um em *Resumo* mostram **3**, incluindo o cartão atual. Uma [cópia independente](#anexos-compartilhados-e-cópias-independentes) em *Revisão* tem sua própria contagem, mesmo que use o mesmo arquivo.

O círculo indica **Outras notas com este PDF** ou, se todos os cartões estiverem na mesma nota, **Outras ocorrências nesta nota**. Clique no número para ver os cartões agrupados por nota, com o caminho de cada nota e a indicação da ocorrência atual. Escolha o título da seção ou, quando não houver título, um item como **Cartão 1** ou **Cartão 2**. O ArvoTsuki leva você ao cartão escolhido e o seleciona.

A contagem inclui os cartões no corpo das notas, inclusive em tabelas. Ficam de fora as propriedades, os links de citações e as notas na Lixeira. Para ocultar o número, desmarque **Mostrar o número de ocorrências no cartão do PDF** em **Ferramentas → Preferências → Leitor de PDF**.

#### Onde aparecem as mídias locais

A partir da segunda ocorrência, o total aparece em um círculo no canto da imagem ou depois do nome do vídeo ou áudio. Em imagens muito pequenas, o círculo fica ao lado para deixar a imagem livre. O número inclui a ocorrência atual e as repetições na mesma nota. Cada grupo compartilha o mesmo arquivo e a mesma leitura. Uma [cópia independente](#anexos-compartilhados-e-cópias-independentes) tem sua própria contagem.

A contagem inclui imagens, vídeos e áudios locais (MP3 e M4A) no corpo das notas, mesmo dentro de tabelas. GIFs e WebPs animados também contam. Ficam de fora as propriedades e as notas na Lixeira.

Clique no número para abrir o mesmo menu dos [PDFs](#onde-aparece-o-mesmo-pdf). Use o caminho da nota e o título da seção para localizar a ocorrência. Se não houver título, procure um item como **Imagem 2**, **Vídeo 1** ou **Áudio 3**. Ao escolher o destino, o ArvoTsuki vai até a ocorrência e a seleciona.

Em **Ferramentas → Preferências → Imagens, vídeos e áudios**, as três opções vêm ativadas. Você pode desligar cada uma separadamente.

- **Mostrar o número de ocorrências nas imagens locais**
- **Mostrar o número de ocorrências nos vídeos locais**
- **Mostrar o número de ocorrências nos áudios locais**

### Leitor de PDF

Para ir a outro cartão que compartilha este PDF, [clique no número dentro do círculo](#onde-aparece-o-mesmo-pdf).

Clique em **Abrir PDF na nota**. A leitura começa com texto selecionável e rolagem contínua. O ArvoTsuki retoma a última página de cada leitura local, a menos que você desative essa preferência. Um link para um trecho tem prioridade sobre a retomada.

Com **Manter PDFs abertos** e **Retomar PDF na última página lida** ativados, você pode alternar entre abas sem perder a leitura. Se abrir outra nota na mesma aba, o leitor fecha. Ao voltar, clique em **Retomar · página 2**, por exemplo, para reabrir o PDF. Se for um link da web, o arquivo só será baixado quando você abrir o leitor.

- **Navegar.** Use o número da página, as setas ou o sumário do arquivo. Com foco no PDF, **Page Up** e **Page Down** percorrem a leitura. Para arrastar a página, escolha a mão ou segure **Espaço**. Use **Ctrl** com a roda para ajustar o zoom do PDF. Para rolar a nota, mova o ponteiro para fora do leitor.
- **Buscar.** Com foco no leitor, **Ctrl+F** pesquisa o texto do PDF aberto. **Enter** e **Shift+Enter** percorrem os resultados. **Esc** limpa os realces da busca. Para pesquisar em digitalizações anexadas, ative [Buscar texto em PDFs digitalizados](#buscar-notas-e-trechos). O OCR destaca as ocorrências. A seleção com o mouse ainda depende da camada de texto original.
- **Texto desta página.** Com a busca em PDFs digitalizados ativada, abra o painel na barra do leitor de um PDF local. Você pode consultar e copiar o texto da página atual. Em páginas digitalizadas, **Leitura anterior** identifica um resultado reutilizado e **Escanear novamente** refaz o OCR dessa página. Quando a página tem texto no corpo, o painel prioriza o texto original do PDF. **Criar nota com o texto extraído** abre uma nota no mesmo caderno com o conteúdo da página atual. O nome inclui o número da página.
- **Ajustar a visualização.** A seta da lua oferece **Seguir o ArvoTsuki**, **Claro**, **Escuro** e **Preservar imagens** para o leitor aberto. **Ocupar toda a nota** amplia o PDF na divisão atual. Em **Tela cheia**, esse botão fica desabilitado e os painéis continuam disponíveis no menu **…**.

#### Marcar e comentar

Em um PDF anexado à biblioteca, clique no marcador para guardar a página ou no alfinete para nomear um ponto. Para destacar, escolha uma cor e arraste sobre o texto ou selecione o trecho primeiro e clique na cor. As quatro cores podem ser alteradas nas preferências. Use **Recortar área** para delimitar uma figura ou parte de uma página digitalizada.

Com **Inserir balões**, clique na página, escreva e salve. A ferramenta fica ativa para o próximo comentário. Com a seta de seleção, clique duas vezes no balão para editar ou fechar.

#### Citar e voltar ao trecho

**Para copiar texto**, escolha a seta de seleção e arraste sobre o trecho. Pressione **Ctrl+C** ou clique com o botão direito no trecho e escolha **Copiar**, inclusive em tela cheia. Se o cartão estiver selecionado na nota, abrir o PDF ou clicar dentro do leitor encerra essa seleção. Para copiar o cartão inteiro, use o menu do título.

Para citar o trecho uma vez, selecione-o e escolha **Enviar para nota…**. Se quiser criar citações a cada seleção, ative **Ferramentas → Preferências → Leitor de PDF → Permitir criar links ao selecionar texto**. Depois marque **Criar link** na barra do leitor. A seleção cria uma citação sem colorir o texto na página.

**Para destacar e citar**, escolha uma cor antes de arrastar sobre o texto. O marca-texto começa com **Criar link** marcado. No primeiro destaque, escolha uma ou mais notas ou copie o link. Se cancelar, o destaque fica no PDF e os próximos destaques nessa leitura deixam de criar links até você marcar a caixa novamente.

A seta ao lado de **Criar link** abre **Destinos e aparência**. Clique em **Concluir** para aplicar as mudanças ou na seta outra vez para descartá-las. A seleção de texto e o marca-texto têm configurações independentes.

O destino padrão é o fim da nota. Também é possível escolher o início, o cursor da nota atual ou abrir **Prévia** e clicar no bloco após o qual inserir a citação. A indicação **Inserir aqui** mostra a posição antes de confirmar.

Por padrão, a citação aparece em um painel com até quatro linhas e uma seta para expandir textos longos. Com o botão direito no link, escolha painel, trecho e página, somente página, título ou reticências.

Clique na citação para voltar ao trecho. O ArvoTsuki abre a nota e a leitura de PDF citadas, mesmo quando há cópias independentes do mesmo arquivo. Na árvore, o caderno permanece como estava. Dentro da nota, só se abrem os títulos necessários para mostrar o cartão. O trecho fica destacado por dois segundos. Se a passagem for maior que a área de leitura, você verá o início.

Ao recortar o cartão e colá-lo em outra nota, a citação passa a abrir essa nota. Se a leitura continuar na origem, o ArvoTsuki dá preferência a ela. Se a origem já não tiver a leitura e houver várias notas com a mesma leitura, escolha qual abrir.

Se você recortar ou apagar o último cartão, a citação fica indisponível, a menos que uma nota ativa ainda tenha essa leitura em uma propriedade de arquivo. Notas na Lixeira ficam de fora. Para recuperar o destino, cole o cartão, desfaça a remoção ou restaure a nota.

Para consultar várias passagens em sequência, mantenha a nota de referências em uma divisão ao lado. **Abas recentemente acessadas → Voltar ao trecho de origem** leva o foco de volta à citação nessa divisão e mantém o PDF na página consultada. Se você fechar a divisão, o comando recupera a citação em uma aba.

Em **… → Marcadores e destaques**, clique em um item para ver o local na página. **Quem cita** lista as ocorrências e leva à passagem de cada nota. O botão direito sobre uma marcação abre essa lista já filtrada. As setas mostram os detalhes e os controles permitem enviar, mover e remover links.

#### Apagar, desfazer e exportar

- Com **Selecionar marcações**, clique nos objetos, use **Ctrl** para combinar itens ou arraste um retângulo. Arraste um balão ou alfinete para mudar sua posição. Com um destaque ou recorte selecionado, clique em outra cor para alterá-la no PDF. As citações já inseridas mantêm a cor escolhida no envio.
- Pressione **Delete** para remover a seleção. Uma marcação isolada sem links é removida sem confirmação por padrão. Para mudar isso, use as preferências ou a engrenagem do painel nesse PDF.
- A lixeira no painel, as exclusões em grupo e as remoções de marcações com links pedem confirmação. A caixa no diálogo permite incluir os links ou a marcação correspondente. Se você remover o destaque e mantiver as citações, o leitor guarda o trecho como uma seleção sem pintura. Os links continuam levando ao ponto exato. Se a própria posição desaparecer, a citação fica indisponível e o texto permanece na nota.
- Com foco no PDF, use **Ctrl+Z** sucessivamente para desfazer marcações e alterações nos links feitas pelo leitor durante a sessão. Se uma nota envolvida mudou depois, o leitor interrompe o desfazer para preservar a edição.
- **Salvar arquivo** mantém o original. **Exportar cópia anotada** cria outro PDF com destaques, recortes e marcadores. Marque **Incluir comentários e balões** se quiser compartilhá-los. Links internos e notas ficam na biblioteca. A opção também aparece no botão direito do cartão recolhido. A exportação anotada não aceita arquivos criptografados ou assinados digitalmente.

### Recortar imagens e extrair texto

Clique com o botão direito na imagem e escolha **Recortar e editar imagem…**. Arraste para marcar uma área. Ajuste as bordas e os cantos pelas alças ou use os campos em pixels. Arraste o centro da seleção para movê-la. Com a prévia em foco, as setas movem o recorte um pixel e **Shift + seta** move dez. As medidas correspondem aos pixels da imagem de origem, mesmo quando a nota mostra uma miniatura.

Use os botões acima da prévia para girar e espelhar. O painel lateral permite ajustar brilho, contraste e tons de cinza. **Imagem inteira** retira só o recorte. **Restaurar** desfaz todos os ajustes da janela.

- **Aplicar** substitui a imagem naquele ponto da nota. As outras ocorrências e o arquivo original permanecem intactos.
- **Inserir como cópia** coloca o resultado logo após a imagem. Para SVGs e animações, essa é a única opção. A cópia de uma animação usa o primeiro quadro.
- O resultado é um PNG que contém apenas os pixels da área escolhida. **Ctrl+Z** desfaz a edição na nota. **Cancelar** ou **Esc** fecha o editor sem gravar. Para compartilhar apenas o recorte, use **Salvar imagem como…** sobre o resultado. A biblioteca e seus backups podem conter o original.

O editor aceita imagens de até 32 megapixels e 16.384 pixels por lado. O PNG resultante deve caber no limite de 32 MB por anexo de imagem.

#### Reconhecer texto na imagem

Para transcrever um anexo PNG, JPEG ou WebP de até 16 megapixels, escolha **Extrair texto da imagem…** pelo botão direito. Revise o resultado e use **Copiar texto** ou **Inserir abaixo da imagem**. A inserção preserva a imagem e as quebras de linha do texto. Em uma lista ou tabela, o texto continua dentro do item ou da célula.

- A prévia tenta manter cada verso em sua linha e juntar as linhas de prosa em parágrafos. Se dois versos ficaram juntos, marque **Preservar quebras de linha originais**. A opção aparece quando há linhas reunidas e recupera as quebras e os hífens reconhecidos na margem, sem repetir o OCR. Começa desmarcada e a biblioteca lembra sua escolha, inclusive para **Copiar texto da imagem**. Se uma revisão antiga não tiver esses dados, use **Escanear novamente**.
- **Linha em branco entre parágrafos** controla a separação entre blocos. Com os marcadores automáticos, cada estrofe reconhecida recebe um único marcador.
- Com **Destacar possíveis erros**, clique em uma palavra sublinhada para ver o recorte ampliado, conferir a confiança e, quando disponível, comparar outra leitura. Você pode aplicar uma correção à ocorrência e escolher se quer guardá-la no dicionário.
- Para preservar uma ilustração, abra **Áreas → Manter recorte** e arraste ao redor dela. **Sugerir recortes** procura faixas com sinais matemáticos ou traços sem texto reconhecido. Confira os limites antes de aplicar. É possível remover um recorte pelo **×**.
- Para uma expressão isolada, clique em **Sugerir TeX** no recorte. Confira os índices, sinais e números na prévia. **Química** usa o módulo local `mhchem` do KaTeX, por exemplo `\ce{2H2 + O2 -> 2H2O}`. Edite o código antes de escolher **Usar fórmula**, ou selecione **Manter imagem** se houver dúvida.
- Clique em **Ler áreas**. Use **Inserir abaixo da imagem** ou **Criar nota com o texto extraído** para intercalar texto, fórmulas editáveis e imagens. Com recortes, a prévia usa a ordem por colunas ou linhas. **Copiar texto** inclui o TeX das fórmulas confirmadas e omite as imagens.

Na primeira extração, **Por colunas** lê uma coluna até o fim antes de passar à próxima. Em capturas e formulários, experimente **Por linhas** para percorrer cada faixa da esquerda para a direita antes de descer. O título e os parágrafos permanecem inteiros. Botões próximos ficam na mesma linha e grupos distantes ficam um abaixo do outro.

A prévia lembra a última combinação usada nesta biblioteca, inclusive depois de fechar o aplicativo. Ao mudar a ordem de leitura, **Uma célula por coluna**, os destaques, os bullets, o espaçamento ou o tratamento dos marcadores, a escolha fica salva mesmo se você clicar em **Cancelar**. Se a imagem não oferecer o modo escolhido, a prévia usa **Por colunas** e retoma o modo preferido na próxima imagem compatível.

Em páginas com letras pequenas e uma coluna de texto corrido, o ArvoTsuki ajusta o contraste do papel, amplia as linhas e procura reunir as palavras divididas no fim da linha. Confira os nomes, os acentos e os hífens de palavras compostas.

Em imagens de folhas claras com pautas horizontais regulares, o ArvoTsuki identifica automaticamente o espaçamento das linhas. Quando encontra uma coluna de texto, atenua as pautas e a margem em memória, lê cada linha e reúne os parágrafos. Uma linha em branco na folha indica a separação entre parágrafos. Se a imagem já tiver uma revisão salva, use **Escanear novamente** para comparar a nova leitura. O histórico conserva a revisão anterior.

#### Revisar e corrigir o texto

- Em **Possíveis ruídos**, passe o mouse sobre um trecho para localizá-lo. Marque o trecho ou clique no retângulo da imagem para incluí-lo. Desmarque **Filtrar possíveis ruídos** para recuperar todos.
- Em **Áreas**, escolha **Ler somente** ou **Ignorar** e arraste sobre a imagem. Clique em **Ler áreas**. Em uma sobreposição, a parte ignorada fica de fora. Para reutilizar a seleção em imagens parecidas, dê um nome e clique em **Salvar modelo**. Para voltar ao original, use **Limpar áreas** e **Ler imagem inteira**.
- Em **Dicionário**, cadastre o texto lido e a correção desejada. A sugestão reaparece em imagens desta biblioteca quando o termo inteiro coincide, inclusive nas maiúsculas e minúsculas. **Aplicar** corrige uma ocorrência por vez no modo de leitura atual.
- Clique em **Salvar revisão** para reabrir a mesma imagem com as correções, os trechos recuperados e as áreas usadas na leitura. O **Histórico** permite abrir ou excluir uma das cinco revisões mais recentes e consultar a leitura original. Fechar sem salvar descarta as alterações feitas na transcrição.

**Linha em branco entre parágrafos** vem marcada por padrão. Desmarque para deixar os parágrafos em linhas consecutivas. A escolha acompanha a troca entre **Por colunas**, **Por linhas** e **Em tabela** e vale ao copiar, inserir ou criar uma nota. Você pode mudar o espaçamento sem alterar o texto em edição nem refazer a leitura.

Clique no texto da prévia para editar. Clique fora da caixa ou pressione **Esc** para voltar à prévia. Pelo teclado, use **Tab** para chegar à prévia e **Enter** para editar. **Copiar texto** copia a transcrição visível em texto simples. **Inserir abaixo da imagem** aplica a formatação selecionada.

#### Colunas e tabelas na prévia

Quando o programa encontra blocos lado a lado, **Em tabela** oferece uma grade editável. Confira a distribuição das colunas e clique em uma célula para corrigi-la. **Inserir tabela** cria uma tabela na nota. Cada modo mantém suas próprias edições enquanto a janela estiver aberta. Alternar entre modos reutiliza a mesma leitura.

Por padrão, **Em tabela** coloca os blocos em linhas separadas. Marque **Uma célula por coluna** para reunir os blocos de cada coluna. As lacunas deixam de ocupar linhas e o conteúdo de uma célula mesclada aparece uma vez, na coluna inicial. Nas duas apresentações, o espaçamento separa parágrafos dentro da mesma célula sem criar linhas extras na grade.

Nas duas apresentações, use **Copiar tabela** ou **Ctrl+C** na prévia, fora da edição de uma célula e sem selecionar texto. Ao colar com **Ctrl+V** em um parágrafo de outra nota, você recebe uma tabela editável com as correções, quebras de linha e destaques da prévia. Para copiá-la novamente, clique com o botão direito em uma célula e escolha **Copiar tabela inteira**. Se quiser só um trecho, selecione o texto e copie normalmente.

Em um editor de texto simples, a cópia da prévia separa as colunas por tabulações e conserva as quebras de linha, sem acrescentar ou duplicar aspas. Para preservar os limites das células com várias linhas, cole em um programa que aceite tabelas em HTML.

#### Parágrafos e listas na prévia

**Bullet por parágrafo** vem marcado por padrão. Cada parágrafo livre recebe um item do modelo de bullets da lista que contém a imagem ou, fora de listas, do modelo da biblioteca. Uma quebra simples dentro do parágrafo continua o mesmo item. Em **Uma célula por coluna**, cada bloco da grade conserva seu próprio bullet mesmo quando você desmarca o espaçamento. Parágrafos vazios e itens já reconhecidos como listas ou tarefas não recebem um bullet extra.

Clique no texto para editar a transcrição sem os bullets automáticos. Você pode marcar ou desmarcar a opção sem perder as correções. Ao inserir, criar uma nota ou copiar e colar no editor, os bullets gerados viram listas editáveis. Em texto simples, a cópia inclui os símbolos.

**Destacar parágrafos** começa ativado e alterna tons suaves de marca-texto entre os blocos. Na tabela, **Destacar colunas** começa com **Fundo das células**. Você pode trocar para **Marca-texto**, combinar os dois em **Fundo e marca-texto** ou desligar o destaque. Depois da inserção, use **Fundo da tabela… → Remover cor** para o fundo e **Remover marca-texto** para o texto. **Destacar títulos ao inserir** começa desmarcado e aplica negrito e tamanho de fonte aos títulos reconhecidos que continuam iguais após a edição. O programa lembra as escolhas de destaque nesta biblioteca.

Quando o texto começa com marcadores, números, alíneas ou caixas de tarefa, aparece a opção **Marcadores**. Ela funciona também dentro das células.

- **Manter como texto** conserva os sinais originais e é a opção inicial.
- **Listas e tarefas editáveis** cria listas do editor ao inserir o conteúdo, criar uma nota ou colar a tabela. As caixas podem ser marcadas e desmarcadas na nota. A cópia em texto simples mantém os sinais.
- **Sem marcadores** omite os prefixos reconhecidos. Você pode mudar de ideia antes de inserir. Ao editar, o campo mostra o texto com os sinais para permitir correções.

Um espaço separa o marcador do conteúdo. Se uma caixa não for reconhecida, escreva `[ ] Ler` ou `[x] Ler` na prévia. Confira nomes, números e tarefas em manuscritos. O Tesseract funciona melhor com texto impresso.

#### Reaproveitar uma leitura

Com a busca em imagens ligada, **Leitura anterior** indica que a transcrição veio do cache local. **Escanear novamente** lê a imagem outra vez. Se houver edições na janela, você pode mantê-las ou confirmar a substituição. Uma falha ou leitura vazia preserva o resultado anterior. A busca e o atalho **Copiar texto da imagem** usam o reconhecimento automático da imagem inteira. Para copiar a versão corrigida, abra a prévia e use **Copiar texto** ou **Copiar tabela**.

**Criar nota com o texto extraído** abre uma nova aba no mesmo caderno. A nova nota recebe o conteúdo da prévia atual, com as correções e os destaques escolhidos. No modo **Em tabela**, as células permanecem editáveis. A imagem fica na nota de origem.

O Tesseract.js vem no aplicativo e lê a imagem no próprio computador. Português e inglês funcionam offline desde a primeira abertura. Com o OCR de busca desligado, confirme **Extrair texto** para uma leitura avulsa. Ela mantém a preferência desligada e dispensa o cache de transcrições. Para buscar em várias imagens ou copiar o resultado diretamente, veja [Buscar notas e trechos](#buscar-notas-e-trechos).

### Colar trechos de notas

Clique com o botão direito no texto para encontrar **Copiar**, **Colar** e **Opções de colagem** em sequência. Se houver uma opção de cópia com ou sem recuo, ela aparece logo depois.

Em modo somente leitura, **Copiar** usa o trecho selecionado. Sem seleção, copia a linha ou a célula em que você clicou com o botão direito. Os comandos de colagem ficam ocultos.

Em uma linha vazia, **Ctrl+V** e **Colar** somam o recuo da linha aos recuos da hierarquia copiada ou recortada no ArvoTsuki. Os marcadores automáticos se ajustam e os manuais permanecem. No menu do botão direito, abra **Opções de colagem** e escolha **Colar como copiado** para manter os recuos e marcadores de origem ou **Adaptar ao recuo do cursor** para alinhar a primeira linha ao destino.

Em **Opções de colagem**, você pode retirar apenas o marca-texto, manter o recuo sem os marcadores, colar somente os objetos ou combinar filtros em **Personalizar…**. Confira a prévia e salve uma predefinição para reutilizar a combinação. A escolha vale só para aquela colagem. **Ctrl+Z** desfaz a operação inteira.

Uma tabela copiada junto com texto ou mídia permanece inteira, com o próprio recuo e a formatação das células. Para converter uma tabela avulsa, use **Colar tabela**. [Copiar e colar uma hierarquia](lists.pt-BR.md#copiar-e-colar-uma-hierarquia)

### Salvamento automático

O ArvoTsuki começa a gravar o primeiro texto ou objeto que preenche uma nota vazia assim que a edição termina. O mesmo vale para a primeira edição após um segundo de inatividade. Ao limpar a nota, ele aguarda até meio segundo para permitir que você insira outro conteúdo em seguida.

Cada colagem que insere conteúdo inicia o salvamento assim que o editor a aplica, mesmo quando você cola vários trechos em sequência. Se houver uma gravação em andamento, o ArvoTsuki aguarda a confirmação e grava a versão mais recente da nota. Quando a colagem exige importar arquivos, essa gravação começa depois que o editor insere os anexos.

Durante a digitação, o aplicativo agrupa alterações. Ele procura gravar após uma pausa de 200 ms, espaça essas gravações em pelo menos 400 ms e agenda uma tentativa em até 800 ms a partir da primeira edição pendente, mesmo se você continuar digitando. Sem novas alterações, a fila de gravação fica parada.

Se uma edição ainda estiver na fila, o ArvoTsuki tenta preparar uma cópia de recuperação após 120 ms, no máximo uma vez por segundo durante a digitação contínua. Quando o conteúdo continua igual, o salvamento aproveita esse mesmo arquivo. O indicador **Salvo** só aparece depois que o arquivo da nota recebe a alteração.

Se a gravação da nota ou a proteção do conteúdo anterior ficar cinco segundos sem resposta, aparece **Gravação demorada**. O ArvoTsuki mantém a operação em andamento e deixa a janela acessível mesmo que você tenha tentado fechá-la. O aviso desaparece quando a gravação volta a avançar.

Em caso de demora ou falha, abra **Cópia de emergência…** pelo aviso ou pelo menu **Arquivo**. A janela lê diretamente do editor, inclusive durante uma falha de disco. Quando disponível, escolha entre o conteúdo atual e a versão anterior à alteração. Clique em **Copiar Markdown** e cole em outro programa para salvar. A cópia inclui as referências aos anexos. Se a conversão falhar, você pode guardar a estrutura do editor em JSON.

Ao perder o foco da janela, ocultar a página ou receber um aviso de suspensão, o aplicativo antecipa as gravações pendentes. O fechamento normal aguarda a confirmação dos arquivos. Durante a reinicialização do computador, o ArvoTsuki também tenta salvar quando recebe o aviso do sistema. O tempo de conversão e escrita depende da nota e do disco. Um corte de energia ou encerramento forçado pode interromper alterações antes que sejam confirmadas. Para conferir uma edição importante antes de reiniciar, pressione **Ctrl+S** e aguarde **Salvo**.

### Histórico de versões por nota

Abra **Arquivo → Histórico de versões…**, use **Opções da nota** ou clique com o botão direito na nota na árvore de cadernos. Pelo menu da árvore, você consegue consultar o histórico mesmo quando há um problema para abrir o arquivo atual.

1. Escolha uma versão pela data e pelo horário. Use **↑** e **↓** na lista para percorrer as versões. **Com nome** filtra as que você salvou manualmente.
2. Em **Prévia**, leia o conteúdo anterior. Em **Alterações**, as linhas com **−** saíram da versão antiga e as linhas com **+** entraram na nota atual. As setas no alto da comparação saltam entre as mudanças.
3. Para recuperar uma parte, selecione o texto na prévia ou em **Markdown** e clique em **Copiar trecho**. Sem seleção, **Copiar Markdown** leva o corpo completo, incluindo a marcação. Em notas extensas, a comparação pode ficar indisponível. O Markdown continua acessível.
4. **Restaurar em nova nota** abre uma cópia ao lado da original no mesmo caderno. A original e a versão escolhida ficam intactas. É possível fazer isso também no [modo somente leitura](#modo-somente-leitura).

Antes de uma revisão importante, use **Salvar versão com nome…**. Esse comando também está na [paleta](#paleta-de-comandos) com **Ctrl+P**. Versões com nome não expiram. Para apagar uma versão, selecione-a, clique na lixeira e confirme. Excluir definitivamente uma nota apaga também seu histórico local.

O histórico começa com as edições feitas no ArvoTsuki a partir desta atualização. Ao salvar uma alteração, o programa guarda o corpo anterior se havia conteúdo. O intervalo mínimo padrão entre versões automáticas da mesma nota é de **5 minutos**. Notas sem alterações não geram versões. O registro acompanha a nota ao renomear, mover ou restaurar da lixeira.

Em **Preferências → Histórico de versões por nota**, ajuste o intervalo, o prazo de **90 dias** e o limite de **256 MB** para toda a biblioteca. O limite considera os dados comprimidos. Quando falta espaço, as versões automáticas mais antigas saem primeiro. Se as versões com nome ocuparem todo o espaço, aumente o limite ou exclua algumas. Desativar a captura automática mantém o histórico sujeito ao prazo e ao limite e ainda permite salvar versões com nome.

Cada versão guarda o Markdown do corpo, inclusive links, fórmulas, tags no texto e referências aos anexos. Propriedades do cabeçalho, tags atribuídas só pelo cabeçalho e arquivos dos anexos ficam fora da versão. Para proteger a biblioteca inteira em outra unidade, configure o [backup automático](#backup-automático-da-biblioteca).

### Recuperar notas

Depois de uma interrupção, o ArvoTsuki procura cópias completas na biblioteca e oferece a recuperação ao iniciar. Para consultar as cópias em outro momento, abra **Arquivo → Recuperar notas…**. Confira o caderno, a data e a prévia. **Ver Markdown** mostra o texto completo para copiar um trecho. **Recuperar em nova nota** cria uma nota com o sufixo **(recuperada)** no mesmo caderno e mantém a original intacta. Os anexos continuam apontando para os mesmos arquivos.

- **Gravação pendente** guarda uma edição que ainda não chegou ao arquivo da nota, inclusive quando outro programa alterou o original. Uma cópia que sobreviveu à interrupção permanece disponível até ser recuperada, descartada ou coincidir com o conteúdo gravado.
- **Antes da limpeza** guarda o conteúdo anterior a apagar ou recortar a nota inteira, incluindo edições ainda na fila. Se você fechar normalmente após a limpeza, a cópia continuará no menu sem abrir a janela na próxima inicialização.
- **Antes da alteração** guarda o conteúdo anterior a uma substituição total ou à remoção de um trecho grande, de uma tabela grande ou de um conjunto de mídias. Ao substituir texto com **Localizar e aplicar → Aplicar a todas**, cada nota alterada recebe essa proteção, inclusive as fechadas.

As limpezas e as grandes alterações compartilham uma cópia anterior por nota, por até sete dias. A próxima operação protegida substitui essa cópia. Repor o mesmo conteúdo elimina a cópia redundante. A recuperação de uma gravação pendente é independente desse prazo.

**Depois** fecha a janela e mantém as cópias. **Descartar cópia…** pede confirmação. As cópias de notas na lixeira ficam ocultas até a restauração. A exclusão permanente remove também as cópias correspondentes.

Os rascunhos ficam em `pages/.recovery/` na própria biblioteca. Inclua as pastas ocultas ao fazer backup. A recuperação local depende do mesmo disco e dos anexos originais. Mantenha também uma cópia da biblioteca em outro dispositivo.

### Recuperar configurações

Para guardar seus ajustes, abra **Ferramentas → Preferências → Exportar configurações…** e escolha um local fora das bibliotecas e dos backups existentes. A exportação inclui as mudanças em andamento no painel sem aplicá-las à biblioteca. Cada nova pasta datada de [backup](#backup-automático-da-biblioteca) também traz um `arvotsuki-settings.json` com as preferências já salvas.

Para recuperar só os ajustes ou levá-los a outra biblioteca, abra a biblioteca de destino e siga estes passos.

1. Em **Ferramentas → Preferências → Importar configurações…**, selecione o arquivo JSON exportado ou o de um backup.
2. Marque os grupos que deseja usar. **Conexões externas** e **Exclusão e histórico** começam desmarcados. Confira essas opções com cuidado. Elas podem permitir o carregamento automático de mídias da internet ou apagar versões antigas se você reduzir os limites do histórico.
3. Clique em **Revisar alterações**, confira os valores no painel e use **Salvar** para aplicar ou **Cancelar** para descartar o rascunho. Se mudar o idioma da interface, reabra o ArvoTsuki.

O JSON contém preferências pessoais, inclusive as dos plugins integrados. Ele deixa de fora notas, abas abertas, identificadores de notas e cadernos e caminhos de backup. Os plugins externos mantêm os ajustes da biblioteca de destino. Se algum idioma de OCR não estiver instalado, a seleção atual é preservada e o aplicativo não baixa modelos.

Ao abrir a biblioteca, o ArvoTsuki verifica as preferências, os atalhos e a posição da janela. Se algum arquivo estiver danificado, o programa guarda o original com a marca `.invalid-` no nome e procura a última cópia válida daquele arquivo. Se a recuperação for impossível, apenas as configurações afetadas voltam aos padrões. Um aviso identifica os arquivos envolvidos. Remover um arquivo de configuração intencionalmente continua redefinindo suas opções.

### Backup automático da biblioteca

Na primeira abertura do perfil, use **Escolher pasta…** para iniciar o primeiro backup ou **Configurar depois** para continuar sem ativá-lo. Nas demais bibliotecas, abra **Arquivo → Backup da biblioteca…** para configurar a cópia. Cada biblioteca tem seu próprio agendamento. Só a biblioteca aberta executa backups automáticos. A atualização preserva as configurações existentes.

Escolha uma pasta privada fora da biblioteca, de preferência em outro disco físico. Se o ArvoTsuki identificar que a pasta fica no mesmo volume ou disco da biblioteca, você pode manter a escolha, selecionar outra pasta ou cancelar. Uma falha nessa unidade pode atingir tanto as notas quanto o backup.

A primeira cópia começa após a confirmação do destino. Você também pode usar **Fazer backup agora**. É possível fechar o diálogo e continuar trabalhando. Mantenha o aplicativo aberto até aparecer **Último backup completo**.

Você pode deixar a mídia tocando. O ArvoTsuki salva a posição dos áudios e vídeos locais em todas as abas abertas quando você confirma a pasta, clica em **Fazer backup agora** ou chega a hora do backup automático. Se apenas a reprodução avançou, a verificação automática também cria uma cópia.

Se alguma posição não puder ser salva, a última cópia completa permanece intacta. Clique em **Tentar novamente** ou deixe a biblioteca aberta para uma nova tentativa automática em uma hora. O ArvoTsuki consulta as posições de novo a cada tentativa.

Durante a cópia, o ArvoTsuki bloqueia a troca de biblioteca ou de destino, a desativação e a limpeza do histórico. Espere o backup terminar antes de mover a pasta ou desconectar a unidade. Se o ArvoTsuki detectar que o destino desapareceu ou foi substituído, ele avisa que a operação falhou e conserva o registro da última cópia concluída. Esse registro indica onde a cópia foi feita. Se alguém a excluir pelo sistema operacional, o ArvoTsuki não poderá recuperá-la.

Com a opção ativa, o ArvoTsuki verifica a cada 24 horas se a biblioteca mudou. Se o prazo vencer com o aplicativo fechado, a verificação ocorre na próxima abertura.

Com o backup automático ativado, o ArvoTsuki confere a pasta de destino poucos segundos depois de abrir, mesmo que o último backup seja recente. Se a pasta sumiu ou outra ocupou o mesmo caminho, um aviso mostra o caminho configurado e a data da última cópia concluída, quando houver. As pastas guardadas apenas no histórico ficam fora dessa verificação.

- Se desconectou o disco, reconecte-o e clique em **Verificar novamente**. O ArvoTsuki retoma o agendamento e verifica se há alterações para copiar caso o prazo já tenha vencido.
- Se moveu a pasta, clique em **Escolher outra pasta…** e selecione o novo local. Ao confirmar, o ArvoTsuki inicia uma nova cópia e mantém as anteriores.
- **Depois** oculta esse aviso até a próxima abertura. O aplicativo continua conferindo a pasta a cada hora. Para verificar antes, abra **Arquivo → Backup da biblioteca…**.

Uma mudança só nas [configurações](#recuperar-configurações), nas marcações ou no progresso de leitura também conta. Cada backup inclui os arquivos e os dados de todas as leituras, mesmo quando várias delas usam um único PDF. Em discos compatíveis, os backups podem compartilhar espaço físico para anexos iguais e continuar independentes. Nos demais discos, reserve espaço para uma cópia completa por backup. Depois de uma sessão importante, use **Fazer backup agora** para guardar as alterações antes da próxima verificação.

O backup automático inclui as preferências dos plugins. Guarde separadamente os projetos locais para [reinstalá-los](plugins.pt-BR.md) se precisar restaurar a biblioteca em outro computador.

Se o backup falhar, você pode continuar escrevendo. O aviso e o painel de backup oferecem três opções.

- **Tentar novamente** faz uma nova cópia na pasta atual. Se o disco estiver desconectado, reconecte-o primeiro.
- **Escolher outra pasta…** troca o destino dos próximos backups e inicia uma cópia assim que você confirma a pasta. As cópias anteriores ficam onde estão.
- **Depois** fecha o aviso. Se o ArvoTsuki continuar aberto, ele tentará de novo uma hora após a falha.

Em **Ferramentas → Preferências**, procure **backup**. Acima de **Lembretes de backup**, **Backup da biblioteca…** mostra o estado e a pasta em uso. Clique para abrir o mesmo painel do menu **Arquivo**. As mudanças feitas no painel de backup valem imediatamente. Ao voltar às preferências, clique em **Salvar** para aplicar eventuais ajustes nos lembretes.

Os dois avisos vêm ativados e aparecem em uma faixa na primeira abertura após o prazo.

- **Sem pasta configurada**, o modo automático lembra a cada dois meses. Depois de dois avisos sem configurar uma pasta, o intervalo passa a seis meses. Também há opções fixas de 2, 6 ou 12 meses.
- **No mesmo volume ou disco**, o lembrete sugere outra unidade a cada 12 meses. Você pode reduzir o intervalo para 6 meses.

Na faixa, use **Configurar agora**, **Lembrar depois** ou **Não lembrar novamente**. Fechar o aplicativo sem escolher uma ação também adia o aviso. Desativar um lembrete preserva o outro, os backups programados e os alertas de falha.

Cada subpasta datada (`arvotsuki-…`) contém uma biblioteca independente com notas, estrutura dos cadernos, anexos locais, lixeira, histórico de versões, preferências e cópias de recuperação. Inclui todas as leituras de um mesmo PDF. Links para arquivos externos ou para sites continuam sendo links. O backup é legível por quem tiver acesso à pasta. Como cada cópia pode incluir vídeos grandes, confira o espaço disponível e remova manualmente as versões de que já não precisar.

Para interromper o agendamento, clique em **Desativar** e confirme. As cópias concluídas ficam na pasta. Se abrir o painel com o backup já desativado e clicar em **Concluir**, confirme que deseja continuar sem backup ou use **Voltar** para escolher o destino.

Para retomar, confira **Pastas recentes**. O ArvoTsuki guarda até três pastas por biblioteca e já marca a última usada. Selecione a pasta e clique em **Ativar backup** para iniciar uma nova cópia. Se a unidade estiver desconectada, reconecte-a ou use **Escolher outra pasta…**.

Use o **×** ao lado de uma pasta para remover o caminho da lista ou **Limpar histórico** para remover todos os caminhos sugeridos. As pastas e os arquivos no disco continuam intactos. Com o backup ativado, expanda **Pastas recentes** para limpar destinos anteriores. A pasta em uso fica separada. Para esquecer esse caminho também, desative o backup primeiro.

Em **Arquivo → Restaurar backup…**, o seletor começa na pasta de backups configurada para a biblioteca atual. Se o backup estiver desativado ou a pasta estiver indisponível, o aplicativo sugere sua pasta pessoal. Selecione a pasta datada que deseja restaurar.

Confira a prévia, dê um nome à nova biblioteca e confirme que conhece a origem do backup. **Restaurar e abrir** cria uma cópia independente com os cadernos, links, marcações de PDFs e a [Lixeira](#exclusão-e-restauração). Para trazer apenas as preferências para a biblioteca atual, escolha **Somente configurações**. Veja [como conferir um backup completo](your-files.pt-BR.md#conferir-um-backup-completo).

Na primeira abertura, você pode consultar versões automáticas e cópias de recuperação antigas antes que os prazos normais voltem a valer. Salve o que quiser conservar antes de fechar o aplicativo ou trocar de biblioteca.

## Fórmulas matemáticas

Digite `$x^2$` no meio da frase. A prévia acompanha a digitação. Feche com `$` ou pressione **Enter** para inserir a fórmula. **Esc** mantém o texto comum. Para uma fórmula centralizada, use `$$y=x^2$$` num parágrafo próprio ou comece um parágrafo com `$$` e pressione **Enter** para abrir o editor. Em listas e tabelas, escreva em linha.

Também é possível selecionar um trecho e pressionar **Alt+=**, clicar em **∑** na barra ou buscar **Inserir fórmula** na paleta de comandos. No editor, escreva o código TeX sem os cifrões, escolha **No texto** ou **Em bloco** e confirme com **Ctrl+Enter**.

- Use os botões abaixo do código para inserir fração, raiz, potência, índice, somatório, integral, matriz ou onda. Experimente selecionar `x+1` e clicar em **Raiz**. Para uma fração simples, digite `a/b` e pressione **Tab** dentro do editor de fórmulas.
- Clique na fórmula para selecioná-la. Para editar, dê um clique duplo ou pressione **Enter** ou **Espaço**. Se a expressão estiver incompleta, basta um clique para corrigir o código.
- O botão direito e **Shift+F10** abrem o menu com opções como **Copiar TeX**. A busca da biblioteca também encontra o TeX.
- Em **Ferramentas → Preferências**, desmarque **Ativar fórmulas matemáticas nas notas** para exibir o TeX sem renderização. Você pode reativar o recurso quando quiser. A [gravação em Markdown](markdown.pt-BR.md#fórmulas-matemáticas) preserva as fórmulas nas duas situações.

### Formato e aparência das fórmulas

Clique com o botão direito na fórmula e escolha **Converter em linha** ou **Converter em bloco**. Se a fórmula estava no meio da frase, voltar ao formato em linha na mesma sessão reúne os trechos que o editor separou, desde que continuem intactos. Ao reabrir uma nota com o bloco, a conversão coloca a fórmula em um parágrafo próprio.

Se o TeX ocupar várias linhas, **Converter em linha** abre o editor. Escolha **No texto** para conferir a prévia com as quebras de linha substituídas por espaços e confirme em **Salvar fórmula**. Se houver comentários com `%`, revise-os antes de juntar as linhas. Fórmulas em títulos, listas e tabelas permanecem em linha.

- **Tamanho.** No menu do botão direito, escolha **½×**, **1×**, **1,5×**, **2×** ou **4×** do tamanho original. Use **−** e **+** para ajustar de 10 em 10 pontos percentuais. A seta circular retorna a 100%.
- **Alinhamento.** Ao criar ou editar uma fórmula **Em bloco**, escolha entre **esquerda**, **centro-esquerda**, **centro**, **centro-direita** e **direita**. A prévia acompanha a escolha. O botão direito sobre a expressão oferece as mesmas posições. Os dois alinhamentos intermediários ficam a meio caminho entre o centro e a respectiva borda, mesmo quando você muda a largura da nota ou o tamanho da fórmula. O gráfico mantém a posição e o tamanho.
- **Fundo.** Ao criar, editar ou clicar com o botão direito, escolha uma cor da paleta ou use o conta-gotas para selecionar outra. A seta circular ao lado das cores restaura o fundo padrão do tema.

Em linha, a fórmula acompanha o tamanho e o alinhamento do texto e mantém a cor de fundo escolhida. O ArvoTsuki guarda o tamanho do bloco, o alinhamento e o gráfico para a próxima vez que você usar o formato em bloco. **Ctrl+Z** desfaz as alterações.

### Gráficos interativos

1. Em um parágrafo vazio, pressione **Alt+=** e clique em **Onda** (∿). Confirme com **Ctrl+Enter**. O exemplo insere `y = A\sin(x-t)` com o gráfico aberto. Se você já escreveu uma função em bloco, use **Mostrar gráfico** abaixo dela.
2. Arraste o ponto pela curva ou use **←** e **→**. Com **Shift**, o passo é maior. Clique em **Fixar ponto** e mova o outro para comparar os dois valores de `f(x)`.
3. Em **Animar**, escolha `t` e clique em **Reproduzir**. Observe a altura mudar para o mesmo `x`. Mova o controle de `A` para mudar a amplitude. Selecione **Ponto** e marque **Rastro** para percorrer a curva. Os controles permitem pausar, avançar um passo, reiniciar e mudar a velocidade.
4. Ajuste o zoom com **−** e **+** ou defina os intervalos em **Eixos**. A nota guarda os pontos, os parâmetros e os limites. Ao reabrir, a animação começa pausada. No modo somente leitura você pode explorar o gráfico sem gravar os ajustes.

A prévia usa [KaTeX](https://katex.org/docs/supported) e funciona offline. O gráfico aceita funções numéricas de uma variável com até quatro parâmetros, como `y=ax+b`, `f(x)=\frac{1}{1+x^2}` e `y=\sqrt{x}`. Use parênteses para agrupar argumentos. Expressões como matrizes e integrais continuam disponíveis como fórmulas.

## Tags nas notas

Para [alternar entre link, tag e fórmula](tag-links.pt-BR.md#alternar-entre-tag-e-link), pressione **Ctrl+Espaço** com a sugestão de `[[`, `#` ou `$` aberta. O ciclo percorre **Link → Tag → Fórmula → Link** e pula recursos desativados. Você pode começar por `[[` e escolher depois. A troca mantém o texto digitado e aguarda a confirmação.

Digite `#revisão` no texto da nota. **Espaço**, **Enter** ou **Tab** confirma a tag e deixa o cursor pronto para continuar. Para usar espaços, escreva `#"Direito Civil"` ou `#"Estudos/Direito Civil"` e confirme depois de fechar as aspas. Durante a digitação, use **↑** e **↓** para escolher uma sugestão ou clique nela. **Esc** mantém o texto comum. Um `#` sozinho seguido de espaço continua disponível para títulos Markdown.

Por padrão, a tag fica no ponto onde você a digitou e aparece uma vez no cabeçalho. Marque **Só no cabeçalho** na sugestão para guardar apenas o vínculo com a nota. Para mudar o comportamento padrão, procure **Ao digitar #tag** em **Ferramentas → Preferências**. A opção **Manter como texto comum** desativa as sugestões de hashtags. Colar texto simples com hashtags também preserva a escrita original.

Na nota aberta, clique no ícone de etiqueta ao lado das abas ou pressione **Ctrl+Shift+G**. Digite `Estudos/Direito/Civil` e pressione **Enter**. O ArvoTsuki reutiliza os níveis existentes, cria os que faltarem e vincula a nota a **Civil**. Você pode escolher uma cor, digitar outra tag ou clicar em **Concluir**. O `#` inicial é opcional. Os caminhos aceitam até seis níveis.

Marque **Inserir também no texto** para adicionar a tag no cursor, além do vínculo manual. Se houver uma seleção, a tag entra depois dela. Uma tag adicionada manualmente permanece no cabeçalho mesmo ao apagar a última ocorrência no texto.

Para escolher uma sugestão, use **↑** ou **↓** e confirme com **Enter**. Use **→** para começar uma subtag no caminho selecionado. Por exemplo, digite `est/dir`, escolha **Estudos/Direito** e pressione **→** para completar o caminho com `Penal`.

As tags ficam abaixo do título. Clique com o botão direito no glifo de uma tag e escolha **Ver notas com esta tag**. Clicar na tag ou no número abre a mesma lista. Filtre por título ou caminho, alterne entre **A → Z** e **Z → A** e clique em uma nota para abri-la em uma aba. A lista indica notas na Lixeira e permite localizá-las para restauração. Para ocultar os números, desmarque **Mostrar contagem de notas nas tags** em **Ferramentas → Preferências**.

Use o botão direito na tag para **Localizar no texto**. Repita para avançar à próxima ocorrência. **Remover esta ocorrência** apaga apenas a tag clicada no texto. Ao apagar a última, a tag sai do cabeçalho, a menos que tenha um vínculo manual. Use **Manter no cabeçalho** ou **Manter só enquanto estiver no texto** para mudar essa escolha. **Remover desta nota** desfaz o vínculo de uma tag que está só no cabeçalho.

Para [escolher uma nota por nome e tags ao criar um link](tag-links.pt-BR.md), digite `[[`, use **Ctrl+K** ou clique com o botão direito e escolha **Inserir link…**. Por exemplo, `artigo #"Direito Civil" #revisão` encontra notas com “artigo” no nome ou em um alias e com as duas tags. Você pode desligar e religar **Nome** ou **Tags** sem apagar a consulta.

Para organizar a biblioteca inteira, abra **Ferramentas → Gerenciar tags**.

- Pesquise por nome ou caminho, defina o mínimo e o máximo de notas e ordene por hierarquia, nome ou uso. Use o lápis para mudar a cor, o nome ou a tag pai.
- Em **Semelhantes**, confira grupos como `Revisão`, `Revisao` e `Revisões`. Selecione as tags que desejar e escolha **Mesclar…**. Use uma tag existente ou crie um destino. A prévia avisa sobre pais diferentes. A mesclagem preserva as subtags e conta cada nota uma vez.
- Use **Formato do nome** no lápis de edição ou em **Renomear em lote…**. No lote, o formato também se aplica ao prefixo e ao sufixo opcionais. Apenas os nomes selecionados mudam. A prévia mostra como ficam os caminhos das subtags. Escolha **Voltar** para ajustar, **Cancelar** para desistir ou **Confirmar renomeação** para gravar. Se duas tags ficarem com o mesmo nome sob o mesmo pai, a operação é bloqueada.
- **Órfãs** reúne as tags com zero notas vinculadas diretamente. Notas na Lixeira contam como uso. **Excluir todas as órfãs…** inclui as que estiverem fora da busca. Confira a prévia, pois subtags em uso sobem para o ancestral preservado mais próximo ou para a raiz. Se dois nomes entrarem em conflito, resolva a duplicidade antes de confirmar.

| Formato | Resultado para `revisão-de_PROVA hoje` |
| --- | --- |
| Maiúsculas | `REVISÃO-DE_PROVA HOJE` |
| Minúsculas | `revisão-de_prova hoje` |
| Inicial de cada palavra em maiúscula | `Revisão-De_Prova Hoje` |
| camelCase | `revisãoDeProvaHoje` |
| PascalCase | `RevisãoDeProvaHoje` |
| snake_case | `revisão_de_prova_hoje` |
| kebab-case | `revisão-de-prova-hoje` |
| Separar por espaços | `revisão de prova hoje` |

Para separar palavras já unidas, escolha um dos três últimos formatos. Por exemplo, **Separar por espaços** converte `revisãoDeProva` em `revisão de prova`.

As tags fazem parte do backup da biblioteca. As [tags no texto](markdown.pt-BR.md) são salvas no Markdown com um identificador estável. Alterar o nome, a cor ou a hierarquia atualiza a exibição sem reescrever as notas. Excluir uma tag da biblioteca preserva no texto o rótulo gravado.

## Buscar notas e trechos

Pressione **Ctrl+F** ou clique na lupa e digite uma palavra. A barra começa em **Nota atual**. Ao escolher **Biblioteca inteira** ou **Nota atual** em **Onde buscar**, o ArvoTsuki lembra essa escolha na biblioteca, inclusive depois de reiniciar. Os outros locais valem para a consulta atual. Fechar a barra descarta os filtros. **Ctrl+Shift+F** abre diretamente a biblioteca sem mudar a preferência.

Na nota, **Enter** avança e **Shift+Enter** volta pelas ocorrências destacadas no editor, inclusive entre palavras que atravessam uma mudança de formatação. A busca ignora maiúsculas e acentos, então `constituicao` encontra “Constituição”.

Em **Nota atual**, a busca percorre o texto da nota e os cartões abertos de Markdown e PDF na ordem em que aparecem. Se o termo também estiver no nome do arquivo, o nome conta como um resultado separado. Os cartões recolhidos continuam localizáveis pelo nome, sem abrir os arquivos.

Você já pode percorrer os resultados enquanto o leitor procura nas páginas dos PDFs. Ao chegar a um resultado no PDF, o leitor exibe a página e destaca o trecho. A busca em páginas digitalizadas segue as preferências de OCR.

Para procurar outra coisa só no documento, clique na lupa do cartão ou pressione **Ctrl+F** dentro dele. A busca da nota fica em pausa e seus realces somem. Pressione **Esc** na busca interna para retomar a da nota com o termo e a posição anteriores.

Em **Onde buscar**, escolha **Abas abertas** para consultar as notas na ordem da barra de abas, inclusive as restauradas ao iniciar. **Pasta atual** consulta as notas diretamente na pasta da nota. **Caderno atual** inclui os subcadernos. **Selecionar onde buscar** permite combinar notas, pastas e cadernos. O escopo **Abas abertas** também está disponível para mudar maiúsculas e minúsculas e ajustar tamanhos de imagens, vídeos, PDFs e sites em lote.

A busca comum considera os textos, as legendas, o código TeX e as propriedades personalizadas. Na biblioteca, inclui também os nomes das notas. A busca inclui a edição pendente da nota aberta.

Clique em um resultado ou pressione **Enter** para abrir a nota e manter a lista disponível. Só o último resultado aberto fica destacado, mesmo ao passar o mouse sobre outra linha ou recolher e reabrir a lista. O destaque desaparece ao mudar o termo, o local ou os filtros, ou ao encerrar a busca.

Ao refinar uma frase, a lista continua visível enquanto a busca é atualizada. Ao abrir um resultado, o ArvoTsuki centraliza o trecho ou objeto sempre que há espaço para rolar. Se uma tabela for mais alta que a área visível, você verá o início dela. Se buscou uma palavra dentro da tabela, a nota vai até a célula correspondente.

Clique fora da busca para recolher a lista e os filtros e ganhar espaço para ler a nota. Mover o ponteiro para fora mantém a lista aberta. Clique na barra ou pressione **Ctrl+F** para voltar aos resultados com os mesmos filtros. A seta ao lado do **×** também recolhe e mostra os resultados. **Esc** ou **Fechar pesquisa** encerra a busca.

### Buscar por tipo de conteúdo

Abra **Filtros** quando quiser restringir uma busca. Com o campo vazio, escolher um tipo lista as ocorrências desse tipo. Selecionar vários tipos inclui qualquer um deles. Os filtros de tags, data e cabeçalho restringem quais notas participam. Recolha **Filtros** para manter um resumo acima dos resultados.

- Para listar todos os vídeos do YouTube, use **Ctrl+Shift+F → Filtros → YouTube**. Em **Filtrar por tags**, marque por exemplo **Estudar**. A lista mostra cada vídeo das notas com essa tag, mesmo quando há vários na mesma nota.
- **Vídeos** inclui o YouTube e os arquivos de vídeo. **Áudios** inclui episódios do Spotify. Também há opções para imagens, PDFs, arquivos, links internos e links da web. Na busca por tipo, uma palavra pode corresponder à legenda ou ao destino do link. A busca usa os dados da nota e dispensa abrir os arquivos ou carregar o player.
- **Tabelas** procura nas células. **Texto** procura nos parágrafos fora de tabelas. **Fórmulas** aceita trechos do TeX, como `\frac` ou `x^2`, em fórmulas de linha e de bloco.
- Em **Buscar em**, escolha **Tudo**, **Nome**, **Conteúdo** ou **Cabeçalho**. Para ver somente os vídeos adicionados como propriedades, combine **Cabeçalho** com **Vídeos**.

**Todos** remove a restrição por tipo e mantém os outros critérios. **Limpar filtros** mantém o termo e o local. Para mudar texto em lote com **Localizar e aplicar**, volte a **Todos** antes de abrir a prévia.

Com o plugin **Propriedades** ativo, escolha **Buscar em → Cabeçalho** para pesquisar pelo nome ou pelo valor de um campo. Por exemplo, `responsavel` encontra as notas com o campo **Responsável** e `jose` encontra valores como “José Ávila”. A lista **Campo do cabeçalho** inclui as propriedades novas automaticamente. Ocultar uma propriedade mantém seu valor disponível para pesquisa.

Escolha um campo e marque **Valor exato** para comparar o valor inteiro, ignorando diferenças de acentos e de maiúsculas. Com essa opção marcada, uma pesquisa em branco encontra somente as notas em que o campo está presente e vazio.

Para combinar critérios, escolha **Nome** e digite `resumo` na busca principal. Selecione **Responsável** em **Campo do cabeçalho** e digite `jose` em **Valor do cabeçalho**. Deixar o valor em branco inclui todas as notas que têm esse campo, mesmo vazio. Você pode combinar o filtro com conteúdo, tags, locais e datas. Ao clicar em **Localizar e aplicar**, o painel mantém a seleção de notas que atendiam ao filtro de cabeçalho naquele momento e pesquisa no corpo dessas notas.

Em **Ferramentas → Preferências → Reconhecimento de texto (OCR)**, escolha o que entra na busca. Em bibliotecas novas, as opções começam desmarcadas. Em uma atualização, a escolha anterior para imagens é preservada.

- **Reconhecer texto de imagens neste dispositivo (OCR)** inclui anexos PNG, JPEG e WebP na busca da nota (**Ctrl+F**) e da biblioteca (**Ctrl+Shift+F**). Clique no resultado **Texto da imagem** para ir à captura. Use o botão direito para **Copiar texto da imagem** ou [revisar a transcrição](#recortar-imagens-e-extrair-texto).
- **Processar novas imagens automaticamente** prepara o texto em segundo plano ao salvar uma nota com novas imagens. As imagens anteriores são lidas sob demanda.
- **Buscar texto em PDFs digitalizados** inclui os PDFs anexados na pesquisa da biblioteca e também funciona com **Ctrl+F** dentro do leitor. Mantenha **Permitir abrir PDF dentro da nota** ativo. Clique no resultado para ir à página. O leitor prioriza o texto digital. Em páginas digitalizadas ou com a camada de texto danificada, usa o OCR. Em páginas mistas, verifica se há imagens grandes com traços de texto fora das áreas já cobertas. Fotos, textos muito pequenos ou com pouco contraste podem ficar de fora.

Com a busca em PDFs digitalizados ativa, abra **Texto desta página** no leitor para copiar o conteúdo ou criar uma nota. Em PDFs com texto selecionável, o leitor usa a posição das linhas para recuperar quebras e espaços entre estrofes. Se o OCR reuniu linhas de uma digitalização, você pode marcar **Preservar quebras de linha originais** antes de copiar.

Em **Idiomas do OCR**, português e inglês já vêm selecionados. Para acrescentar espanhol, francês, alemão, italiano, japonês, chinês simplificado ou hindi, clique em **Baixar**, marque o idioma e salve. Escolha de um a quatro idiomas. Os downloads e as remoções têm efeito imediato. Para remover um idioma em uso, desmarque-o e salve antes.

O reconhecimento usa a CPU e funciona offline. Só o download de idiomas adicionais exige acesso à rede. O aplicativo confere os dados baixados e mantém imagens, PDFs e transcrições no computador. A busca processa as cópias na biblioteca, sem baixar arquivos de links da web. Uma leitura extensa pode levar alguns minutos. Fechar a busca cancela a consulta em andamento.

Para conferir leituras pendentes ou limpar transcrições específicas, veja [Gerenciar o OCR](#gerenciar-o-ocr). Desativar a busca conserva o cache para quando ela for reativada.

Em **Data de criação**, escolha **Todo o período**, **Antes de**, **Depois de** ou **Entre datas**. Antes e depois excluem o dia informado. O intervalo inclui os dois dias e usa o calendário local. Deixe o texto vazio para listar as notas criadas no período escolhido.

Em **Filtrar por tags**, selecione **Todas as tags** ou **Qualquer uma das tags**. Marque **Incluir subtags** para que a busca por `Estudos` também encontre notas com `Estudos/Direito/Civil`. Você pode deixar o texto vazio para listar as notas ou combinar tags com texto, cadernos e datas. Os filtros acompanham a busca ao abrir **Localizar e aplicar**.

### Gerenciar o OCR

Abra **Editar → OCR da nota…** ou clique com o botão direito na aba ou na nota da barra lateral. O painel da nota lista imagens locais PNG, JPEG e WebP e PDFs incorporados. Cada arquivo aparece uma vez. **Sem OCR** filtra os anexos que ainda precisam de leitura nos idiomas atuais. Páginas com texto digital no corpo dispensam OCR.

A verificação não inicia o reconhecimento. Em um PDF grande, identificar as páginas digitalizadas pode demorar. Para guardar o resultado, ative a busca do tipo correspondente e clique em **Escanear** no anexo escolhido. Se houver várias páginas pendentes, escolha uma delas ou mantenha **Todas as pendentes**. **Cancelar** interrompe o trabalho e conserva as leituras já concluídas.

| O que limpar | Onde encontrar a ação |
| --- | --- |
| Uma imagem | Clique com o botão direito e escolha **Limpar OCR da imagem…**, logo abaixo de **Extrair texto da imagem…**. A borracha em vermelho suave identifica a limpeza do cache. |
| Um PDF ou uma seleção | Clique com o botão direito no PDF ou na seleção. Também é possível marcar anexos no painel **OCR da nota**. |
| Uma nota | Use **Limpar OCR da nota…** no painel, com as caixas de seleção desmarcadas. |
| Um caderno, incluindo subcadernos, ou várias notas e cadernos | Clique com o botão direito no caderno ou na seleção da barra lateral. |
| Resultados de uma busca | Use **Limpar OCR dos resultados…** na barra de busca. A ação alcança as imagens e páginas de PDF encontradas. Em consultas com resultados apenas de notas, **Limpar OCR das notas encontradas…** inclui todos os anexos dessas notas. |
| A biblioteca inteira | Use **Editar → Limpar OCR da biblioteca…** ou **Limpar cache de OCR** nas preferências. |

Confira o alcance na confirmação da limpeza. Imagens idênticas compartilham a mesma leitura, assim como páginas de PDF idênticas. A limpeza vale para todas as cópias desse conteúdo e conserva os arquivos, as notas, os textos já inseridos e as revisões salvas. Para excluir uma revisão, use **Histórico** na prévia da imagem. Uma nova busca pode gerar as transcrições novamente.

### Localizar e aplicar

Abra **Editar → Localizar e aplicar** com **Ctrl+H**. Se houver texto selecionado, ele preenche o primeiro campo. Você também pode abrir o painel pela busca rápida para aproveitar o termo, o escopo e o período escolhidos.

- Em **Substituir**, cada termo tem seu próprio texto de substituição. Deixe a substituição vazia para apagar o trecho. Os campos aceitam parágrafos e linhas vazias. As substituições de um lote consideram o texto original da nota. Quando dois termos começam no mesmo ponto, o mais longo tem prioridade.
- Em **Formatar**, você pode mudar a **Cor da fonte**, escolher um **Marca-texto** e combinar **Negrito**, **Sublinhado** e **Tachado**. A cor das letras pode ser escolhida pelo seletor ou pelo código hexadecimal. Para colorir a primeira palavra de cada título H2, por exemplo, deixe um único termo vazio e escolha **Título**, **Título 2 (H2)** e **Primeira palavra** em **Filtros da busca**.
- Os filtros também aceitam um glifo de bullet, um estilo de numeração, palavra inteira e distinção de maiúsculas ou acentos. **Primeira palavra** e **Última palavra** usam as quebras do documento. Variar a largura ou o zoom da nota preserva os resultados.
- Escolha **Gerar prévia** para comparar o antes e o depois. **Mostrar na nota** leva ao trecho. Aplique à ocorrência atual ou a todas as aplicáveis. Alterações na quantidade de linhas que afetariam a hierarquia de títulos ou listas aparecem como **Requer edição manual**.
- O painel aceita até 32 termos, 4.096 caracteres e 100 linhas por campo. Uma busca admite notas de até 4 MiB, até 1.000 ocorrências por nota e 10.000 por lote. Os dados das alterações e do desfazer têm um orçamento de 32 MiB por lote. Dividir ou unir muitos parágrafos de uma vez também pode exceder o limite de trabalho da nota. Uma prévia incompleta permite inspecionar e aplicar uma ocorrência individual.

O aviso após aplicar oferece **Desfazer alteração em lote**. Se uma nota mudar depois da prévia ou da aplicação, o aviso identifica o conflito e preserva a edição mais recente. Cancelar durante a gravação mantém disponível o desfazer para as notas já alteradas.

## Ordenar notas e cadernos

As setas **Subir seleção** e **Descer seleção** movem a seleção uma posição por clique. Use **Shift+clique** para selecionar um intervalo ou **Ctrl+Shift+clique** para acrescentar itens intercalados. Cada bloco avança dentro do seu próprio caderno ou da raiz. Um bloco que já chegou à borda fica no lugar enquanto os demais avançam.

Faça uma breve pausa na borda superior da linha de um caderno para ver a marca de inserção **antes do caderno**. O centro da linha destaca o caderno imediatamente. Solte ali para colocar os itens **no fim da lista dentro dele**.

- Com o **caderno aberto** e a lista no início, solte em qualquer ponto da borda inferior do cabeçalho para inserir antes do primeiro item. Se a rolagem ocultou o início da lista, essa borda funciona como o centro.
- Com o **caderno fechado ou vazio**, a borda inferior insere **depois do caderno**. Para inserir depois de um caderno aberto, use a borda superior do próximo item do mesmo nível ou recolha o caderno e use a borda inferior dele.

A preferência **Pedir confirmação ao mover vários itens** vale para o arraste e para as setas.

Quando o arraste muda a posição dos itens, inclusive ao reordenar um caderno, o aviso aparece à direita do painel. Clique em **Mostrar na árvore** para expandir os cadernos necessários, selecionar e realçar os itens movidos. O primeiro recebe o foco sem abrir outra nota.

Para ordenar por nome ou agrupar por tipo, selecione um item e use o botão de ordenação ao lado de **Expandir tudo**. A cor indica o nível e a dica mostra o tipo e o local da ordenação. Por exemplo, selecionar uma nota em **Estudos › Direito** permite organizar os filhos diretos de **Direito**. Selecionar **Direito** permite organizar seus irmãos em **Estudos**. Sem seleção, o destino é a raiz da biblioteca.

O diálogo começa com ordem crescente para o tipo selecionado. Você pode configurar cada tipo de forma independente.

| Escolha | Efeito |
| --- | --- |
| Ordem dos cadernos | Preservar a ordem manual, ordenar de A a Z ou de Z a A |
| Ordem das notas | Preservar a ordem manual, ordenar de A a Z ou de Z a A |
| Posição relativa | Manter os lugares de cada tipo, colocar os cadernos primeiro ou colocar as notas primeiro |

Para manter os cadernos no topo e alfabetizar somente as notas, mantenha a ordem atual dos cadernos, escolha **A → Z** para as notas e **Cadernos primeiro**. Para apenas agrupar, mantenha a ordem atual dos dois tipos e escolha qual aparece primeiro. A ordenação reconhece números nos nomes, como **Aula 2** antes de **Aula 10**. A prévia mostra os quatro primeiros itens do resultado antes de você clicar em **Ordenar**.

A ordem aplicada é salva na biblioteca. Você pode voltar a organizar por arraste e repetir a ordenação quando desejar. Na multisseleção, o último item selecionado determina o nível e o caderno pai. Para selecionar todas as notas e os cadernos desse nível dentro do mesmo pai, clique com o botão direito no item ou pressione **Shift+F10** com ele em foco e escolha **Selecionar irmãos**. O duplo clique no nome segue a ação do clique simples. A seta à esquerda controla a expansão.

## Importar e exportar notas

Para trazer uma coleção, guarde as notas e os anexos juntos. Abra **Arquivo → Importar notas…** e clique em **Escolher pasta**. Deixe **Incluir subpastas como cadernos** marcado para manter a organização. Para trazer apenas algumas notas, use **Escolher arquivos** e selecione os arquivos Markdown (`.md`, `.markdown`), HTML (`.html`, `.htm`) ou de texto (`.txt`).

| Origem | O que escolher |
| --- | --- |
| [Obsidian](https://obsidian.md/help/links) | A pasta do cofre. Inclua os destinos de links como `[[Aula 2\|próxima aula]]` e os arquivos incorporados como `![[Livro.pdf]]`. |
| [Joplin](https://joplinapp.org/help/dev/spec/interop_with_frontmatter/) | A pasta exportada em **Markdown com Front Matter**. Mantenha `_resources` dentro dela. |
| [Evernote](https://help.evernote.com/hc/en-us/articles/209005557-Export-Notes-and-Notebooks-as-ENEX-or-HTML) | A exportação **HTML de várias páginas**, com um arquivo por nota e a pasta de recursos. Se houver um índice HTML, ele também vira uma nota. |
| OneNote | Uma pasta de páginas convertidas em Markdown ou HTML. O [OneNote Markdown Exporter](https://github.com/alxnbl/onenote-md-exporter) é uma ferramenta externa para gerar Markdown. |

Descompacte arquivos ZIP antes de começar. ENEX, JEX, ONE e ONEPKG precisam de conversão prévia. As instruções também aparecem em **Como trazer notas de outro aplicativo?** na janela de importação.

### Confira a prévia

Confira o novo caderno, os totais e os avisos por arquivo. No exemplo, falta a nota `Revisão.md`. Use **Voltar** para escolher uma pasta que inclua o destino ou **Importar notas** para continuar com a referência como texto.

O ArvoTsuki copia os dados localmente e mantém os originais intactos. Ao repetir a importação, ele cria outro caderno com um sufixo como `(2)`. No fim, você pode **Abrir primeira nota** ou, com a Lixeira ativa, **Desfazer importação** para mover o caderno inteiro para a Lixeira.

- **Markdown.** Títulos, listas, tarefas, tabelas, blocos de código e formatação permanecem no documento. O cabeçalho YAML original é preservado. Título, data de criação, tags hierárquicas e propriedades simples compatíveis também passam para a biblioteca. Na ausência de uma data válida, vale a última modificação do arquivo.
- **Links e anexos.** Os destinos precisam estar entre as notas selecionadas. Referências ambíguas ou ausentes recebem avisos. Uma seção sem identificador compatível pode abrir no início da nota. Imagens, PDFs, áudio e vídeo locais compatíveis são copiados quando referenciados. Imagens remotas viram links. Arquivos ocultos e atalhos simbólicos ficam de fora.
- **Outros formatos.** HTML vira Markdown simples e pode perder estilos e posicionamento. TXT mantém a pontuação como texto. Blocos de plugins permanecem como texto ou código, sem executar o plugin.
- **Coleções grandes.** Divida a importação se ultrapassar 10 mil notas, 16 MiB por nota, 128 MiB de texto no total ou 100 mil itens examinados. O caderno novo conta como o primeiro dos dez níveis possíveis.

### Leve as notas para outro leitor

Em **Arquivo → Exportar notas…**, escolha a nota atual, um caderno com seus subcadernos ou a biblioteca inteira. Use **Conferir exportação** e depois **Escolher pasta e exportar**. Também é possível clicar com o botão direito em uma nota ou caderno na árvore. Ambos os comandos estão na paleta (**Ctrl+P**).

A exportação cria uma pasta nova com nomes legíveis, arquivos `.md`, links relativos entre os itens escolhidos e uma cópia de cada anexo compartilhado em `_resources`. Mova a pasta inteira para manter os links. Um link para outra nota fora da seleção continua dependendo do ArvoTsuki.

Campos já presentes no YAML original têm prioridade. Propriedades especiais podem virar texto ou links. O PDF exportado contém o arquivo original, sem as marcações do leitor. Para restaurar a biblioteca com preferências e dados do leitor, use o [backup da biblioteca](#backup-automático-da-biblioteca).

## Criar cadernos e notas por script

Um script pode descrever a biblioteca em JSON e passá-la ao ArvoTsuki. O [exemplo pronto](../exemplos/estrutura.json) cria **Curso de História → Brasil → Aula 1** e preenche a nota com Markdown. Com a janela aberta, use **Arquivo → Importar estrutura…** e selecione o JSON.

O comando de terminal usa a última biblioteca selecionada no perfil. Confira o nome no painel **Cadernos** e feche o ArvoTsuki. Se a biblioteca estiver indisponível, a importação é interrompida. Execute o comando na raiz do projeto após `npm run build`.

```sh
npm run --silent importar -- exemplos/estrutura.json
```

O executável do pacote aceita os mesmos dados, inclusive em máquinas sem Node.js instalado. Ajuste o nome do arquivo conforme a versão que você gerou.

```sh
./release/ArvoTsuki-0.22.0-rc.3.AppImage --importar-arvore exemplos/estrutura.json
```

Em uma tarefa agendada no Linux sem sessão gráfica, acrescente `--ozone-platform=headless` antes de `--importar-arvore`.

Para gerar a estrutura diretamente em Python, use `-` para enviar o JSON em UTF-8 pela entrada padrão. No Windows, ajuste `executavel` para o caminho de `ArvoTsuki.exe` na pasta extraída.

```python
import json
import subprocess
import sys

executavel = "./release/ArvoTsuki-0.22.0-rc.3.AppImage"
comando = [executavel]
if sys.platform == "linux":
    comando.append("--ozone-platform=headless")
estrutura = {"items": [{
    "kind": "notebook",
    "name": "Caderno de revisão",
    "children": [
        {"kind": "page", "name": f"Aula {n}", "markdown": f"# Aula {n}\n"}
        for n in range(1, 4)
    ],
}]}
processo = subprocess.run(
    [*comando, "--importar-arvore", "-"],
    input=json.dumps(estrutura), capture_output=True, encoding="utf-8", check=True,
)
resultado = json.loads(processo.stdout)
print(resultado["created"], resultado["items"][0]["id"])
```

- `items` contém as raízes a importar. Cadernos (`notebook`) aceitam `children`. Notas (`page`) podem ficar na raiz ou em qualquer caderno e aceitam `markdown`. O primeiro caderno conta como nível 1. Uma nota dentro do décimo caderno ocupa o nível 11.
- Para acrescentar itens a um caderno existente, use o campo opcional `parentId` junto de `items`, com o UUID do caderno. Também é possível repetir o caminho de cadernos pelos nomes.
- A saída do comando é um JSON com `created`, `reused` e `items`. Cada item traz seu UUID, pai, nome, tipo e posição. Os novos irmãos entram no final, na ordem declarada.
- Reexecutar o mesmo arquivo preserva os UUIDs. O nome identifica o item dentro do mesmo caderno e diferencia maiúsculas de minúsculas. Se houver nomes ambíguos, tipos incompatíveis ou diferença entre o Markdown fornecido e o corpo da nota existente, a importação inteira é recusada. A comparação preserva a distinção entre quebras de linha e ignora a data de criação gerada pelo aplicativo. Omita `markdown` para referenciar uma nota independentemente do conteúdo atual. Em uma nota nova, a omissão cria um corpo vazio.
- Em caso de erro, o comando termina com código diferente de zero e descreve a causa na saída de erro. Para experimentar em um [perfil de teste](getting-started.pt-BR.md#usar-uma-biblioteca-de-teste), defina `ARVOTSUKI_DATA_DIR` antes de executar o comando.

## Exclusão e restauração

Na barra lateral, o ícone da **Lixeira** ganha traços e o total de itens aparece ao lado do nome quando há algo para restaurar. Um caderno com três notas conta como **4**. Quando a Lixeira fica vazia, os traços e o número desaparecem. A dica do botão e os leitores de tela informam o total mesmo quando é zero.

Na árvore, clique com o botão direito em um item selecionado ou pressione **Shift+F10** com ele em foco. Escolha **Enviar para a lixeira…**. Na nota aberta, o botão **Opções da nota** (⋯) também oferece esse comando. A tecla **Delete** mantém a seleção da árvore intacta.

**Ctrl+Z** desfaz o último envio à Lixeira quando a árvore está em foco. Após excluir, o foco fica na árvore. Você pode mover o ponteiro para fora do painel e usar o atalho. Quando voltar a editar a nota, **Ctrl+Z** volta a agir no texto. Os atalhos personalizados de desfazer e refazer também valem para a árvore.

- Uma seleção de várias notas e cadernos volta em um só passo, com seus subcadernos e conteúdos. Os itens restaurados recebem um breve destaque. Se houver nomes repetidos no mesmo nível, a numeração visual **(1/2)**, **(2/2)** distingue os itens sem alterar os nomes salvos.
- O botão **Desfazer** em cada aviso recupera o lote daquele aviso. Se o local original estiver indisponível, os itens afetados vão para **Recuperados**. O atalho continua funcionando quando o aviso desaparece ou está desativado.
- **Ctrl+Y** ou **Ctrl+Shift+Z** refaz o envio à Lixeira. Se você alterar o conteúdo restaurado ou incluir novas notas em um caderno recuperado, o ArvoTsuki protege essas mudanças e interrompe a operação. Uma nova exclusão limpa a sequência de refazer.
- Use **Ctrl+P** para procurar **Desfazer envio à Lixeira** ou **Refazer envio à Lixeira**. A paleta mostra a quantidade de notas e cadernos da operação disponível.

O histórico de exclusões dura até o encerramento da sessão. Depois disso, use a **Lixeira** para recuperar os itens arquivados. Ao restaurar ou apagar definitivamente uma das entradas de um lote pela Lixeira, use a própria Lixeira para recuperar as demais. Exclusões permanentes ficam fora do histórico.

Em **Ferramentas → Preferências**, a Lixeira vem ativada. Você pode escolher separadamente quando ver o pedido de confirmação.

| Seleção enviada à Lixeira | Confirmação padrão |
| --- | --- |
| Um ou mais cadernos, incluindo seu conteúdo | Sim |
| Várias notas | Sim |
| Uma nota | Não |

Quando a seleção combina notas e cadernos, basta uma das regras aplicáveis estar marcada para o aplicativo pedir confirmação. Para confirmar todos os envios, mantenha as três caixas marcadas. Ao desativar a Lixeira, o comando passa a ser **Excluir permanentemente** e sempre exige confirmação. Itens que já estavam arquivados continuam disponíveis na **Lixeira**, na parte inferior do painel.

Quando a confirmação aparece, ela informa quantos links de outras notas ficarão indisponíveis. Clique na contagem para ver as referências e abrir uma citação na nota de origem. A **Lixeira** também mostra as referências de cada entrada. Antes da exclusão definitiva, confira o aviso sobre os links que continuarão quebrados.

Cada linha da **Lixeira** corresponde a um grupo que você pode restaurar. A contagem de itens inclui cada caderno, subcaderno e nota. Por exemplo, quatro notas avulsas e um caderno com três notas aparecem como **5 grupos · 8 itens** na Lixeira e na prévia do backup. Uma nota excluída antes do caderno continua em um grupo separado.

Marque as entradas desejadas ou use **Selecionar todos**. A seleção tem sua própria contagem de grupos e itens. Clique em **Restaurar selecionados** para escolher os locais originais ou um caderno comum. **Excluir selecionados** apaga só as entradas marcadas. **Esvaziar lixeira** abrange todas as entradas exibidas, inclusive o conteúdo dos cadernos arquivados. Ações individuais e em lote sempre abrem uma confirmação antes de restaurar ou apagar.

Os avisos da biblioteca aparecem no canto inferior esquerdo, exceto os de movimentação por arraste. A contagem inclui as notas e os cadernos afetados, inclusive os itens aninhados. Ao mover itens para outro caderno ou para a raiz, o aviso também informa o destino. Os avisos desaparecem após seis segundos e podem ser fechados no **×**. Para desativá-los, desmarque **Ferramentas → Preferências → Mostrar avisos de ações da biblioteca**.

**Restaurar** oferece o local original quando disponível, inclusive a raiz da biblioteca. Uma nota excluída antes de seu caderno tem uma entrada independente. Você pode restaurar o caderno primeiro e depois a nota, escolher outro destino para ela ou usar **Recuperados**. Restaurar um caderno traz os subcadernos e notas que estavam nele no momento da exclusão. A exclusão definitiva de uma entrada já arquivada também exige confirmação.

## Modo somente leitura

Para consultar uma nota sem alterá-la por engano, clique no **livro aberto** ao lado das abas, use **Exibir → Modo somente leitura** ou pressione **Ctrl+Shift+M**. O ArvoTsuki termina de salvar as edições pendentes antes de proteger a nota. Se houver um erro, a nota continua em edição para você corrigir o problema.

A escolha vale **para cada nota** e continua valendo depois de fechar a aba ou reiniciar o aplicativo. Você pode manter um texto de referência protegido enquanto escreve em outra aba. O livro na aba identifica a nota protegida.

- **Consultar.** Selecione e copie texto, pesquise com **Ctrl+F**, percorra o sumário, recolha títulos, ajuste o zoom e reproduza mídias. Links existentes abrem com um clique. Arraste sobre o texto do link para selecioná-lo.
- **Proteger.** Digitação, recorte, colagem, arraste de objetos e cliques em tarefas não alteram a nota. O título, os campos do cabeçalho e as atribuições de tags ficam protegidos. Plugins de consulta continuam disponíveis. O ArvoTsuki recusa gravações de plugins e de operações em lote nas notas protegidas.
- **Voltar a editar.** Clique em **Editar nota**, use o mesmo atalho ou procure a ação na [paleta de comandos](#paleta-de-comandos). Para mudar o atalho, procure por **Modo somente leitura** em **Ferramentas → Atalhos de teclado**.

O modo evita edições acidentais dentro do ArvoTsuki. A organização da biblioteca, a Lixeira, o catálogo compartilhado de tags e os marcadores próprios dos PDFs continuam disponíveis. Os arquivos no disco mantêm suas permissões originais.

## Modo noturno

O modo noturno ajusta a aparência das notas e dos PDFs sem mudar o tema da interface.

Para escurecer a página, pressione **Ctrl+Shift+D** ou clique no **livro com lua e estrela** na barra superior. O botão de lua ao lado alterna entre os temas claro e escuro.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/night-mode.pt-BR.png">
  <img src="media/night-mode.pt-BR.gif" alt="A nota e o PDF escurecem e a barra de ferramentas continua clara. Com Preto e branco ativado e Preservar imagens desativado, as duas fotos de aves aparecem em tons de cinza.">
</picture>

*À esquerda, uma nota com a fotografia de um cardeal-vermelho. À direita, um guia de aves em PDF aberto no leitor lateral.*

Clique na **seta à direita do livro** ou use o **botão direito** sobre ele. Em **Aplicar a**, escolha **Notas e PDFs** (padrão), **Somente PDFs** ou **Somente notas**. Em **Somente PDFs**, a nota mantém as cores originais enquanto você lê um PDF na nota, em tela cheia ou no leitor lateral. Quem já tinha desmarcado **Aplicar aos PDFs** começa com **Somente notas**.

Com o modo ligado, a mudança aparece na hora. Com ele desligado, o ArvoTsuki guarda a escolha para a próxima ativação. As mesmas opções ficam nas **Preferências**, na seção **Modo noturno**.

- **Preservar imagens** mantém as cores de fotos, miniaturas e imagens dos PDFs. Vem ativada. Se um PDF digitalizado continuar claro, desmarque essa opção para escurecer também as páginas que são imagens.
- **Preto e branco** exibe a leitura em tons de cinza. Para incluir as imagens, desmarque **Preservar imagens**.

A escolha vale para a biblioteca e permanece ao reabrir o aplicativo. Você pode alternar o modo também em **Exibir → Modo noturno** e na [paleta de comandos](#paleta-de-comandos). Para trocar o atalho, abra **Ferramentas → Atalhos de teclado**.

O modo funciona durante a edição e em [somente leitura](#modo-somente-leitura). As cores originais continuam no Markdown, nos anexos e no texto copiado com formatação. Sites incorporados e vídeos em reprodução mantêm suas próprias cores.

## Paleta de comandos

Pressione **Ctrl+P**, clique em **Comandos** na barra superior ou abra **Ferramentas → Paleta de comandos…**. Digite parte do que procura. Use **↑** e **↓** para escolher um resultado e **Enter** para executá-lo. **Esc** fecha a paleta e devolve o foco ao ponto de partida.

- Para **editar uma nota**, deixe o cursor onde deseja inserir uma tabela e procure por `tabela`. Para formatar um trecho, selecione-o antes de abrir a paleta e procure por `negrito`. As ações de edição usam a seleção original.
- Para **abrir uma nota ou um caderno**, combine palavras do título e do caminho em qualquer ordem. Por exemplo, `revisao artigo` encontra a nota **Artigo** no caderno **Revisão**. Confira o caminho sob o título para distinguir notas com o mesmo nome. **Ctrl+Enter** ou **Ctrl+clique** abre o resultado em uma nova aba.
- Para **ajustar uma preferência**, procure por algo como `lembrar posição de leitura`. A janela de preferências abre com a busca preenchida. Para procurar no texto das notas, execute **Pesquisar na biblioteca**.

Use os filtros **Comandos**, **Notas**, **Cadernos**, **Preferências** e **Plugins** para restringir a busca. **Tudo** volta a mostrar todas as categorias. Com uma nota aberta, **Ctrl+Shift+P** continua disponível para os [comandos de plugins](plugins.pt-BR.md).

Se você já usava **Ctrl+P** para outra ação, o ArvoTsuki preserva essa escolha. Para definir um novo atalho, procure por **Paleta de comandos** em **Ferramentas → Atalhos de teclado**. Feche outras caixas de diálogo antes de abrir a paleta. Se um site incorporado capturar o teclado, use o botão **Comandos**.

## Teclado

Em **Ferramentas → Atalhos de teclado**, pesquise pelo nome do comando ou pela combinação. Clique no atalho e pressione as teclas que deseja usar. **Esc** cancela a gravação e **Delete** remove a combinação. A seta circular ao lado de cada comando restaura seu padrão. **Restaurar todos** repõe os padrões de todos os grupos, inclusive os que a pesquisa ocultou. Confirme as alterações em **Salvar**.

Uma combinação pode servir a comandos diferentes conforme o foco. Por exemplo, **Ctrl+Shift+T** amplia a seleção por coluna dentro de uma tabela e reabre a última aba fechada fora dela. Quando a nova combinação conflita com algum comando, confira os nomes na janela de confirmação. **Substituir** transfere a combinação. O filtro **Substituídos** mostra os comandos que a perderam, a tecla anterior e quem a usa agora. Eles permanecem nessa lista até receberem outro atalho ou até você restaurar todos os padrões.

Você também pode abrir o gerenciador em **Ferramentas → Preferências → Atalhos de teclado**. Nesse caso, clique em **Voltar às preferências** e depois em **Salvar**. O campo de atalho da nota de rodapé usa as mesmas configurações. Os atalhos alternativos têm entradas próprias. Teclas de digitação, ações nativas dos campos de texto e gestos do mouse continuam disponíveis nos respectivos controles.

| Ação | Atalho padrão |
| --- | --- |
| Abrir a paleta de comandos | Ctrl+P |
| Alternar o modo somente leitura da nota aberta | Ctrl+Shift+M |
| Alternar o modo noturno nos conteúdos escolhidos | Ctrl+Shift+D |
| Mover uma linha, seu ramo ou a faixa selecionada para cima ou para baixo | Alt+↑ / Alt+↓ |
| Selecionar linha, ramo e nota | Ctrl+T |
| Ampliar a seleção dentro da tabela | Ctrl+T a partir da linha de texto ou Ctrl+Shift+T pela coluna |
| Inverter a seleção de células na tabela inteira | Ctrl+I com células selecionadas |
| Inserir linha abaixo | Ctrl+Enter |
| Inserir coluna à esquerda ou à direita | Alt+Shift+← / Alt+Shift+→ |
| Excluir a linha atual ou as linhas selecionadas | Alt+Delete |
| Excluir a coluna atual ou as colunas selecionadas | Alt+Shift+Delete |
| Excluir linha ou coluna vazia a partir da primeira célula | Delete duas vezes ou Ctrl+Delete duas vezes |
| Navegar entre inícios de blocos | Ctrl+↑ / Ctrl+↓ |
| Voltar ou avançar no histórico de notas | Alt+Shift+↑ / Alt+Shift+↓ |
| Alternar entre as duas últimas notas | Ctrl+Tab |
| Alternar sugestão entre link, tag e fórmula durante a digitação de `[[`, `#` ou `$` | Ctrl+Espaço |
| Inserir ou editar fórmula | Alt+= |
| Inserir nota de rodapé | Ctrl+Shift+N |
| Confirmar o texto da nota de rodapé ou gerar a prévia em Localizar e aplicar | Ctrl+Enter no campo ou painel correspondente |
| Organizar filhos da linha atual ou linhas selecionadas | Ctrl+Shift+O |
| Aumentar o recuo | Tab ou Alt+→ |
| Diminuir o recuo | Shift+Tab ou Alt+← |
| Abrir o menu de contexto da nota ou do caderno com foco na árvore | Shift+F10 |
| Renomear a nota ou o caderno com foco na árvore | F2 |
| Alternar bullet / numeração | Ctrl+. / Ctrl+; |
| Alternar entre tarefa pendente, concluída e linha sem caixa | Ctrl+L |
| Criar ou dividir item / quebrar linha no mesmo item | Enter / Shift+Enter |
| Negrito / itálico / sublinhado | Ctrl+B / Ctrl+I / Ctrl+U |
| Tachado | Ctrl+Shift+X |
| Desfazer / refazer | Ctrl+Z / Ctrl+Shift+Z ou Ctrl+Y |
| Salvar / inserir link / pesquisar | Ctrl+S / Ctrl+K / Ctrl+F |
| Pesquisar na biblioteca | Ctrl+Shift+F |
| Abrir comandos de plugins | Ctrl+Shift+P |
| Localizar e aplicar | Ctrl+H |
| Ampliar / reduzir a visualização da nota | Ctrl++ / Ctrl+- ou Ctrl+roda do mouse sobre a nota |
| Voltar ao zoom de 100% | Ctrl+0 |

**Incluir subitens**, ao lado dos botões de recuo, vem marcada e guarda sua escolha entre sessões. Com ela marcada, mudar o recuo da primeira linha desloca o ramo inteiro, inclusive parágrafos mais recuados que estejam fora da lista no Markdown. Isso vale também para um ramo que começa em uma linha sem marcador. Desmarque a caixa para deslocar apenas a linha atual ou as linhas selecionadas. O [conteúdo recolhido](#editar-e-mover-conteúdo-recolhido) acompanha o título.

Cada passo de recuo equivale a `4ch`. Com a opção marcada, Tab aninha o item sob o anterior quando há um pai disponível. No primeiro item sem esse pai, Tab desloca o ramo um passo. Quando a linha mais profunda chega ao nível 16, o ramo para de avançar. Em uma nota estreita, a rolagem horizontal permite ler os itens mais recuados. Shift+Tab preserva o marcador ao chegar à margem inicial. Use Ctrl+. ou Ctrl+; para desligar o marcador correspondente.

Alt+↑/↓ move uma linha ou seu ramo. Uma linha vazia encerra o ramo mesmo quando tem recuo. Para mover um trecho inteiro, selecione a faixa e use Alt+↑/↓ para mudar a ordem ou Alt+←/→ para mudar o recuo. A faixa pode incluir imagens, vídeos e linhas vazias. Para selecionar de uma mídia até outra, clique na primeira imagem ou no rodapé do vídeo e use Shift+clique na última. Mantenha Alt pressionado para atravessar outras linhas com o bloco original. O submenu **Ferramentas → Atalhos de teclado** mostra as combinações ativas. [Movimentação pelo teclado](lists.pt-BR.md#movimentação-pelo-teclado)

## Arquitetura e dados

O [guia de marca e identidade técnica](branding.pt-BR.md) explica como trocar o nome público e o ícone, além de testar a reabertura da mesma biblioteca. O Electron usa `folio-asset`, `folio-media` e `folio-player` para acessar recursos durante a sessão.

| Camada | Responsabilidade |
| --- | --- |
| `electron/main.ts` | Ciclo de vida da janela, sandbox, validação da origem IPC, anexos e abertura de links |
| `electron/preload.ts`, `src/shared/api.ts` | Interface tipada exposta por meio de contextBridge |
| `electron/storage.ts` | SQLite para hierarquia e ordem, Markdown em UTF-8 para notas e JSON para preferências |
| `electron/recovery.ts` | Rascunhos locais, verificação de integridade e retenção da cópia anterior à limpeza |
| `electron/note-versions.ts` | Histórico comprimido por UUID, verificação de integridade e limites de retenção |
| `electron/plugins.ts`, `src/plugins/` | Instalação local, registro de comandos e execução isolada de scripts |
| `src/editor/` | Esquema Tiptap/ProseMirror, conversão Markdown, comandos estruturais e sanitização |
| `src/ui/` | Interface React, sessão da nota e fila de salvamento com controle de revisão |

Cada biblioteca guarda as notas em `pages/`, os anexos locais em `assets/` e suas próprias preferências. No Linux, o perfil separa dados, configuração, estado e cache. A pasta padrão da biblioteca original é `~/.local/share/arvotsuki/libraries/original/` no Linux e `%APPDATA%\ArvoTsuki\` no Windows. Se você [escolher um perfil com `ARVOTSUKI_DATA_DIR`](storage.pt-BR.md#localização), a biblioteca original fica na raiz da pasta indicada.

Use **Arquivo → Backup da biblioteca…** em cada biblioteca. Para uma cópia manual do perfil, feche o aplicativo e inclua as pastas de dados, configuração e estado, inclusive os arquivos ocultos. Preserve à parte as bibliotecas externas e os arquivos vinculados.

O codec converte CommonMark/GFM em nós do editor e verifica a semântica antes de gravar. Tabelas simples com cabeçalho usam GFM. Tabelas redimensionadas e formatações como cor e fonte usam HTML controlado. Trechos de sintaxe incompatível permanecem como blocos literais preservados. O salvamento pode normalizar a grafia do Markdown. [Subconjunto Markdown e limites de interoperabilidade](markdown.pt-BR.md) · [Comandos de listas e recuo](lists.pt-BR.md)

## Testar e empacotar

Depois de instalar as dependências com `npm ci`, execute na raiz do projeto o comando que corresponde à tarefa desejada.

| Tarefa | Comando |
| --- | --- |
| Executar os testes do Vitest | `npm test` |
| Compilar e testar a interface no Electron | `npm run test:e2e` |
| Testar imagens e PDFs com o [motor de OCR](ocr.pt-BR.md) | `npm run test:ocr` |
| Gerar o AppImage para Linux | `npm run package:linux` |
| Gerar o ZIP para Windows x64 | `npm run package:win` |

Os testes de áudio e vídeo geram amostras temporárias. Veja os [requisitos de FFmpeg e ffprobe](../CONTRIBUTING.md#check-your-change) antes de executar a suíte completa.

Vitest cobre o codec, os comandos, as revisões de salvamento e as operações reais em SQLite e arquivos temporários. Playwright inicia o Electron com uma biblioteca isolada para verificar teclado, arraste, formatação, conflitos, anexos e reabertura. No Linux, os testes usam o backend gráfico headless do Electron, que isola o teclado e o mouse da sessão pessoal.

Os [testes do Electron](../tests/e2e/electronFixture.ts) desativam a saída de áudio com `--disable-audio-output` e `--mute-audio`, inclusive na sessão Wayland. O player continua decodificando a faixa de áudio e avançando o vídeo. No Linux, quando `pactl` está disponível e conectado, o [teste de abertura de mídia](../tests/e2e/open-default-media.spec.ts) verifica se algum processo dessa instância criou um fluxo de reprodução. Para repetir a verificação, execute `npm run test:e2e -- tests/e2e/open-default-media.spec.ts`.

Cada teste acompanha as janelas do Electron que abriu e confere o encerramento dos processos antes de remover o perfil temporário. Se o processo do Playwright responsável pelo teste desaparecer, a [entrada exclusiva dos testes](../tests/e2e/electron-main.cjs) encerra a instância. Ao final da rodada, o Playwright confere os PIDs registrados por ela e sinaliza qualquer instância que permaneça ativa. As janelas abertas pelo atalho do sistema ou por `npm run dev` mantêm a reprodução normal.

Para verificar a imagem de um MKV H.264 de 10 bits na GPU da sessão Wayland, execute `ARVOTSUKI_TEST_WAYLAND=1 npm run test:e2e -- --grep "High 10"`. O teste abre uma janela com perfil temporário e confere a cor exibida e a decodificação de áudio em silêncio.

Os comandos de empacotamento criam os arquivos em `release/`. O pacote Windows x64 é gerado sem assinatura de código. Em **Ferramentas → Sobre o ArvoTsuki**, você pode consultar as [licenças do aplicativo e da documentação](../LICENSING.md) mesmo sem internet. Os [avisos de terceiros](../THIRD_PARTY.md) acompanham a distribuição.

O [roteiro do projeto](../ROADMAP.md) apresenta as prioridades para as primeiras versões públicas.
