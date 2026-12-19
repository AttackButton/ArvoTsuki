# Tabelas e células no ArvoTsuki

[English](tables.md) · [Todos os guias](README.pt-BR.md) · [Consultar o formato salvo](markdown.pt-BR.md) · [Manual](manual.pt-BR.md)

## Mostrar ou ocultar divisórias

Abra o menu de contexto de qualquer célula. **Ocultar divisórias entre linhas** retira as linhas horizontais internas. **Ocultar divisórias entre colunas** retira as verticais. Você pode ocultar ambas e conservar o contorno da tabela. Use **Mostrar divisórias** na direção desejada para restaurar as bordas anteriores. A escolha acompanha cada tabela, inclusive dentro de outra tabela, e aceita desfazer e refazer.

## Copiar uma tabela de uma imagem

Em **Extrair texto da imagem…**, escolha **Em tabela** quando disponível. Confira as células e corrija o texto com um clique. **Destacar colunas** permite escolher fundo, marca-texto ou ambos. Para reunir os blocos de cada coluna, marque **Uma célula por coluna**.

**Linha em branco entre parágrafos** vem marcada por padrão. Em uma célula com vários parágrafos, desmarque a opção para separá-los apenas por uma quebra simples. A quantidade de linhas e colunas da tabela permanece a mesma. A prévia lembra essa escolha e **Uma célula por coluna** nas próximas extrações da biblioteca.

Use **Inserir tabela** para colocá-la junto da imagem ou **Copiar tabela** para colá-la em outra nota com **Ctrl+V**. As duas ações mantêm as células, os destaques e as listas escolhidas. Em um editor de texto simples, a cópia da prévia mantém as aspas originais, as tabulações entre colunas e as quebras de linha.

## Preencher uma tabela

1. Abra **Inserir tabela** e escolha **Tabela rápida**. Você começa com uma única célula. Se preferir começar com várias, use os campos de linhas e colunas do mesmo diálogo.
2. Digite **Disciplina**, pressione **Alt+Shift+→**, digite **Tema** e pressione **Tab**. O cursor começa a segunda linha, embaixo de **Disciplina**.
3. Para preencher cada registro da esquerda para a direita, use **Tab**. Para escrever vários temas de uma vez na mesma coluna, use **Enter**. Para acrescentar um comentário à própria célula, use **Shift+Enter**.
4. Em qualquer célula, use **Alt+Enter** para criar um parágrafo logo abaixo da tabela ou **Alt+Shift+Enter** para criar um acima dela.

Para conferir o tamanho da tabela, clique com o botão direito em uma célula ou abra **Opções da tabela** na barra. O topo do menu mostra as dimensões, por exemplo **8 linhas × 3 colunas**. A contagem inclui o cabeçalho e todas as posições ocupadas por células mescladas. Em uma tabela interna, o menu mostra as dimensões dela.

## Converter blocos da nota em tabela

Para converter um bloco, clique com o botão direito no marcador ou em qualquer ponto da linha que será o título e escolha **Converter em tabela…**. Também é possível deixar o cursor nessa linha e usar **Editar → Converter em tabela…** ou **Shift+F10**. O comando fica disponível sem seleção quando a linha tem subitens.

O recuo da linha escolhida define o início do bloco, com ou sem marcadores e em qualquer nível da hierarquia. A tabela inclui os descendentes e termina antes da próxima linha de texto com recuo igual ou menor. Os níveis acima ficam fora da tabela.

Para converter um trecho contínuo, selecione as linhas que deseja incluir. O conversor trata como separadores os parágrafos vazios entre blocos, inclusive quando ainda guardam espaços ou o recuo de um marcador removido. Um marcador visível ou uma caixa de tarefa continuam contando como item.

Para reunir **títulos de vários pontos da nota**, selecione parte do primeiro título. Segure **Ctrl** e clique no texto ou no marcador dos demais. Também pode usar **Ctrl+arraste** sobre parte de um título. Para começar por duas linhas inteiras, clique no texto da primeira e use **Ctrl+clique** no texto da segunda. Solte **Ctrl** e escolha **Converter em tabela…** no menu **Editar** ou com o botão direito em uma das linhas escolhidas.

Cada título leva seus próprios subitens, mesmo quando os títulos estão em níveis diferentes. As colunas seguem a ordem da nota. Um título escolhido dentro de outro inicia uma nova coluna sem repetir conteúdo. A tabela ocupa o lugar do primeiro título e os trechos intermediários fora dos blocos ficam onde estavam. Se algum arraste abranger várias linhas, a conversão respeita as linhas selecionadas sem acrescentar descendentes.

Ao começar pelos marcadores, um clique seleciona o grupo. Para ficar só com um item, clique novamente no marcador. Com linhas ou trechos de texto já escolhidos, **Ctrl+clique** no marcador acrescenta ou retira apenas a linha dele.

Por exemplo, selecione estas linhas na nota.

```text
Direito
    Civil
        Contratos
    Penal
Economia
    Mercado
```

Por padrão, a prévia mostra duas colunas e duas linhas. **Direito** e **Economia** são os cabeçalhos. A célula abaixo de **Direito** reúne **Civil**, **Contratos** e **Penal** em linhas separadas, com **Contratos** recuado sob **Civil**. A outra célula contém **Mercado**.

Se você clicar com o botão direito em **Civil** sem selecionar nada, só **Civil** e **Contratos** entram na tabela. **Direito**, **Penal** e o bloco **Economia** permanecem como estavam.

- Em **Conteúdo de cada bloco**, escolha **Uma célula por item principal** para separar **Civil** e **Penal** em linhas da tabela. **Contratos** continua com **Civil**. A célula ao lado de **Penal** fica vazia.
- Em **Organização**, escolha **Uma linha por bloco** para colocar os títulos à esquerda. Se toda a seleção tiver o mesmo recuo, cada linha ocupa uma célula e o cabeçalho começa desmarcado.
- **Preservar marcadores dos títulos** começa desmarcado. **Preservar marcadores dos itens** começa marcado e vale também para os subitens. As caixas de tarefa conservam seu estado em qualquer combinação.
- Desmarque o cabeçalho para usar células comuns nos títulos dos blocos. A escolha dos marcadores continua independente. Se todas as linhas tiverem o mesmo recuo, a primeira só é tratada como título quando você marcar o cabeçalho.
- Desmarque **Preservar hierarquia interna** para nivelar os recuos dentro das células.

