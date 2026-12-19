# Plugins do ArvoTsuki

[English](plugins.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

Este guia descreve a API disponível hoje. Veja também o [roteiro do projeto](../ROADMAP.md).

Com uma nota aberta, a [paleta de comandos global](manual.pt-BR.md#paleta-de-comandos) reúne as ações dos plugins ativos. Pressione **Ctrl+P** e escolha **Plugins** para ver apenas essas ações. Na etapa de confirmação, **Voltar** mantém o filtro e a busca.

Para experimentar, selecione uma frase na nota, pressione **Ctrl+Shift+P**, pesquise **Contar palavras e caracteres** e pressione **Enter**. Sem seleção, **Estatísticas de leitura** analisa a nota inteira. Esse plugin também mostra a contagem no rodapé. Em **Ferramentas → Preferências → Plugins**, abra **Comandos e ajustes** no cartão do plugin para incluir o tempo de leitura e ajustar a velocidade em palavras por minuto.

**Modelos rápidos** insere data e hora ou uma pauta de reunião com o nome da sua equipe. Deixe o cursor no ponto de inserção, abra **Ferramentas → Comandos de plugins…** e procure por “pauta”. Use **↑** e **↓** para escolher, **Enter** para executar e **Esc** para sair. O atalho pode ser alterado em **Ferramentas → Atalhos de teclado**.

## Propriedades

O plugin integrado **Propriedades** começa ativo. Abra **Cabeçalho** na barra de formatação ou clique em **+ Adicionar propriedade** na nota. É possível [editar campos e modelos em texto simples](page-date.pt-BR.md#propriedades-e-modelos), consultar os campos na busca e [incluir links por propriedade](tag-links.pt-BR.md#encontrar-notas-pelos-campos-do-cabeçalho).

Clique no [glifo da propriedade](page-date.pt-BR.md#glifos-e-busca-pelo-menu-da-propriedade) ou use o botão direito na linha para trocar o símbolo ou encontrar todas as notas que têm aquele campo ou valor.

Em **Ferramentas → Preferências → Plugins → Propriedades**, os ajustes permitem ocultar os campos personalizados, os seletores de [miniatura ou link](header-media.pt-BR.md) ou a barra de adição. Desativar o plugin fecha o leitor lateral, restaura a apresentação básica do cabeçalho e retira os filtros de propriedades. Reativá-lo recupera os campos, a ordem das linhas e os modelos. Os links já inseridos continuam funcionando. A contribuição de cabeçalho é exclusiva dos plugins integrados.

## Calendário

O plugin integrado **Calendário** vem ativo, com o painel recolhido. Clique no ícone ao lado da **Lixeira** para mostrar ou ocultar o mês abaixo dos cadernos. Selecione um dia para consultar as notas, criar uma nota para a data ou vincular a nota aberta. Cada nota pode ter [uma data vinculada](storage.pt-BR.md#data-vinculada-no-calendário). Desativar o plugin em **Ferramentas → Preferências → Plugins** preserva os vínculos.

Na engrenagem do painel, escolha se a semana começa na segunda-feira ou no domingo, destaque os fins de semana e ajuste a marcação dos dias com notas. Desative **Incluir notas por data de criação** para consultar apenas os vínculos explícitos.

Clique na contagem de notas ou no dia já selecionado para abrir **Notas do dia**. A lista reúne notas de todos os cadernos e identifica as que foram criadas ou vinculadas naquele dia. Clique no título para abrir a nota ou use **Ctrl + clique** para abrir em nova aba. A opção **Vincular nota atual** substitui o vínculo anterior. Para voltar a ele antes de decidir, clique em **Ir ao vínculo**. **Desvincular nota atual** volta a usar a data de criação quando essa opção está ativa.

Com o foco em um dia, use as **setas** para navegar, **Home** ou **End** para ir ao início ou fim da semana e **Page Up** ou **Page Down** para mudar de mês. Acrescente **Shift** para mudar de ano. **Enter** ou **Espaço** abre as notas do dia. **Esc** fecha o menu aberto ou recolhe o calendário.

## Instalar e testar um projeto local

1. Abra **Ferramentas → Preferências → Plugins** e clique em **Instalar plugin…**.
2. Escolha o arquivo `manifest.json` de um dos exemplos abaixo. Para **Revisão de espaços**, guarde também o `main.js` na mesma pasta.
3. Confira a descrição e as permissões. Ative o plugin, personalize os campos em **Comandos e ajustes** e clique em **Salvar**.
4. Abra uma nota e pressione **Ctrl+Shift+P**. Para editar, confira a prévia e confirme a alteração. Use **Ctrl+Z** para desfazer.

| Projeto | Como experimentar |
| --- | --- |
| [Fichamento de leitura](../exemplos/plugins/fichamento/manifest.json) | Altere **Projeto padrão** nas preferências. Com o cursor na nota, escolha **Inserir ficha de leitura**. |
| [Revisão de espaços](../exemplos/plugins/revisao/manifest.json) e [seu script](../exemplos/plugins/revisao/main.js) | Selecione uma frase com espaços repetidos. Execute **Contar espaços extras** para consultar o total e **Ajustar espaços da seleção** para revisar a substituição. |

**Instalar, substituir e remover têm efeito imediato**, mesmo que você cancele a janela de preferências. Ativação e ajustes só entram em vigor ao **Salvar**.

O ArvoTsuki guarda uma cópia em `plugins/` no perfil local. **Recarregar lista** relê essas cópias. Para atualizar um projeto, edite os arquivos originais, mantenha o `id`, aumente a versão e instale o manifesto de novo. Confira as permissões e confirme a substituição. Toda instalação local começa desativada e com os ajustes padrão.

Para parar de usar um plugin, desative-o e salve. Para desinstalar um plugin local, clique em **Remover** e confirme. As notas e os arquivos originais ficam intactos. Guarde os projetos junto das suas cópias de segurança. O backup automático da biblioteca não inclui os pacotes de plugins.

## Criar um plugin para a API 1

Copie um dos projetos acima, escolha outro `id` e dê nomes descritivos aos comandos. O [contrato em TypeScript](../src/shared/plugins.ts) define os campos do manifesto.

| Campo | Regra |
| --- | --- |
| `apiVersion` e `version` | Use o número `1` e uma versão de projeto como `"1.0.0"`. |
| `id` | Use de 2 a 64 caracteres, comece com uma letra e use apenas `a-z`, `0-9` e hífen. O nome `constructor` e os prefixos `arvotsuki-` e `notarium-` são reservados. Plugins integrados conservam seus identificadores anteriores para manter as preferências. |
| `name`, `description` e `author` | Nome e autor têm até 80 caracteres. A descrição aceita até 300. O autor é opcional. |
| `permissions` | Liste apenas as permissões necessárias. Use `[]` se o comando apenas mostrar uma mensagem sem ler a nota. |
| `commands` | De 1 a 16 itens com `id` único, `name` e, para modelos, `template`. |
| `settings` | Até 16 ajustes opcionais com `id` único, `label` e `default`. Use booleano, texto de até 256 caracteres em uma linha ou inteiro com `min` e `max` inclusivos. |
| `main` | Use `"main.js"` se algum comando precisar de JavaScript. |

**Modelos** usam `editor.write`. O campo `template` pode conter texto, quebras de linha (`\n`), `{{date}}`, `{{time}}` e valores como `{{settings.projeto}}`. `{{title}}` exige `note.read`, que permite ler também o texto da nota aberta.

**Scripts** declaram uma função síncrona `run(input)` em `main.js`. Cada comando sem `template` chama essa função em um ambiente QuickJS novo, sem acesso a arquivos, rede, Node.js ou à interface do aplicativo. Para usar outra linguagem que gere JavaScript, reúna o código e as dependências em um único script sem `import`, `export` ou `require`.

O objeto `input` traz `command` (ID do comando), `now` (data e hora em ISO 8601 UTC) e `settings` (valores por ID). Com `selection.read`, recebe também `selection`, uma string vazia quando não há um trecho de texto disponível. Com `note.read`, recebe `title` e `text`.

Retorne um objeto `{ type, text }` com texto simples não vazio. O editor preserva o conteúdo como texto, inclusive sinais de HTML ou Markdown.

| `type` | Efeito | Permissões necessárias |
| --- | --- | --- |
| `message` | Exibe o resultado. | Nenhuma. |
| `insertText` | Propõe inserir na posição do cursor, sem seleção. | `editor.write` |
| `replaceSelection` | Propõe substituir um trecho contínuo com formatação uniforme, no mesmo parágrafo. | `selection.read` e `editor.write` |

## Limites

- Até 64 plugins locais. Use arquivos regulares em UTF-8 com até 64 KiB para o manifesto e 256 KiB para `main.js`. O pacote instalado pode ocupar até 768 KiB.
- O script tem 16 MiB de memória, 512 KiB de pilha e 500 ms de execução. A chamada inteira, incluindo a inicialização, tem limite de 3 segundos.
- A entrada JSON admite até 1.048.576 unidades UTF-16 e a saída JSON até 262.144. O texto final aceita até 32.768 unidades UTF-16 e 500 quebras de linha.

## Projetos em TypeScript

Um projeto com vários arquivos pode manter a estrutura que já usa. Para gerar o script de entrada, exporte uma função `run` no módulo principal. A partir de uma pasta em `exemplos/plugins/`, este exemplo usa os tipos do ArvoTsuki e um comando com a permissão `selection.read`.

```ts
import type { PluginInput, PluginResult } from '../../../src/shared/plugins'

export function run({ selection }: PluginInput): PluginResult {
  const linhas = selection?.split('\n').length || 0
  return { type: 'message', text: 'Linhas selecionadas: ' + linhas }
}
```

Se o arquivo estiver em `exemplos/plugins/linhas/index.ts`, gere o pacote JavaScript com o esbuild já instalado no repositório. Execute na raiz do ArvoTsuki.

```sh
npx --no-install esbuild exemplos/plugins/linhas/index.ts --bundle --platform=neutral --target=es2020 --format=iife --global-name=Projeto --footer:js="function run(input) { return Projeto.run(input) }" --outfile=exemplos/plugins/linhas/main.js
```

Coloque ao lado de `main.js` um manifesto como o de [Revisão de espaços](../exemplos/plugins/revisao/manifest.json), com novo identificador, um comando para contar linhas e apenas a permissão de leitura da seleção. Use dependências que funcionem com JavaScript puro.

## Extensões integradas ao aplicativo

O [registro](../src/plugins/registry.ts) reúne os comandos e os ajustes dos dois tipos de plugin. Somente plugins integrados podem fornecer componentes React para o rodapé, a [barra lateral](../src/plugins/sidebar.tsx) e o cabeçalho. Veja `Status` em [Estatísticas de leitura](../src/plugins/bundled.tsx), `sidebar` em [Calendário](../src/plugins/calendar/plugin.ts) e `header` em [Propriedades](../src/plugins/properties/plugin.ts). O componente do rodapé assina os eventos do editor ao ser montado e remove as assinaturas ao trocar de nota ou desativar o plugin.

Os plugins locais continuam sem acesso à barra lateral e às operações do Calendário. Eles rodam somente por ação do usuário e recebem apenas os dados autorizados para cada comando.
