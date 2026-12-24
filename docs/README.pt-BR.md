# Guias do ArvoTsuki

[English](README.md) · [Manual do usuário](manual.pt-BR.md) · [Início](../README.pt-BR.md)

Se você está começando, experimente [escrever e encontrar sua primeira nota](getting-started.pt-BR.md). Se já tem uma biblioteca, veja [onde ficam seus arquivos e como fazer um backup](your-files.pt-BR.md).

**Já usa a RC2?** Veja [o que muda nos perfis e links internos](your-files.pt-BR.md#antes-de-abrir-a-rc3) e [teste a RC3 em um perfil separado](getting-started.pt-BR.md#usar-uma-biblioteca-de-teste).

## Experimente na sua nota

[Mover itens](#mover-um-grupo-de-itens) · [Converter uma lista em tabela](#transformar-uma-lista-em-tabela) · [Traçar um gráfico](#traçar-o-gráfico-de-uma-onda) · [Referência](#referência)

### Mover um grupo de itens

Selecione um título e as linhas que deseja mover com ele. Arraste a alça de quatro setas. A linha indica onde o grupo vai ficar.

Pelo teclado, use **Alt+↑** ou **Alt+↓** para mover o grupo e **Alt+←** ou **Alt+→** para ajustar o recuo. **Ctrl+Z** desfaz a última alteração.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/move-list.pt-BR.png">
  <img src="media/move-list.pt-BR.gif" alt="Saída fotográfica e suas duas tarefas passam para antes de Análise das fotos. Ao desfazer, as três linhas voltam à posição original.">
</picture>

### Transformar uma lista em tabela

1. Abra **Exemplos do ArvoTsuki → Modelos → Exemplo de lista**.
2. Selecione **Antes de ler** e **Depois de ler** com as respectivas perguntas.
3. Escolha **Editar → Converter em tabela…** e mantenha **Uma coluna por bloco** na prévia.
4. Clique em **Criar cópia**. A tabela aparece logo abaixo da lista original.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/list-to-table.pt-BR.png">
  <img src="media/list-to-table.pt-BR.gif" alt="As perguntas de Antes de ler e Depois de ler viram duas colunas em uma nova tabela.">
</picture>

### Traçar o gráfico de uma onda

Em um parágrafo vazio, digite `$$y = A\sin(x-t)$$` e clique em **Mostrar gráfico**. Arraste o ponto pela curva. Clique em **Fixar ponto** e mova o outro para comparar as alturas. Ajuste **A** para mudar a amplitude.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/plot-wave.pt-BR.png">
  <img src="media/plot-wave.pt-BR.gif" alt="A fórmula vira um gráfico. Um ponto fica fixo enquanto o outro percorre a onda. A amplitude aumenta.">
</picture>

Para usar o exemplo pronto, pressione **Alt+=**, escolha **Onda** e confirme com **Ctrl+Enter**.

### Abrir um arquivo vinculado

Arraste um arquivo de projeto para a nota e escolha **Vincular ao original** quando o aplicativo perguntar. No cartão, clique em **Abrir** para usar o aplicativo padrão do sistema. O backup guarda apenas o vínculo. Faça uma cópia do original separadamente.

[Escolher como inserir cada tipo de arquivo](manual.pt-BR.md#arquivos-e-anexos)

### Copiar texto de uma imagem

Clique com o botão direito em uma imagem e escolha **Extrair texto da imagem…**. Compare a prévia com o original. Se duas linhas ficaram juntas, experimente **Preservar quebras de linha originais**. Clique em **Copiar texto** ou **Criar nota com o texto extraído**.

### Encontrar um comando

Pressione **Ctrl+P** e digite parte do nome. Para consultar a ajuda no aplicativo, abra **Ferramentas → Guia rápido**. Para trocar o idioma, use **Ferramentas → Preferências → Idioma da interface**, salve e reabra o ArvoTsuki. O texto das notas continua no idioma original.

### Pesquisar nas notas

Pressione **Ctrl+F** e escolha **Nota atual** ou **Biblioteca inteira**. O ArvoTsuki lembra a última opção escolhida. Para pesquisar em todos os cadernos sem mudar essa preferência, use **Ctrl+Shift+F**.

## Referência

| Quero… | Onde consultar |
| --- | --- |
| Trazer minhas notas | [Importação e exportação](manual.pt-BR.md#importar-e-exportar-notas) e [compatibilidade do Markdown](markdown.pt-BR.md#interoperabilidade-e-limites) |
| Organizar um caderno | [Templates](manual.pt-BR.md#templates-de-notas), [tags](manual.pt-BR.md#tags-nas-notas) e [busca](manual.pt-BR.md#buscar-notas-e-trechos) |
| Ler e fazer anotações | [PDFs](manual.pt-BR.md#leitor-de-pdf), [OCR de imagens](manual.pt-BR.md#recortar-imagens-e-extrair-texto) e [modo noturno](manual.pt-BR.md#modo-noturno) |
| Editar uma nota | [Atalhos de teclado](manual.pt-BR.md#teclado), [listas](lists.pt-BR.md), [tabelas](tables.pt-BR.md) e [fórmulas](manual.pt-BR.md#fórmulas-matemáticas) |
| Personalizar a área de trabalho | [Divisões de notas](manual.pt-BR.md#divisões-de-notas), [plugins](plugins.pt-BR.md) e [idiomas](languages.pt-BR.md) |
| Usar o cabeçalho | [Campos e modelos](page-date.pt-BR.md), [mídia e documentos](header-media.pt-BR.md) e [destinos de links](tag-links.pt-BR.md) |
| Contribuir com o projeto | [Arquitetura e armazenamento](storage.pt-BR.md), [testes de OCR](ocr.pt-BR.md) e [identidade do aplicativo](branding.pt-BR.md) |

[Como contribuir (em inglês)](../CONTRIBUTING.md) · [Relatos de segurança (em inglês)](../SECURITY.md)