**Converter** substitui o bloco atual ou as linhas selecionadas. **Criar cópia** mantém o original e insere a tabela abaixo do último bloco, sem partir listas ou citações. **Ctrl+Z** desfaz a operação em um passo. Se o trecho já contiver uma tabela ou estiver dentro de uma célula, o comando fica indisponível.

## Comandos durante a edição de uma célula

| Tecla | Resultado |
|---|---|
| **Enter** | Vai para o início da célula abaixo, na mesma coluna. Na última linha, acrescenta outra. |
| **Tab** | Avança para o início da célula seguinte em ordem de leitura. Ao fim de cada linha, vai à primeira coluna da próxima. Se a célula era a última da tabela, cria essa linha. |
| **Shift+Tab** | Faz o caminho inverso. Na primeira célula, volta ao conteúdo anterior ou deixa o foco voltar ao controle anterior quando a tabela inicia a nota. |
| **Shift+Enter** | Quebra a linha na célula. No fim de um item preenchido, sugere o próximo marcador. |
| **Ctrl+Shift+Enter** | Quebra a linha dentro do mesmo item, sem sugerir marcador. |
| **Alt+→** e **Alt+←** | Aumentam ou diminuem o recuo do texto na célula. Uma continuação após **Shift+Enter** pode ganhar um recuo próprio. |
| **Home** e **End** | Vão ao início e ao fim da linha visual de texto. |
| **Alt+Home** e **Alt+End** | Vão ao início da primeira célula e ao fim da última célula da linha atual. |
| **Ctrl+Home** e **Ctrl+End** | Vão ao início da primeira célula e ao fim da última célula da tabela. Se o cursor já estiver nesse ponto, o atalho leva ao início ou ao fim da nota. |
| **Ctrl+T** | Seleciona a linha de texto atual, todo o conteúdo da célula, a célula na grade, a linha da tabela, a tabela e a nota inteira, nessa ordem. Pula etapas repetidas. |
| **Ctrl+Shift+T** | Amplia da célula para a coluna, a tabela e a nota inteira. Fora da tabela, reabre a última aba fechada. |
| **Ctrl+I** | Com células selecionadas, inverte a seleção na tabela inteira. Com texto selecionado ou apenas o cursor, alterna o itálico. |
| **Alt+Delete** | Exclui a linha da célula atual ou as linhas inteiras selecionadas. |
| **Alt+Shift+Delete** | Exclui a coluna da célula atual ou as colunas inteiras selecionadas. |
| **Delete** duas vezes | Exclui a linha se todas as células estiverem vazias e sem formatação personalizada. |
| **Ctrl+Delete** duas vezes | Exclui a coluna nas mesmas condições. Em texto, um toque apaga a próxima palavra. |
| **Ctrl+Enter** | Insere uma linha logo abaixo e mantém a coluna, mesmo no meio da tabela. |
| **Alt+Shift+←** ou **Alt+Shift+→** | Insere uma coluna à esquerda ou à direita e mantém a linha. |
| **←** e **→** | Em célula vazia, vão ao fim da célula anterior ou ao início da próxima, em ordem de leitura. Em célula com texto, param nos limites internos. No início da primeira célula e no fim da última, saem da tabela. |
| **↑** e **↓** | Percorrem as linhas visuais e os parágrafos da célula antes de passar para a célula acima ou abaixo. Na primeira ou na última linha da tabela, saem para o conteúdo vizinho. |
| **Alt+Shift+Enter** | Insere um novo parágrafo imediatamente acima da tabela e posiciona o cursor nele. |
| **Alt+Enter** | Insere um novo parágrafo imediatamente abaixo da tabela e posiciona o cursor nele. |
| **Esc** | Fecha o menu ou diálogo aberto. Durante um arraste, cancela a alteração. |

Os atalhos de exclusão com **Alt** funcionam a partir de qualquer célula. Para excluir várias linhas ou colunas, selecione-as por inteiro, inclusive se forem intercaladas. Por padrão, o ArvoTsuki pede confirmação se houver conteúdo. **Esc** cancela e **Ctrl+Z** desfaz a exclusão em um passo. A tabela sempre conserva pelo menos uma linha e uma coluna.

Para usar os atalhos de **dois toques**, coloque o cursor na primeira célula da linha (à esquerda) ou da coluna (no topo), sem selecionar texto ou células. Pressione **Delete** duas vezes para a linha ou **Ctrl+Delete** duas vezes para a coluna. Um único espaço, uma quebra ou uma cor de fundo personalizada impede essa remoção. Segurar a tecla não conta como um segundo toque.

### Sair da tabela com as setas

**↑** sai por qualquer célula da primeira linha quando o cursor está na primeira linha visual do texto. **↓** funciona da mesma forma na última linha da tabela. O editor procura a posição horizontal mais próxima na linha de texto acima ou abaixo, inclusive quando o texto quebra automaticamente.

**←** no início da primeira célula leva ao fim do texto imediatamente acima. **→** no fim da última célula leva ao começo do texto logo abaixo. Uma célula mesclada conta uma única vez no percurso horizontal.

As setas aproveitam uma linha em branco que já exista. Se houver outra tabela imediatamente acima, entram no fim da última célula dela. Se a tabela vizinha estiver abaixo, entram no início da primeira célula. Diante de uma imagem ou de um cartão de mídia, o cursor fica à esquerda do objeto, sem selecioná-lo.

Quando a tabela começa ou termina a nota, a seta que sai por essa extremidade mostra um **cursor provisório**. Por exemplo, para dar um título à tabela no topo da nota, pressione **↑** em qualquer coluna da primeira linha e digite o título. A nota só muda ao editar.

- Digite ou cole texto para criar o parágrafo. **Enter** deixa uma linha em branco.
- **Ctrl+.** começa uma lista com bullets e **Ctrl+;** começa uma lista numerada. Um único **Ctrl+Z** desfaz a criação da lista.
- Para desistir, pressione **Esc** ou a seta de volta. O cursor retorna à posição de origem na célula. Você também pode clicar em outro ponto da nota.

As primeiras opções do menu de uma célula e de **Opções da tabela** são **Inserir parágrafo acima da tabela** e **Inserir parágrafo abaixo da tabela**. Assim como os atalhos **Alt+Shift+Enter** e **Alt+Enter**, elas sempre criam uma linha em branco fora da grade, mesmo quando o parágrafo vizinho já está vazio. Use as setas para ir ao texto existente.

