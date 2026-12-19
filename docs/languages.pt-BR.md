# Idiomas do ArvoTsuki

[English](languages.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

## Mudar o idioma

Em **Ferramentas → Preferências**, escolha **Idioma da interface**, clique em **Salvar** e reabra o ArvoTsuki. O seletor fica no início da tela e mostra o nome de cada idioma na própria língua. Para localizar essa opção na paleta de comandos, procure por `idioma`, `language`, `语言`, `भाषा`, `言語` ou `日本語` em qualquer versão. A mudança só entra em vigor ao reabrir o aplicativo, permitindo que você conclua a edição em andamento.

| Idioma | Caminho | Ajuda local |
| --- | --- | --- |
| Português (Brasil) | Ferramentas → Preferências → Idioma da interface | Guia rápido |
| English | Tools → Preferences → Interface language | Quick guide |
| 简体中文 | 工具 → 偏好设置 → 界面语言 | 快速指南 |
| हिन्दी | उपकरण → प्राथमिकताएँ → इंटरफ़ेस की भाषा | त्वरित गाइड |
| Español | Herramientas → Preferencias → Idioma de la interfaz | Guía rápida |
| 日本語 | ツール → 設定 → 表示言語 | クイックガイド |

**Ferramentas → Guia rápido** reúne os primeiros passos e um atalho para o seletor. A [janela Sobre](manual.pt-BR.md#consultar-a-versão-do-aplicativo) mostra a versão e os créditos no idioma da interface. Os textos completos das licenças estão em inglês. A ajuda e as licenças funcionam sem internet.

## Bibliotecas e conteúdo

Ao criar um perfil, o ArvoTsuki usa o idioma do sistema se houver uma tradução compatível. Cada biblioteca criada pelo [seletor](manual.pt-BR.md#alternar-bibliotecas) começa no idioma atual da interface e guarda sua própria escolha. O português do Brasil é o idioma de base e também a escolha para bibliotecas anteriores sem uma preferência salva. A escrita simplificada do chinês é oferecida como `zh-Hans`. Um sistema com chinês tradicional pode escolher a versão simplificada manualmente.

Em japonês e chinês, o contador de palavras reconhece limites entre palavras mesmo quando a frase não contém espaços. A contagem é uma estimativa e pode variar de acordo com a segmentação do texto.

Só a biblioteca original do perfil recebe as notas de exemplo. As criadas pelo seletor começam vazias. Mudar o idioma mantém os textos, as edições, os nomes, os vínculos e as exclusões. Os modelos incluídos no aplicativo seguem o idioma atual. O conteúdo já inserido nas notas e os modelos pessoais permanecem como foram gravados.

O [formato da data](page-date.pt-BR.md) começa com uma região correspondente em bibliotecas novas. Depois, pode ser escolhido independentemente do idioma da interface. Os modelos do Tesseract, as teclas configuradas, as fórmulas, a sintaxe Markdown, os nomes de campos personalizados e as diretivas textuais dos modelos permanecem independentes da tradução. Plugins externos podem fornecer seus próprios textos.

## Acrescentar um idioma

O código de idioma é uma etiqueta BCP 47. A tradução funciona no núcleo para alcançar as mensagens de abertura, recuperação e armazenamento, mesmo com todos os plugins desativados.

1. Registre o código e o nome local em [languages.ts](../src/i18n/languages.ts). Se houver variantes de escrita ou de região, defina quais localidades devem selecionar essa tradução em uma biblioteca nova.
2. Crie um arquivo JSON UTF-8 com o código do idioma em cada pasta de [src/i18n](../src/i18n). Use os catálogos em inglês como referência para as chaves. Mantenha a chave original em português, inclusive a pontuação. Traduza o valor.
3. Importe os catálogos em [index.ts](../src/i18n/index.ts) e registre o conjunto. Cada mensagem pertence a uma única pasta. A pasta `app` reúne navegação e preferências, `tools` reúne ferramentas e diálogos, `editor` reúne edição e plugins e `system` reúne operações de biblioteca e mensagens do Electron. Os textos comuns podem ser usados em qualquer parte do programa.
4. Traduza o caderno em `examples` e registre-o em [example.ts](../electron/example.ts). Preserve `{app}`, `{listLink}`, a estrutura Markdown e os identificadores das notas. Defina em [storage.ts](../electron/storage.ts) a região de data inicial e confira os formatos aceitos em [page-date.ts](../src/shared/page-date.ts).
5. Acrescente casos em [language.test.ts](../tests/language.test.ts) e [language.spec.ts](../tests/e2e/language.spec.ts). Execute `npm test` e `npm run test:e2e`. Verifique também o instalador offline, o teclado, o leitor de tela, as fontes, os textos longos, a busca e a entrada por composição no Linux e no Windows.

### Escrever uma mensagem

- Use `{app}` para inserir o [nome público](branding.pt-BR.md), como em `t('Continuar no {app}')`. Mantenha o campo nas traduções. O aplicativo expande esse campo nos textos da interface e nos exemplos iniciais. O conteúdo escrito pelo usuário permanece literal.
- Use `t('Nova nota')` para texto fixo. Use uma frase inteira com campos numerados, como `t('Abrir {0} novas abas?', quantidade)`, quando a ordem das palavras depender do idioma. Os valores são inseridos como texto, uma única vez.
- Para distinguir sentidos, use uma chave com contexto como `pdf::Remover marcador`. A ausência de tradução mostra o original em português, sem o prefixo.
- Para a contagem, `plural(n, '{0} minuto', '{0} minutos')` seleciona a forma com `Intl.PluralRules`. As versões atuais usam duas formas. Antes de incluir um idioma que exija mais formas, confira as categorias de plural e estenda a função e os testes.
- Mantenha identificadores de comandos e valores de configuração estáveis. Nunca trate o conteúdo de uma nota, nome de arquivo, URL ou nome escolhido pelo usuário como chave de tradução.
- O teste [translation-catalogs.test.ts](../tests/translation-catalogs.test.ts) compara traduções e variáveis e verifica chamadas literais. Revise separadamente rótulos gerados em tempo de execução e mensagens que incluam valores variáveis.

Para testar uma primeira abertura sem usar a biblioteca pessoal, escolha uma pasta temporária vazia em `FOLIO_LOCAL_DATA_DIR` e um código como `es` em `FOLIO_LOCAL_LANGUAGE`. Essa variável seleciona o idioma inicial e tem prioridade sobre as variáveis antigas `ARVOTSUKI_LANGUAGE` e `NOTARIUM_LANGUAGE`, nessa ordem. Se a biblioteca já tiver um idioma salvo, o aplicativo mantém a preferência.
