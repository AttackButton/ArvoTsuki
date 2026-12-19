# Nome, data de criação, caminho e tags da nota

[English](page-date.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

Para ocultar tudo acima do texto, abra **Cabeçalho** na barra de ferramentas e marque **Ocultar cabeçalho em todas as notas**. A opção inclui a faixa de adicionar e editar propriedades. Funciona também em modo somente leitura e continua ativa depois de fechar o aplicativo.

Desmarque a opção para restaurar os campos que estavam visíveis. Cada nota conserva seus valores e a ordem dos campos. Enquanto o cabeçalho estiver oculto, você ainda pode pesquisar pelos campos e, em modo de edição, usar **Cabeçalho → Editar cabeçalho…**. Na paleta (**Ctrl+P**), procure **Mostrar cabeçalho em todas as notas** para voltar a exibi-lo.

## Escolher os campos visíveis

Com o cabeçalho visível, use o mesmo menu para escolher os campos individualmente. **Nome da nota**, **Data de criação** e **Tags da nota** começam marcados. Ative também **Caminho da nota** para exibir a localização da nota na biblioteca. A ordem padrão é nome, data, caminho e tags. O ArvoTsuki lembra as escolhas ao trocar de nota e ao reabrir a biblioteca.

A linha **Tags da nota** só aparece quando a nota tem pelo menos uma tag. Clique em uma tag para consultar as notas que a usam. Ocultar a linha mantém os vínculos e o botão **Adicionar tag** ao lado das abas. A preferência **Mostrar contagem de notas nas tags** controla apenas os números em cada tag.

Em **Ferramentas → Preferências → Aparência → Estilo das tags**, compare as três prévias. **Fundo neutro** é o padrão e deixa a cor no ícone. Para colorir o botão inteiro, escolha **Fundo colorido** ou **Fundo colorido com contorno**. Clique em **Salvar**. A escolha vale para o cabeçalho e a janela **Adicionar tag** nos dois temas. As tags dentro do texto mantêm a aparência original.

Ao [digitar uma tag](manual.pt-BR.md#tags-nas-notas) como `#"Direito Civil"` e confirmar com espaço, ela aparece uma vez no cabeçalho, mesmo que se repita no texto. Clique com o botão direito na tag e escolha **Localizar no texto** para percorrer as ocorrências. Para que a tag continue no cabeçalho depois de apagar a última, escolha **Manter no cabeçalho**. As tags adicionadas pelo botão ou por **Ctrl+Shift+G** já ficam vinculadas dessa forma.

Para [criar um link por nome e tags](tag-links.pt-BR.md), pressione **Ctrl+K** e procure, por exemplo, por `artigo #"Direito Civil"`. O filtro usa as tags da nota de destino mesmo quando o cabeçalho está oculto.

O caminho começa na raiz da biblioteca e termina no nome da nota, como em `Projetos › Direito › Direito Administrativo`. Você pode selecioná-lo e copiá-lo. Ao renomear ou mover a nota ou um de seus cadernos, o caminho acompanha a mudança. A opção afeta somente a exibição no aplicativo. Na aba aparece o nome da nota, e a dica ao passar o ponteiro mostra os cadernos que a contêm.

Dê dois cliques no nome para editá-lo. Pelo teclado, leve o foco ao nome e pressione **Enter** ou **Espaço**. No campo de edição, **Enter** confirma a renomeação e **Esc** cancela. A árvore, a aba e o cabeçalho mostram o mesmo nome, inclusive quando você renomeia pela árvore com **F2**. O nome fica nos metadados da biblioteca. Um título como `# Direitos fundamentais`, escrito no corpo do Markdown, pode ser diferente do nome da nota.

A data identifica o instante em que a nota foi criada. A hora aparece no fuso horário atual do computador.

## Propriedades e modelos

O plugin [Propriedades](plugins.pt-BR.md#propriedades) está ativo por padrão. Clique em **+ Adicionar propriedade** e informe o nome, o tipo e o valor. Nomes usados em outros cabeçalhos e modelos aparecem como sugestões. Clique no nome para editar o campo. O valor abre a edição de texto, número e data, alterna uma caixa ou [abre o material](header-media.pt-BR.md). Antes de remover uma propriedade ou trocar seu nome, confira a confirmação.

Arraste uma linha pela alça à esquerda para mudar a ordem nesta nota. Uma linha colorida indica onde o campo será inserido. Para levá-lo ao topo, solte sobre o primeiro campo ou na faixa vazia acima dele. Também é possível usar as setas em **Cabeçalho → Editar cabeçalho…**. O botão ao lado de **+ Adicionar propriedade** abre o mesmo editor.

- **Campos** permite mover pelas setas, acrescentar campos e retirar linhas. Retirar um campo automático preserva os dados da nota. Para recolocá-lo, use o botão com o nome do campo abaixo da lista.
- **Texto** mostra o mesmo cabeçalho em linhas editáveis. Use **Salvar cabeçalho** para gravar as mudanças na nota. O botão **Cancelar** descarta o rascunho.
- **Modelos** permite reutilizar uma estrutura entre notas. Também é possível ir direto a **Cabeçalho → Modelos de cabeçalho…**.

### Glifos e busca pelo menu da propriedade

Clique no glifo de um campo personalizado ou use o botão direito em qualquer parte da linha. Pelo teclado, use **Shift+F10** com o foco no campo. As setas percorrem o menu e **Esc** o fecha.

- **Ver notas com esta propriedade** procura na biblioteca inteira, inclusive nas notas que têm o campo oculto ou sem valor.
- **Ver notas com este valor** procura o valor inteiro no mesmo campo, ignorando maiúsculas e acentos. Por exemplo, **José** encontra **JOSE**. Para incluir também **José Silva**, desmarque **Valor exato** na busca.
- **Ver notas com esta propriedade vazia** aparece nos campos sem valor. Uma nota que nunca recebeu esse campo fica fora do resultado. Uma caixa desmarcada tem o valor **Não**.

Você pode refinar os resultados por período, pasta ou tags. A busca iniciada pelo menu substitui os filtros da pesquisa anterior.

Em **Escolher glifo…**, selecione um dos 24 símbolos e clique em **Aplicar**. A escolha acompanha o nome do campo em todas as notas e prévias de modelos da biblioteca. **Matéria** e **MATERIA** compartilham o glifo. Se renomear o campo para **Disciplina**, ele passa a usar a escolha de **Disciplina**. A opção **Automático por tipo** devolve a cada campo o símbolo do seu tipo. O texto dos modelos e os valores das notas permanecem iguais.

### Exemplo de ficha de leitura

```text
@nome
@data
@caminho
@tags
Autor: Machado de Assis
Ano [número]: 1881
Revisão [data]: 2026-12-20
Lido [caixa]: não
```

As quatro linhas com `@` mostram os dados atuais da nota e respeitam as opções de exibição da barra de ferramentas. Cada propriedade ocupa uma linha. O primeiro `:` separa o nome do valor. O tipo padrão é texto. Use datas no formato `AAAA-MM-DD` e `sim` ou `não` para caixas. A prévia mostra os valores e indica problemas antes de salvar.

### Reutilizar um modelo

Em **Modelos**, escolha um modelo salvo ou comece com o cabeçalho atual. Dê um nome e edite as linhas. Para incluir texto simples, experimente escrever `Resumo de {{@nome}} por {{Autor}}` em **Texto do modelo**. A prévia mostra a substituição dos campos. Variáveis desconhecidas permanecem visíveis.

**Salvar modelo** grava a definição na biblioteca. Para guardar uma variação, use **Duplicar modelo** e escolha outro nome. Ao editar ou excluir um modelo, as notas que já o usaram conservam suas cópias.

**Aplicar à nota** adota a ordem e os campos automáticos do modelo. As propriedades que já existem na nota têm precedência, inclusive se estiverem vazias. As propriedades extras da nota ficam no fim. Para acrescentar o texto da prévia ao corpo, posicione o cursor sem selecionar um trecho antes de abrir o editor e marque **Inserir o texto no cursor ao aplicar**. **Ctrl+Z** desfaz a inserção do texto. A organização do cabeçalho é salva separadamente.

### Visibilidade, busca e backup

Clique com o botão direito no cabeçalho ou abra o menu **Cabeçalho** e alterne **Mostrar seletores de miniatura ou link**. A escolha vale para todas as notas. Mesmo com os seletores ocultos, o botão direito sobre um material permite escolher **Miniatura** ou **Link** só para ele.

Para esconder as propriedades de uma nota, marque **Ocultar propriedades só nesta nota** no editor. A opção **Cabeçalho → Mostrar propriedades** controla a exibição geral. Mesmo ocultos, os campos podem ser usados em **Ctrl+Shift+F → Buscar em → Cabeçalho** e nos [filtros de links](tag-links.pt-BR.md#encontrar-notas-pelos-campos-do-cabeçalho).

A biblioteca guarda os campos e os modelos no banco local e os inclui no backup. Copiar apenas o arquivo Markdown não leva os campos personalizados nem os modelos. A opção de gravar a data de criação no Markdown continua independente.

## Escolher o formato

Abra **Ferramentas → Preferências → Formato da data da nota**. **Formato regional** define o idioma dos nomes e a ordem da data. A escolha é independente do [idioma da interface](languages.pt-BR.md). **Relógio** permite escolher 12 ou 24 horas em qualquer região.

| Região | Data completa | Relógio de 24 horas |
| --- | --- | --- |
| Brasil | Terça-feira, 30 de julho de 2024 | 16:28 |
| Estados Unidos | Tuesday, July 30, 2024 | 16:28 |
| Reino Unido | Tuesday, 30 July 2024 | 16:28 |
| Espanha | Martes, 30 de julio de 2024 | 16:28 |
| China | 2024年7月30日 星期二 | 16:28 |
| Índia | मंगलवार, 30 जुलाई 2024 | 16:28 |
| Japão | 2024年7月30日（火曜日） | 16:28 |

Marque as partes desejadas entre **Dia da semana**, **Dia do mês**, **Mês**, **Ano** e **Hora**. A prévia muda a cada escolha. Por exemplo, com **Mês** e **Ano** no formato brasileiro, aparece **Julho de 2024**. Com apenas **Hora**, aparece **16:28**. A primeira palavra da linha ganha inicial maiúscula. Para ocultar a linha inteira, desmarque **Data de criação** no menu **Cabeçalho**.

## Gravar a data no Markdown

**Incluir a data de criação no arquivo Markdown** começa desmarcada. Ao ativá-la, novas notas e o próximo salvamento de cada nota existente recebem uma linha com o formato escolhido. Você pode usar **Ctrl+S** para aplicá-la a uma nota aberta, mesmo sem alterar o texto. A opção de exibição na barra funciona independentemente da gravação no arquivo.

O ArvoTsuki grava a linha após os metadados YAML ou TOML iniciais, quando existirem. Um comentário HTML ao final identifica a linha gerada. Ao desmarcar a inclusão, o próximo salvamento retira essa linha. Uma data digitada pelo usuário ou uma linha gerada cujo texto tenha sido alterado externamente permanece no documento.