Ao pressionar **↑** ou **↓** várias vezes, o editor tenta manter a posição horizontal. Se uma linha for curta demais, o cursor chega até onde o texto permite e volta à posição desejada na próxima linha que tenha espaço. As setas simples nunca ampliam a grade. **Shift+setas** continua disponível para seleção.

Para ir da tabela ao fim da nota, mantenha **Ctrl** pressionado e toque duas vezes em **End**. Você pode fazer uma pausa entre os toques. Manter **End** pressionado para no fim da tabela. A mesma regra vale para **Ctrl+Home** no sentido inverso.

A navegação por **Enter** e **Tab** deixa o cursor antes do conteúdo. Você pode digitar sem substituir o que estava escrito. A mesma regra vale para tabelas de uma linha ou coluna, inclusive **1 × 1**. Dentro de listas em células, as teclas da tabela têm prioridade sobre a continuação de marcadores. Fora das tabelas, os comandos normais de listas e recuo continuam funcionando. A composição por IME, os campos de formulários e as sugestões de links abertas mantêm sua interação própria.

### Listas dentro da célula

No fim de um item com texto, pressione **Shift+Enter** para sugerir o próximo bullet, número ou caixa de tarefa. A sugestão aparece em tom mais claro e segue o estilo da lista dentro daquela célula. A numeração das outras células permanece independente.

- **Digite, cole texto ou clique no marcador** para confirmar o item. Uma nova tarefa começa desmarcada.
- Use **Alt+→** para sugerir um subitem ou **Alt+←** para voltar ao nível anterior. A prévia acompanha a mudança de nível.
- **Esc**, **Backspace** no início da linha ou outro **Shift+Enter** na sugestão vazia dispensam o marcador e mantêm o recuo.
- Para continuar escrevendo no mesmo item, pressione **Ctrl+Shift+Enter** ao fim do texto. No meio do texto, **Shift+Enter** já faz uma quebra simples.

**Tab** e **Enter** continuam navegando pela tabela. Se você sair da célula com uma sugestão vazia, a quebra fica e o marcador não é confirmado. **Ctrl+Enter** continua inserindo uma linha na tabela.

### Recuos dentro da célula

Para escrever uma hierarquia sem sair da célula, use **Shift+Enter** para passar à próxima linha. **Alt+→** aumenta o recuo e **Alt+←** diminui. Você também encontra **Aumentar recuo** e **Diminuir recuo** no menu do botão direito e em **Opções da tabela**. A barra de formatação mostra os atalhos da célula enquanto o cursor estiver nela.

1. Digite **Direito Constitucional**.
2. Pressione **Shift+Enter** e **Alt+→**. Digite **Direitos fundamentais**.
3. Repita os dois atalhos e digite **Direitos individuais**.
4. Use apenas **Shift+Enter** para escrever **Direitos coletivos** no mesmo nível.
5. Pressione **Shift+Enter** e **Alt+←**. Digite **Organização do Estado** para voltar ao nível de **Direitos fundamentais**.

Você também pode mudar o recuo depois de escrever. A linha que recebe o recuo passa a ter um parágrafo próprio. Em uma lista, aumentar o recuo de uma continuação cria um subitem. **Ctrl+Z** desfaz a mudança e restaura a quebra de linha em um passo. **Tab** e **Shift+Tab** continuam levando à próxima célula e à anterior.

As colunas automáticas podem crescer com o conteúdo e o recuo até o limite de largura. Se você ajustou a largura manualmente, ela é mantida. Em células estreitas, o editor reduz o espaço visual entre níveis. Ao alargar a coluna, o espaçamento aumenta novamente. Os níveis gravados na nota permanecem os mesmos.

### Alinhamento das células

Para centralizar só os títulos, selecione a primeira linha pela seta da borda esquerda e pressione **Ctrl+Shift+E**. Para deixar todos os valores de uma coluna à direita, selecione a coluna pela borda superior e pressione **Ctrl+Shift+R**. Essa seleção inclui o título da coluna. Se quiser mantê-lo centralizado, aplique o alinhamento dos títulos por último.

Os comandos ficam na barra de formatação, em **Opções da tabela** e no menu do botão direito. Escolha **Alinhar à esquerda** (**Ctrl+Shift+L**), **Centralizar** (**Ctrl+Shift+E**), **Alinhar à direita** (**Ctrl+Shift+R**) ou **Padrão**. O nome do controle indica o alcance da mudança.

| Controle | O que muda |
|---|---|
| **Célula** | Com o cursor na célula, todos os parágrafos e listas dela passam a seguir o mesmo alinhamento. Também funciona em uma célula vazia. |
| **Células** | Apenas as células selecionadas, inclusive em linhas e colunas combinadas com **Ctrl**. O canto superior esquerdo seleciona a tabela inteira. |
| **Lista** | Selecione parte de um item para deslocar só aquela lista, incluindo seus subitens. Os demais blocos da célula mantêm a posição. |
| **Texto** | Os parágrafos que contêm o texto selecionado e as listas inteiras alcançadas pela seleção. Duas linhas separadas por uma quebra simples ainda pertencem ao mesmo parágrafo. |

Ao centralizar uma lista ou levá-la à direita, os marcadores e as caixas de tarefa acompanham o texto. Os itens de cada nível mantêm uma margem esquerda comum. A linha mais larga determina o espaço da lista até o limite da célula. O texto quebra automaticamente se a coluna ficar estreita.

Por exemplo, para manter um título à esquerda e centralizar a lista abaixo dele, selecione uma palavra em qualquer item e pressione **Ctrl+Shift+E**. Se o cursor estiver no item sem seleção, o comando também centraliza o título.

**Padrão** remove o alinhamento manual da célula. Com texto selecionado, faz os parágrafos e listas selecionados voltarem a seguir a célula. Se a seleção mistura alinhamentos, nenhum botão fica marcado. **Justificar parágrafo** continua disponível para texto. **Ctrl+Z** desfaz a formatação de todas as células afetadas em um passo.

Ao inserir uma linha de dados junto a um cabeçalho, cada célula nova segue o alinhamento da célula de dados mais próxima na mesma coluna. Se houver apenas o cabeçalho, a nova linha usa o padrão.

