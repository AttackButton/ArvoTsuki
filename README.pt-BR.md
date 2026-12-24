# <img src="build/icon.png" width="40" height="40" align="top" alt=""> ArvoTsuki

[English](README.md) · [Documentação](#documentação) · [Como compilar](#como-compilar) · [Próximos passos](ROADMAP.md) · [Privacidade](docs/your-files.pt-BR.md#privacidade-e-acesso-à-internet)

O ArvoTsuki é um **aplicativo de notas para Linux e Windows**. Leia um PDF ao lado da nota, vincule uma citação ao trecho original ou trace o gráfico de uma fórmula no próprio editor.

Cada nota fica em um arquivo Markdown no seu computador. Você pode escrever, pesquisar e extrair texto de imagens locais sem internet e sem criar uma conta.

**[Baixar a pré-versão 0.22.0-rc.3](https://github.com/AttackButton/ArvoTsuki/releases/tag/v0.22.0-rc.3)** · [Conferir e abrir o pacote](#instalar-e-atualizar) · [Já usa a RC2?](docs/your-files.pt-BR.md#antes-de-abrir-a-rc3)

[![Caderno de Física com o gráfico de uma onda, dois pontos marcados na curva e uma lista de tarefas para o experimento.](docs/media/notebook.pt-BR.png)](docs/media/notebook.pt-BR.png)

## Instalar e atualizar

> [!IMPORTANT]
> **A RC3 é um novo começo.** Ela não procura nem migra perfis anteriores. Os arquivos da RC2 ficam no lugar. Links com `folio-local://` não abrem. Os novos links internos usam `arvotsuki://`.
>
> [Faça backup de cada biblioteca](docs/your-files.pt-BR.md#fazer-backup-da-biblioteca), guarde os originais e feche a RC2. [Teste a RC3 em um perfil separado](docs/getting-started.pt-BR.md#usar-uma-biblioteca-de-teste) antes de abrir uma biblioteca existente, principalmente se já usa `%APPDATA%\ArvoTsuki\` no Windows.

Na [página da pré-versão](https://github.com/AttackButton/ArvoTsuki/releases/tag/v0.22.0-rc.3), baixe o pacote para o seu sistema e o arquivo `SHA256SUMS.txt`. Os dois pacotes estão sem assinatura digital. Na pasta de downloads, execute o comando abaixo. Compare os 64 caracteres da soma SHA-256 com a linha do seu arquivo, sem distinguir maiúsculas de minúsculas. Se houver diferença, não abra o pacote.

| Sistema | Conferir o download | Abrir o aplicativo |
| --- | --- | --- |
| Linux x64 | `sha256sum ArvoTsuki-0.22.0-rc.3.AppImage` | Nas propriedades do AppImage, permita a execução como programa e abra o arquivo. |
| Windows x64 (PowerShell) | `(Get-FileHash .\ArvoTsuki-0.22.0-rc.3-windows-x64.zip -Algorithm SHA256).Hash` | Extraia o ZIP inteiro em uma nova pasta e abra `ArvoTsuki.exe` nela. |

**Para desinstalar**, feche o aplicativo e apague apenas o AppImage ou a pasta extraída do programa. Preserve o perfil, as [bibliotecas](docs/your-files.pt-BR.md#onde-ficam-as-notas) e os backups.

**YouTube no Windows.** Com o mesmo vídeo em duas abas, retomar a reprodução na outra aba pode deixar o vídeo carregando sem som. Ao minimizar a janela com a retomada automática desligada, o player flutuante pode se recolher. [Controles de reprodução](docs/manual.pt-BR.md#youtube-e-reprodução-de-mídias)

## Documentação

- [Primeiros passos](docs/getting-started.pt-BR.md) — Escreva uma nota, adicione uma imagem e encontre a nota pela busca.
- [Guias ilustrados](docs/README.pt-BR.md) — Mova um grupo de itens, transforme uma lista em tabela ou [trace o gráfico acima](docs/README.pt-BR.md#traçar-o-gráfico-de-uma-onda).
- [Manual do usuário](docs/manual.pt-BR.md) — [Edite Markdown no cartão](docs/manual.pt-BR.md#editar-um-arquivo-markdown), [encontre outras notas com o mesmo PDF](docs/manual.pt-BR.md#onde-aparece-o-mesmo-pdf) ou leia no [modo noturno](docs/manual.pt-BR.md#modo-noturno).
- [Seus arquivos](docs/your-files.pt-BR.md) — Faça um backup da biblioteca, recupere uma nota ou [exporte as notas e os anexos](docs/manual.pt-BR.md#importar-e-exportar-notas).

Para consultar a ajuda offline, abra **Ferramentas → Guia rápido**. O guia e a interface estão disponíveis em português do Brasil, inglês, espanhol, chinês simplificado, hindi e japonês.

## Como compilar

Instale o **Node.js 24 LTS** (24.15.0 ou posterior da série 24) com o **npm**. Clone o repositório ou escolha **Code → Download ZIP** e extraia os arquivos. Testamos estes passos no Linux x64. Mantenha a conexão com a internet até a primeira abertura para que o npm e o Electron concluam os downloads.

Feche o ArvoTsuki antes de começar. Por padrão, `npm run dev` e `npm start` usam o [perfil da versão instalada](docs/your-files.pt-BR.md#onde-ficam-as-notas). Para manter suas notas separadas, [configure um perfil de teste](docs/getting-started.pt-BR.md#usar-uma-biblioteca-de-teste).

Em uma sessão gráfica, abra o terminal na pasta que contém `package.json` e execute os dois comandos.

```sh
npm ci
npm run dev
```

O primeiro comando instala as dependências. O segundo compila e abre o ArvoTsuki. Depois de [criar sua primeira nota](docs/getting-started.pt-BR.md) e fechar o aplicativo, use `npm start` para reabrir sua biblioteca habitual. Para a [biblioteca de teste](docs/getting-started.pt-BR.md#usar-uma-biblioteca-de-teste), repita o comando que inclui o caminho da pasta.

Para compilar sem abrir a janela, execute `npm run build` depois de `npm ci`. Veja também [como gerar o AppImage para Linux ou o ZIP para Windows](docs/manual.pt-BR.md#testar-e-empacotar).

## Próximos passos e contribuições

Consulte as [prioridades do projeto](ROADMAP.md) e o [histórico de mudanças](CHANGELOG.md) para conhecer as novidades desta versão.

[Contribuições e relatos de erros](CONTRIBUTING.md) · [Relatos de segurança](SECURITY.md)

## Licenças

Abra **Ferramentas → Sobre o ArvoTsuki** para conferir a versão, ler as duas licenças offline e consultar os créditos de terceiros.

O [aplicativo](LICENSING.md#software) usa a [GNU AGPL v3 ou posterior](LICENSE). A [documentação original](LICENSING.md#documentation) está disponível sob [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt). Essas licenças não alteram os direitos sobre suas notas.

[Nome e ícone](TRADEMARKS.md) · [Créditos de terceiros](THIRD_PARTY.md)
