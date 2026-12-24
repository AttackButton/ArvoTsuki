# Seus arquivos, backups e recuperação

[English](your-files.md) · [Sua primeira nota](getting-started.pt-BR.md) · [ArvoTsuki](../README.pt-BR.md) · [Manual do usuário](manual.pt-BR.md)

**Para ler as notas em outro aplicativo**, use **Arquivo → Exportar notas…**. Mantenha os arquivos Markdown e a pasta `_resources` juntos para preservar os links dos anexos. Se a nota tiver um PDF, a exportação inclui o arquivo original. Seus destaques e comentários ficam no ArvoTsuki.

**Para guardar a biblioteca inteira**, faça um backup. Ele inclui a árvore de cadernos, os anexos locais, as marcações de PDFs, o histórico de versões, as preferências e a Lixeira.

## Antes de abrir a RC3

**A RC3 é um novo começo.** Ela não procura nem migra perfis anteriores. As pastas padrão da RC2 ficam no lugar, geralmente em `~/.config/folio-local/` no Linux ou `%APPDATA%\folio-local\` no Windows. Se as notas de exemplo aparecerem de novo, sua biblioteca ainda pode estar nessa pasta.

1. Na RC2, [faça backup de cada biblioteca](#fazer-backup-da-biblioteca). Guarde as pastas originais e feche o aplicativo.
2. [Abra a RC3 em um perfil separado](getting-started.pt-BR.md#usar-uma-biblioteca-de-teste). Escolha uma pasta vazia mesmo que já tenha um perfil de teste. As [novas pastas padrão](#onde-ficam-as-notas) podem conter dados, principalmente `%APPDATA%\ArvoTsuki\` no Windows.
3. Para experimentar com suas notas, [restaure um backup completo](#conferir-um-backup-completo) como nova biblioteca. Confira notas, anexos e citações de PDF na cópia. **Links com `folio-local://` não abrem.** A restauração preserva os endereços originais. Na cópia, recrie os links necessários. A RC3 usa `arvotsuki://`.

## Gerenciar bibliotecas

Clique no nome da biblioteca na parte inferior do painel **Cadernos** ou abra **Arquivo → Bibliotecas**. Selecione outro nome para trocar de biblioteca. O ArvoTsuki salva suas edições antes da troca. O perfil local guarda a lista e lembra qual biblioteca você abriu por último.

