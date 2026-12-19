# Seus arquivos, backups e recuperação

[English](your-files.md) · [Sua primeira nota](getting-started.pt-BR.md) · [ArvoTsuki](../README.pt-BR.md)

**Para ler as notas em outro aplicativo**, use **Arquivo → Exportar notas…**. Mantenha os arquivos Markdown e a pasta `_resources` juntos para preservar os links dos anexos. Se a nota tiver um PDF, a exportação inclui o arquivo original. Seus destaques e comentários ficam no ArvoTsuki.

**Para guardar a biblioteca inteira**, faça um backup. Ele inclui a árvore de cadernos, os anexos locais, as marcações de PDFs, o histórico de versões, as preferências e a Lixeira.

## Fazer backup da biblioteca

Quando aparecer **Salvo** na barra inferior, abra **Arquivo → Backup da biblioteca…**. Você também pode procurar **backup** em **Ferramentas → Preferências**. Clique em **Backup da biblioteca…** acima dos lembretes para abrir o mesmo painel.

- **Primeiro backup?** Clique em **Escolher pasta…** e selecione uma pasta privada fora da biblioteca, de preferência em outro disco. A cópia começa assim que você confirma a pasta. Quem tiver acesso a ela poderá ler suas notas.
- **Backups automáticos ativados?** Clique em **Fazer backup agora**. Se você configurou o backup na primeira abertura, a primeira cópia pode ter sido feita antes de você criar a nota [Clube do livro](getting-started.pt-BR.md).
- **Desativou o backup?** Em **Pastas recentes**, a última pasta usada já vem selecionada. Confira o destino e clique em **Ativar backup** para iniciar uma nova cópia ou use **Escolher outra pasta…**.

