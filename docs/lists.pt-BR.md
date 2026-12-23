# Listas, atalhos e recuo

[English](lists.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

O documento usa os nós `bulletList`, `orderedList` e `taskList` do Tiptap. Cada lista ordenada conserva o próprio atributo `start`. Sublistas ficam dentro do item ao qual pertencem. O editor calcula cada marcador a partir dessa árvore, do início da sequência e do recuo da linha.

## Recolher um ramo

Ative **Ferramentas → Preferências → Expandir ou recolher listas e trechos**. A opção começa desativada. Se o item for um título, ele segue **Expandir ou recolher títulos**, que começa ativada. Passe o ponteiro sobre a linha para ver a seta de um ramo aberto. A seta de um ramo fechado continua visível.

Clique em **▾** à esquerda de um bullet ou número para manter o item visível e ocultar seus subitens. Clique em **▸** para mostrá-los. Com a seta em foco, **Enter** e **Espaço** também alternam o ramo.

Por exemplo, recolha primeiro **a. Etapas** e depois **9. Plano**. O item **10. Entrega** continua visível com o mesmo número. Ao reabrir a nota e expandir **Plano**, os itens **a. Etapas** e **b. Prazo** voltam a aparecer. **Etapas** continua recolhido.

- O ramo inclui as continuações e as linhas mais recuadas. Termina em uma linha vazia ou quando o marcador volta à mesma coluna ou a uma coluna anterior. Listas em citações e células têm seus próprios limites.
- Se o cursor estiver em uma linha que vai desaparecer, ele volta ao fim do item visível. **Delete** nesse ponto ou **Backspace** no início da linha seguinte revela o conteúdo antes de permitir a junção.
- **Ctrl+T** seleciona o item visível e um segundo toque inclui o ramo inteiro. Quando o ramo está fechado, **Ctrl+C** já inclui os subitens ao selecionar a primeira linha inteira. **Shift+setas** atravessa o ramo sem expandi-lo.
- **Ctrl+X** recorta o ramo inteiro sem abri-lo. Ao colar na mesma nota ou em outra, os ramos internos conservam seus recolhimentos.
- Se a seleção incluir a primeira linha inteira ou linhas ocultas, digitar abre o ramo e insere o texto antes do original. Para apagar ou colar por cima, confira a seleção após a abertura e repita o comando. [Editar conteúdo recolhido](manual.pt-BR.md#editar-e-mover-conteúdo-recolhido)
- **Ctrl+F** expande os ramos que levam ao resultado. Os comandos de nível dos títulos deixam as escolhas das listas intactas.
- A biblioteca guarda o estado por nota e revisão. Recolher um ramo preserva o Markdown, a numeração e o histórico de edição.

## Impedir espaços no início do texto

Em **Ferramentas → Preferências**, procure **Impedir espaços no início do texto**. As três opções vêm desativadas. Você pode marcar uma ou mais delas.

- **Títulos** vale para os níveis 1 a 6 no corpo da nota.
- **Itens com bullets** vale para o texto depois do bullet.
- **Itens com numeração** inclui números, letras e algarismos romanos, como `1.`, `a.` e `IX.`.

Se uma linha for título e item de lista, basta ativar uma das opções correspondentes. Por exemplo, se marcar apenas **Itens com numeração**, a regra se aplica ao título **1. Plano**. Um título sem marcador continua aceitando espaços iniciais.

Com a opção ativa, o editor ignora espaços digitados no início do texto. Também remove os espaços iniciais ao colar, ao converter a linha em título ou item de lista e ao editar seu texto, mesmo no fim da linha. **Ctrl+Z** desfaz a edição e recupera os espaços anteriores. O recuo, as tabulações, a distância configurada entre marcador e texto e os espaços entre palavras são preservados.

Ativar a opção, abrir a nota ou salvá-la mantém o texto existente. Se você editar apenas o segundo item de uma lista antiga, o primeiro e o terceiro conservam seus espaços iniciais.

## Comandos

Barra e teclado chamam `runEditorAction` em `src/editor/shortcuts.ts`. O mapa padrão aceita Ctrl+. para bullets e Ctrl+; para numeração. A resolução usa o caractere informado pelo layout, incluindo a tecla de ponto e vírgula do ABNT2. A combinação AltGr e os eventos de composição são ignorados. O mapa de preferências usa chaves de ação como `bulletList`, `orderedList` e `outdent` e valores como `Ctrl+.` e `Shift+Tab`.

`src/editor/lists.ts` contém os comandos de marcadores. Com o cursor numa linha, Ctrl+. alterna seu bullet e Ctrl+; alterna sua numeração. A barra de ferramentas segue a mesma regra. Uma quebra inserida com Shift+Enter, colada com o texto ou presente no Markdown permite marcar cada linha separadamente, inclusive dentro de um item numerado. O ajuste visual de um texto comprido à largura da nota mantém um único marcador para a linha inteira.

Uma seleção contínua feita com o mouse ou Shift aplica o comando às linhas atingidas. Mesmo uma palavra selecionada conta para sua linha. Se o intervalo termina no início da próxima linha, ela fica fora.

Ao selecionar várias linhas inteiras de uma lista, **Ctrl+X** ou **Editar → Recortar** copia a hierarquia e remove as linhas com os marcadores selecionados. **Delete** e **Backspace** fazem a mesma remoção. Os subitens e as continuações que ficaram fora da seleção mantêm seus recuos. **Ctrl+Z** recupera o trecho em um passo.

No início de um título com número ou bullet, o primeiro **Backspace** retira o marcador e mantém o estilo do título e a coluna do texto. O segundo mostra os sinais `#` do nível atual, sem espaço antes do texto, como em `##Plano` para **Título 2**. Se o título já estiver sem marcador, a prévia aparece no primeiro toque.

Na prévia, digite `#` para acrescentar um sinal, até seis, ou pressione **Backspace** para retirar um. **Espaço** confirma o nível. **Esc** ou **Ctrl+Z** cancela a prévia. Apagar o último `#` converte o título em parágrafo imediatamente. Só então os próximos toques de **Backspace** reduzem o recuo e, na margem, juntam o texto à linha anterior.

Essa ordem vale apenas para **Backspace**. Aplicar **Título 1** ou **Parágrafo**, por exemplo, mantém o número ou bullet. Alterar ou retirar o marcador mantém o estilo do texto.

Ao retirar o número ou bullet pelo botão da lista, pelo atalho correspondente ou pelo menu do marcador, o parágrafo ou título volta ao seu próprio recuo. Se a linha começava na margem, volta à margem. Os subitens, as continuações e os demais itens do mesmo nível conservam suas colunas.

No início de um parágrafo numerado ou com bullet, o primeiro **Backspace** retira o marcador e conserva a coluna do texto e dos subitens, inclusive quando o item está vazio.

Com **Atualizar a numeração dos itens seguintes** ativada, retirar um número ou aumentar o recuo do item faz o próximo irmão assumir seu lugar na sequência. Por exemplo, na lista de `a.` a `h.`, ao pressionar **Tab** em `f.`, o item passa a `i.` se for o primeiro subitem de `e.` no modelo padrão por nível. As duas linhas seguintes passam a `f.` e `g.`. Se você apenas retirar o marcador, a linha fica sem número e as duas seguintes também passam a `f.` e `g.`.

O ajuste alcança os itens do mesmo nível e formato, inclusive os que ainda estão sem texto. Ele passa pelos subitens e respeita os reinícios de contagem. **Shift+Tab** inclui o item na sequência do nível de destino. Com a preferência desativada, os demais itens conservam seus números.

No início de um parágrafo já sem marcador, cada **Backspace** reduz um nível de recuo. Você pode fazer isso logo em seguida ou ao voltar à linha depois de reabrir a nota. A opção **Incluir subitens** determina se os filhos acompanham o movimento. Na margem esquerda, o próximo Backspace apaga uma única quebra de linha. O texto se junta ao fim da linha imediatamente acima, e o cursor fica entre os dois trechos. Se a linha de cima estiver vazia, o cursor fica no início dela, respeitando seu recuo. Shift+Tab reduz o recuo também em linhas que ainda têm marcador.

Com o cursor no fim da linha, **Delete** apaga a próxima linha em branco inteira, inclusive seus espaços e recuos. Cada toque remove uma linha, mantém o cursor no mesmo ponto e dispensa a sugestão de marcador. Isso também vale para linhas em branco criadas com Shift+Enter.

Se o cursor estiver em uma linha vazia e a linha logo abaixo tiver marcador, um único **Delete** traz o item para o recuo do cursor, mesmo quando os recuos das duas linhas são diferentes. O item conserva o bullet, a caixa de tarefa ou o formato do número. Quando há uma sequência numérica do mesmo formato logo acima, no recuo de destino, o item continua a contagem. Por exemplo, após `3.`, um item trazido como `8.` passa a `4.`. A preferência de renumeração automática controla os itens seguintes.

No fim de uma linha com texto ou espaços, um único **Delete** traz o texto do item logo abaixo e retira o marcador desse item. Se a linha de baixo for um título, o texto assume o estilo e o marcador da linha de cima. As palavras conservam o negrito e o itálico aplicados a elas. O cursor fica no ponto da junção, depois de todos os espaços digitados. As linhas seguintes, inclusive os subitens da linha que subiu, conservam seu recuo. **Ctrl+Z** desfaz a junção em um passo.

Para escolher linhas separadas, clique no texto da primeira e use Ctrl+clique nas demais. Também é possível selecionar um intervalo e usar Ctrl+clique para retirar uma linha do meio. Nos dois casos, se todas as linhas escolhidas já tiverem o marcador solicitado, o botão de lista ou seu atalho o remove de todas. Numa seleção mista, aplica o marcador às linhas escolhidas, incluindo as que estavam sem marcador ou com outro tipo.

No texto, **dois cliques** selecionam a palavra e **três cliques** selecionam a linha do primeiro ao último caractere. O marcador, a caixa de tarefa e o recuo ficam de fora. A seleção termina no fim da linha, de onde você pode ajustar o limite com **Shift+←**. Uma quebra com **Shift+Enter** separa duas linhas. A quebra automática pela largura da janela mantém a linha inteira.

Com um trecho de texto selecionado, segure **Ctrl** para editar a seleção sem perder as outras linhas.

- **Ctrl+clique** acrescenta uma palavra ou retira uma palavra já selecionada. Em uma linha inteira com várias palavras, mantém só a palavra clicada nessa linha.
- **Ctrl+duplo clique** em uma palavra ou em um espaço seleciona a linha inteira, substituindo os trechos escolhidos nela. Repita para retirar essa linha.
- **Ctrl+arraste** permite escolher parte de uma palavra, espaços ou um trecho que inclua o marcador. Em links, **Ctrl+clique** continua abrindo o destino.
- Solte **Ctrl** e pressione **Esc** para limpar a seleção. **Ctrl+Esc** mantém os trechos escolhidos. Um clique simples posiciona o cursor e encerra a seleção.

Negrito, cores e cópia usam os caracteres destacados. Títulos, marcadores e recuo atuam sobre as linhas que contêm esses trechos e conservam os destaques. Com Alt+↑ ou Alt+↓, cada grupo de linhas selecionadas passa por uma linha vizinha.

Um clique diretamente sobre um número ou bullet destaca os marcadores de mesmo recuo antes e depois dele. O grupo passa pelos subitens e termina ao encontrar uma linha menos recuada ou uma linha em branco, mesmo que ela contenha espaços ou tenha recuo próprio.

Com apenas marcadores selecionados, use **Ctrl+clique** em um marcador de outro grupo para acrescentar o grupo inteiro, mesmo que esteja em outro nível. Se o grupo já tiver algum marcador selecionado, **Ctrl+clique** acrescenta ou retira apenas o marcador clicado. Cliques simples sucessivos no mesmo grupo alternam entre o grupo inteiro e apenas o marcador clicado, preservando a seleção nos demais grupos. Um clique simples ao mudar de grupo seleciona somente o novo grupo inteiro. Clicar diretamente na caixa de uma tarefa alterna o estado da tarefa.

Com linhas ou trechos de texto já selecionados, **Ctrl+clique** no marcador acrescenta ou retira só a linha dele. Você pode combinar esses gestos para [converter títulos de vários pontos da nota em uma tabela](tables.pt-BR.md#converter-blocos-da-nota-em-tabela).

Escolha uma sequência ou um glifo na seta do respectivo botão para alterar os marcadores selecionados. O destaque permanece enquanto você usa esses controles. Esc ou um clique no texto desfaz a seleção.

Com os marcadores destacados, **Tab** aumenta o recuo das linhas escolhidas em um nível e **Shift+Tab** o diminui. Os botões **Aumentar recuo** e **Diminuir recuo** fazem o mesmo. **Incluir subitens** permite levar também os descendentes. Quando um pai e um filho estão selecionados, cada um se desloca um único nível. A seleção permanece disponível para outro ajuste, e **Ctrl+Z** desfaz o recuo inteiro em um passo. Para usar Alt com as setas, clique no texto ou selecione as linhas pelo texto.

Os painéis **Bullet da linha** e **Numeração da linha** oferecem o mesmo botão **Remover marcador**. Ele retira bullets e números da linha ou das linhas selecionadas e preserva as caixas de tarefa. Para retirar um único marcador, clique nele com o botão direito. Para retirar vários, clique primeiro com o botão esquerdo em um marcador do grupo e depois com o direito em um dos destacados. A ação do menu se aplica aos marcadores selecionados do tipo clicado.

Com os marcadores destacados, Ctrl+; aplica ao grupo a numeração padrão daquele nível no modelo da lista clicada. Ctrl+. faz o mesmo com os bullets. Para uniformizar a nota inteira, selecione o conteúdo com Ctrl+A e use o atalho desejado. Nesse caso, cada nível segue as preferências da biblioteca e as sequências conservam seus reinícios.

Ao numerar várias linhas pelo texto ou pelos marcadores, Ctrl+; conta os itens pelo recuo visível. Três itens separados por subitens recebem `1., 2., 3.` no nível decimal, inclusive quando o Markdown os guarda em listas diferentes. Os subitens têm sua própria contagem. Para corrigir uma sequência já salva como `1., 1., 1.`, clique em um desses números e pressione Ctrl+;.

### Alterar marcador numérico

Para trocar o marcador de uma linha, coloque o cursor antes do primeiro caractere e digite o novo marcador seguido de espaço. Por padrão, em uma lista com `a), b), c), d)`, digitar `f) ` na terceira linha produz `a), b), f), g)`. A mesma regra vale ao numerar uma linha vazia, com texto ou com bullet. A contagem continua nos itens seguintes do mesmo recuo e formato. Ela passa pelos subitens e termina em uma interrupção, como uma linha em branco ou um marcador de outro formato no mesmo nível.

Em **Ferramentas → Preferências → Personalizar Numeração**, desmarque **Atualizar a numeração dos itens seguintes** para aplicar a mudança apenas às linhas escolhidas. Nesse caso, o mesmo exemplo produz `a), b), f), d)`.

No mesmo ponto, digite `- [ ] ` ou `[ ] ` para criar uma tarefa pendente e `- [x] ` ou `[x] ` para marcá-la como concluída. Se a linha for numerada, ela conserva seu número. Digitar somente `- ` em um item com número e caixa troca os dois por um bullet.

Dê dois cliques no número ou clique nele com o botão direito e escolha **Alterar marcador numérico…**. Com o cursor no texto do item, o mesmo comando está no menu de numeração da barra. A prévia mostra o marcador antes de aplicar. Digite `vii` para o sétimo romano minúsculo, `a` para a primeira letra ou `III` para o terceiro romano maiúsculo. Um número como `8` conserva o formato do item, e `8.` escolhe o decimal. O seletor **Formato** também permite, por exemplo, informar `8` e exibir `Oito.` ou `Oitavo.`.

**Aplicar o formato e a contagem aos itens numerados seguintes** começa desmarcada. Se você trocar `2.` por `III` em uma lista decimal `1., 2., 3., 4.`, o resultado será `1., III., 3., 4.`. Com a caixa marcada, será `1., III., IV., V.`. Nesse modo, bullets e tarefas simples intercalados conservam seus marcadores e não consomem uma posição. Um item numerado com caixa conserva seu estado de conclusão. A sequência alcança os próximos itens do mesmo nível e termina ao encontrar uma linha em branco, um parágrafo comum no mesmo nível ou o retorno a um nível menos recuado.

Ao aplicar a edição, o ArvoTsuki lembra a escolha da caixa para a próxima vez que o diálogo abrir. A caixa marcada autoriza a mudança nos itens seguintes mesmo com a renumeração automática desligada nas preferências. Os prefixos digitados diretamente na nota continuam seguindo a preferência geral e o formato dos itens seguintes.

Para eliminar um salto, clique uma vez em um dos marcadores do grupo e abra o menu de numeração. Quando há uma quebra na sequência, o menu oferece continuar a contagem a partir do primeiro número destacado. A ação conserva o estilo de cada item. A seleção por si só permite examinar o grupo, e Ctrl+Z desfaz a renumeração em um passo.

Linhas intercaladas que ficaram fora da escolha conservam seu conteúdo e marcador. Por exemplo, em três parágrafos comuns, numerar apenas o primeiro e o terceiro cria duas listas separadas pelo parágrafo do meio. Filhos de um item conservam seus próprios marcadores, a menos que também sejam selecionados. A operação inteira pode ser desfeita ou refeita em um único passo.

Tab coloca o item e seus descendentes sob o irmão anterior. O primeiro item também pode se tornar filho do último item de um bloco de lista de outro tipo imediatamente anterior. Quando falta esse pai, o item recebe um passo de recuo local. O Markdown registra esse caso em HTML controlado com `data-item-indent` no `li`, mantendo a posição dos demais irmãos. Enter conserva esse recuo na continuação digitada.

Shift+Tab consome primeiro o recuo local do item e depois a margem adicional que o parágrafo ou título já possuía antes de ganhar o marcador. Depois, quando existe uma lista-pai, promove o item com seu marcador e sua subárvore. No nível mínimo, o marcador permanece no lugar. Promover uma linha com tipo diferente do pai separa os grupos de marcadores naquele ponto. Ao rebaixar a linha de volta, grupos do mesmo tipo que o gesto colocou em contato podem se reunir. Para listas numeradas, a junção exige que o segundo grupo comece no número imediatamente seguinte ao último do primeiro grupo. Se você recuar o primeiro item de uma lista que começa em `7.`, a renumeração automática faz o próximo item começar em `7.`. Grupos com reinício próprio e fronteiras fora do ponto de movimentação permanecem independentes.

Ao promover um filho de um item com recuo próprio, Shift+Tab conserva no filho a margem que vinha do pai. Ele sobe uma coluna e passa a ser irmão do antigo pai. Ao usar Tab para aninhá-lo novamente, essa margem volta a vir do pai. O recuo aplicado apenas à primeira linha do pai pertence àquela linha e não é herdado.

Em parágrafos e títulos, o recuo é um atributo inteiro não negativo. Shift+Tab subtrai um, com mínimo zero. A folha de estilos define cada passo em `4ch`, uma medida relativa à largura do dígito zero na fonte do editor. O codec armazena o atributo controlado `data-indent` no HTML do bloco. A posição entre o início do parágrafo e o caret continua a mesma.

O editor permite aumentar o recuo até o nível 16. Um parágrafo na margem está no nível zero e o texto de uma lista comum começa no nível um. O limite vale para todas as linhas que se deslocam juntas, inclusive os descendentes ocultos. Quando uma das linhas atingiria o nível 17, o comando mantém o ramo no lugar e exibe o limite no rodapé. Notas antigas com recuos maiores continuam editáveis e podem ser trazidas de volta com Shift+Tab.

Em uma seção, lista ou trecho recolhido, **Tab** e **Alt+→** também verificam o espaço disponível para o título ou a primeira linha visível. O texto oculto pode quebrar em várias linhas quando você expandir o conteúdo.

Na tela, os itens mantêm espaço para cerca de 24 caracteres mesmo quando a nota é estreita. Se um item precisar de mais largura, aparece uma barra horizontal para percorrer o conteúdo. Ao reduzir o recuo ou alargar a nota, a barra desaparece quando tudo volta a caber. O texto comum continua quebrando visualmente e os blocos de código permitem percorrer linhas longas. Essas quebras visuais não acrescentam quebras ao Markdown.

Enter no meio de um item divide o texto em dois itens. No fim de uma linha numerada, com bullet ou com caixa de tarefa, Enter cria um parágrafo vazio e exibe uma sugestão de marcador esmaecida. Uma caixa de tarefa sugerida começa desmarcada. Digitar ou colar texto confirma a continuação. Mover o cursor para outra linha ou tirar o foco do editor descarta a sugestão. Ao voltar, a linha continua como parágrafo. Salvar com a sugestão visível também grava o parágrafo vazio.

Ao quebrar a linha ou mudar o recuo, a sugestão continua a sequência anterior do mesmo nível sempre que ela chega até a linha atual sem interrupção. Por exemplo, se acima estão `1.` e `2.` e abaixo estão `I.` e `II.`, a sugestão para a linha entre as duas sequências é `3.`. A procura para cima atravessa linhas preenchidas de maior recuo, inclusive com imagens ou vídeos. Uma linha vazia ou só com espaços interrompe a sequência, mesmo quando recuada.

Se faltar essa continuação acima, o editor procura o próximo marcador do mesmo nível abaixo. Por exemplo, ao inserir uma linha de nível principal antes de vários subitens, se o próximo item principal for `VIII.`, a sugestão será `VIII.`. Os subitens conservam seus marcadores. O item original passa a `IX.` ao confirmar a sugestão com **Atualizar a numeração dos itens seguintes** ativada. Uma linha em branco, mesmo recuada, ou uma linha menos recuada que o nível procurado encerra a busca.

Você também pode clicar numa linha em branco entre dois blocos e acionar **Lista numerada** ou **Ctrl+;**. O comando aplica o marcador na hora, com a mesma prioridade. Por exemplo, entre `II.` acima e `1.` abaixo, insere `III.`. Para escolher o formato e o valor da nova linha, digite o marcador desejado seguido de espaço.

Quando falta uma referência do mesmo nível nos dois sentidos, Tab aprofunda a sugestão com o tipo de origem e o estilo do novo nível. Enquanto a linha estiver vazia, Ctrl+; escolhe numeração e Ctrl+. escolhe bullet.

### Confirmar ou dispensar uma sugestão

Fora das tabelas, **Ctrl+Enter** confirma o marcador em qualquer posição da linha, mesmo vazia. Em uma célula, a combinação [insere uma linha abaixo](tables.pt-BR.md). O cursor ou a seleção ficam no mesmo ponto do texto. Também é possível clicar diretamente no marcador sugerido. **Esc** dispensa a sugestão em qualquer posição e conserva o recuo.

Quando a linha já tem texto, a primeira edição confirma a sugestão. Isso inclui digitar, colar texto, usar **Delete** para apagar o primeiro caractere ou **Backspace** para apagar o anterior. Mover o cursor dentro do texto mantém a sugestão. Sair da linha ou tirar o foco do editor confirma o marcador se a linha estiver preenchida.

Se você digitar ou colar um marcador reconhecido no início do texto, o editor usa esse marcador. Por exemplo, com a sugestão `d.` antes de `xxxx`, colar `7. ` produz `7. xxxx`. Colar `d. ` cria apenas um `d.`. Para colar o prefixo como texto, use **Ctrl+Shift+V**.

**Enter** no fim do texto dispensa a sugestão e abre uma linha no mesmo recuo. Você pode continuar escrevendo vários parágrafos sem marcadores até sair da linha de edição ou alterar o recuo.

Com uma sugestão visível, **Enter** no início, no meio do texto ou na linha vazia dispensa o marcador e mantém o cursor na mesma coluna. **Backspace** no início faz o mesmo. A partir daí, cada novo toque de uma dessas teclas reduz o recuo da linha em um nível. Se houver um marcador de referência no nível alcançado, a sugestão aparece de novo. Você pode aceitá-la ou continuar reduzindo o recuo com mais um toque. Ao chegar à margem esquerda, Enter volta a quebrar a linha e Backspace no início volta a juntá-la à anterior.

Em um parágrafo sem marcador, **Backspace** no início do texto, Tab e Shift+Tab também podem usar um marcador anterior como referência. Por exemplo, ao voltar ao nível de um item `7.`, a linha pode receber a sugestão `8.` mesmo que haja subitens entre os dois. Se a referência for o pai, o primeiro filho começa com o estilo daquele nível, como `a.` no modelo padrão. Uma linha em branco ou um parágrafo menos recuado sem marcador interrompe a busca. Desfazer ou refazer o recuo recupera a sugestão do nível correspondente.

Em um item vazio, Enter reduz o recuo local, sobe um nível estrutural ou, no nível mínimo, encerra a lista e deixa um parágrafo comum. Shift+Enter insere `hardBreak` dentro do texto. As operações usam transações do ProseMirror e participam do histórico do editor.

## Selecionar texto, marcadores e recuo pelo teclado

**Shift+Home** seleciona até o início da linha visual e **Shift+End** até o fim. Mesmo quando a seleção cobre todo o texto, o marcador e o recuo ficam de fora. Espaços digitados fazem parte do texto. Se a largura da nota quebrar o parágrafo em várias linhas, o marcador fica acessível apenas no início da primeira.

Para incluir o marcador, leve a seleção até o início do texto e pressione **Shift+←** mais uma vez. Em uma linha com número e caixa de tarefa, o primeiro passo inclui o elemento mais próximo do texto e o segundo inclui os dois com o recuo. Em uma linha recuada sem marcador, um único passo seleciona o recuo inteiro e destaca um quadrado à esquerda. Continue com **Shift+←** para alcançar a linha anterior. **Shift+→** desfaz cada passo na ordem inversa.

Se o cursor já estiver antes do primeiro caractere, **Shift+←** seleciona só o marcador ou o recuo dessa linha. **Esc** cancela essa seleção. **Ctrl+C** copia o que estiver destacado e **Ctrl+X** recorta. Sem seleção, **Ctrl+C** copia a linha inteira fora das tabelas e o conteúdo da célula dentro de uma tabela.

Em uma única linha, **Delete** e **Backspace** removem o que estiver destacado. Apagar só o texto mantém o marcador e o recuo. Apagar só a caixa de uma tarefa numerada conserva o número. Ao apagar o marcador completo com o recuo, o texto restante vai para a margem e os subitens mantêm suas posições. **Ctrl+Z** desfaz a operação em um passo.

## Copiar e colar uma hierarquia

Fora das tabelas, **Copiar** fica no rodapé do menu do botão direito e copia o trecho selecionado. Se houver apenas o cursor, copia a linha clicada inteira, incluindo o marcador e as mídias. Com vários marcadores selecionados, tanto **Copiar** quanto **Ctrl+C** copiam as linhas escolhidas uma abaixo da outra, na ordem da nota e com seus recuos relativos. **Colar** insere o conteúdo no ponto escolhido e fica desativado quando a área de transferência está vazia.

O menu **Editar** também oferece **Copiar** e **Colar**. **Editar → Copiar** segue a mesma regra de **Ctrl+C**, inclusive nas [tabelas](tables.pt-BR.md). Use **Selecionar tudo** para copiar a nota inteira ou **Recortar** para mover um trecho selecionado.

Em uma seleção de várias linhas, a cópia respeita o caractere em que cada extremidade ficou. Por exemplo, se você arrastar de baixo para cima e parar antes do `t` em `7. Revisar o texto`, a primeira linha copiada será `texto`, sem o número e sem o recuo daquela linha. As linhas inteiras entre as extremidades conservam seus recuos, inclusive os parágrafos sem marcador.

Para incluir um marcador da primeira linha, estenda o arraste desde o início do texto até o marcador. O destaque indica o que será copiado. Em uma linha com número e caixa de tarefa, você pode alcançar primeiro o que está mais perto do texto. Ao alcançar os dois, a cópia inclui ambos e o recuo da linha. Voltar ao texto antes de soltar o mouse retira os marcadores da seleção.

Em uma linha recuada sem marcador, arraste sobre as letras para copiá-las como texto, mesmo que você selecione todas. Para levar o recuo, avance um pouco à esquerda do primeiro caractere. Um quadrado destaca a área selecionada. Ao voltar ao texto, o quadrado desaparece. Para uma única linha recuada, os menus **Editar** e do botão direito também oferecem a escolha inversa à seleção atual, **Copiar com recuo** ou **Copiar sem recuo**. Esta última permite inserir o texto no meio de outra frase, com a formatação das palavras.

Ao copiar vários trechos com **Ctrl+C** ou pelo menu, a ordem é a da nota, mesmo que você tenha começado pela última linha. As palavras de uma mesma linha ficam juntas, separadas por espaço. Cada linha escolhida vai para uma linha nova na cópia, pulando as que ficaram de fora. Os espaços selecionados por arraste são preservados. Você pode incluir a caixa de uma linha e copiar só algumas palavras de outra.

Nas colagens de outros editores, o ArvoTsuki reconhece tarefas em Markdown e listas HTML que identificam as caixas e seu estado, inclusive dentro de tabelas. **Ctrl+Shift+V** permite manter o texto literal.

Ao copiar ou recortar uma hierarquia no ArvoTsuki, posicione o cursor em uma linha vazia, na mesma nota ou em outra. **Ctrl+V** e **Colar** somam o recuo dessa linha a cada linha do bloco. Se o pai tem 2 recuos e o filho tem 3, colar em uma linha com 4 recuos leva o pai para 6 e o filho para 7. Se algum descendente ultrapassaria o nível 16, todo o bloco avança apenas o que couber. As tabelas conservam seu próprio recuo.

Os marcadores automáticos seguem o nível de destino e a preferência **Marcadores por nível**. A numeração continua uma sequência compatível ou começa em 1. O editor preserva os marcadores escolhidos manualmente, os reinícios explícitos de numeração, as caixas de tarefa e a formatação das palavras.

Para manter os recuos e os marcadores como estavam na origem, clique com o botão direito e escolha **Opções de colagem → Colar como copiado**. No exemplo acima, o pai fica no nível 2 e o filho no 3. Com **Adaptar ao recuo do cursor**, ficam nos níveis 4 e 5.

No meio de um parágrafo, uma hierarquia entra entre os dois trechos do texto. No fim de uma linha com subitens, o bloco entra antes desses subitens, que conservam seus recuos. O cursor fica no fim do trecho colado. Copiar parte de uma palavra continua permitindo colá-la dentro de uma frase.

### Opções de colagem

Clique com o botão direito no destino ou pressione **Shift+F10** e abra **Opções de colagem**. O submenu oferece escolhas conforme o conteúdo copiado. Cada escolha vale apenas para aquela operação. **Ctrl+Z** desfaz a colagem inteira. Você pode colar o mesmo trecho novamente de outra forma.

- **Sem marca-texto** remove o fundo das palavras. **Sem cores** também remove a cor das letras. **Sem formatação de texto** retira os estilos das palavras e conserva os links, as listas e os objetos. **Com a formatação do destino** usa os estilos do cursor.
- **Sem marcadores** remove os bullets e a numeração, conservando os recuos. **Sem recuos** alinha as linhas à margem e mantém os marcadores. **Sem marcadores e recuos** combina as duas mudanças. Para retirar também as caixas de tarefa, use **Personalizar…**.
- **Adaptar ao recuo do cursor** alinha a primeira linha ao destino e desloca o restante na mesma medida. Se alguma linha ultrapassar a margem esquerda ou o limite de recuo, o editor usa a posição mais próxima que comporta o conjunto. Por exemplo, três níveis colados no nível 16 podem ocupar os níveis 14, 15 e 16.
- **Como subtópico** insere o bloco abaixo da linha do cursor, antes dos descendentes que ela já possui. **Somente linhas principais** omite os níveis subordinados. **Sem linhas em branco** elimina as linhas vazias. **Com tarefas desmarcadas** permite reutilizar uma lista de tarefas.
- **Somente texto** extrai as palavras de fora dos objetos, sem marcadores ou formatação. **Ctrl+Shift+V** continua usando o texto literal que o aplicativo de origem enviou à área de transferência. **Somente links** reúne os endereços. **Somente mídias e objetos** conserva imagens, GIFs, vídeos, áudios, documentos e tabelas na ordem da cópia.

Em uma seleção mista, cada tabela é um objeto único. Os filtros de texto e de estrutura deixam intactos seu recuo, as dimensões e o conteúdo das células, inclusive as cores e os marcadores internos. Para colar uma tabela avulsa, linhas ou colunas como texto, use o menu **Colar tabela**.

Em **Personalizar…**, marque o que deseja manter. A prévia representa objetos por etiquetas e mostra o início de cópias longas. Use **Salvar predefinição** para guardar a combinação com um nome neste dispositivo. **Restaurar padrão** volta a marcar todas as opções. Se o conteúdo da área de transferência mudar antes da confirmação, reabra o submenu para conferir a nova cópia.

## Incluir subitens

A caixa **Incluir subitens** fica ao lado dos botões de recuo e começa marcada. Tab, Shift+Tab, Alt+→, Alt+← e os botões de recuo consultam seu valor nos ramos abertos. Em um ramo ou trecho recolhido, as linhas ocultas sempre acompanham a primeira linha.

Com a opção marcada, mudar o recuo da primeira linha desloca os descendentes até o fim do ramo ou a primeira linha vazia. Uma sequência de parágrafos mais recuados pode fazer parte do ramo mesmo que esteja fora da lista no Markdown. A primeira linha pode ter número, bullet, texto ou mídia. Para comparar linhas independentes, o editor usa a coluna do marcador nos itens e a margem do texto nos parágrafos. Uma linha que volta à margem inicial do ramo ou fica mais à esquerda encerra essa sequência.

Com a opção desmarcada e o cursor em um item expandido, mudar o recuo desloca a linha inicial e o marcador. Os filhos mantêm as posições, os pais, a ordem e o estado das tarefas. A numeração acompanha o recuo visível conforme a preferência de atualização automática. O ajuste relativo fica no atributo HTML controlado `data-line-indent` do item. Valores positivos avançam a linha e valores negativos a aproximam da margem inicial. A exibição respeita essa margem mesmo quando o grupo muda de lugar depois.

Numa seleção de irmãos que inclui um item composto ou previamente deslocado, cada linha selecionada recebe seu próprio ajuste na mesma transação. Quando a seleção contém apenas itens de uma linha sem ajuste próprio, os comandos continuam a rebaixar e elevar os itens na árvore. Parágrafos avulsos conservam seu recuo de bloco.

O agrupamento `unmarkedItem` mantém a ligação entre uma linha que perdeu o marcador e os blocos dependentes. Ele responde à mesma opção. O recuo inicial da linha sobrevive ao desligar e recolocar o marcador. Enter continua a dividir o item ou a sair de um item vazio conforme o contexto. A opção atua nos comandos de recuo.

## Marcadores

**Marcadores por nível** fica ao lado dos botões de listas na barra de formatação. A mesma opção aparece em **Ferramentas → Preferências → Personalizar Numeração** como **Usar marcadores por nível de recuo**. Ela começa marcada. Ao desmarcá-la, todos os recuos usam o primeiro estilo de numeração e o primeiro glifo de bullet do modelo da lista. No modelo padrão, por exemplo, o segundo item de uma sublista passa de `b.` para `2.`. No modelo Jurídica, os itens numerados de qualquer nível passam a usar `I -`, `II -`, `III -`.

A preferência vale para as notas abertas e para as próximas sessões. Cada sublista conserva sua contagem. Os formatos e glifos escolhidos para itens específicos pela barra têm prioridade nos dois modos. Reativar a caixa volta a mostrar a sequência de estilos configurada por recuo.

Em **Ferramentas → Preferências → Personalizar Numeração**, escolha o **Modelo de bullets padrão** da biblioteca ou ajuste os glifos por nível. Para mudar apenas a lista atual, posicione o cursor nela e clique na seta **Escolher bullet**. Escolha um modelo em **Modelo da lista inteira**. Trocar o modelo de bullets preserva a numeração.

- **Padrão** segue a ordem **• → ◦ → ▪ → ▫ → ♦ → ♢ → ▶ → ▷ → – → ▲ → △** e recomeça em **•** no 12º nível.
- **Xadrez** começa com seis peças cheias, na ordem **Rei → Dama → Torre → Bispo → Cavalo → Peão**. Do 7º ao 12º nível, as mesmas peças aparecem vazadas. O rei cheio volta no 13º nível.
- **Xadrez 2** usa a mesma ordem em doze níveis com os desenhos originais (♚ ♛ ♜ ♝ ♞ ♟ ♔ ♕ ♖ ♗ ♘ ♙). A torre, o bispo e o cavalo são iguais nos dois modelos.
- **Xadrez e naipes** começa com as seis peças cheias de **Xadrez** e segue com **♠ Espadas → ♥ Copas → ♣ Paus → ♦ Ouros**. O rei cheio volta no 11º nível.
- Em **Mais modelos**, **Xadrez (só cheias)** mantém o ciclo anterior de seis peças. O rei cheio volta no 7º nível.

As listas e preferências salvas conservam os glifos escolhidos. Para atualizar uma lista que usa as peças antigas com os naipes, aplique **Xadrez e naipes** novamente.

O menu abre com os quatro primeiros modelos. **Mais modelos** também mostra **Meu modelo** se você personalizou os bullets nas preferências e **Da nota (1)**, **Da nota (2)** e assim por diante para as sequências próprias das listas da nota aberta. Cada sequência aparece uma vez. Ao aplicá-la em outra lista, o alinhamento e a distância até o texto da lista de destino são preservados. **Menos modelos** recolhe as opções extras. Os bullets para linhas individuais ficam disponíveis nos dois estados.

Ao selecionar texto ou marcadores, a seção **Modelo da seleção** oferece os mesmos modelos acima de **Bullet da seleção**. Cada linha escolhida recebe o glifo do seu nível, inclusive quando já tinha um glifo manual. Por exemplo, ao aplicar **Xadrez** a duas linhas do segundo e do terceiro níveis, você obtém uma dama e uma torre. Com **Marcadores por nível** desmarcado, ambas recebem o rei. Para usar o mesmo símbolo em toda a seleção, escolha um glifo em **Bullet da seleção**.

Se a seleção inclui todos os itens de uma lista e seus descendentes, o modelo fica salvo na lista e vale também para os itens novos. A mesma regra vale para uma sublista completa. Nas listas selecionadas em parte, só mudam as linhas escolhidas, mesmo que sejam muitas. Você pode desfazer a aplicação inteira com **Ctrl+Z**.

Nas preferências anteriores à inclusão das peças de xadrez, o ArvoTsuki completa os modelos de quatro ou seis níveis com os glifos padrão. Nos antigos modelos de dez níveis, insere **Traço** no 9º nível e desloca as duas últimas escolhas para o 10º e o 11º. O modelo de seis peças de xadrez continua com seis níveis.

Os seletores e o menu **Escolher bullet** também permitem escolher peças avulsas, os quatro naipes e os triângulos apontados para a direita ou para cima. Procure **Rei 2**, **Dama 2** e **Peão 2** para usar os novos desenhos em uma só linha. Ao copiar para um aplicativo de texto simples, essas peças usam os símbolos de xadrez equivalentes (♚ ♛ ♟ e ♔ ♕ ♙).

No editor, cada losango ou triângulo tem as mesmas dimensões nas versões preenchida e vazada.

A numeração tem um ciclo próprio de três níveis. O modelo **Padrão** usa `1.`, `a.` e `i.`. O modelo **Jurídica** usa `I -`, `a)` e `1.`, na sequência de incisos, alíneas e itens prevista no art. 12 do Decreto nº 12.002/2024. [Texto do decreto](https://legis.senado.gov.br/norma/38343574/publicacao/38349711)

Há sequências decimais, romanas, alfabéticas, ordinais, por extenso em português e com zero à esquerda. As letras continuam com `aa` depois de `z`. A representação romana cobre 1 a 3999 e usa algarismos decimais para os demais valores.

Com o cursor no texto, escolher uma sequência ou um glifo pela seta do botão altera apenas aquela linha. Por exemplo, trocar o segundo número de uma sequência decimal por romano produz `1., II., 3.`. Em um parágrafo comum, a escolha cria o marcador. **Usar padrão do nível** volta ao estilo herdado. Para mudar o modelo do conjunto, use **Modelo da lista inteira** no menu de numeração. As sublistas herdam esse modelo e os itens com estilo escolhido individualmente conservam a escolha.

A distância padrão até o texto é 0,20 cm. Números e bullets compartilham essa distância e podem ser alinhados à esquerda ou à direita em sua coluna. O padrão alinha à direita, aproximando a pontuação do início do texto. Marcadores muito compridos por extenso ocupam uma linha própria para deixar espaço para escrever.

O editor ignora espaços no início do texto apenas quando a opção correspondente está ativa em **Impedir espaços no início do texto**. Os espaços entre palavras continuam editáveis. A serialização do Markdown calcula sua própria indentação a partir da árvore.

Parágrafos e itens de lista usam o mesmo espaçamento entre linhas ao alternar o marcador. Um título pode ser o primeiro bloco do item e conserva seu nível e tamanho. O recuo horizontal pode mudar onde o texto quebra em uma linha longa.

O marcador acompanha o tamanho do título. A numeração se alinha à linha de base da primeira linha de texto e o bullet fica centrado na altura das maiúsculas. Ao voltar ao estilo **Parágrafo**, o marcador recupera o tamanho normal.

Se o item contiver apenas uma imagem, um cartão de vídeo, áudio ou arquivo, ou uma fórmula, o marcador fica centralizado na vertical ao lado do conteúdo. Tabelas e painéis de PDF ou de sites mantêm o alinhamento anterior.

## Verificação

`npm test -- tests/lists.test.ts` executa as transações e envia eventos de teclado à view do ProseMirror. A suíte inclui conversões, deslocamento do caret, numeração, níveis mistos, histórico, tarefas, espaços e recuo de parágrafo. Os cenários em `tests/e2e/lists.spec.ts` exercitam os atalhos no Chromium do Electron e leem a revisão gravada pelo processo principal.

Os testes em `tests/e2e/list-descendants.spec.ts` medem onde cada linha aparece antes e depois do recuo, com a caixa marcada e desmarcada. Incluem continuação sem marcador, netos, tarefas, títulos e reabertura da nota.

Os testes em `tests/e2e/outline-range.spec.ts` movem imagens, vídeos e linhas vazias pelo teclado, com seleção por arraste ou Shift+clique. Eles verificam as quatro direções, a seleção após desfazer e refazer e os recuos gravados na nota.

## Apagar linhas em branco

Em **Editar → Apagar linhas em branco…**, confira o alcance antes de clicar em **Apagar**.

- **Nota atual** é a opção inicial. Examina a nota inteira, mesmo que haja um trecho selecionado. Use **Ctrl+Z** para desfazer em um passo.
- **Caderno da nota atual** examina apenas as notas diretamente nesse caderno. Os subcadernos ficam de fora.
- **Notas selecionadas** mostra os caminhos das notas destacadas na árvore. Cadernos destacados não ampliam essa seleção.
- **Escolher notas e cadernos…** permite marcar vários cadernos e notas. Cada caderno inclui seus subcadernos. Uma nota que aparece em mais de uma escolha entra uma única vez.

A limpeza remove linhas vazias ou preenchidas só com espaços e tabulações, inclusive as recuadas e as criadas com **Shift+Enter**. Mantém as linhas de cima e de baixo separadas, com os mesmos recuos e marcadores. Uma linha com bullet, número ou caixa de tarefa permanece mesmo sem texto. Blocos de código, mídias e títulos que servem de destino para links ficam protegidos. Uma nota ou célula vazia conserva um parágrafo para digitar.

O resultado informa quantas linhas foram apagadas e quantas notas mudaram. Para restaurar o conjunto, clique em **Desfazer alteração em lote** enquanto o aviso estiver aberto. Se uma nota tiver sido editada depois, a restauração preserva a versão mais recente e mostra um aviso.

## Organizar linhas e seções

Clique com o botão direito na linha ou na seleção e escolha **Organizar linhas…**. O comando também está em **Editar** e no atalho **Ctrl+Shift+O**. Com o cursor no pai, escolha **Filhos da linha atual**. Para intercalar linhas, use Ctrl+clique ou Ctrl+arraste antes de abrir o diálogo. A ordenação troca as linhas selecionadas entre as suas posições, dentro de cada grupo de irmãos.

**Mover subitens com a linha** começa marcado e leva cada ramo com seu pai, preservando a ordem interna do ramo. Ao desmarcar, os filhos ficam na posição original durante a troca. Para reunir caixas de tarefa ou mídias no topo ou no fim, o comando preserva a ordem relativa em cada grupo. **Ordenar só as linhas com caixa de tarefa (A–Z)** troca as tarefas entre si e mantém as demais linhas nos seus lugares.

Ao ordenar linhas dentro de um único parágrafo, o editor conserva as quebras internas, inclusive as de Shift+Enter. Se a seleção reunir vários parágrafos, as linhas de texto separadas por essas quebras podem passar a parágrafos independentes para ocupar suas novas posições.

Com o cursor em texto comum, escolha **Títulos da nota inteira** para mover seções completas. Com o cursor em um título pai, escolha **Subtítulos do título atual** para manter esse pai no lugar. O critério **Nível do título** organiza os níveis dentro de cada grupo de seções irmãs. A ordenação alfabética compara o texto dos títulos. Em ambos os casos, o corpo de cada seção acompanha o título.

**Data no texto** usa a primeira data válida, como `7/3/2026` ou `2026-03-07`. Linhas sem data ficam no fim, na ordem em que estavam. A biblioteca registra a data de criação da nota inteira. **Ctrl+Z** desfaz a operação.

## Movimentação pelo mouse

Pare o ponteiro por um instante sobre uma imagem, uma mídia, uma tabela, um documento, um site ou um bloco de código. Para um vídeo em reprodução ou um site aberto, use o rodapé do cartão. A alça de quatro setas aparece junto ao canto superior direito. Um clique seleciona o objeto. Para movê-lo, segure a alça e arraste.

- Para subir ou descer, arraste pela altura da linha vizinha. Cada parágrafo vazio conta como um passo, inclusive ao mover uma tabela alta. Arraste para os lados para ajustar o recuo por níveis ou na diagonal para combinar os dois movimentos.
- Ao redimensionar um objeto, a alça de movimento acompanha o novo tamanho. Ao selecionar várias linhas de texto ou mídias, a alça aparece junto ao canto superior direito do conjunto, considerando o recuo de cada linha. Quando falta espaço à direita, ela fica acima da seleção, dentro da nota.
- Arrastar uma mídia pela alça move apenas a linha dela, mesmo que seja a primeira de um item com várias imagens. Para levar uma faixa inteira, clique na primeira mídia e use **Shift+clique** na última. A faixa inclui o texto e as linhas vazias entre elas.
- Com **Ctrl+clique**, escolha os objetos um a um. Se a seleção cobrir linhas inteiras consecutivas, arraste pela alça **Mover seleção**. Se pular uma linha, a alça fica desativada. Use **Alt+↑** ou **Alt+↓** para mover só as linhas escolhidas.
- O retângulo sem preenchimento acompanha o tamanho e o recuo do objeto ou do conjunto de mídias. Em seleções de texto, ele cobre o conteúdo das linhas inteiras que serão movidas. O contador indica quantas linhas acompanham o arraste.
- A alça alcança o espaço livre até a margem inferior da nota. Se houver duas linhas vazias no fim e você descer três posições, o editor cria só uma linha ao soltar. Voltar às duas primeiras posições antes de soltar ou cancelar com **Esc** evita criar linhas. No teclado, **Alt+↓** acrescenta uma linha por passo além da última. **Alt+↑** para no topo.
- Ao subir, a guia horizontal aparece acima do retângulo. Ao descer, ela aparece abaixo. Ambas têm círculos sólidos nas pontas e atravessam toda a largura visível da nota, mesmo quando o objeto está recuado. Dentro de uma célula, a guia se limita à largura visível dessa célula. Ao voltar à linha inicial, só o retângulo permanece.
- Para rolar, mantenha o ponteiro por 150 ms nos 5% superiores ou inferiores da área visível da nota ou além da borda. A rolagem acelera gradualmente. O retângulo e a guia ficam fixos junto à borda enquanto o contador de linhas avança. Ao alcançar o primeiro ou o último destino permitido, a guia volta a acompanhar essa linha.
- Se só o objeto ultrapassar a borda, a nota rola para mostrar o destino sem avançar para outra linha. O retângulo aparece inteiro sempre que houver espaço para ele e a guia. Quando faltar altura, a guia de inserção tem prioridade.
- Durante o arraste, use a roda do mouse para percorrer a nota sob o ponteiro. A prévia acompanha o destino e a roda tem prioridade sobre a rolagem automática até você mover o ponteiro verticalmente de novo.
- A prévia continua laranja mesmo fora da nota. **Limite** indica um ajuste à posição permitida mais próxima. O recuo respeita o zoom, a largura da nota e o espaço de leitura dos objetos. Os tamanhos gravados são preservados.
- **Soltar confirma a posição indicada**, inclusive se o ponteiro estiver fora da nota. **Esc** cancela e restaura a rolagem inicial. Uma imagem no meio da frase leva a linha inteira. Um objeto dentro de uma célula continua na mesma célula. Expanda uma seção recolhida antes de mover conteúdo através dela.

Ao mover uma faixa de texto ou mídias, o gesto leva as linhas inteiras, inclusive as vazias entre elas. Ao soltar, o texto selecionado conserva suas extremidades. Seleções descontínuas e seleções parciais de células ficam fora desse gesto.

Cada arraste confirmado corresponde a uma ação de **Ctrl+Z**. O botão direito na alça permite **Desfazer último movimento**. Depois de dois ou mais arrastes consecutivos do mesmo bloco, **Voltar à posição original** restaura de uma só vez a ordem e os recuos anteriores ao primeiro arraste. Você também pode desfazer esse retorno. Esse histórico vale durante a edição da nota e se encerra ao mudar o conteúdo ou mover outro bloco. Ao limpar a seleção com **Esc**, use **Ctrl+Z** para recuperá-la e acessar a alça novamente.

Em **Ferramentas → Preferências**, desmarque **Mostrar alças para mover blocos na nota** para ocultar as alças. Os comandos de teclado continuam disponíveis.

## Movimentação pelo teclado

Com o cursor no título de uma seção recolhida, **Alt+↑** ou **Alt+↓** desloca a seção uma linha visível por vez. Ao mover um H2 fechado, seus H3 e respectivos textos vão junto. Você pode parar entre parágrafos e linhas vazias. Ao atravessar uma lista, o editor mantém juntos o item e seus subitens. Em uma lista ou trecho recolhido, o mesmo atalho move o ramo inteiro mesmo com a opção **Incluir subitens** desmarcada.

Alt+↑ e Alt+↓ permitem que uma linha atravesse o próprio pai, outra lista, um parágrafo ou um título, preservando seu nível de recuo. Uma linha avulsa passa pela linha vizinha. Dois ramos irmãos completos do mesmo nível podem trocar de lugar como blocos. Alt+↑ funciona independentemente do recuo da linha de cima.

Nos dois sentidos, o editor olha abaixo da linha que vai mover. Se a próxima estiver mais à esquerda, ela fica no lugar. Se o próximo subitem estiver mais à direita, o ramo acompanha o item, inclusive descendentes cujo recuo tenha sido ajustado individualmente. O ramo pode misturar números, bullets e texto sem marcador. Uma continuação de texto ou mídia na mesma coluna continua ligada ao item que a contém.

Uma linha vazia ou contendo apenas espaços encerra o ramo que começa acima dela. Isso vale mesmo que a linha tenha recuo ou marcador. Ao mover uma imagem seguida de várias linhas vazias e outra imagem, a primeira atravessa uma linha vazia por vez. Uma linha com imagem ou vídeo conta como conteúdo.

Para mover um intervalo exato, selecione desde a primeira linha até a última. Alt+↑ e Alt+↓ movem a faixa uma posição. Alt+→ e Alt+← mudam seu recuo. As linhas vazias entre as extremidades acompanham a seleção, e as linhas depois do fim ficam no lugar mesmo quando são mais recuadas. Numa faixa de mídias, clique na primeira imagem ou no rodapé do primeiro vídeo e use Shift+clique na última imagem ou no rodapé do último vídeo. Ctrl+Z desfaz cada movimento.

Mantenha Alt pressionado para levar o mesmo bloco por várias posições. Uma linha de fora que ficar logo abaixo durante o percurso pode ser ultrapassada com a próxima seta. Solte Alt e pressione-o de novo para iniciar um movimento com os descendentes da nova posição. Também é possível alternar as setas verticais e horizontais durante o mesmo gesto. Em ramos abertos, **Incluir subitens** controla se os filhos acompanham as setas horizontais.

Por exemplo, em três linhas com `abc` no nível 1, `def` no nível 3 e `ghi` no nível 2, Alt+↓ em `def` coloca `ghi` antes de `def`. As três mantêm seus níveis. Ao selecionar uma imagem, o comando move a linha que a contém. Um cartão de vídeo pode ser movido pelo mesmo atalho. Uma seleção de várias linhas conserva sua direção e pode ser desfeita em um passo.

Para recuar uma imagem ou um vídeo, clique na imagem ou na área livre do rodapé do vídeo e pressione Tab. Shift+Tab diminui o recuo. Com a mídia selecionada, os comandos de número e bullet também atuam sobre a linha que a contém.

Com o cursor no texto, uma faixa de texto ou uma mídia selecionada, Alt+→ executa o aumento de recuo de Tab. Alt+← executa a redução de Shift+Tab. Cada movimentação entra como uma ação independente no histórico. O aplicativo usa o histórico de conteúdo do ProseMirror e guarda a seleção e as marcas ativas ao desfazer para restaurá-las ao refazer.

Ao desligar o marcador de uma linha de sublista, ela pode ficar como parágrafo de continuação dentro do item pai. A barra indica a ausência de marcador nessa linha. Tab altera o recuo desse parágrafo e o atalho de lista permite reuni-lo às sublistas adjacentes do mesmo tipo. Quando um parágrafo com recuo próprio ganha um marcador, a margem desloca o item inteiro e a distância entre o marcador e o texto permanece constante.

Ao remover o marcador, as sublistas e os demais blocos do item continuam agrupados com ele. Você pode mover o grupo, fechar a nota e reativar o marcador mais tarde. Os subitens mantêm a posição.