**Alinhar ao topo**, **Centralizar verticalmente** e **Alinhar à base** posicionam todos os blocos da célula em conjunto. A posição vertical é independente da horizontal. Por exemplo, para colocar os valores no canto inferior direito, selecione a coluna e escolha **Alinhar à direita** e **Alinhar à base**. Selecione uma linha mais alta que o conteúdo para perceber a diferença. O alinhamento vertical vale para a célula inteira mesmo quando só parte do texto está selecionada.

### Agrupar visualmente

Para escrever um título sobre várias colunas, preencha uma única célula da linha e deixe as vizinhas vazias. Selecione as células consecutivas e clique com o botão direito em **Agrupar visualmente**. Também é possível agrupar uma coluna de cima para baixo ou começar com todas as células vazias.

O título fica centralizado na extensão do grupo, inclusive se as colunas tiverem larguras diferentes. Cada célula mantém sua posição, sua cor e seu tamanho. Ao editar, os divisores aparecem pontilhados e o texto volta à célula de origem. Ao sair, o título volta ao centro. Para retirar o agrupamento, escolha **Desagrupar visualmente** em qualquer célula do grupo.

Se você preencher uma segunda célula ou colar uma tabela interna no grupo, ele se desfaz automaticamente e preserva os dados. **Ctrl+Z** desfaz a edição e recupera o grupo. Tabelas internas, mídias e mesclas antigas não podem formar um título agrupado.

### Bordas, orientação e cores

Abra **Bordas e orientação…** no menu da célula para girar o texto **90°** ou **270°**. Escolha **Horizontal** para voltar. Para um título lateral, gire o texto e use **Agrupar visualmente** na coluna.

O campo **Bordas** permite mostrar todas, só as externas, internas, horizontais ou verticais, ou ocultar todas. Em **Personalizar**, marque as bordas que devem ficar visíveis. A linha entre duas células é compartilhada. A opção **Manter atuais** conserva a configuração ao girar o texto.

Em **Fundo da tabela…**, escolha **Aplicar em** e clique numa cor pronta para preencher a seleção, a linha ou a coluna na hora. Para usar outra cor, ajuste **Cor principal** e clique em **Aplicar**. **Remover cor** limpa o fundo no mesmo alcance.

### Links e tabelas internas

Para apontar para outra tabela, use **Copiar link da tabela** no menu dela. Cole na célula ou em outro trecho de qualquer nota da biblioteca. O link mostra o número da tabela e o nome da nota. Edite o texto do link para dar outro nome. **Ctrl+clique** ou **Ir à tabela vinculada** leva ao destino, inclusive em uma seção recolhida. O link não incorpora nem expande a tabela. A numeração no texto é a do momento da cópia e o destino tem um identificador próprio.

Se o conteúdo de outro programa já incluir tabelas aninhadas, a colagem preserva essa estrutura. Para guardar uma planilha copiada dentro de uma célula, posicione o cursor nela e use **Colar tabela → Colar como tabela interna**. A tabela é acrescentada depois do conteúdo existente. Já **Ctrl+V** distribui os dados da planilha pelas células da grade de destino.

### Seleção de texto dentro da célula

**Ctrl+T** considera cada parágrafo ou trecho separado por **Shift+Enter** uma linha. O texto que quebra automaticamente por causa da largura da coluna continua na mesma linha para esse atalho. Se o cursor estiver no meio de uma lista, o primeiro toque seleciona a linha atual. O segundo já inclui todas as linhas da célula, acima e abaixo, com qualquer nível de recuo.

O próximo toque seleciona a célula como parte da tabela. Se houver uma única linha, a célula já é selecionada no segundo toque. Se estiver vazia, é selecionada no primeiro. **Ctrl+Z** volta uma etapa por vez. Para começar diretamente pela célula e seguir pela coluna, use **Ctrl+Shift+T**. Com células selecionadas, **Ctrl+C** copia o conteúdo e **Copiar seleção como tabela** inclui a grade.

## Inserir pelo mouse

Passe o ponteiro sobre a tabela ou posicione o cursor em uma célula para ver os dois botões **+**. O vertical à direita insere uma coluna e o horizontal abaixo insere uma linha. Em uma tabela larga, role até o fim para alcançar o botão da última coluna. Clique com o botão direito em cada **+** para ver as três opções e seus atalhos.

| Ação no botão | **+** à direita | **+** abaixo |
|---|---|---|
| Clique | Última coluna | Última linha |
| **Shift+clique** | À direita da célula ativa | Abaixo da célula ativa |
| **Alt+clique** | À esquerda da célula ativa | Acima da célula ativa |

A referência é a célula do cursor, mesmo que você clique na outra ponta do botão. Uma seleção de texto dentro de uma única célula também serve de referência. Se a célula for mesclada, a inserção respeita toda a sua extensão. O cursor passa para a nova célula na mesma linha ou coluna.

Sem uma célula de referência nessa tabela, os botões aparecem apenas ao passar o ponteiro sobre a grade. O menu mantém as posições relativas visíveis e desabilitadas. Nesse caso, mesmo com **Shift** ou **Alt**, o clique acrescenta no fim. Se o cursor estava fora da tabela, a primeira célula nova recebe o foco.

Os botões aparecem e desaparecem gradualmente, salvo quando o sistema está configurado para reduzir movimento. Para ocultá-los, desmarque **Mostrar botões para adicionar linhas e colunas** em **Ferramentas → Preferências**. Os comandos de teclado e o menu das células continuam disponíveis.

Clique com o botão direito na célula que servirá de referência. **Shift+F10** abre o menu pelo teclado. As ações principais aparecem diretamente, agrupadas por linhas, colunas, duplicação, exclusão e saída. Os atalhos ficam ao lado das ações correspondentes, que também servem de alternativa quando o sistema reserva uma combinação. A barra **Opções da tabela** oferece os mesmos comandos.

Em **Inserir linhas…** ou **Inserir colunas…**, escolha uma quantidade inteira positiva, a posição em relação à célula ou o fim da tabela e se deseja manter a medida. O diálogo começa com uma unidade, abaixo ou à direita, e a opção de manter a medida marcada. O botão confirma a quantidade. Um único **Ctrl+Z** desfaz todo o lote e **Ctrl+Shift+Z** o refaz. Cancelar conserva a grade.

### Como a medida é escolhida

