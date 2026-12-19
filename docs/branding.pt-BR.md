# Marca pública e identidade técnica

[English](branding.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

ArvoTsuki é a marca exibida por padrão. Folio é o nome técnico permanente. Quem compila o repositório usa a mesma configuração da versão distribuída. A marca aparece no repositório e no programa. Nenhuma dessas configurações depende da pasta pessoal de quem fez a compilação.

| Arquivo | O que define | Quando mudar |
| --- | --- | --- |
| [branding.json](../config/branding.json) | Nome público, comando Linux e caminho do ícone PNG | Ao trocar a marca |
| [identity.json](../config/identity.json) | Nome técnico, ID do aplicativo, pasta de perfil, protocolo e prefixo de variáveis de ambiente | Ao criar um aplicativo independente |
| [compatibility.json](../config/compatibility.json) | Perfis, variáveis e protocolos reconhecidos nas versões anteriores | Ao acrescentar compatibilidade com outra versão |

A [política de nome e ícone](../TRADEMARKS.md) explica como identificar versões oficiais, pacotes comunitários e projetos derivados. Ao distribuir uma compilação própria, informe quem a mantém e onde pedir suporte.

## Trocar a marca

Edite apenas os campos de `config/branding.json` para mudar a apresentação do aplicativo. Para experimentar outro nome, mantenha o ícone padrão.

```json
{
  "displayName": "Caderno Local",
  "executableName": "caderno-local",
  "icon": "build/icon.png"
}
```

Use letras e números no nome público, com espaços ou hifens entre palavras. O comando Linux começa com uma letra minúscula e pode conter letras minúsculas, números e hifens. O caminho do PNG é relativo à raiz do projeto. Mantenha o arquivo disponível ao compilar.

1. Execute `npm run build` e `npm start` com um [perfil temporário](storage.pt-BR.md#localização). Confira a janela, o ícone, o guia, a tela de preferências e o nome na [janela Sobre](manual.pt-BR.md#consultar-a-versão-do-aplicativo). Em textos traduzidos, use [`{app}`](languages.pt-BR.md#escrever-uma-mensagem).
2. Gere os pacotes com `npm run package:linux` e `npm run package:win`. O [Electron Builder](../electron-builder.js) lê a configuração ao gerar os nomes do AppImage, do ZIP, dos executáveis e da entrada de menu Linux.
3. Antes de distribuir, revise os atalhos existentes, a página do projeto, os exemplos de plugins publicados separadamente, a documentação e as capturas de tela. A compilação mantém esses materiais como foram escritos.

Os exemplos iniciais pertencem à biblioteca a partir da primeira abertura. Trocar o nome não modifica essas notas nem o conteúdo do usuário. As cadeias de texto dos nomes antigos ainda podem ser encontradas nos pacotes compilados porque o aplicativo precisa reconhecer os perfis e links anteriores.

## Preservar bibliotecas

O ID `app.arvotsuki.folio` identifica o aplicativo. As instalações novas usam o perfil `folio-local`. A abertura pela janela e a importação pelo terminal seguem a mesma [ordem de resolução do perfil](storage.pt-BR.md#localização). Mantenha os arquivos existentes no lugar. Bibliotecas diferentes nunca são mescladas automaticamente.

Para documentos novos, use os geradores de links de [notas e cadernos](../src/shared/note-link.ts), [PDFs](../src/shared/pdf-link.ts), [tags](../src/shared/inline-tag.ts) e [projetos](../src/shared/link-scheme.ts). Todos compartilham o protocolo `folio-local://`. Os protocolos privados `folio-asset`, `folio-media` e `folio-player` servem ao Electron durante a sessão.

Preserve os atributos e comentários do [formato Markdown](markdown.pt-BR.md), os IDs dos plugins incluídos e as chaves de preferências antigas. Mudar esses valores exige análise de compatibilidade própria. Guarde um backup completo antes de mudar de versão. Versões antigas podem não abrir o perfil ou os links novos.

Se o objetivo for distribuir um aplicativo independente, escolha identificadores próprios e revise a busca de perfis e as variáveis legadas antes de abri-lo. Duas compilações com a mesma identidade podem abrir a mesma biblioteca.

## Conferir duas compilações

Guarde as distribuições descompactadas em diretórios distintos. No Linux, o comando abaixo testa duas compilações locais em sequência.

```sh
node scripts/check-branding.mjs release/linux-unpacked/arvotsuki /caminho/da/segunda/caderno-local "Caderno Local"
```

O primeiro executável deve corresponder à marca configurada no repositório. O teste cria uma biblioteca temporária, salva uma nota com link, escolhe o tema claro e expande o Calendário. A segunda compilação reabre essa biblioteca, confere as preferências e edita a nota. A primeira lê o resultado e compara o Markdown com o arquivo gravado. O teste remove o perfil temporário ao terminar. Com apenas o primeiro caminho, as três aberturas usam o mesmo executável.
