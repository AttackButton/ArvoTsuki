# Marca pública e identidade técnica

[English](branding.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

O nome exibido é **ArvoTsuki**. O pacote npm e o comando do Linux usam `arvotsuki`. A instalação e a execução pelo código-fonte compartilham a mesma identidade.

| Arquivo | O que define | Quando mudar |
| --- | --- | --- |
| [branding.json](../config/branding.json) | Nome público, comando Linux e caminho do ícone PNG | Ao trocar a marca |
| [identity.json](../config/identity.json) | ID do aplicativo, nomes de perfil no Linux e no Windows, protocolo dos links, prefixo das variáveis de ambiente e nome interno do Electron | Ao criar um aplicativo independente |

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

Os exemplos pertencem à biblioteca a partir da primeira abertura. Trocar a marca preserva essas notas e as edições do usuário.

## Preservar bibliotecas

O ID do aplicativo é `app.arvotsuki.folio`. No Linux, `profileDirectory` define o nome `arvotsuki` nas quatro pastas XDG. No Windows, `windowsProfileDirectory` define a pasta `%APPDATA%\ArvoTsuki\`. A janela e o importador usam o mesmo [perfil](storage.pt-BR.md#localização). Nenhum dos dois procura perfis com outros nomes.

Para testar uma compilação sem abrir a biblioteca pessoal, defina `ARVOTSUKI_DATA_DIR` antes de executar `npm run dev`. Para testar o idioma da primeira abertura, defina também `ARVOTSUKI_LANGUAGE`. Veja [como usar uma biblioteca de teste](getting-started.pt-BR.md#usar-uma-biblioteca-de-teste).

Os links internos usam exclusivamente `arvotsuki://`. Use os geradores de links de [notas e cadernos](../src/shared/note-link.ts), [PDFs](../src/shared/pdf-link.ts), [tags](../src/shared/inline-tag.ts) e [projetos](../src/shared/link-scheme.ts). O campo `internalName` conserva o valor `folio` para os recursos internos do Electron, que usam `folio-asset`, `folio-media` e `folio-player`.

Preserve os atributos `data-notarium` e `data-notarium-*`, os comentários `notarium:` do [formato Markdown](markdown.pt-BR.md), os IDs dos plugins integrados e as chaves de preferências. Antes da primeira abertura de um aplicativo independente, escolha identificadores próprios e use um perfil separado.

## Conferir duas compilações

Guarde as distribuições descompactadas em diretórios distintos. No Linux, o comando abaixo testa duas compilações locais em sequência.

```sh
node scripts/check-branding.mjs release/linux-unpacked/arvotsuki /caminho/da/segunda/caderno-local "Caderno Local"
```

O primeiro executável deve corresponder à marca configurada no repositório. O teste cria uma biblioteca temporária, salva uma nota com link, escolhe o tema claro e expande o Calendário. A segunda compilação reabre essa biblioteca, confere as preferências e edita a nota. A primeira lê o resultado e compara o Markdown com o arquivo gravado. O teste remove o perfil temporário ao terminar. Com apenas o primeiro caminho, as três aberturas usam o mesmo executável.
