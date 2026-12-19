# Sua primeira nota

[English](getting-started.md) · [Como compilar](../README.pt-BR.md#como-compilar) · [Biblioteca de teste](#usar-uma-biblioteca-de-teste) · [Manual do usuário](manual.pt-BR.md)

Vamos anotar uma pergunta para o clube do livro e encontrá-la de novo depois de fechar o aplicativo.

Na primeira abertura com um perfil novo, o ArvoTsuki usa o idioma do sistema quando há tradução disponível. Para mudar, abra **Ferramentas → Preferências → Idioma da interface**, salve a escolha e reabra o aplicativo.

Nessa primeira abertura, o ArvoTsuki pergunta onde guardar os [backups](your-files.pt-BR.md#fazer-backup-da-biblioteca). Clique em **Escolher pasta…**, selecione uma pasta em outro disco e clique em **Concluir**. Para ir direto ao editor, escolha **Configurar depois**.

Na biblioteca original, abra **Exemplos do ArvoTsuki → Comece por aqui**. Segure **Ctrl** e clique em **Exemplo de lista**. Você pode marcar uma tarefa ou trocar uma pergunta do roteiro de leitura.

## Crie um caderno de leituras

1. Clique em um espaço vazio no painel **Cadernos** para criar o caderno no primeiro nível da biblioteca.
2. Clique em **Novo caderno** (a pasta com o sinal de mais). Digite `Leituras` e clique em **Criar**.
3. Selecione **Leituras** e clique em **Nova nota** (a folha com o sinal de mais). Digite `Clube do livro` e pressione **Enter**.
4. Clique no corpo da nota e escreva *Por que o narrador volta à estação de trem?*
5. Pressione **Enter** e arraste para a nota uma imagem PNG ou JPEG. Pode ser uma foto da capa do livro ou o arquivo `build/icon.png` da pasta do projeto.

O ArvoTsuki salva enquanto você escreve. Aguarde **Salvo** na barra inferior e feche o aplicativo.

## Encontre a nota de novo

1. Se criou um [perfil de teste](#usar-uma-biblioteca-de-teste), reabra o mesmo perfil. Caso contrário, abra o ArvoTsuki como de costume. Confira o nome da biblioteca na parte inferior do painel **Cadernos**.
2. Pressione **Ctrl+F**. No menu ao lado do campo de busca, escolha **Biblioteca inteira** e digite `estação de trem`.
3. Nos resultados, clique em **Clube do livro** no caderno **Leituras**. Pressione **Esc** para fechar a busca e confira se a pergunta e a imagem continuam lá.

O ArvoTsuki lembra sua última escolha entre **Nota atual** e **Biblioteca inteira**. Se você lembra o título ou o caderno, também pode pressionar **Ctrl+P** e digitar `Clube do livro` ou `Leituras`.

[![A pesquisa na biblioteca encontra “estação de trem” na nota Leituras / Clube do livro e mostra a pergunta em contexto.](media/result.pt-BR.png)](media/result.pt-BR.png)

[Ampliar o resultado da busca](media/result.pt-BR.png)

Agora você pode [restaurar a nota da Lixeira](your-files.pt-BR.md#restaurar-uma-nota-excluída) ou [fazer um backup completo](your-files.pt-BR.md#fazer-backup-da-biblioteca). O menu **Ferramentas → Guia rápido** também funciona offline.

## Usar uma biblioteca de teste

Para começar com uma biblioteca vazia, clique no nome da biblioteca na parte inferior do painel **Cadernos** e escolha **Nova biblioteca…**. Para voltar, abra o mesmo menu e escolha a biblioteca original. Cada biblioteca tem suas próprias [configurações de backup](your-files.pt-BR.md#fazer-backup-da-biblioteca).

Para testar a primeira abertura com os exemplos, use um perfil separado. Feche o ArvoTsuki antes de começar. Os comandos abaixo criam ou reabrem a pasta `ArvoTsuki-test` na sua pasta pessoal. Esse perfil tem sua própria [lista de bibliotecas](your-files.pt-BR.md#gerenciar-bibliotecas).

### Execução pelo código-fonte

Confira os [requisitos de compilação](../README.pt-BR.md#como-compilar). Na pasta do projeto, execute `npm ci` e depois `npm run build` uma vez. Sempre que quiser abrir o perfil de teste, execute nessa pasta o comando completo do seu sistema.

**Linux**

```sh
FOLIO_LOCAL_DATA_DIR="$HOME/ArvoTsuki-test" npm start
```

No Linux, a pasta indicada vale só para essa execução. Repita o comando inteiro para reabrir o perfil de teste. Executar `npm start` sozinho normalmente abre a última biblioteca do perfil habitual.

**Windows (PowerShell)**

```powershell
$env:FOLIO_LOCAL_DATA_DIR = Join-Path $HOME 'ArvoTsuki-test'
npm start
```

No PowerShell, repita as duas linhas em um terminal novo. Para voltar ao perfil habitual, feche o aplicativo e esse terminal e abra o ArvoTsuki como de costume.

[Voltar ao início do guia](#sua-primeira-nota)