- Uma inserção próxima usa a linha ou coluna da célula de referência. Uma inserção ao final usa a última linha ou coluna da tabela. Todo o lote parte da mesma referência original. Os atalhos, os botões externos e o menu usam o [mesmo comando de inserção](../src/editor/table-structure.ts).
- Uma altura mínima explícita de 64 px gera linhas com a mesma altura mínima. Uma linha alta apenas porque contém seis linhas de texto gera linhas automáticas vazias. A mesma distinção vale para as larguras. Desmarcar a opção de manutenção aplica o padrão do editor ao eixo novo.
- **Duplicar linha** e **Duplicar coluna** levam também o conteúdo e a formatação. As inserções comuns deixam as células vazias. Uma linha criada abaixo de um cabeçalho já é uma linha de dados.
- A expansão conserva as medidas gravadas das células existentes. A largura automática acompanha o conteúdo. Uma tabela recuada continua sujeita ao ajuste visual da nota e pode ter rolagem horizontal. O zoom e esse ajuste temporário não alteram a referência salva.
- A grade admite até [200 linhas, 50 colunas e 4.000 posições](../src/shared/table.ts) simultaneamente. Ao atingir um limite, ainda é possível sair com **Alt+Enter**.

## Seleção e tamanho

Na borda superior, o ponteiro vira uma seta **↓** acima da coluna. Na borda esquerda, vira uma seta **→** à esquerda da linha. A seta acompanha o mouse pelo lado de fora da tabela, mesmo em colunas largas e linhas altas. Clique assim que ela aparecer para selecionar a coluna ou linha inteira. Arraste pela borda para incluir as vizinhas.

Se apenas uma linha ou coluna estiver selecionada, outro clique simples na mesma seta desmarca a seleção. Se houver várias faixas selecionadas, um clique simples mantém só a faixa clicada. Para incluir ou retirar uma faixa e preservar as demais, use **Ctrl+clique**.

Um clique duplo na seta seleciona uma linha ou coluna a cada duas, nos dois sentidos. Em uma tabela com cinco colunas, um clique duplo em **C** seleciona **A, C e E**. Outro clique duplo em **C** volta à seleção individual. Ao começar em uma linha de dados, o cabeçalho fica de fora. Use **Ctrl+clique** na seta do cabeçalho para incluí-lo.

Para combinar dois grupos, dê um clique duplo na seta de uma linha e depois use **Ctrl+duplo clique** na seta de uma coluna. O editor mantém as linhas e acrescenta as colunas alternadas. Se você já tinha escolhido parte dessas colunas, ele completa o grupo. Quando o grupo está completo, repetir **Ctrl+duplo clique** retira suas colunas e preserva as linhas e as demais colunas, inclusive nos cruzamentos.

Ao arrastar dentro de uma célula, você seleciona texto. Ao entrar em outra célula, a primeira divisória atravessada define a seleção até soltar o mouse. Arrastar para cima ou para baixo seleciona linhas inteiras. Arrastar para a esquerda ou para a direita seleciona colunas inteiras. A célula de partida sempre faz parte da seleção. Por exemplo, de **B3** até **B5** ficam selecionadas as linhas 3 a 5. Voltar até **B4** retira a linha 5.

**Shift+clique** seleciona um retângulo. Para uma série, abra **Selecionar linhas ou colunas…** e escolha o eixo. **Todas** inclui o cabeçalho. Para intercalar a partir da primeira ou segunda linha, a contagem começa na primeira linha de dados, com a opção de incluir o cabeçalho. Também é possível selecionar **A cada N** a partir de uma posição ou indicar um intervalo como `1, 4–6, 9`. Confira a quantidade antes de aplicar.

Use **Ctrl+clique** nas setas para combinar linhas e colunas da mesma tabela. Repita o gesto para retirar uma delas. Cada cruzamento continua selecionado enquanto sua linha ou sua coluna estiver selecionada. Por exemplo, selecione as linhas 1 e 3 e a coluna B. Ao retirar a linha 1, a célula B1 continua selecionada. Se depois retirar a coluna B, toda a linha 3 continua selecionada, inclusive B3.

Você também pode começar com **Ctrl+T** ou **Ctrl+Shift+T**. Quando a célula, linha ou coluna estiver destacada na grade, segure **Ctrl** e clique, arraste ou dê um clique duplo nas setas para acrescentar outras faixas. A mesma regra vale para um retângulo escolhido com **Shift+clique**.

Por exemplo, selecione B2 com **Ctrl+Shift+T** e use **Ctrl+clique** na seta da linha 4. A seleção contém B2 e a linha 4 inteira. Se acrescentar e depois retirar a coluna B, B2 continua selecionada porque foi escolhida separadamente. Ao retirar a última faixa, volta a seleção original de células.

**Ctrl+arraste** a partir de uma seta acrescenta um intervalo. **Shift+clique** estende a seleção a partir da primeira faixa do mesmo eixo. Dentro de uma célula, **Ctrl+clique** ajusta o último eixo usado. **Esc** volta a uma célula. Clicar com o botão direito dentro da seleção preserva o conjunto para ações em lote. As ações de inserção e duplicação sempre tomam por referência a célula clicada.

Para escolher todas as outras células da mesma tabela, clique com o botão direito em uma célula selecionada e escolha **Inverter seleção** ou pressione **Ctrl+I**. A inversão troca o estado de cada célula da tabela inteira, inclusive no cabeçalho. Uma célula mesclada é selecionada ou desmarcada por inteiro. O conteúdo e a estrutura permanecem intactos.

Por exemplo, selecione a linha 2 e a coluna B de uma tabela de 3 × 3. Ao inverter, ficam selecionadas apenas **A1, C1, A3 e C3**. Inverta outra vez para recuperar a linha e a coluna. Se todas as células já estavam selecionadas, inverter desmarca todas. Use **Ctrl+Z** para recuperar a seleção.

Para mudar o atalho da inversão, abra **Ferramentas → Atalhos de teclado** e procure **Inverter seleção**. Ao editar texto dentro ou fora da tabela, **Ctrl+I** continua sendo o atalho padrão de **Itálico**.

**Ctrl+Z** desfaz a última seleção ou desmarcação na tabela. Um clique duplo ou arraste inteiro conta como um passo. **Ctrl+Y** e **Ctrl+Shift+Z** refazem os passos. Isso vale também para a ampliação por teclado e para a ordem de escolha de várias tabelas. O editor guarda até 100 passos de seleção enquanto o conteúdo da nota permanece igual. Ao editar, **Ctrl+Z** volta a desfazer a edição.

