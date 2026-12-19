# Escolher o destino de um link por nome, tags e cabeçalho

[English](tag-links.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

Digite `[[` no texto, pressione **Ctrl+K** ou clique com o botão direito no texto e escolha **Inserir link…**. Quando há notas com tags na biblioteca, as opções **Nome** e **Tags** permitem buscar nos dois campos ou em apenas um. **Nome** inclui os nomes alternativos. As buscas ignoram acentos, maiúsculas e minúsculas.

| Busca | Resultados |
| --- | --- |
| `revisao` | Nomes e aliases correspondentes, seguidos de notas com “revisão” no caminho de uma tag. |
| `prazos #civil` | Notas com “prazos” no nome ou em um alias e “civil” em uma tag. |
| `#"Estudos/Direito Civil" #revisao` | Notas que atendem aos dois filtros de tag. Use aspas para caminhos com espaços. |
| `#revisao` | Títulos da nota atual e notas com a tag correspondente. Deixe apenas **Tags** marcado para ver só as notas. |
| `Prazos#Recursos` | Títulos correspondentes a “Recursos” na nota “Prazos”. O caractere `#` fica junto ao nome da nota. |

Em **Tags**, pesquise diretamente por `Direito Civil` ou `Estudos/Direito Civil`. Em uma consulta combinada como `prazos #civil`, desmarcar **Nome** ignora “prazos” e desmarcar **Tags** ignora “#civil”. O campo mantém a consulta completa. O glifo colorido ao lado de cada caminho mostra quais tags levaram à nota. O link aponta para a nota escolhida e continua funcionando se a tag mudar.

Com a lista aberta na escrita, use **↓** e **Enter** para inserir o destino ou **Esc** para manter o texto. Se as sugestões na escrita comum estiverem ativas, digitar um trecho de pelo menos três caracteres também procura nomes e tags. Fora de `[[`, escrever `#tag` aciona a inclusão de uma tag na própria nota.

Ao fechar `[[nome]]`, um nome ou alias exato e único continua resolvendo o link automaticamente. Se o termo só corresponder a tags, escolha uma nota na lista. Para recuperar um link quebrado, **Vincular a outra nota…** também permite combinar o caminho do caderno com tags.

## Encontrar notas pelos campos do cabeçalho

Com o plugin **Propriedades** ativo, digite `[[Autor: Machado` para procurar uma nota pelo autor. Em **Inserir link…** e **Vincular a outra nota…**, escreva apenas `Autor: Machado` em **Pesquisar na biblioteca**. Ao reconhecer o nome de um campo, a busca ativa **Cabeçalho** automaticamente e mostra o valor correspondente em cada resultado. Fechar os colchetes mantém a escolha do destino em aberto quando há resultados.

| Busca | Notas encontradas |
| --- | --- |
| `Autor:` | Todas as que têm **Autor**, inclusive com valor vazio. |
| `Ano de publicação: 1881` | As que contêm “1881” no campo **Ano de publicação**. |
| `memórias @Autor: Machado de Assis #romance` | As que combinam “memórias” no nome ou alias, “Machado de Assis” no autor e a tag **romance**. |
| `Autor: Machado @Lido: sim` | As que atendem aos dois critérios. |

Use `@` antes do nome do campo quando já houver texto ou outro filtro. O nome do campo deve estar completo e o valor pode ser parcial. Para procurar por valor sem escrever o nome do campo, marque **Cabeçalho** e escolha **Todos os campos** ou um campo específico. Desmarque **Nome** e **Tags** para consultar só o cabeçalho. Em **Todos os campos**, o termo também pode estar no nome de uma propriedade.

O seletor inclui nome, caminho, data de criação, tags e propriedades criadas nas notas, mesmo quando estão ocultas. Datas aparecem como `20/05/2027` e caixas de seleção como **Sim** ou **Não**. Para incluir várias notas na mesma passagem, marque cada destino e escolha **Inserir links selecionados**. A ordem dos links segue a ordem de marcação e os destinos continuam valendo depois que as propriedades mudam.

## Alternar entre tag e link

Com a sugestão de `[[`, `#` ou `$` aberta, pressione **Ctrl+Espaço** para percorrer **Link → Tag → Fórmula → Link**. Para ir direto ao tipo desejado, use os botões **Mudar para tag**, **Mudar para link** ou **Mudar para fórmula** no painel. Os prefixos funcionam mesmo vazios.

| Você digitou | Primeiro toque | Segundo toque |
| --- | --- | --- |
| `[[` | `#` | `$` |
| `[[x^2` | `#"x^2"` | `$x^2` |
| `#revisão` | `$revisão` | `[[revisão` |
| `[[Direito Civil` | `#"Direito Civil"` | `$Direito Civil` |
| `#"teste teste/Direito Civil"` | `$teste teste/Direito Civil` | `[[teste teste/Direito Civil` |
| `[[artigo #"Direito Civil"` | `#“artigo #"Direito Civil"”` | `$artigo #"Direito Civil"` |

Cada toque só muda a sugestão. O cursor permanece no fim do trecho. Ao voltar ao tipo inicial sem editar o texto, o editor recupera os delimitadores originais, inclusive aspas ainda abertas. **Esc** deixa o rascunho atual como texto. **Ctrl+Z** desfaz a troca separadamente.

- Para inserir o link, escolha um destino.
- Para confirmar a tag, use **Espaço**, **Tab** ou **Enter** depois de fechar as aspas.
- Para inserir a fórmula, confira a prévia e pressione **Enter** ou feche a expressão com `$`. Em uma lista ou tabela, **Tab** continua controlando o recuo ou a navegação entre células.

O ciclo usa os tipos ativos e pula os que não conseguem representar o trecho sem perda. Com as fórmulas desativadas, por exemplo, **Ctrl+Espaço** alterna diretamente entre tag e link. Se nenhuma troca for possível, o texto permanece intacto e o painel avisa. O comando não atua nas sugestões de escrita comum, no diálogo **Ctrl+K** ou depois de marcar destinos ou preencher um texto de exibição.

Para trocar o atalho, procure **Alternar sugestão entre link, tag e fórmula** em **Ferramentas → Atalhos de teclado**. Na árvore da biblioteca, **Ctrl+Espaço** continua alterando a seleção de itens.