- **Nova biblioteca…** cria uma biblioteca vazia em uma subpasta com o nome escolhido. Por padrão, ela fica em `libraries/` na área de dados do perfil. Use **Escolher outra pasta** para criar a subpasta em outro local.
- **Abrir biblioteca…** adiciona uma biblioteca existente do ArvoTsuki. Escolha a pasta que contém `library.sqlite`. Abra apenas bibliotecas de origem confiável. Mídias vinculadas podem acessar a internet e backups agendados podem ser retomados.
- **Restaurar backup…** [abre uma cópia datada como nova biblioteca](#conferir-um-backup-completo).
- **Gerenciar bibliotecas…** permite mostrar a pasta ou mudar o nome exibido na lista. **Remover da lista** mantém os arquivos no disco. A biblioteca original e a atual sempre ficam na lista.

Se a última biblioteca estiver indisponível ao iniciar, o ArvoTsuki abre a original e mostra um aviso. Reconecte a unidade e selecione a biblioteca novamente.

O comando `--importar-arvore` usa a última biblioteca selecionada no perfil. Feche o ArvoTsuki antes de executá-lo. Se essa biblioteca estiver indisponível, a importação é interrompida.

## Fazer backup da biblioteca

Configure o backup separadamente em cada biblioteca. Só a biblioteca aberta executa os backups agendados. Aguarde o fim da cópia antes de trocar de biblioteca.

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

**Para usar suas configurações em outra biblioteca**, procure `arvotsuki-settings.json` ao lado de `library.sqlite` na pasta datada de um novo backup. Você também pode usar **Ferramentas → Preferências → Exportar configurações…** e salvar uma cópia fora das bibliotecas e dos backups existentes. A exportação inclui os ajustes do painel, mesmo que você ainda não os tenha aplicado.

1. Abra a biblioteca de destino, escolha **Ferramentas → Preferências → Importar configurações…** e selecione o arquivo JSON.
2. Marque os grupos que deseja importar. **Conexões externas** e **Exclusão e histórico** começam desmarcados.
3. Clique em **Revisar alterações**. Você ainda pode ajustar as opções antes de clicar em **Salvar** ou usar **Cancelar** para descartar o rascunho. Se trocar o idioma da interface, a mudança vale ao reabrir o ArvoTsuki.

O arquivo contém preferências pessoais, inclusive as dos plugins integrados. Notas, abas abertas, identificadores de notas e cadernos e caminhos de backup ficam de fora. Os plugins externos mantêm seus ajustes. Se faltar algum idioma do OCR, o ArvoTsuki mantém a seleção atual sem baixar nada.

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

Cada biblioteca reúne as notas em `pages/`, os anexos locais em `assets/` e a estrutura dos cadernos em `library.sqlite`. As preferências acompanham a biblioteca. Você pode escolher uma pasta diferente para cada [nova biblioteca](#gerenciar-bibliotecas).

| Sistema | Pasta padrão da biblioteca original |
| --- | --- |
| Linux | `~/.local/share/arvotsuki/libraries/original/` |
| Windows | `%APPDATA%\ArvoTsuki\` |

No Linux, um caminho absoluto em `XDG_DATA_HOME` substitui `~/.local/share`. Dados, configuração, estado e cache ficam em pastas separadas. Uma cópia de `~/.config` sozinha deixa as notas de fora.

O aplicativo instalado e a execução pelo código-fonte usam os mesmos caminhos. Se definir [`ARVOTSUKI_DATA_DIR`](storage.pt-BR.md#localização), a biblioteca original ficará na raiz da pasta indicada. Para usar uma biblioteca guardada em outro lugar, [abra a pasta que contém `library.sqlite`](#gerenciar-bibliotecas).

## Privacidade e acesso à internet

O ArvoTsuki usa a conta do sistema operacional e não criptografa as notas nem os backups. Quem tiver acesso de leitura à [biblioteca](#onde-ficam-as-notas) ou à [pasta de backup](#fazer-backup-da-biblioteca) poderá ler as notas. Se você escolher uma pasta sincronizada por outro serviço, ele poderá copiar os arquivos para outros dispositivos ou para a nuvem.

A busca e o reconhecimento de texto (OCR) funcionam no seu computador. O ArvoTsuki não envia imagens nem PDFs a um servidor para reconhecer o texto. O OCR já inclui português e inglês. Quando você adiciona outro idioma, o aplicativo baixa os arquivos necessários do jsDelivr.

Ao abrir uma nota, o aplicativo pode carregar imagens da internet. Um cartão do YouTube, por exemplo, pode baixar a miniatura antes de você iniciar o vídeo. Sites incorporados e mídias online também se conectam aos respectivos serviços ao carregar.

## Conferir um backup completo

**Último backup completo** indica a cópia concluída mais recente. Ignore as pastas incompletas com o prefixo `.arvotsuki-partial-`.

1. Escolha **Arquivo → Restaurar backup…**. Selecione a pasta datada que contém `library.sqlite`, `pages/`, `assets/` e `trash/`. Para conferir **Clube do livro**, escolha uma cópia feita depois de salvar a nota e a imagem.
2. Confira a data, a pasta de origem e as quantidades. Para sair da prévia sem criar outra biblioteca nem alterar as notas, clique em **Cancelar** ou pressione **Esc**.
3. Para restaurar uma cópia, mantenha **Biblioteca completa** selecionada. Dê um nome à nova biblioteca e confira a pasta de destino logo abaixo.
4. Prossiga apenas se conhecer a origem do backup. As abas salvas podem carregar conteúdo da internet. Marque **Confio na origem deste backup** e clique em **Restaurar e abrir**.
5. Abra **Clube do livro** e confira a imagem. Teste um link para outra nota, uma marcação de PDF e um item na Lixeira. Para voltar à biblioteca anterior, clique no nome da biblioteca na parte inferior de **Cadernos**.

A restauração cria uma biblioteca independente em `libraries/` na área de dados do perfil. Ela mantém os nomes, os links e a Lixeira daquela data. Você pode restaurar o mesmo backup duas vezes com nomes diferentes. A cópia original e as suas edições mais recentes ficam preservadas. Configure o backup automático da nova biblioteca separadamente.

Para trazer apenas as preferências, escolha **Somente configurações → Revisar configurações**. Selecione os grupos que deseja aplicar à biblioteca atual, clique em **Revisar alterações** e depois em **Salvar**. Backups antigos podem não ter o arquivo de configurações separado.

Use **Importar notas…** para arquivos exportados em Markdown, HTML ou texto. Se você selecionar a pasta datada de um backup ou a subpasta `pages/` em **Importar notas…** ou **Bibliotecas → Abrir biblioteca…**, a prévia mostrará a pasta datada e os totais da cópia inteira. Escolher `trash/` na importação também abre essa prévia. Uma pasta comum chamada `pages`, fora de uma biblioteca ou de um backup, continua disponível para importar arquivos avulsos.

Consulte também o [manual completo](manual.pt-BR.md#backup-automático-da-biblioteca) e as [verificações feitas na restauração](storage.pt-BR.md#restauração-da-biblioteca).
