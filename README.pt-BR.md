# <img src="build/icon.png" width="40" height="40" align="top" alt=""> ArvoTsuki

[English](README.md) · [Como compilar](#como-compilar) · [Sua primeira nota](docs/getting-started.pt-BR.md) · [Manual do usuário](docs/manual.pt-BR.md) · [Privacidade](docs/your-files.pt-BR.md#privacidade-e-acesso-à-internet)

O ArvoTsuki é um **aplicativo de notas para Linux e Windows**. Leia um PDF ao lado da nota, vincule uma citação ao trecho original ou trace o gráfico de uma fórmula no próprio editor.

Cada nota fica em um arquivo Markdown no seu computador. Você pode escrever, pesquisar e extrair texto de imagens locais sem internet e sem criar uma conta.

**Disponível pelo código-fonte.** O ArvoTsuki está em desenvolvimento e ainda não oferece pacotes oficiais. Testamos o aplicativo no Linux x64.

[![Caderno de Física com o gráfico de uma onda, dois pontos marcados na curva e uma lista de tarefas para o experimento.](docs/media/notebook.pt-BR.png)](docs/media/notebook.pt-BR.png)

[Crie o gráfico na sua nota](docs/README.pt-BR.md#traçar-o-gráfico-de-uma-onda) · [Ampliar a imagem](docs/media/notebook.pt-BR.png)

## Como compilar

Instale o **Node.js 24 LTS** (24.15.0 ou posterior da série 24) com o **npm**. Clone o repositório ou escolha **Code → Download ZIP** e extraia os arquivos. Mantenha a conexão com a internet até a primeira abertura para que o npm e o Electron concluam os downloads.

Se já usa o ArvoTsuki, feche o aplicativo antes de começar. A versão de desenvolvimento pode abrir uma [biblioteca existente](docs/your-files.pt-BR.md#onde-ficam-as-notas) neste computador. Para manter suas notas separadas, [comece com uma biblioteca de teste](docs/getting-started.pt-BR.md#usar-uma-biblioteca-de-teste).

Em uma sessão gráfica, abra o terminal na pasta que contém `package.json` e execute os dois comandos.

```sh
npm ci
npm run dev
```

O primeiro comando instala as dependências. O segundo compila e abre o ArvoTsuki. Depois de [criar sua primeira nota](docs/getting-started.pt-BR.md) e fechar o aplicativo, use `npm start` para reabrir sua biblioteca habitual. Para a [biblioteca de teste](docs/getting-started.pt-BR.md#usar-uma-biblioteca-de-teste), repita o comando que inclui o caminho da pasta.

Para compilar sem abrir a janela, execute `npm run build` depois de `npm ci`. Veja também [como gerar o AppImage para Linux ou o ZIP para Windows](docs/manual.pt-BR.md#testar-e-empacotar).

## Transforme uma lista de leitura em tabela

1. Abra **Exemplos do ArvoTsuki → Modelos → Exemplo de lista**.
2. Selecione **Antes de ler** e **Depois de ler** com as respectivas perguntas.
3. Escolha **Editar → Converter em tabela…** e mantenha **Uma coluna por bloco** na prévia.
4. Clique em **Criar cópia**. A tabela aparece logo abaixo da lista original.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/list-to-table.pt-BR.png">
  <img src="docs/media/list-to-table.pt-BR.gif" alt="As perguntas de Antes de ler e Depois de ler viram duas colunas em uma nova tabela.">
</picture>

[Ver a tabela pronta](docs/media/list-to-table.pt-BR.png) · [Mover um grupo de itens](docs/manual.pt-BR.md#mover-blocos-e-colar-tabelas)

## No dia a dia

- **Leia um PDF junto com suas notas.** Destaque uma passagem e crie um link no seu texto para voltar a ela.
- **Pesquise em digitalizações.** O reconhecimento de texto em português e inglês já vem com o aplicativo. Ative a busca em imagens ou PDFs em **Ferramentas → Preferências**. Para uma imagem avulsa, clique nela com o botão direito e escolha **Extrair texto da imagem…** para conferir o resultado.
- **Guarde uma cópia.** Exporte os arquivos Markdown e os anexos para usá-los em outro editor. Para preservar os cadernos, o histórico de versões e as marcações de PDFs, [faça um backup da biblioteca](docs/your-files.pt-BR.md).
- **Consulte a ajuda offline.** Abra **Ferramentas → Guia rápido**. A interface e o guia estão disponíveis em português do Brasil, inglês, espanhol, chinês simplificado, hindi e japonês. Aqui no repositório, você também encontra o [manual completo](docs/manual.pt-BR.md) e os [guias por assunto](docs/README.pt-BR.md).

## Projeto

[Novidades](CHANGELOG.md) · [Próximos passos](ROADMAP.md) · [Contribuições e relatos de erros](CONTRIBUTING.md) · [Relatos de segurança](SECURITY.md)

## Licenças

Abra **Ferramentas → Sobre o ArvoTsuki** para conferir a versão, ler as duas licenças offline e consultar os créditos de terceiros.

O [aplicativo](LICENSING.md#software) usa a [GNU AGPL v3 ou posterior](LICENSE). A [documentação original](LICENSING.md#documentation) está disponível sob [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt). Essas licenças não alteram os direitos sobre suas notas.

[Nome e ícone](TRADEMARKS.md) · [Créditos de terceiros](THIRD_PARTY.md)