- As colunas automáticas começam com 128 px quando há espaço. Só crescem quando o texto atinge a margem interna, até 384 px ou até ocupar o espaço disponível na nota. O texto continua na linha visual seguinte, inclusive em palavras compridas. Alargar a coluna permite que o texto volte a caber na mesma linha. Só **Shift+Enter** insere uma quebra no texto digitado.
- Durante a edição, apagar letras mantém a largura alcançada. Ao reabrir a nota ou mudar o espaço disponível, o editor volta a medir o conteúdo. Uma tabela colada com largura total definida conserva essa referência.
- Arraste a borda direita de uma célula para mudar a largura da coluna ou a borda inferior para mudar a altura mínima da linha. Se a divisória pertence ao grupo selecionado, o mesmo deslocamento é aplicado a cada medida. Fora do grupo, o arraste ajusta apenas a medida daquela divisória.
- Em três colunas de 80, 120 e 200 px, selecionar a primeira e a terceira e arrastar 20 px resulta em 100, 120 e 220 px. O grupo para quando uma medida alcança seu limite. Para definir a mesma medida para todas ou voltar ao automático, escolha **Mais ações da tabela → Redimensionar…**. O ajuste manual usa no mínimo 36 px por coluna e 20 px por linha, com máximo de 4.096 px. O conteúdo pode exigir mais altura.
- Para selecionar a tabela como objeto, clique no canto superior esquerdo, na borda inferior ou na direita, ou use **Selecionar tabela**. Nesse caso, **Tab** e **Shift+Tab** mudam o recuo e **Alt+↑/↓** move a tabela na nota. Clique em uma célula para voltar à edição.
- Para [mover a tabela pelo mouse](lists.pt-BR.md#movimentação-pelo-mouse), passe o ponteiro sobre a grade e arraste a alça de quatro setas ao lado de **Copiar tabela inteira**. Um arraste curto permite descer uma linha mesmo em uma tabela alta. O recuo respeita o espaço das colunas. Ao soltar, o contorno de seleção acompanha a grade. A seleção parcial de células oculta a alça.

### Igualar medidas e restaurar o tamanho automático

Clique com o botão direito na célula de referência ou deixe o cursor nela e pressione **Shift+F10**. O menu mostra a medida em pixels, descontando o zoom da nota. Os comandos são aplicados com um clique.

- **Usar esta largura em todas as colunas** copia a largura da coluna de referência. Em uma tabela recuada que encolheu para caber na nota, uma coluna com largura manual conserva a medida salva.
- **Usar esta altura em todas as linhas** aplica a altura atual como mínimo. Uma linha pode ficar mais alta para acomodar texto, listas ou imagens.
- **Restaurar tamanho automático da tabela** remove as larguras de coluna, a largura total importada e as alturas manuais de toda a tabela, mesmo com uma seleção parcial. O editor volta a medir o conteúdo e libera o espaço retido depois de apagar texto. O recuo da tabela, a formatação e as mesclagens permanecem.

Para igualar apenas algumas colunas, selecione duas ou mais e clique com o botão direito na que servirá de referência. Escolha **Usar esta largura nas colunas selecionadas**. Para linhas, use **Usar esta altura nas linhas selecionadas**. Por exemplo, em três colunas de 80, 120 e 200 px, selecionar a primeira e a terceira e clicar na terceira resulta em 200, 120 e 200 px. Cada coluna tem a mesma largura em todas as linhas.

Em uma célula mesclada, o ponteiro indica qual coluna ou linha usar. Pelo teclado, a referência é a primeira coluna ou a primeira linha da mesclagem. **Ctrl+Z** desfaz cada alteração de medidas em um passo.

## Mesclar tabelas

Use **Ctrl+clique** no canto superior esquerdo de cada tabela na ordem que deseja. A borda inferior e a direita também aceitam o gesto. O primeiro clique pode ser simples. A partir da segunda tabela, os números abaixo das grades indicam a ordem. Repita **Ctrl+clique** para retirar uma tabela da seleção. Se voltar a incluí-la, ela entra no fim da sequência.

Clique com o botão direito em qualquer uma das tabelas selecionadas ou no indicador de seleção no topo da nota. **Shift+F10** abre o menu pelo teclado. Ao lado de cada ação aparecem as dimensões do resultado em linhas × colunas.

- **Mesclar uma abaixo da outra** empilha as tabelas na ordem indicada, alinhando-as à esquerda. A tabela com mais colunas determina a largura da grade. As demais recebem células vazias à direita.
- **Mesclar lado a lado** dispõe as tabelas da esquerda para a direita, alinhadas pelo topo. A tabela com mais linhas determina a altura da grade. As demais recebem células vazias embaixo.

Se você escolher **C**, depois **A** e por último **B**, o resultado ocupará o lugar de **C** e manterá a ordem **C, A, B**. O texto entre as tabelas e as tabelas que ficaram de fora permanecem na nota. Também é possível selecionar um trecho da nota que contenha duas ou mais tabelas completas. Nesse caso, a mesclagem segue o sentido da seleção e preserva o restante do trecho.

As células conservam conteúdo, formatação e mesclagens internas. Todos os cabeçalhos são mantidos, inclusive os repetidos. Quando duas larguras ou alturas manuais passam a valer para a mesma coluna ou linha, prevalece a maior. Se uma direção ultrapassar 200 linhas, 50 colunas ou 4.000 posições, o menu desabilita essa direção.

**Esc** limpa a seleção. **Ctrl+Z** desfaz a mesclagem em um passo e recupera a seleção original.

## Copiar, editar e excluir

### Localizar células por texto

Abra **Editar → Localizar células…** para pesquisar em todas as tabelas da nota, inclusive nas seções recolhidas. Sem tabelas, essa opção fica desabilitada. Para começar em uma só tabela, clique com o botão direito em uma célula e escolha **Localizar células…**. Confira o alcance em **Pesquisar em**.

Digite o **Texto a procurar** e escolha a **Correspondência**. Uma busca parcial por `Azul` encontra `Azul`, `Azul claro` e `AZUL`. A busca exata compara o texto da célula inteira e encontra `Azul` e `AZUL`. Se marcar **Diferenciar maiúsculas de minúsculas**, a busca exata encontra apenas `Azul`.

A busca é literal e respeita acentos. O editor ignora espaços nas pontas e trata uma sequência de espaços ou quebras de linha como um espaço. Cada célula conta uma vez, mesmo se estiver mesclada ou contiver várias ocorrências. Se uma tabela estiver dentro de outra, o texto da tabela interna conta apenas para as células dela.

Confira a contagem e a prévia das primeiras 30 células. **Tabela 2 · L3 C1** indica a primeira coluna da terceira linha da segunda tabela. A ação vale para todas as correspondências no alcance escolhido, inclusive as que não aparecem na prévia.

Em **Ação**, escolha o que fazer com os resultados.

- **Copiar** leva o conteúdo completo de cada célula para a área de transferência, na ordem de leitura. Em **Copiar como**, escolha tabela, coluna, linha ou texto em linhas. No formato de tabela, as células encontradas na mesma linha ficam juntas à esquerda. As linhas sem resultados ficam de fora e as mais curtas recebem células vazias à direita. **Ctrl+V** cola no formato escolhido.
- **Limpar conteúdo** esvazia as células encontradas, inclusive imagens e tabelas dentro delas. A grade e as mesclagens das células esvaziadas permanecem.
- **Excluir linhas** e **Excluir colunas** removem também os dados das outras células dessas linhas ou colunas, inclusive os que estão fora da tela. Uma célula mesclada afeta todas as linhas ou colunas que ocupa. Se a exclusão atingir todas as linhas ou todas as colunas de uma tabela, o editor remove a tabela inteira.

Para limpar ou excluir, clique em **Revisar alterações**. A janela **Confirmar alterações** sempre aparece nessas operações, mesmo com a confirmação de exclusões desligada nas preferências. Antes de excluir linhas ou colunas, confira os números delas por tabela e a contagem de outras células com dados que serão apagadas. A janela mostra exemplos desses valores e avisa quando uma tabela inteira será removida.

**Cancelar** volta à busca com o texto preenchido. Após confirmar, **Ctrl+Z** desfaz a operação em todas as tabelas de uma só vez.

### Copiar o conteúdo das células

Com o cursor em uma célula, **Ctrl+C** ou **Copiar conteúdo da célula** copia todos os parágrafos dela. Se você selecionar um trecho de texto, **Ctrl+C** ou **Copiar seleção** copia apenas o trecho.

Com uma ou mais células selecionadas, **Ctrl+C** ou **Copiar conteúdo das células** percorre cada linha da esquerda para a direita, de cima para baixo. A cópia ignora as células vazias e inclui cada célula mesclada uma vez. Se todas estiverem vazias, **Ctrl+C** preserva a área de transferência.

Ao colar na nota com **Ctrl+V**, os blocos de cada célula aparecem abaixo dos da célula anterior, sem a grade. Cada lista conserva a hierarquia dos itens, com recuos, marcadores e caixas de tarefa. As quebras de linha e a formatação também permanecem. Para manter os recuos e retirar os símbolos de lista, a numeração e as caixas de tarefa, escolha **Copiar conteúdo sem marcadores** no menu do botão direito.

### Copiar e colar a grade

**Copiar seleção como tabela** coloca na área de transferência a grade em HTML e o texto separado por tabulações. Linhas intercaladas ficam uma abaixo da outra e colunas intercaladas ficam lado a lado, na ordem original. Em uma seleção que combina linhas e colunas, as posições fora da seleção ficam vazias. **Ctrl+X** recorta as células selecionadas com a grade e esvazia essas células na tabela original.

**Copiar tabela inteira** fica ao lado dos demais comandos de cópia e colagem no menu do botão direito. Você também pode deixar o ponteiro parado sobre a tabela por meio segundo e clicar no ícone de duas folhas acima do canto superior direito. O ícone acompanha a parte visível da tabela durante a rolagem horizontal e exibe um ✓ por alguns instantes ao concluir a cópia.

Ao clicar no canto superior esquerdo ou escolher **Selecionar tabela**, você seleciona a tabela como objeto. Nesse caso, **Ctrl+C** copia a grade inteira. Com várias tabelas numeradas, a cópia segue a ordem de seleção e conserva as grades separadas.

No destino, **Ctrl+V** mantém a grade. Pelo botão direito ou **Shift+F10**, abra **Colar tabela**. A primeira opção, **Colar como tabela**, é o padrão fixo. Se o texto estiver alinhado por espaços, como em alguns PDFs, confira o conteúdo e as dimensões antes de inserir. **Converter texto em tabela…** permite preencher o campo manualmente.

Para reunir as células de uma grade em uma única coluna ou linha, escolha **Colar como coluna** ou **Colar como linha**. O editor segue a ordem de leitura, ignora as células vazias e conserva a formatação do conteúdo. Cabem até 200 células em uma coluna ou 50 em uma linha. Você pode trocar a orientação dos resultados de **Localizar células…** dessa forma, sem repetir a busca.

Para aproveitar só o texto, posicione o cursor na nota ou dentro de uma célula. As conversões ficam indisponíveis enquanto houver um conjunto de células selecionado.

| Opção | Resultado |
| --- | --- |
| **Separar por tabulação** ou **Separar por travessão** | Um parágrafo por linha da tabela, com os campos separados por tabulação ou por um travessão entre espaços. |
| **Uma célula por linha** | Um parágrafo por célula, com uma linha em branco entre as linhas da tabela. Se você copiou a grade por **Localizar células…**, os resultados mantêm a formatação e ficam um abaixo do outro, sem linhas em branco. |
| **Lista hierárquica** | A primeira coluna de cada linha de dados vira um item e as demais viram subitens. |
| **Usar cabeçalho como rótulo** | Cada campo recebe seu título em negrito, por exemplo **Nome:** Ana. Se faltar um título, o editor usa **Coluna 1**, **Coluna 2** e assim por diante. |
| **Personalizar…** | A prévia mostra o resultado ao escolher separadores e percorrer a tabela por linhas ou por colunas. Também é possível incluir o cabeçalho, ignorar células vazias e manter a formatação do texto. |

O ArvoTsuki lembra as opções de **Personalizar…** ao confirmar a colagem. Cancelar mantém as escolhas anteriores. As conversões preservam a área de transferência e podem ser desfeitas com **Ctrl+Z** em um passo.

### Criar uma cópia abaixo da tabela

Selecione as células que deseja copiar. Para copiar as que ficaram de fora, use **Inverter seleção** ou **Ctrl+I**. Clique com o botão direito em uma das células agora destacadas e escolha **Criar tabela a partir da seleção…**.

Em **Tamanho da grade**, escolha como distribuir as células na cópia.

| Opção | Resultado |
| --- | --- |
| **Adaptar às células copiadas** | Inclui só as linhas e colunas da seleção. Mantém o alinhamento e deixa vazias as lacunas entre as células copiadas. |
| **Compactar à esquerda** | Reúne as células selecionadas à esquerda de cada linha, na ordem original. Omite as linhas sem seleção e completa as mais curtas com células vazias à direita. |
| **Manter todas as linhas e colunas** | Mantém as posições originais das células selecionadas e deixa as demais vazias. |

Por exemplo, em uma tabela com as linhas `A B C`, `D E F`, `G H I` e `J K L`, selecione **E** e toda a última linha. Pressione **Ctrl+I** para selecionar as demais células e abra **Criar tabela a partir da seleção…**. Com **Adaptar às células copiadas**, a prévia mostra `A B C`, `D · F` e `G H I`. Com **Compactar à esquerda**, a segunda linha passa a ser `D F ·`. Com **Manter todas as linhas e colunas**, a segunda linha fica `D · F` e a quarta permanece na grade como `· · ·`. Cada ponto representa uma célula vazia.

Na grade adaptada ou compactada, você pode aumentar **Linhas** e **Colunas** para reservar espaço em branco abaixo e à direita. Só **Adaptar às células copiadas** oferece **Repetir cabeçalho** quando o cabeçalho está fora da seleção. **Preservar larguras e alturas** começa marcado. Se várias larguras passarem a valer para a mesma coluna, prevalece a maior. Desmarque essa opção para ajustar as medidas ao conteúdo.

Uma célula mesclada contribui com o conteúdo uma única vez. Ao reunir células à esquerda, uma mesclagem vertical só continua nas linhas em que fica na mesma coluna. Confira a prévia e as dimensões e escolha **Criar tabela**. A cópia é independente e a original permanece intacta. **Ctrl+Z** desfaz a criação em um passo.

### Converter em grade regular e subdividir

As tabelas antigas ou coladas de outros programas conservam suas células mescladas ao abrir a nota. Para desfazer uma única mescla, clique com o botão direito na célula e escolha **Mais ações da tabela → Desmesclar célula**.

Para desfazer todas as mesclas dessa tabela, escolha **Mais ações da tabela → Converter em grade regular…**. Confira as dimensões, o número de células mescladas e a prévia. Ao clicar em **Converter**, cada posição da grade passa a ter uma célula independente. O conteúdo de cada mescla fica na célula superior esquerda e as demais ficam vazias. As cores, as medidas e a formatação são preservadas. As tabelas dentro das células permanecem intactas.

Em **Mais ações da tabela → Subdividir…**, escolha o número de partes por célula de uma seleção retangular ou use **Aplicar à tabela inteira**. As novas linhas e colunas atravessam a grade inteira. Por exemplo, subdividir uma célula em 2 × 2 numa grade de 3 × 3 produz uma grade de 4 × 4. O conteúdo fica no canto superior esquerdo de cada célula original e as posições extras ficam vazias. Se a tabela ainda tiver mesclas, a subdivisão também as desfaz.

Use **Ctrl+Z** para desfazer a conversão ou a subdivisão em um passo.

### Editar e excluir

Em **Mais ações da tabela**, você também pode fazer o seguinte.

- **Editar células…** mostra a quantidade de células e permite preencher com o mesmo texto, formatar ou limpar o conteúdo. **Fundo da tabela…** fica no menu principal e inclui padrões alternados e xadrez.
- **Ordenar tabela…** ordena linhas inteiras por texto, número ou data. Use **Adicionar critério** para ordenar primeiro por documento e depois pelo número da página. A página 2 vem antes da 10. É possível preservar a primeira linha no topo. Linhas empatadas mantêm sua ordem.
- **Dividir tabela aqui…** inicia uma segunda tabela na linha indicada. As larguras continuam iguais e é possível repetir o cabeçalho.

**Excluir linha**, **Excluir coluna** e **Excluir tabela** pedem confirmação se houver conteúdo, incluindo imagens, tarefas sem texto e cabeçalho. Espaços ou quebras vazias por si só dispensam a pergunta. A proteção pode ser desligada em **Ferramentas → Preferências → Confirmação de exclusões**. **Ctrl+Z** restaura a estrutura e o conteúdo em um passo. Se a remoção ocorrer sem pergunta, o rodapé também oferece **Desfazer** por alguns segundos.

Com células selecionadas, **Delete** ou **Apagar conteúdo das células** esvazia a seleção sem criar uma cópia nem alterar a área de transferência. As linhas, colunas e mesclagens permanecem. Use **Ctrl+Z** para restaurar o conteúdo em um passo.

Se a tabela foi escolhida como objeto, **Delete** e **Backspace** solicitam a exclusão dela. Para esvaziá-la e manter a estrutura, escolha **Apagar conteúdo das células** no menu. Para remover a última linha ou coluna, use **Excluir tabela**.

Ao apagar um trecho que abrange tabelas inteiras e mídias, cada tabela conta como um item, incluindo o conteúdo das células. Basta que uma das proteções se aplique para aparecer uma única pergunta sobre a seleção toda. Se você remover apenas uma imagem dentro de uma célula, vale a preferência de mídias e documentos.

## Decisões e limites

- **Alt+Enter** insere um parágrafo fora da grade e **Ctrl+Enter** insere uma linha dentro dela. **Tab** segue a sequência também na primeira linha. A criação de colunas fica nos comandos explícitos.
- Começar o arraste sobre uma divisória interna ajusta a medida. Começar no interior da célula permite selecionar. Os dois controles externos **+** continuam disponíveis para a expansão.
- Uma célula mesclada é visitada uma vez por **Tab**. Os comandos de inserção respeitam o alcance da célula. Quando uma mesclagem ocupa o destino, o editor procura uma posição editável na faixa nova. Operações incompatíveis ficam indisponíveis ou preservam a grade e exibem um aviso. Por exemplo, a ordenação exige desfazer mesclagens verticais, e uma divisão entre tabelas não pode cortar uma célula.
- É possível combinar linhas e colunas da mesma grade. Para copiar ou mesclar várias tabelas, selecione cada uma pelo canto superior esquerdo com **Ctrl**.
