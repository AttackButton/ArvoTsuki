# <img src="build/icon.png" width="40" height="40" align="top" alt=""> ArvoTsuki

[English](README.md) · [Documentação](#documentação) · [Como compilar](#como-compilar) · [Próximos passos](ROADMAP.md) · [Privacidade](docs/your-files.pt-BR.md#privacidade-e-acesso-à-internet)

O ArvoTsuki é um **aplicativo de notas para Linux e Windows**. Leia um PDF ao lado da nota, vincule uma citação ao trecho original ou trace o gráfico de uma fórmula no próprio editor.

Cada nota fica em um arquivo Markdown no seu computador. Você pode escrever, pesquisar e extrair texto de imagens locais sem internet e sem criar uma conta.

Por enquanto, é preciso [compilar o ArvoTsuki a partir do código-fonte](#como-compilar).

[![Caderno de Física com o gráfico de uma onda, dois pontos marcados na curva e uma lista de tarefas para o experimento.](docs/media/notebook.pt-BR.png)](docs/media/notebook.pt-BR.png)

## Documentação

- [Primeiros passos](docs/getting-started.pt-BR.md) — Escreva uma nota, adicione uma imagem e encontre a nota pela busca.
- [Guias ilustrados](docs/README.pt-BR.md) — Mova um grupo de itens, transforme uma lista em tabela ou [trace o gráfico acima](docs/README.pt-BR.md#traçar-o-gráfico-de-uma-onda).
- [Manual do usuário](docs/manual.pt-BR.md) — Cite um trecho de PDF, pesquise em páginas digitalizadas e leia no [modo noturno](docs/manual.pt-BR.md#modo-noturno).
- [Seus arquivos](docs/your-files.pt-BR.md) — Faça um backup da biblioteca, recupere uma nota ou [exporte as notas e os anexos](docs/manual.pt-BR.md#importar-e-exportar-notas).

Para consultar a ajuda offline, abra **Ferramentas → Guia rápido**. O guia e a interface estão disponíveis em português do Brasil, inglês, espanhol, chinês simplificado, hindi e japonês.

## Como compilar

Instale o **Node.js 24 LTS** (24.15.0 ou posterior da série 24) com o **npm**. Clone o repositório ou escolha **Code → Download ZIP** e extraia os arquivos. Testamos estes passos no Linux x64. Mantenha a conexão com a internet até a primeira abertura para que o npm e o Electron concluam os downloads.

Se já usa o ArvoTsuki, feche o aplicativo antes de começar. A versão de desenvolvimento pode abrir uma [biblioteca existente](docs/your-files.pt-BR.md#onde-ficam-as-notas) neste computador. Para manter suas notas separadas, [comece com uma biblioteca de teste](docs/getting-started.pt-BR.md#usar-uma-biblioteca-de-teste).

Em uma sessão gráfica, abra o terminal na pasta que contém `package.json` e execute os dois comandos.

```sh
npm ci
npm run dev
```

O primeiro comando instala as dependências. O segundo compila e abre o ArvoTsuki. Depois de [criar sua primeira nota](docs/getting-started.pt-BR.md) e fechar o aplicativo, use `npm start` para reabrir sua biblioteca habitual. Para a [biblioteca de teste](docs/getting-started.pt-BR.md#usar-uma-biblioteca-de-teste), repita o comando que inclui o caminho da pasta.

Para compilar sem abrir a janela, execute `npm run build` depois de `npm ci`. Veja também [como gerar o AppImage para Linux ou o ZIP para Windows](docs/manual.pt-BR.md#testar-e-empacotar).

## Próximos passos e contribuições

Os [próximos passos](ROADMAP.md) incluem os primeiros pacotes para Linux e Windows e melhorias no editor. Consulte o [histórico de mudanças](CHANGELOG.md) para ver o que já está disponível.

[Contribuições e relatos de erros](CONTRIBUTING.md) · [Relatos de segurança](SECURITY.md)

## Licenças

Abra **Ferramentas → Sobre o ArvoTsuki** para conferir a versão, ler as duas licenças offline e consultar os créditos de terceiros.

O [aplicativo](LICENSING.md#software) usa a [GNU AGPL v3 ou posterior](LICENSE). A [documentação original](LICENSING.md#documentation) está disponível sob [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt). Essas licenças não alteram os direitos sobre suas notas.

[Nome e ícone](TRADEMARKS.md) · [Créditos de terceiros](THIRD_PARTY.md)
