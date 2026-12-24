# Arquitetura e armazenamento local

[English](storage.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

O processo Main mantém uma biblioteca ativa de cada vez no perfil local. O bloqueio de instância do Electron traz a janela existente para frente quando o usuário tenta abrir o aplicativo novamente. O Renderer edita em memória e usa a interface TypeScript em `src/shared/api.ts`. O Preload expõe as operações dessa interface usando `contextBridge`. Somente a janela principal, na URL local do aplicativo, pode chamar os canais de IPC. A janela usa sandbox, isolamento de contexto e integração com Node desativada.

## Localização

Cada conta do sistema tem seu próprio perfil. A instalação, a execução pelo código-fonte e o importador de linha de comando seguem a mesma [configuração](../config/identity.json). O aplicativo usa os locais abaixo sem procurar pastas de perfis anteriores.

**Os perfis da RC2 ficam no lugar.** Somente `ARVOTSUKI_DATA_DIR` e `ARVOTSUKI_LANGUAGE` definem o perfil explícito e o idioma inicial. Atualize os scripts de inicialização antes de testar. Veja [Antes de abrir a RC3](your-files.pt-BR.md#antes-de-abrir-a-rc3).

**Linux.** A biblioteca original fica em `~/.local/share/arvotsuki/libraries/original/` por padrão. Cada variável XDG substitui a pasta base correspondente se contiver um caminho absoluto. Valores vazios ou relativos mantêm o padrão.

| Finalidade | Pasta padrão | Variável da base | Conteúdo |
| --- | --- | --- | --- |
| Dados | `~/.local/share/arvotsuki/` | `XDG_DATA_HOME` | `libraries/`, `library-catalog.json`, `markdown-drafts/` e `markdown-recovery/` |
| Configuração | `~/.config/arvotsuki/` | `XDG_CONFIG_HOME` | `userData` do Electron e planos em `backups/<chave>/backup-location.json` |
| Estado | `~/.local/state/arvotsuki/` | `XDG_STATE_HOME` | Sessão do Chromium em `chromium/`, registros em `logs/`, falhas em `Crashpad/` e lembretes em `reminders/<chave>/backup-notice.json` |
| Cache | `~/.cache/arvotsuki/` | `XDG_CACHE_HOME` | Por biblioteca, `libraries/<id>/ocr-cache/` e `libraries/<id>/code/` |

As preferências e o estado que acompanham as notas, como abas e posições de leitura, ficam em cada biblioteca para a restauração completa. A chave do plano e dos lembretes identifica a pasta da biblioteca gerenciada, inclusive a original. Bibliotecas externas mantêm esses dois arquivos na própria raiz. A sessão do Chromium pode conter dados persistentes e caches internos.

**Windows.** A biblioteca original fica na raiz do perfil, em `%APPDATA%\ArvoTsuki\`. Essa pasta contém `library.sqlite`, `pages\` e `assets\`.

**Perfil explícito.** Defina `ARVOTSUKI_DATA_DIR` para escolher uma pasta única com a biblioteca original na raiz. Essa escolha tem prioridade sobre os caminhos padrão, inclusive as pastas XDG no Linux. Para testar com `npm run dev`, use uma [pasta temporária vazia](../CONTRIBUTING.md#use-a-test-library).

Para abrir outra biblioteca, escolha a pasta que contém `library.sqlite` em **Arquivo → Bibliotecas → Abrir biblioteca…**. Se o banco estiver ausente, restaure um backup completo para recuperar a hierarquia dos cadernos.

## Bibliotecas no mesmo perfil

A biblioteca original permanece onde já estava. As criadas pelo [seletor](manual.pt-BR.md#alternar-bibliotecas) começam vazias, no idioma atual. Cada uma ocupa uma subpasta de `libraries/` na área de dados ou uma nova subpasta no local escolhido. Cada biblioteca tem suas próprias notas, preferências, anexos, índice de pesquisa, dados de OCR, plugins e plano de backup.

O arquivo `library-catalog.json` do perfil registra os nomes de exibição, caminhos absolutos, identificadores das pastas e a última biblioteca escolhida. O backup automático inclui somente os dados da biblioteca ativa. A lista e as demais bibliotecas ficam fora dessa cópia. Renomear uma entrada ou removê-la da lista preserva a pasta.

Na troca, o Main aguarda a confirmação de gravação das abas e verifica a pasta de destino antes de fechar a janela. A transação exclusiva em `library-session.sqlite` impede que outro perfil desta versão edite a mesma pasta ao mesmo tempo. O sistema libera a trava quando o processo termina. Isso não restringe a leitura de arquivos por quem tem acesso à pasta.

Se a última biblioteca estiver indisponível ao iniciar, o aplicativo avisa e abre a original sem recriar a pasta ausente. A importação pelo terminal usa a biblioteca selecionada e interrompe a operação se ela estiver indisponível. Para importar em outra biblioteca, escolha-a primeiro e feche o aplicativo.

## Arquivos de cada biblioteca

No Linux com pastas XDG separadas, consulte a [tabela de localização](#localização) para o cache de OCR e, nas bibliotecas gerenciadas, para o plano e o aviso de backup.

| Entrada | Conteúdo |
| --- | --- |
| `pages/<uuid>.md` | Documento canônico em Markdown UTF-8 |
| `pages/.recovery/` | Gravações pendentes e cópias temporárias anteriores a limpezas e grandes alterações |
| `assets/<uuid>.<ext>` | Anexos de imagem (PNG, JPEG, GIF, WebP, SVG), vídeo (MP4, MKV, WebM), áudio (MP3, M4A), documentos (PDF, Markdown, TXT) e cópias de outros arquivos, como ASE, ASEPRITE, LDTK, PSD e XLSX |
| `project_links` em `library.sqlite` | Relaciona o UUID de um arquivo vinculado ao caminho absoluto do arquivo original. O backup inclui esse registro e as cópias em `assets/`. Os arquivos externos e suas dependências precisam de backup próprio. |
| `library.sqlite` | Hierarquia, datas e posição dos itens, cabeçalhos e modelos, tags das notas, títulos recolhidos, documentos e cópias independentes, marcações de PDF, progresso de reprodução, marcadores de tempo, velocidades por mídia e última cópia válida por arquivo de configuração |
| `ocr_reviews` em `library.sqlite` | Até cinco revisões explícitas por SHA-256 do conteúdo da imagem. Cada revisão guarda até 4 MiB com a leitura de origem, as áreas aplicadas, os trechos recuperados, as edições por ordem de leitura e as células alteradas. |
| `ocr_dictionary` e `ocr_templates` em `library.sqlite` | Até 500 pares de texto e correção e 50 modelos de áreas por biblioteca. Cada modelo aceita até 16 retângulos relativos ao tamanho da imagem. |
| [Templates de notas](manual.pt-BR.md#templates-de-notas) em `library.sqlite` | A biblioteca guarda o Markdown, o cabeçalho opcional e os identificadores das tags manuais de cada modelo pessoal. Os padrões gerais e por caderno usam identificadores estáveis. Os quatro modelos incluídos acompanham o aplicativo. Cada nova nota ganha seu próprio arquivo em `pages/`. |
| `backup-location.json` | Agendamento local opcional, identificação da última cópia completa e até três destinos recentes com seus identificadores. Ao desativar o backup, o perfil conserva os destinos. Esse arquivo fica fora das cópias. |
| `backup-reminders.json` | Preferências de ativação e intervalo de cada lembrete de backup |
| `version-history.json` | Captura automática do [histórico por nota](#histórico-de-versões-por-nota), intervalo mínimo, prazo e espaço da biblioteca |
| `language.json` | [Idioma da interface](languages.pt-BR.md) e formatos regionais adicionais de data. Quando a região é Espanha, China, Índia ou Japão, o arquivo geral conserva um formato compatível com versões anteriores. |
| `page-layout.json` | [Modo de largura e posição da nota](manual.pt-BR.md#largura-e-posição-da-nota), com ajustes individuais por UUID |
| `backup-notice.json` | Data de referência, presença de destino e número de lembretes exibidos desde a configuração atual. Fica fora dos backups. |
| `library-icons.json` | Estilo dos ícones e cores de notas e cadernos por UUID |
| `current-page-icon.json` | Visibilidade do símbolo ◉ no destaque da nota aberta. Vem ativada. |
| `scrollbars.json` | Ocultação automática das barras do painel de cadernos e das barras horizontais. As duas opções são independentes e vêm ativadas. |
| `tab-count.json` | Visibilidade e modo de exibição do contador de abas, compartilhados pelo Menu de abas e pelas Preferências. O padrão é **Automático**. |
| `split-preferences.json` | `splitColors` e `splitGlyphs` controlam as cores e os símbolos das divisões de notas. Ambos vêm ativados. A cor da primeira divisão, `splitFirstColor`, usa o formato hexadecimal `#RRGGBB` e começa em `#c65362`. |
| `read-only-pages.json` | UUIDs das notas em [modo somente leitura](manual.pt-BR.md#modo-somente-leitura). A lista acompanha o backup da biblioteca e preserva a escolha ao restaurar da Lixeira. Alternar o modo deixa o Markdown intacto. |
| `night-mode.json` | [Modo noturno](manual.pt-BR.md#modo-noturno) da biblioteca. Por padrão, o modo e **Preto e branco** ficam desligados, **Preservar imagens** fica ligado e a escolha é **Notas e PDFs**. O campo `nightPdf` mantém a compatibilidade com versões anteriores. O valor `false` equivale a **Somente notas**. |
| `night-scope.json` | Registra `nightScope` com valor `pdf` para **Somente PDFs**. Nas demais opções, o ArvoTsuki usa a configuração de `night-mode.json`. |
| `table-colors.json` | Últimas duas cores escolhidas para preencher tabelas. As cores aplicadas às células ficam no próprio Markdown da nota. |
| `table-editing.json` | Confirmação de exclusão de dados da tabela e exibição dos botões para adicionar linhas e colunas. Ambas vêm ativadas. |
| `media-editing.json` | `confirmMediaDeletion` pede confirmação ao remover mídias e documentos da nota. Vem ativada. |
| `single-media-removal.json` | Com a confirmação de mídias ativa, `confirmSingleMediaDeletion` controla o aviso ao remover um único item sem outro conteúdo. O padrão é pedir confirmação, inclusive em perfis antigos. |
| `move-handles.json` | Exibição da alça para mover blocos e seleções na nota. Vem ativada. A prévia e o histórico de arrastes ficam apenas na memória do editor. |
| `text-colors.json` | Até seis cores de texto distintas em hexadecimal, da mais recente para a mais antiga. A barra e o menu de contexto compartilham esse histórico. A cor de cada trecho fica no Markdown da nota. |
| `task-appearance.json` | Posição da caixa de tarefa em relação ao marcador |
| `task-shape.json` | Formato das tarefas em todas as notas. O padrão é quadrado e a alternativa é circular. |
| `leading-spaces.json` | As três opções para [impedir espaços iniciais](lists.pt-BR.md#impedir-espaços-no-início-do-texto) em títulos, bullets e numeração valem por biblioteca. Na ausência do arquivo, ficam desativadas. |
| `task-markers.json` | Marcadores que a caixa de tarefa substitui. O padrão é substituir somente bullets. |
| `links.json` | Preferência para abrir links da nota com um clique |
| `web-url-linking.json` | `autoLinkWebUrls` controla o reconhecimento automático de endereços web no editor. Ativado por padrão. |
| `link-note-folder.json` | Destino dos links pendentes. Fim do caderno de origem (`current`), logo após a origem (`after`), raiz (`root`) ou UUID de um caderno fixo. |
| `pending-link-confirmation.json` | `confirmPendingNoteCreation` pede confirmação antes de criar uma nota por um link pendente. O padrão é `true`, inclusive nas bibliotecas sem esse arquivo. |
| `link-rename-review.json` | `reviewLinksOnRename` oferece a revisão de links após renomear uma nota. Ativada por padrão, inclusive em perfis anteriores. |
| `tag-preferences.json` | `showPageTags` exibe as tags no [cabeçalho da nota](page-date.pt-BR.md). `showTagCounts` exibe a quantidade de notas em cada tag. Ambas vêm ativadas. `typedTags` define o destino de uma tag digitada com `#`. O padrão `inline` inclui a tag no texto e no cabeçalho. `header` inclui só no cabeçalho e `off` mantém texto comum. |
| `tag-style.json` | `tagStyle` define o fundo dos botões de tags nos dois temas. As opções são neutro (`neutral`, padrão), colorido (`colored`) e colorido com contorno (`outlined`). |
| `heading-folds.json` | Recolhimento de títulos, inclusive com marcador. Ativado por padrão. |
| `fold-controls.json` | Exibição das setas dos títulos ao passar o mouse (ativada por padrão). O ArvoTsuki ignora a opção antiga `showListFoldControls` e a remove ao gravar essas preferências. |
| `recent-items.json` | Até 30 UUIDs de notas visitadas, da mais recente para a mais antiga, e preferência de exibição do caminho. Ao abrir um histórico antigo, o ArvoTsuki conserva a ordem das notas ativas e remove os cadernos da lista. |
| `search-preferences.json` | `searchScope` guarda a última escolha entre nota atual (`page`, padrão) e biblioteca inteira (`library`). Os termos e filtros da busca ficam apenas na memória. |
| `image-ocr.json` | Preferência desta biblioteca para reconhecer localmente texto em anexos de imagem. O padrão é desativado. |
| `ocr-options.json` | Idiomas do OCR em ordem, processamento automático de novas imagens e pesquisa em PDFs digitalizados. A instalação inclui português e inglês. |
| `ocr-review.json` | `highlightOcrTitles` começa desativado. `highlightOcrParagraphs` começa ativado e controla também o destaque das colunas. `ocrTableHighlight` guarda o estilo escolhido entre fundo de célula (`cell`, padrão), marca-texto (`text`) ou ambos (`both`). |
| `ocr-layout.json` | Preferências da prévia por biblioteca. `ocrReadingOrder` guarda a ordem de leitura (`columns`, `rows` ou `table`) e `ocrListMode` guarda o tratamento dos marcadores (`literal`, `native` ou `remove`). Os padrões são `columns` e `literal`. `ocrBlankLine` e `ocrBulletPerParagraph` começam ativados. `ocrCompactTable` começa desativado. O arquivo guarda apenas as escolhas de apresentação. |
| `ocr-lines.json` | `ocrPreserveLines` guarda a última escolha de preservar quebras originais na biblioteca. Começa desativada, inclusive quando o arquivo está ausente. |
| `ocr-models/` | Modelos opcionais obtidos por solicitação do usuário. O aplicativo verifica o tamanho e o SHA-256 antes de usar cada modelo. |
| `image-playback.json` | Preferências para imagens na nota. Por padrão, GIFs e WebPs animados anexados tocam automaticamente. Links de GIF, WebP, PNG e JPEG carregam ao clicar. |
| `media-playback.json` | Reprodução de áudio e vídeo por origem. Anexos e links aguardam um clique por padrão. |
| `media-controls.json` | Preferências de velocidade e avanço quadro a quadro. Por padrão, os atalhos de teclado estão ativos. O uso da roda do mouse para mudar de quadro e a memorização da velocidade são opcionais. |
| `playback-continuity.json` | Cinco opções independentes, ativadas por padrão, para manter PDFs, sites, vídeos, YouTube e animações ao trocar de aba. A reprodução de todos os GIFs ao entrar na nota vem desligada. |
| `video-thumbnails.json` | Miniaturas de vídeo por origem. Os anexos exibem um quadro por padrão. A leitura de miniaturas de links é opcional. |
| `youtube-title-lookup.json` | `fetchYoutubeTitleOnInsert` controla a busca automática ao inserir cartões do YouTube sem título. Vem ativada por padrão. Os títulos ficam no Markdown da nota. |
| `document-previews.json` | Permite ler PDF, Markdown e TXT na nota. Cada formato vem habilitado e o documento abre ao clicar no cartão. |
| `markdown-editing.json` | `markdownAutoEdit` abre o cartão local em modo de edição por padrão. `markdownAutoSaveLinked` permite gravar automaticamente no original vinculado e vem desativada. O arquivo de preferências exportado inclui apenas a primeira opção. |
| `pdf-reader.json` | Guarda as quatro cores de destaque em `pdfColors` (valores `#RRGGBB`). Por padrão, o leitor retoma a leitura (`pdfResume` ativo), abre no cartão (`pdfExpand` desativado) e dispensa a confirmação ao excluir uma única marcação sem vínculos (`pdfConfirmDelete` desativado). |
| `pdf-selection-links.json` | `pdfSelectionLinks` permite exibir a opção de criar links com a ferramenta de seleção de texto. Vem desativada. Os destinos escolhidos valem apenas no leitor aberto. |
| `file-associations.json` | `fileAssociations` relaciona cada extensão, em minúsculas e sem ponto, a `copy`, `link` ou `ask`. O mapa salvo é completo. Extensões removidas continuam sem regra ao reiniciar e geram uma pergunta quando as regras se aplicam. A escolha de copiar ou vincular o lote em [Inserir arquivos…](manual.pt-BR.md#inserir-arquivos-na-nota) vale só para essa inserção e preserva o mapa. `storageIndicators` controla a exibição dos indicadores de armazenamento com `external` (padrão), `always`, `hover` ou `hidden`. Arquivos indisponíveis sempre recebem um aviso. |
| `project-files.json` | A opção anterior `projectImport` inicializa as regras `.ase`, `.aseprite` e `.ldtk` em perfis sem mapa de associações. `previewAseprite` ativa a miniatura do último quadro e vem ligada. |
| `embed-preferences.json` | Guarda os padrões de incorporação ao colar links e as exceções por UUID de nota. Sites começam como links e PDFs como cartões. Cada formato pode seguir o padrão ou ter uma escolha própria na nota. |
| `external-media.json` | Visibilidade de **Abrir no aplicativo padrão** no menu de mídias e documentos. O comando vem ativado. |
| `external-media-cache/` | Prévias de imagens e documentos locais e downloads da web abertos no aplicativo padrão. A limpeza na abertura remove prévias inalteradas com mais de 24 horas. Essa pasta fica fora do backup. |
| `ocr-cache/text.sqlite` | Até 2.048 transcrições e 64 MiB de resultados, incluindo posições e confiança por palavra. A chave combina hash do conteúdo, segmentação, versão do motor e idiomas com a identificação de cada modelo. A extração avulsa com a busca de imagens desligada dispensa o cache. Para descartá-lo, use **Limpar cache de OCR** nas preferências. |
| `conversation-import.json` | Permissões para importar HTML salvo pelo navegador e baixar imagens externas durante essa importação |
| `plugins/plugin-<id>.json` | Cópia local validada do manifesto e do script opcional. Os pacotes ficam fora do backup automático. Guarde os projetos originais para [reinstalá-los](plugins.pt-BR.md). |
| `plugin-settings.json` | Ativação e ajustes por identificador. Cada instalação local recebe uma nova identificação para que um projeto com o mesmo nome ou ID precise de nova ativação. |
| `calendar-dates.json` | Datas vinculadas às notas pelo [Calendário](plugins.pt-BR.md#calendário). O arquivo participa do backup e da recuperação de preferências. |
| `preferences.json` | Tema, estado dos painéis, cadernos expandidos, última nota aberta, última nota visitada de cada caderno, confirmações de movimentação e exclusão, realce, fonte, zoom geral e por nota e atalhos |
| `window.json` | Tamanho e posição da janela em modo normal e campo opcional `maximized`. A troca de biblioteca preserva essas três informações. Ao reiniciar, o aplicativo usa os dados salvos na biblioteca que abrir. |
| `trash/<uuid>.md` | Markdown de notas removidas pelo usuário |

Para restaurar uma biblioteca isolada, use uma [cópia completa do backup](your-files.pt-BR.md#conferir-um-backup-completo). Para testar uma cópia manual, feche o aplicativo e copie a pasta da biblioteca com os arquivos auxiliares do SQLite. Deixe `library-catalog.json` fora da cópia de teste, pois ele pode apontar para as bibliotecas originais.

## Largura e posição da nota

`preferences.json` conserva a última largura fixa geral e a posição à esquerda ou centralizada. Quando a posição geral é à direita, `page-layout.json` registra essa escolha e o arquivo geral indica o centro para versões anteriores. O modo de largura e as exceções por nota também ficam em `page-layout.json`. Cada exceção guarda a posição, o modo e a última largura fixa. A configuração acompanha a nota na lixeira e na restauração.

Na ausência de preferências salvas, `initialization.version` em `library.sqlite` distingue bibliotecas antigas (versão 1, à esquerda em 780 px) de novas (versão 2, centralizadas em 700 px).

## Data de criação das notas

Cada nota nova recebe o instante de criação em UTC (ISO 8601) no SQLite. Isso também vale para os exemplos, cópias e notas criadas por script. Editar, mover, renomear, reimportar a mesma nota ou restaurá-la da lixeira preserva esse instante.

Em perfis anteriores, a primeira abertura estima a data de cada nota ativa ou arquivada a partir da marca temporal mais antiga disponível no arquivo Markdown (criação ou última modificação). Em uma nota que já passou por salvamento atômico ou cópia de segurança, ambas podem corresponder a uma gravação posterior à criação original. A estimativa considera também a data de envio à lixeira, se conhecida. Quando o arquivo está ausente ou inacessível, usa a data de envio à lixeira ou, na falta dela, o instante da migração. A migração registra a estimativa uma única vez no SQLite e preserva os bytes dos arquivos Markdown.

## Links pendentes

A tabela `pending_note_links` do SQLite associa títulos a UUIDs reservados pela biblioteca. Uma reserva não aparece na árvore e não cria um arquivo em `pages/`. O aplicativo reaproveita a reserva para o mesmo título após remover espaços nas pontas e normalizar o Unicode em NFC. A cópia de segurança da biblioteca inclui as reservas. Copiar apenas o Markdown da origem para outra biblioteca não transfere a reserva.

Cancelar a criação pelo link preserva a reserva. Ao criar a nota pelo link ou usar o mesmo título em uma nova nota, o aplicativo usa o UUID reservado, protege qualquer arquivo conflitante e consome a reserva na transação que insere a nota e ordena os irmãos. Depois disso, excluir a nota não reativa a reserva.

## Recuperação de links e renomeação

O Main consulta o UUID indicado no link para distinguir um destino ativo, um item na Lixeira, uma reserva pendente e um destino ausente. Quando a nota foi excluída com um caderno, a consulta devolve a nota, o caminho da época da exclusão e o grupo a restaurar. A lista da Lixeira inclui os UUIDs de cada grupo, permitindo conferir as referências atuais das notas ativas sem duplicar as citações no SQLite.

Um destino ausente pode ser de outra biblioteca ou ter sido excluído definitivamente. Para criar uma nota substituta, o usuário precisa escolher essa ação. O Main confere novamente o UUID, gera um UUID novo e usa o destino configurado para links pendentes. A criação respeita a posição dos irmãos, inclusive ao inserir logo após a origem. Se houver outro link pendente com o título pretendido, o aplicativo pede um título diferente para preservar a reserva. Somente as ocorrências que receberem o novo endereço passarão a abrir a substituta.

A tabela `previous_page_names` armazena os títulos anteriores por UUID, a partir da primeira renomeação registrada pelo aplicativo. Renomear a nota preserva o texto dos links no Markdown. A atualização manual compara o texto de cada link com o título atual da nota, mesmo quando o histórico está vazio. O histórico acompanha a nota na Lixeira e na restauração, integra o backup da biblioteca e é apagado na exclusão definitiva.

A revisão após renomear considera links de texto para o UUID da nota, incluindo as versões em edição nas abas abertas. Links para seções e tabelas, mídias e textos que já usam o novo título ficam de fora. O Markdown guarda o texto visível sem indicar se foi digitado como alias. Por isso, a seleção em grupo se limita ao texto exato do título imediatamente anterior. Outros textos exigem seleção individual. Alterações de múltiplos links ou de possíveis aliases exigem confirmação adicional. A gravação verifica o título de destino, as revisões das origens e as ocorrências selecionadas. Os endereços e os nomes alternativos de busca permanecem iguais.

## Data vinculada no Calendário

Em `calendar-dates.json`, o mapa `calendarDates` associa o UUID de cada nota a uma única data local opcional (`AAAA-MM-DD`), sem horário nem fuso. Trocar ou remover o vínculo preserva o Markdown e o instante de criação. O vínculo acompanha a nota ao renomear, mover, enviar à Lixeira e restaurar. A exclusão definitiva remove o vínculo.

## Cabeçalhos e modelos

O plugin integrado guarda o cabeçalho personalizado em `page_headers`, por UUID da nota. O campo `layout` contém a lista ordenada de campos e a opção `hidden`, que oculta as propriedades personalizadas sem apagar valores. A ausência de registro usa o cabeçalho padrão. Uma lista vazia mantém a escolha de deixar o cabeçalho sem campos.

Nome, data de criação, caminho e tags consultam os dados atuais da biblioteca. O cabeçalho armazena apenas a posição de cada um. São permitidos até 64 campos por cabeçalho. Cada propriedade personalizada guarda nome (`name`), tipo (`kind`) e valor (`value`). Os nomes têm até 80 caracteres e são exclusivos dentro do cabeçalho, sem distinção de caixa ou acento. Texto, número decimal, data local (`AAAA-MM-DD`) e caixa de seleção (`true` ou `false`) usam valores de uma linha.

A tabela `header_templates` contém os modelos por UUID, com nome único na biblioteca, campos ordenados e texto do modelo. Editar ou excluir um modelo preserva as cópias já aplicadas. Alterar apenas o cabeçalho ou um modelo preserva o Markdown e a revisão do documento. O Main valida a revisão de `header_revision` e grava a alteração em uma transação.

`header_glyphs` guarda o glifo escolhido para cada nome de propriedade na biblioteca. Por exemplo, **Matéria** e **MATERIA** compartilham a chave `prop:materia` em todas as notas e modelos. Voltar à escolha automática remove apenas o registro desse nome. As escolhas seguem a mesma revisão dos cabeçalhos e fazem parte do backup. A troca de glifo preserva o texto dos modelos, a ordem e os valores dos campos e o Markdown das notas.

### Materiais nos campos

Os campos de materiais ficam nas mesmas listas de propriedades em `page_headers.layout` e `header_templates.fields`. Todos admitem valor vazio.

| Tipo | Conteúdo de `value` |
| --- | --- |
| Arquivo (`file`) | Caminho gerenciado `../assets/<uuid>.<extensão>` de imagem, áudio, vídeo, PDF, Markdown ou TXT, ou link direto HTTP(S) de PDF, TXT, áudio ou vídeo. Arquivos JavaScript importados ficam em TXT, com o nome original em `title`. |
| Link (`url`) | Endereço HTTP(S) sem credenciais, com até 8.192 caracteres. |
| Fórmula (`formula`) | Texto TeX de até 8.000 caracteres, com quebras de linha. |
| Nota (`note`) | UUID da nota de destino. O índice consulta o nome atual da nota mesmo quando há uma legenda. |

As opções de cada material incluem legenda ou nome original (`title`), exibição como link ou miniatura (`display`, com valor `link` ou `thumbnail`) e UUID da nota de referência (`referenceId`). Anexos locais podem indicar uma [cópia independente](#identidade-e-armazenamento-dos-anexos) em `documentId`. A marca `mark` é a página do PDF, a partir de 1, ou o tempo em segundos inteiros, a partir de 0, em áudio, vídeo, vídeos do YouTube e episódios do Spotify. Cada campo conserva a própria marca.

Ao vincular uma nota de referência, o Main grava o vínculo na origem e inclui o material no destino em uma única transação. O destino preserva propriedades homônimas e recebe a cópia com um sufixo numérico quando necessário. O comando evita inserir novamente o mesmo material já disponível no destino sem outra referência.

Os backups incluem cabeçalhos e modelos, inclusive quando só essas informações mudam. A captura exige os anexos locais usados nesses campos, mesmo em modelos ainda sem uso e notas na Lixeira. Links remotos preservam o endereço. Desativar o plugin mantém os registros. Os cabeçalhos da Lixeira ficam fora das consultas até a restauração. Na exclusão definitiva, o gatilho `purge_page_headers` apaga o cabeçalho da nota e mantém os demais.

## Tags das notas

O Main guarda os UUIDs, nomes, cores e pais em `tags`. A biblioteca valida os caminhos, a ausência de ciclos e o limite de seis níveis. Nomes de irmãs ignoram maiúsculas e preservam diferenças de acentuação. A busca e as sugestões também encontram variantes sem acentos.

`page_tags` guarda os vínculos manuais e `inline_page_tags` reúne os UUIDs das tags presentes no [Markdown da nota](markdown.pt-BR.md). O cabeçalho e as contagens combinam as duas origens e contam cada nota uma vez por tag. Apagar a última ocorrência no texto preserva um vínculo manual. Escrever ou colar um trecho de Markdown com um `#` literal não cria um vínculo por si só.

O Main atualiza os vínculos do texto ao criar, importar, abrir e salvar notas. Ao iniciar a biblioteca e ao restaurar notas da Lixeira, verifica alterações externas. `indexed_tag_files` permite pular arquivos já conferidos. Se um arquivo estiver indisponível, mudar durante a leitura ou exceder 4 MiB, a verificação preserva os vínculos conhecidos. Abrir ou salvar a nota permite atualizar o índice mesmo acima desse limite.

Cada alteração passa pelo controle de revisão de `tag_revision` em uma transação. A mesclagem reúne as notas sem duplicar vínculos e move as subtags para o destino. Uma exclusão pode promover subtags preservadas até o ancestral restante mais próximo. Conflitos de nome, de profundidade ou de revisão cancelam a operação inteira.

Renomear ou mesclar tags preserva o conteúdo e a revisão dos arquivos Markdown. O editor exibe o caminho atual pelo UUID e consulta `tag_aliases` para resolver os UUIDs anteriores a uma mesclagem. O rótulo gravado na nota permanece disponível se a tag for excluída.

Os vínculos permanecem ao enviar uma nota para a Lixeira e contam como uso direto. Na exclusão definitiva, o gatilho `purge_tag_references` limpa os vínculos e a entrada do índice quando o UUID entra em `pending_purge`. Os backups da biblioteca incluem as tags.

## Hierarquia e exclusão

Cada caderno e nota recebe um UUID. Renomear e mover alteram apenas os metadados. Notas e cadernos podem ocupar o primeiro nível, com `parentId` nulo, ou ficar dentro de um caderno. Cada grupo de irmãos tem sua própria ordem. As chaves estrangeiras protegem as relações e uma transação atualiza o destino e as posições dos irmãos. O Renderer usa a mesma validação de destino que o Main. O Main verifica o destino, a ausência de ciclos e a altura inteira da subárvore antes de aceitar uma movimentação.

Um movimento em grupo valida todos os destinos antes de alterar a árvore. Os itens chegam na ordem em que apareciam na biblioteca. Quando a seleção contém um caderno e um de seus descendentes, o caderno transporta a subárvore inteira uma única vez. As posições do destino e de todas as origens são atualizadas na mesma transação.

A ordenação por nome atua nos filhos diretos de um único pai, identificado pelo UUID ou por `null` na raiz. A prévia do Renderer e a gravação no Main usam o mesmo algoritmo. A comparação numérica em português do Brasil coloca **Aula 2** antes de **Aula 10** e conserva a ordem relativa de nomes equivalentes. A direção de cada tipo e a posição relativa de notas e cadernos podem ser escolhidas de forma independente. Ao aplicar, o Main lê os irmãos e grava as posições em uma transação SQLite. O próximo arraste, criação ou renomeação segue as regras de ordenação manual da biblioteca.

O importador de estruturas usa a mesma biblioteca e fila de escrita da janela. Pelo terminal, o processo adquire o bloqueio de instância do perfil antes de abrir o SQLite. Uma importação valida os destinos, os nomes e o conteúdo fornecido para as notas existentes, cria os novos arquivos com abertura exclusiva e sincroniza os dados antes de publicar os metadados em uma única transação. Falhas durante a operação acionam a limpeza dos arquivos criados. Um encerramento forçado antes do commit pode deixar arquivos Markdown avulsos em `pages/`. O formato e os exemplos de automação estão no [guia de uso](manual.pt-BR.md#criar-cadernos-e-notas-por-script).

## Lixeira, restauração e exclusão permanente

Com a opção **Enviar itens excluídos para a lixeira** ativada, o SQLite arquiva em `trash_items` os identificadores, nomes, pais e posições de todos os itens removidos, inclusive cadernos vazios. Cada raiz selecionada inicia um grupo. A entrada guarda a data e o caminho do caderno pai no momento da remoção. Uma nota enviada à lixeira em uma operação anterior forma um grupo próprio, mesmo que seu caderno seja removido depois. As confirmações de envio à lixeira são configuráveis para cadernos, múltiplas notas ou uma única nota. A exclusão definitiva exige confirmação.

Os arquivos aguardam transferência para `trash/<uuid>.md` em `pending_trash`. O registro da transferência acompanha a remoção da árvore na mesma transação. Se a movimentação física de um arquivo estiver bloqueada, a próxima abertura tenta de novo.

O processo Main mantém na memória da sessão um histórico dos lotes enviados à Lixeira. Cada aviso usa um identificador próprio. Desfazer valida as raízes arquivadas, restaura todos os arquivos do lote com o mesmo registro de transferências e confirma a hierarquia em uma única transação. Os irmãos voltam na ordem de suas posições originais. Se o pai estiver ausente ou não comportar o ramo, o destino alternativo é **Recuperados**. Uma falha na restauração preserva o lote para nova tentativa.

Refazer volta a conferir os itens restaurados, a estrutura, as informações dos arquivos, as tags manuais e os cabeçalhos antes de enviar o lote à Lixeira. Uma nova exclusão descarta os passos de refazer. Uma restauração manual ou exclusão definitiva de qualquer raiz arquivada invalida o lote inteiro no histórico. As entradas restantes continuam disponíveis na Lixeira. O histórico não cria cópias adicionais do Markdown e termina ao fechar a biblioteca.

Na Lixeira, é possível restaurar ou excluir entradas individualmente, marcar várias ou esvaziar a lista. O diálogo pede confirmação para os itens abrangidos. Cada entrada é processada como um grupo. Se uma delas falhar, o resultado informa quais entradas precisam de nova tentativa e conserva a seleção pendente.

Na restauração de um lote, o usuário pode escolher os locais originais quando estiverem disponíveis ou um destino comum. Se o caderno que contém o pai original também estiver no lote, ele é restaurado antes da nota. O caderno original, quando disponível, recebe a entrada na posição anterior dentro dos limites da ordem atual. Em outro destino, a entrada vai para o final. **Recuperados** usa ou cria um caderno na raiz quando o usuário escolhe esse destino. Um caderno restaurado leva todo o conteúdo de seu grupo, com os IDs e a ordem preservados. Notas avulsas podem voltar diretamente à raiz. A restauração respeita o limite de 10 níveis de cadernos.

Ao restaurar, o processo Main confere a presença dos arquivos do grupo, reserva cada caminho de destino com exclusividade e registra a transferência em `pending_restore`. O commit da hierarquia encerra a operação. Se houver falha ou interrupção antes do commit, os arquivos já transferidos retornam à lixeira. Quando o sistema operacional impede a reversão imediata, a próxima abertura tenta novamente. Arquivos com nomes conflitantes no destino precisam ser verificados pelo usuário.

A remoção com a lixeira desativada e o comando de exclusão definitiva de uma entrada gravam o trabalho de remoção física em `pending_purge`. O Main verifica se o modo atual coincide com o que a interface confirmou antes de remover itens ativos. Arquivos bloqueados permanecem na fila, e a interface recebe a quantidade pendente da operação. As imagens de `assets` permanecem disponíveis porque outras notas podem referenciá-las.

Nas bibliotecas anteriores que guardavam apenas `trash/<uuid>.md`, o aplicativo identifica as notas pelo UUID. Para essas notas de origem desconhecida, escolha a raiz, outro caderno ou **Recuperados**. A data de exclusão e o destino original aparecem apenas quando esses dados estão disponíveis. Se existirem metadados antigos sem registro do grupo de exclusão, cada item é oferecido separadamente para preservar as escolhas de recuperação.

O histórico em `preferences.json` associa cada caderno à última nota visitada diretamente nele. Referências a notas transferidas ou excluídas são descartadas na leitura das preferências e na próxima gravação do JSON. Perfis anteriores começam com o mapa de histórico vazio.

## Edição de imagens

O editor calcula o recorte em pixels da origem e gera o PNG em memória. Ao confirmar, o processo principal valida e incorpora os bytes com a mesma deduplicação usada ao inserir imagens. O Markdown recebe a nova referência apenas na ocorrência escolhida ou em uma nova imagem inserida ao lado. A edição conserva o texto alternativo, o link e o tamanho de exibição. Um arquivo novo recebe identidade própria e pode ser reconhecido pelo OCR separadamente.

O arquivo de origem continua em `assets/` quando já pertence à biblioteca, inclusive para desfazer, restaurar versões anteriores e atender a outras referências. O recorte não apaga dados da biblioteca nem dos backups anteriores. Ao inserir uma transcrição na nota, o texto passa a fazer parte do Markdown e continua disponível mesmo depois de limpar o cache de OCR.

**Escanear novamente** refaz a leitura da imagem ou da página digitalizada. Se houver uma transcrição em cache, ela permanece disponível em caso de falha, cancelamento ou resultado vazio. O cache guarda a transcrição automática. O ArvoTsuki identifica o processamento de imagens por `orders-v5` e o de PDFs por `layout-v3`. O aplicativo renova o cache antigo sob demanda e mantém as revisões salvas. Cada palavra pode incluir uma leitura alternativa com confiança própria. Uma leitura restrita a áreas escolhidas pelo usuário dispensa o cache da imagem inteira.

Ao unir linhas, o OCR guarda em `breakBefore` da primeira palavra da linha seguinte a quebra removida, incluindo o hífen quando necessário. Assim a prévia pode recuperar as linhas físicas sem repetir a leitura nem modificar o índice de busca. A revisão de imagem pode guardar a escolha em `preserveLines`. Revisões antigas continuam legíveis. Para recuperar quebras que não foram registradas, é preciso repetir a leitura.

O histórico das imagens pode conter coordenadas de recortes e TeX confirmado. Os modelos de áreas reutilizam apenas a geometria e o tipo da área. A análise de uma fórmula isolada dispensa o cache. Ao inserir ou criar nota, os recortes preservados viram anexos PNG e as fórmulas viram blocos matemáticos do editor. A prévia não cria esses anexos.

**Salvar revisão** guarda na biblioteca as correções da prévia da imagem, inclusive com a busca desligada. A prévia abre a revisão mais recente do mesmo conteúdo. A busca e a cópia direta usam a leitura automática. Limpar o cache conserva o histórico, o dicionário e os modelos. Cópias idênticas da imagem compartilham o histórico. Alterar os bytes do anexo inicia outro histórico. Para excluir uma revisão, abra **Histórico** e confirme a exclusão.

O [gerenciamento de OCR](manual.pt-BR.md#gerenciar-o-ocr) consulta as chaves do modelo e dos idiomas atuais sem reconhecer texto. A limpeza seletiva identifica o conteúdo pelo SHA-256 do arquivo de imagem ou do PNG renderizado de cada página de PDF. Remove as variantes por modelo e idioma daquele tipo de leitura em uma transação. Cópias com o mesmo conteúdo e tipo compartilham a entrada, inclusive entre notas ou cadernos. A limpeza da biblioteca inteira também remove leituras de arquivos ausentes ou versões anteriores de anexos que mudaram.

O backup do aplicativo guarda as preferências de OCR e os anexos. O cache e os modelos opcionais ficam fora da captura. Depois de restaurar a biblioteca em outro computador, abra **Idiomas do OCR** para baixar novamente os idiomas opcionais selecionados ou escolher os integrados. A busca reconstrói as transcrições sob demanda.

## Importação e exportação de notas

O [fluxo de migração](manual.pt-BR.md#importar-e-exportar-notas) é local. O processo principal recebe os caminhos do seletor nativo e mantém uma prévia em memória. A interface recebe o resumo e um identificador para confirmar ou descartar a operação. Uma nova prévia invalida a anterior. Cancelar a escolha da pasta de exportação permite tentar outro destino.

A importação atribui novos UUIDs e indexa os caminhos antes de converter os links. Cada nota vira um arquivo em `pages/`. A conversão conserva o cabeçalho YAML original, aproveita campos simples e associa tags pelo caminho completo. O processo principal revalida as origens e incorpora os anexos disponíveis pelo armazenamento compartilhado. A árvore, a ordem dos irmãos, as propriedades e as associações de tags entram na mesma transação. Em caso de falha, a limpeza verifica as revisões antes de remover arquivos criados pelo lote. Desfazer move o novo caderno para a Lixeira e mantém os anexos necessários à restauração.

A exportação verifica as revisões das notas e dos metadados antes de gravar em uma nova pasta fora da biblioteca. Os nomes e caminhos são calculados antes da conversão. A pasta `_resources` reúne os anexos locais referenciados. A exportação permite abrir o conteúdo em outro leitor. Para recuperar os UUIDs, o banco de dados e as preferências da biblioteca, use o backup.

## Histórico de versões por nota

O arquivo em `pages/` continua sendo a fonte da nota ativa. A tabela `page_versions` em `library.sqlite` associa cada versão ao UUID da nota e registra data de captura, nome opcional, tamanho original, tamanho comprimido e SHA-256. A tabela `page_version_bodies` guarda o Markdown comprimido em DEFLATE. A listagem lê apenas os metadados. A prévia e a restauração descomprimem a versão escolhida e conferem o tamanho, a assinatura e a codificação UTF-8. A restauração cria uma nota com novo UUID e mantém a original.

O Main só registra o conteúdo anterior após concluir a gravação de uma mudança real do corpo. Ignora notas vazias, repetições consecutivas e alterações exclusivas da data gerenciada. Uma falha na criação do histórico gera um aviso e preserva a gravação concluída. Ao salvar uma versão com nome, o Main confere a revisão atual no disco. Se a última versão automática contiver o mesmo Markdown, ela recebe o nome sem duplicar o conteúdo.

O limite global soma os corpos comprimidos. O arquivo SQLite também contém índices e outros dados e pode reutilizar o espaço liberado sem diminuir de tamanho. A remoção de versões automáticas para abrir espaço e a inserção da nova versão ocorrem na mesma transação. Reduzir o prazo ou o limite pode remover versões automáticas. As versões com nome continuam disponíveis até a exclusão explícita da versão ou da nota em definitivo. O histórico integra o backup da biblioteca e fica fora da exportação de notas em Markdown.

## Backup independente

A criação da biblioteca marca a primeira abertura. O convite para escolher uma pasta só aparece nessa sessão. Ao atualizar uma biblioteca existente, o prazo dos lembretes começa na primeira abertura sem avisos de recuperação ou de configuração pendentes. Escolher outra pasta ou desativar o backup reinicia a contagem. O aplicativo calcula os prazos em meses de calendário, ajustando o dia ao fim do mês quando necessário. A exibição de um lembrete já conta como adiamento. A contagem local fica fora da comparação que decide se há alterações para copiar.

Ao escolher a pasta e quando vence o lembrete de outra unidade, o processo principal compara os volumes de origem e destino. No Linux, também consulta a topologia em `/sys/dev/block` para identificar partições com um mesmo disco de origem. Quando não há evidência de volume ou disco em comum, a sugestão é omitida. A verificação do destino configurado ocorre sem bloquear o editor.

O agendamento começa após a escolha da pasta no diálogo do sistema. Uma verificação diária compara a hierarquia, o conteúdo dos arquivos de preferências e os metadados de notas e anexos. Sem alterações detectadas e com o último backup disponível, o aplicativo dispensa outra transferência. **Fazer backup agora** permite gravar outra cópia mesmo nesse caso. O destino precisa existir fora da biblioteca e manter a identidade da pasta escolhida.

Cinco segundos após carregar um agendamento ativo, o processo principal confere o caminho e a identidade da pasta escolhida. Se a pasta sumiu ou foi substituída, o aplicativo avisa e repete a consulta em uma hora ou quando vencer o prazo diário, o que ocorrer primeiro. Uma leitura inconclusiva, por lentidão ou falta de permissão, leva a outra consulta silenciosa. As pastas recentes ficam fora da verificação. O adiamento do aviso vale só durante a sessão e independe das preferências de lembretes. Ao reconhecer a pasta original, o aplicativo retoma o prazo diário e realiza a verificação pendente, se houver.

A captura local mantém a ordem de gravação da biblioteca. A API de backup do SQLite inclui as transações confirmadas, inclusive as que permanecem no WAL. No sistema de arquivos, a captura separa as versões vigentes das notas, da lixeira, dos anexos e das configurações. Quando possível, usa links físicos temporários para manter as versões disponíveis durante a captura. A transferência para o destino lê blocos de dados fora da fila de gravações da biblioteca.

Cada backup completo contém arquivos independentes. A transferência confere o espaço disponível quando o volume permite a consulta e reserva uma margem de 64 MiB. Cada arquivo é sincronizado e relido para comparar o SHA-256 com os dados de origem. Só depois das verificações a pasta temporária recebe o nome datado. Uma interrupção abrupta pode deixar uma pasta oculta `.arvotsuki-partial-…` no destino. Para restaurar, selecione uma pasta datada completa, com nome no formato `arvotsuki-<data-e-hora>-<uuid>`. O agendamento permanece associado à biblioteca de origem.

A verificação inclui os registros de documentos e de progresso no SQLite. Mesmo sem mudanças no Markdown, editar um comentário no PDF pode gerar um novo backup. Se o volume de destino suportar clonagem de arquivos por cópia na escrita, o ArvoTsuki tenta clonar um anexo da pasta anterior e confere o resultado com os bytes da captura atual. Caso contrário, copia o arquivo integralmente. Uma pasta datada concluída pode ser restaurada mesmo após a remoção das anteriores.

### Restauração da biblioteca

Os novos backups incluem `arvotsuki-backup.json`, com a versão do formato, a data e uma soma de verificação calculada a partir dos caminhos relativos em ordem e do conteúdo conferido de cada arquivo. Ela permite detectar alterações desde a criação da cópia. Quem pode substituir os arquivos também pode trocar esse manifesto. Restaure apenas backups de origem conhecida.

**Arquivo → Restaurar backup…** lê o catálogo sem escrever na origem. O aplicativo copia os dados para uma nova pasta, confere os arquivos e o banco e só então registra a biblioteca com outro identificador. As notas, os anexos e as leituras conservam seus identificadores. Nos backups anteriores ao manifesto, o aplicativo ainda confere a estrutura e a cópia, mas não tem uma soma de verificação da data original para comparar o conteúdo.

A restauração copia os arquivos em `pages/` e `assets/` byte a byte. Preserva os atributos `data-notarium` e os endereços gravados, sem converter os protocolos. O aplicativo reconhece como links internos apenas os endereços `arvotsuki://`.

O agendamento de backups e a instalação de plugins ficam separados. A primeira sessão adia a limpeza por idade de versões automáticas e cópias de recuperação. Os limites de espaço continuam valendo. Se ocorrer uma falha ao salvar as edições atuais depois do registro, a biblioteca atual continua aberta e a restaurada fica disponível em **Arquivo → Bibliotecas**.

## Salvamento e falhas

A nota aberta mantém uma revisão SHA-256 dos bytes lidos. O Main serializa os pedidos de escrita. Uma revisão divergente causa erro e o editor mantém as alterações pendentes para que o usuário possa copiá-las. O hash é verificado ao receber o pedido e ao concluir a escrita do temporário. Como o sistema de arquivos não oferece uma operação universal de comparação e troca, dois editores independentes que gravem exatamente durante a última renomeação ainda podem conflitar.

Ao editar uma nota, o Main grava primeiro os bytes em `pages/.recovery/` e sincroniza o arquivo. O nome reúne os UUIDs da nota e da cópia, o SHA-256 e o tipo. Se o conteúdo de uma gravação pendente já estiver preparado e íntegro, o Main reaproveita esse arquivo. Após conferir a revisão original, renomeia o arquivo sobre a nota e, no Linux, sincroniza os dois diretórios. Uma falha anterior à troca preserva o original. A criação da nota e a escrita de outros arquivos usam um temporário no diretório de destino. Uma interrupção entre a criação do Markdown e a inclusão dos metadados pode deixar um arquivo avulso em `pages`.

O ArvoTsuki verifica as cópias por SHA-256 e decodificação UTF-8 antes de oferecê-las. Gravações interrompidas (`.pending`) continuam recuperáveis separadamente. As versões anteriores à limpeza (`.cleared` ou `.kept` após confirmação) e à alteração extensa (`.changed`) compartilham o limite de uma cópia por nota durante até sete dias. A restauração cria outra nota com um novo UUID. A exclusão permanente da nota remove suas cópias de recuperação.

O editor examina as partes afetadas pela transação. Além da troca da nota inteira, os critérios de proteção incluem a remoção ou substituição de pelo menos 75% do documento com 16 ou mais caracteres atingidos, 256 caracteres, quatro linhas com conteúdo, seis células, duas mídias ou uma mídia junto com texto. O cálculo desconta linhas e objetos reinseridos. As substituições em lote protegem cada nota modificada após verificar a revisão. A gravação não prossegue se a cópia necessária falhar.

O fechamento normal pede ao Renderer que finalize a fila. Após cinco segundos sem confirmação de uma gravação do editor ou da proteção anterior, o aviso permite copiar o documento em memória sem enfileirar outra operação na biblioteca. Se necessário, o Main cancela a tentativa de fechar a janela. A gravação continua. O encerramento solicitado pelo sistema operacional segue seu próprio prazo.

A tabela `preference_backups` guarda uma cópia com SHA-256 por arquivo de configuração. Os JSON válidos têm precedência e atualizam a cópia. Se um arquivo for inválido, a abertura preserva os bytes em `<nome>.invalid-<uuid>.json`, verifica a integridade da cópia e aplica a mesma validação de opções usada na leitura comum. Na falta de uma cópia válida, o grupo afetado volta aos padrões. Arquivos ausentes representam uma redefinição e suas cópias são descartadas.

O JSON de preferências guarda os IDs das abas na ordem exibida e o ID da nota ativa. Também guarda o último critério de agrupamento escolhido (caderno imediato ou principal) e a opção de colorir os grupos. Em perfis novos ou anteriores a essa opção, as cores começam desligadas e o critério inicial é o caderno imediato. Uma lista vazia de abas representa a escolha de fechar todas. Perfis anteriores ao recurso de abas começam na última nota visitada.

A aplicação carrega o conteúdo de cada aba ao ativá-la e termina o salvamento da nota atual antes da troca. Durante a sessão, voltar a uma aba reaproveita o editor, a seleção e o histórico enquanto a revisão do arquivo coincide com a revisão salva. Se a nota mudou no disco durante a ausência, o editor abre a nova revisão.

O histórico de **Voltar** e **Avançar** fica em memória durante a sessão. Cada visita associa o UUID da nota à aba em que ocorreu. Reordenar abas preserva essa associação. Mover ou renomear uma nota atualiza o caminho mostrado no histórico. Excluir a nota remove suas visitas. Abrir uma aba em segundo plano só registra uma visita quando você a ativa.

Em notas antigas, o editor ignora as posições de recolhimento de itens comuns de lista e grupos de parágrafos. Ele preserva os [atributos `data-fold-group` válidos](markdown.pt-BR.md#formatos-editáveis). Esses parágrafos ficam visíveis, exceto dentro de uma seção recolhida.

Expandir ou recolher um [título](manual.pt-BR.md#títulos-e-listas) mantém o Markdown intacto. A tabela `heading_folds` de `library.sqlite` guarda as posições dos títulos recolhidos por UUID da nota e revisão do Markdown. O estado acompanha a nota ao renomeá-la, movê-la ou restaurá-la da lixeira. Se um editor externo mudar o arquivo, a nova revisão abre com tudo expandido.

O mesmo JSON guarda até 20 abas fechadas recentemente, da mais recente à mais antiga. O histórico usa o UUID da nota para acompanhar renomeações e mudanças de caderno. Ao reabrir a biblioteca, o menu mostra o caminho atual de cada nota. Notas já abertas ou enviadas à lixeira saem do histórico. Perfis anteriores começam com esse histórico vazio.

## Identidade e armazenamento dos anexos

Ao copiar imagens, áudio, vídeo, PDF, Markdown ou TXT para a biblioteca, o processo principal procura arquivos do mesmo formato e tamanho e compara o SHA-256 dos bytes. Projetos editáveis, como os do Aseprite e do LDtk, recebem cópias separadas. O índice em memória pode ser reconstruído a partir de `assets/`. Arquivos iguais com extensões que exigem leitores diferentes, como TXT e Markdown, são tratados separadamente. Os UUIDs já existentes são preservados. A atualização não remove duplicatas antigas.

Cada ocorrência no Markdown guarda suas dimensões, legenda e demais opções de apresentação. O UUID do arquivo identifica a leitura original. Uma cópia independente ganha um novo UUID em `data-document-id` e aponta para os mesmos bytes. O ArvoTsuki verifica a associação entre esse UUID e o arquivo antes de alterar os dados. A tabela `attachment_documents` registra o nome, a origem, as datas, a posição e as marcações. O nome de cada cópia deve ser distinto entre as leituras do arquivo. A data da leitura original é estimada pelo arquivo local até o primeiro registro. As datas de criação e modificação da cópia começam no instante da duplicação. Editar marcações atualiza a data de modificação. Apenas mudar de página ou avançar a reprodução preserva essa data.

Ao duplicar uma leitura completa de um PDF, a cópia recebe a última página salva e as marcações, cada uma com um novo UUID. As citações existentes continuam apontando para a leitura anterior. Uma cópia limpa começa sem página salva nem marcações pessoais. Remover um cartão ou desfazer sua inserção preserva a leitura. Para restaurar os vínculos, inclua o SQLite, as notas e os anexos no mesmo backup.

### Leitura e marcações de PDF

Em `attachment_documents.data`, o JSON de cada leitura guarda a última página em `position` (a partir de 1, com 0 para leitura sem progresso), a lista `marks` e, quando definida, a preferência `confirmDelete` daquela leitura. A exclusão de várias marcações ou de uma marcação com citações sempre pede confirmação. Abas e divisões da mesma leitura compartilham as marcações e mantêm independentes a posição visível, o zoom, a busca e o modo noturno local.

Cada marcação tem UUID em `id`, página inicial em `page`, rótulo em `label` e retângulos em `boxes`. Os campos `color` e `comment` são opcionais. O campo `kind` distingue destaque (`highlight`), marcador (`bookmark`), balão (`comment`), recorte (`crop`) e referência sem destaque visível (`quote`). Nas marcações antigas sem `kind`, uma lista de retângulos vazia indica marcador e uma lista preenchida indica destaque.

As coordenadas variam de 0 a 1, a partir do canto superior esquerdo da página exibida. Cada retângulo usa `[x, y, largura, altura]`. Um recorte guarda um único retângulo e sua prévia é gerada a partir do PDF. Uma posição pontual usa `point` com `[x, y]`. Quando uma seleção atravessa páginas, `more` reúne os pares de página e retângulos (`page` e `boxes`) das páginas seguintes, em ordem.

O painel **Quem cita** consulta o índice de [citações de PDF](markdown.pt-BR.md#citações-de-pdf) da biblioteca e inclui as edições abertas. Se o usuário apagar a marcação visível e conservar citações, o ArvoTsuki mantém o destino como `quote` com o mesmo UUID e a localização do trecho.

### Exportação de PDF anotado

**Exportar cópia anotada…** grava um novo PDF fora da biblioteca e preserva o anexo. A cópia recebe destaques, contornos de recortes e marcadores acrescentados ao sumário original. **Incluir comentários e balões** vem desmarcada e se aplica apenas às anotações do ArvoTsuki. As anotações já presentes no arquivo de origem continuam na cópia. Os links das notas e as referências `quote` ficam na biblioteca. A exportação recusa PDFs criptografados ou assinados digitalmente.

## Documentos anexados e por link

Um PDF, Markdown ou TXT copiado para a biblioteca fica em `assets/` e abre offline. Um cartão criado a partir de um link direto conserva a URL. **Guardar cópia na nota** guarda o conteúdo em `assets/` e mantém a origem no cartão. Para documentos e imagens da biblioteca, **Abrir no aplicativo padrão** prepara uma cópia temporária para leitura. Para guardar edições feitas nesse outro aplicativo, use **Salvar como**. Vínculos externos abrem o original. Áudio e vídeo locais abrem diretamente pelo arquivo compartilhado. Use uma cópia exportada para editar esses arquivos em outro programa.

Ao [editar um Markdown](manual.pt-BR.md#editar-um-arquivo-markdown) em `assets/`, o cartão salva automaticamente uma nova versão e atualiza apenas a sua referência. Desfazer na nota recupera a referência anterior. Para um arquivo vinculado, o cartão guarda um rascunho local até você usar **Salvar original** ou **Ctrl+S**, a menos que ative o salvamento automático no original. Na janela **Editar**, a gravação é sempre manual.

A [pasta de dados do perfil](#localização) mantém duas pastas fora dos backups da biblioteca. Mantenha também um backup próprio dos originais.

- `markdown-drafts/` guarda um rascunho por biblioteca e vínculo, com o texto editado, o texto original e um identificador da versão de origem. Ao reabrir o arquivo, mesmo após reiniciar, o programa compara os dois textos com o conteúdo atual. Se houver um conflito ou o original ficar indisponível, você pode recuperar o rascunho com **Transformar em nota**.
- `markdown-recovery/` guarda a versão anterior à última gravação de cada original vinculado. O nome termina com um identificador do caminho e `.bak`. Para recuperar o texto, copie o arquivo para outro local e abra a cópia como `.md`.

Enquanto o arquivo vinculado está aberto, o programa acompanha os avisos da pasta para detectar inclusive uma substituição do arquivo pelo mesmo nome. A verificação usa o texto para reconhecer versões que voltaram a coincidir. Antes de substituir o original, o programa confere a revisão exata da última leitura, incluindo a identidade do arquivo e seus bytes. A gravação preserva UTF-8 com ou sem BOM, UTF-16 com BOM, Windows-1252 e o padrão de quebra de linha. Caracteres incompatíveis com a codificação, uma revisão divergente ou uma falha de conversão interrompem a gravação.

A prévia na nota lê arquivos PDF de até 128 MiB e documentos de texto de até 2 MiB. O leitor de PDF usa rolagem contínua por padrão, renderiza as páginas visíveis e vizinhas sob demanda e permite alternar para página única. A busca local consulta a camada de texto de todas as páginas. O painel **Sumário do PDF** lê os capítulos incorporados ao arquivo. Para guardar marcações em um PDF aberto por URL, use **Guardar cópia na nota**.

Em Markdown, imagens aparecem com o texto alternativo. Para abrir um link da web no cartão, use **Ctrl+clique** durante a edição ou clique uma vez no modo de leitura. Para arquivos maiores ou PDFs com senha, o menu permite abrir o documento inteiro no aplicativo do sistema.

## Imagens e links

Os arquivos de imagem inseridos pelo seletor, por colagem ou por arraste ficam em `assets`. O processo Main recebe os dados da área de transferência, lê o arquivo local ou baixa a imagem HTTP(S), verifica o formato e grava o anexo. O limite é de 32 MB por imagem. O Markdown usa um caminho relativo, por exemplo `../assets/<uuid>.png`, e o editor carrega essa cópia nas próximas aberturas. Redimensionar a imagem modifica sua apresentação na nota e preserva os bytes do anexo.

Ao colar um endereço direto de GIF, WebP, PNG ou JPEG, o Markdown guarda a URL. Isso também vale para os endereços de imagens do Tumblr que terminam em `.gifv`. Por padrão, o editor busca a imagem ao clicar em **Reproduzir** ou **Mostrar imagem**. A imagem e a miniatura ficam em memória durante a exibição.

Para áudio e vídeo, o seletor e os arquivos colados ou arrastados do disco preservam os bytes originais em `assets`. A cópia e a reprodução leem os dados em partes. Clipes fornecidos apenas em memória pela área de transferência têm limite de 64 MiB. Para anexar um arquivo maior, selecione o original em disco. Um link direto guarda a URL no Markdown. Na reprodução, o aplicativo solicita os trechos ao site de origem.

**Guardar cópia na nota** baixa a imagem, o vídeo ou o áudio e passa a usar o anexo em `assets`. O campo `data-source-url` preserva o endereço original no Markdown para os comandos de abrir e copiar do menu de contexto. Interromper o download conserva o link na nota. **Imagem por endereço…** também permite guardar uma imagem de uma URL sem extensão.

Para SVG, o ArvoTsuki valida o documento XML e conserva o arquivo vetorial. Na nota, ele é carregado como imagem isolada, com scripts e referências externas desativados. Imagens ou fontes que façam parte do próprio SVG podem ser incluídas pelo autor como dados embutidos.

Links HTTP e HTTPS abrem no navegador padrão por meio do processo Main. Um link `mailto:` com destinatário válido pode abrir o cliente de e-mail, incluindo os campos opcionais de assunto e texto. Os cartões do YouTube carregam miniaturas remotas e, ao iniciar a reprodução, usam o player oficial em um frame isolado.

Com a opção **Buscar o título no YouTube ao inserir um vídeo** ativada, o ArvoTsuki consulta cada vídeo sem título uma vez por inserção, mesmo ao colar vários links. O processo Main monta uma URL apenas com o ID do vídeo e a envia ao serviço oEmbed do YouTube. Os títulos salvos podem ser pesquisados sem conexão. Reabrir a nota não dispara outra consulta de título.

Os cartões de sites usam uma sessão de navegação em memória, compartilhada entre os cartões e separada da biblioteca. A página não recebe a API do ArvoTsuki. O programa bloqueia novas janelas, downloads e solicitações de permissão do site. Se um site precisar desses recursos, use **Abrir no navegador**. O histórico do cartão e as URLs digitadas na barra de navegação ficam fora do Markdown. Para alterar os dados salvos, use **Editar link original…** no menu do cartão.

A navegação no site, a página do PDF e os reprodutores de vídeo e animações podem permanecer em memória enquanto a aba da nota estiver aberta. O ArvoTsuki libera esses recursos ao fechar ou substituir a aba. A opção **Reproduzir todos os GIFs ao abrir a nota** também inclui WebPs animados. Ela suspende a continuidade das animações e preserva a escolha anterior.

Ao substituir uma nota na aba, o ArvoTsuki guarda junto ao cursor a posição de cada cartão de PDF aberto, a página e o identificador do arquivo fornecido pelo PDF.js. Esse registro vale para a sessão atual e é descartado se a revisão da nota mudar. A conferência do identificador só acontece ao abrir o cartão. Assim, voltar à nota por si só não baixa um PDF da web. Nos anexos, a posição de leitura continua salva entre sessões.

Para o YouTube, a tabela `youtube_positions` guarda o último segundo assistido por nota, vídeo, instante inicial do link e ordem de ocorrência entre cartões iguais. Cartões com início em zero conservam a chave usada pelas versões anteriores. A posição acompanha a nota ao mudar o nome, movê-la ou restaurá-la da lixeira. Ao chegar ao fim do vídeo, o próximo play volta ao início definido no cartão. Desativar **Retomar de onde parei** preserva o progresso já guardado e suspende as atualizações dessa posição.

Os [marcadores de tempo](header-media.pt-BR.md#vários-marcadores-de-tempo-para-a-mesma-mídia) ficam na tabela `media_bookmarks` da biblioteca. Cada registro tem um UUID, a identificação da mídia, o instante em segundos e um título opcional de até 200 caracteres. O YouTube e o Spotify usam segundos inteiros. Áudios, vídeos e animações GIF ou WebP anexados ou por link direto aceitam milissegundos. Ao abrir uma biblioteca que gravava `seconds` como `INTEGER`, o ArvoTsuki converte a coluna para `REAL` em uma transação, preservando os marcadores e a ordem dos que têm o mesmo instante.

Em GIFs e WebPs animados, [marcar pelo número do quadro](manual.pt-BR.md#marcar-um-quadro-de-gif-ou-webp) grava o quadro em `frame`, a partir de 1, e mantém o instante em `seconds`. A coluna `frame` é opcional e fica nula nos marcadores antigos e nos criados por tempo. Ao copiar os marcadores para uma cópia independente da animação, o ArvoTsuki preserva os dois valores.

A opção **Lembrar a velocidade de cada mídia** (`rememberMediaSpeed`) permite gravar a velocidade na tabela `media_speeds`, entre 0,10× e 4×, conforme o reprodutor. Desativar a opção suspende a leitura e a gravação das velocidades e preserva os valores anteriores.

Nos anexos locais, a velocidade e os marcadores do original usam a referência ao arquivo em `assets`. Cada [cópia independente](manual.pt-BR.md#anexos-compartilhados-e-cópias-independentes) de áudio, vídeo ou animação compartilha a velocidade do arquivo e mantém os marcadores em uma chave própria, formada pelo tipo de mídia e pelo ID do documento. Ao atualizar a biblioteca, cada cópia que ainda compartilhava a lista recebe os marcadores que exibia até então. As listas já separadas ficam intactas, inclusive as vazias.

Na web, as duas tabelas compartilham a identificação da mídia entre notas e instantes iniciais diferentes. Para o YouTube e o Spotify, a chave usa o serviço e o ID do vídeo ou episódio. Para arquivos externos, usa o SHA-256 da URL normalizada sem o fragmento, evitando guardar uma segunda cópia de endereços com parâmetros de acesso. Alterações nessas tabelas entram no backup da biblioteca e preservam o Markdown, as posições de reprodução e as marcas de abertura das propriedades.

O arquivo `media-controls.json` também guarda os atalhos para mudar de quadro (`mediaFrameKeys`) e o sentido da roda do mouse (`mediaFrameWheel`, padrão `off`). Por padrão, após clicar em um vídeo ou animação, use `[` para voltar um quadro e `]` para avançar (`brackets`). As demais opções de teclado são `auto`, `shift`, `punctuation` e `off`.

Ao pedir um passo em vídeo local MP4, MKV ou WebM, o ArvoTsuki pode consultar o `ffprobe` para ler os tempos de apresentação próximos à posição atual. No caso de MKV convertido para reprodução, a consulta usa a cópia em uso. Os tempos ficam apenas em memória. Se a consulta estiver indisponível ou se o vídeo vier de um link direto, o passo é aproximado.

Por padrão, o vídeo do YouTube em reprodução permanece visível em um player flutuante quando se muda de aba. Minimizar a janela pausa o vídeo e mantém o player aberto. **Retomar o vídeo ao voltar à aba** vem desligada. Se ativada, permite retomar o vídeo interrompido pela minimização ou pela troca de aba com o player flutuante desativado. Pelo menos metade do player precisa estar visível.

O arquivo `preferences.json` registra qual cartão ficou expandido em cada nota. Ao reiniciar o aplicativo, ele reaparece pausado, com os controles disponíveis. **Recolher vídeo** guarda a escolha de mostrar a miniatura.

**Lembrar posição de leitura** vem ativada. O mesmo JSON registra as posições de rolagem vertical e horizontal por UUID da nota. Quando possível, registra também a posição do trecho visível no documento e a revisão do Markdown, para compensar mudanças de largura e carregamento de imagens. O editor prioriza o resultado ao abrir uma nota pela busca. Desativar a opção apaga do perfil as posições de leitura guardadas.