Mantenha o ArvoTsuki aberto até **Último backup completo** mostrar a data, a hora e a pasta da nova cópia. Use essa pasta para [conferir o backup](#conferir-um-backup-completo).

Espere a cópia terminar antes de mover a pasta ou desconectar a unidade. Se o backup falhar, confira a unidade e clique em **Tentar novamente**. Use **Escolher outra pasta…** para mudar o destino e iniciar uma cópia assim que confirmar a nova pasta.

Clique em **Depois** para fechar o aviso. Se o ArvoTsuki continuar aberto, ele tentará de novo uma hora após a falha.

Se a pasta estiver indisponível ao abrir o ArvoTsuki, confira o caminho no aviso. Se você moveu a pasta, use **Escolher outra pasta…** e selecione o novo local. Se desconectou o disco, reconecte-o e clique em **Verificar novamente**. **Depois** oculta esse aviso até a próxima abertura. A verificação automática continua em segundo plano.

Com o aplicativo aberto, o ArvoTsuki verifica se houve alterações a cada 24 horas. Use **Fazer backup agora** antes de uma edição grande ou da atualização do programa.

Em **Pastas recentes**, clique em **×** para remover um caminho ou em **Limpar histórico** para remover todas as sugestões. Os backups ficam no disco. A pasta em uso continua ativa até você mudar o destino ou desativar o backup.

**Arquivos vinculados precisam de backup próprio.** Uma corrente âmbar indica que você está usando o arquivo original. O backup guarda o caminho dele. Quando o aplicativo perguntar, escolha **Copiar para o ArvoTsuki** para guardar uma cópia na biblioteca.

## Restaurar uma nota excluída

Para praticar, use **Clube do livro** do [guia da primeira nota](getting-started.pt-BR.md) ou outra nota de teste que possa descartar. Se a nota já estiver na Lixeira, comece pelo passo 2.

1. Clique com o botão direito na nota no painel lateral. Se aparecer **Excluir permanentemente…**, pare aqui. A Lixeira está desativada. Caso contrário, escolha **Enviar para a lixeira…** e confirme se o aplicativo pedir.
2. Abra a **Lixeira** na parte inferior do painel e clique em **Restaurar** ao lado da nota.
3. Para este exercício, mantenha **Local original**. Se o caderno original deixou de existir, escolha outro. Clique em **Confirmar restauração**.

![Confirmação para restaurar a nota Clube do livro no caderno original.](media/restore-modal.pt-BR.png)

Feche a Lixeira e abra a nota restaurada. Em **Leituras → Clube do livro**, confira se a pergunta e a imagem estão lá.

Se você excluiu uma nota permanentemente, procure um [backup anterior à exclusão](#conferir-um-backup-completo).

## Recuperar uma edição

| O que aconteceu? | O que fazer |
| --- | --- |
| Você substituiu um trecho e a nota já foi salva. | Abra **Arquivo → Histórico de versões…**, confira a prévia de uma versão anterior e escolha **Restaurar em nova nota**. |
| O aplicativo fechou de repente. | Procure um rascunho em **Arquivo → Recuperar notas…**. Confira a prévia e escolha **Recuperar em nova nota**. |
| A gravação falhou e o texto continua na tela. | Abra **Arquivo → Cópia de emergência…**. Escolha **Copiar Markdown** ou, se a conversão falhou, **Copiar JSON**. Cole o conteúdo em um editor de texto e salve o arquivo antes de fechar o ArvoTsuki. |

Essas cópias guardam referências aos anexos. Se o arquivo desapareceu, você precisará de uma cópia dele.

## Onde ficam as notas

| Sistema | Pasta padrão de uma biblioteca nova |
| --- | --- |
| Linux | `~/.config/folio-local` ou `$XDG_CONFIG_HOME/folio-local` se a variável estiver definida |
| Windows | `%APPDATA%\folio-local` |

Instalações anteriores podem usar uma pasta chamada `ArvoTsuki` ou `Notarium`. Mantenha a pasta no lugar ao atualizar. Se a versão anterior usava outra pasta ou outro formato de link, teste uma [cópia do backup](#conferir-um-backup-completo) e confira alguns links internos antes de editar a biblioteca principal. Cada nota tem um arquivo Markdown em `pages/`. Os anexos locais ficam em `assets/`. O catálogo `library.sqlite` guarda os nomes e a estrutura dos cadernos.

Você pode escrever, pesquisar e reconhecer texto em imagens locais sem internet. O OCR já inclui português e inglês. Baixar outros idiomas, abrir sites, reproduzir mídia online e carregar miniaturas do YouTube são ações que acessam serviços externos.

## Conferir um backup completo

1. Escolha um backup concluído da data desejada. **Último backup completo** indica a pasta mais recente. Para conferir **Clube do livro**, use uma cópia feita depois de salvar a nota com a imagem. Ignore as pastas incompletas com o prefixo `.folio-local-partial-…`.
2. Feche o ArvoTsuki. **Duplique essa pasta datada** em outro local, incluindo os arquivos ocultos. Preserve o backup original e a biblioteca atual.
3. Abra a duplicata no gerenciador de arquivos. O arquivo `library.sqlite` deve aparecer ao lado das pastas `pages/` e `assets/`. Se encontrar várias pastas com datas, entre na que deseja conferir.

Substitua o caminho de exemplo pelo caminho completo da pasta que contém o `library.sqlite` da duplicata.

Se você [compilou o aplicativo a partir do código-fonte](../README.pt-BR.md#como-compilar), abra um novo terminal na pasta do projeto.

**Linux**

```sh
FOLIO_LOCAL_DATA_DIR="/caminho/da/duplicata" npm start
```

**Windows (PowerShell)**

```powershell
$env:FOLIO_LOCAL_DATA_DIR = 'C:\caminho\da\duplicata'
npm start
```

Antes de editar, confira se as notas correspondem à data do backup. Abra alguns anexos. Se aparecerem apenas os exemplos, feche o aplicativo e confira o caminho. Uma pasta vazia abre uma biblioteca nova.

As edições dessa sessão ficam na duplicata. Feche o aplicativo e esse terminal. Depois, abra o ArvoTsuki como de costume ou [volte à biblioteca de teste](getting-started.pt-BR.md#usar-uma-biblioteca-de-teste).

Consulte também o [manual completo](manual.pt-BR.md#backup-automático-da-biblioteca) e a [descrição do armazenamento](storage.md#localização).
