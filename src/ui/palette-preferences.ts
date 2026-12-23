import { t } from '../i18n'
import type { Preferences } from '../shared/api'
import { defaultFileAssociations } from '../shared/file-associations'
import { markdownKeys, markdownShortcuts } from '../shared/markdown-typing'

// Each result opens the existing preference filter. Share the visible labels
// with the form so a renamed control still leads to the right setting.
function setting(label: string, keywords?: string, query = label) {
  return { label, keywords, query }
}

const versionKeywords = t('histórico de versões por nota versão local')
const splitKeywords = t('split dividir aba divisão notas painéis')
const mediaKeywords = t('imagem imagens GIF vídeo áudio YouTube PDF site anexo objeto')
export const tagStyleOptions = [
  ['neutral', t('Fundo neutro')],
  ['colored', t('Fundo colorido')],
  ['outlined', t('Fundo colorido com contorno')],
] as const
export const leadingSpaceOptions = [
  ['preventHeadingLeadingSpaces', t('Títulos')],
  ['preventBulletLeadingSpaces', t('Itens com bullets')],
  ['preventNumberLeadingSpaces', t('Itens com numeração')],
] as const

export const preferenceFields = {
  language: setting(t('Idioma da interface'), 'idioma language idioma de la interfaz 语言 भाषा 言語 日本語 tradução'),
  pageAlignment: setting(t('Posição da nota'), t('alinhamento centralizada esquerda direita')),
  showPageOutline: setting(t('Mostrar contorno da nota no editor'), t('bordas página')),
  showHeadingFoldControls: setting(t('Expandir ou recolher títulos'), 'setas hierarquia recolhimento headings'),
  showListFoldControls: setting(t('Expandir ou recolher listas e trechos'), 'setas hierarquia recolhimento recuos parágrafos lists paragraphs'),
  foldControlsOnHover: setting(t('Mostrar as setas de recolhimento ao passar o mouse'), 'recolher hierarquia hover'),
  showMoveHandles: setting(t('Mostrar alças para mover blocos na nota'), t('arrastar mouse mover recuar seleção imagens mídias tabelas')),
  showTableExpandButtons: setting(t('Mostrar botões para adicionar linhas e colunas'), t('tabela tabelas inserir expandir célula')),
  confirmMediaDeletion: setting(t('Confirmar remoção de mídias e documentos'), mediaKeywords),
  confirmSingleMediaDeletion: setting(t('Confirmar também a remoção de um único item'), mediaKeywords),
  confirmTableDeletion: setting(t('Confirmar exclusão de tabelas, linhas e colunas com conteúdo'), t('célula')),
  enableFootnotes: setting(t('Ativar notas de rodapé'), t('footnote footnotes')),
  enableMath: setting(t('Ativar fórmulas matemáticas nas notas'), t('TeX LaTeX KaTeX equações gráficos')),
  lineHeight: setting(t('Espaçamento entre linhas'), t('altura entrelinha')),
  pageWidth: setting(t('Largura do texto'), t('largura da nota página leitura equilibrada ampla total automática personalizada')),
  rememberReadingPosition: setting(t('Lembrar posição de leitura'), t('rolagem retomar')),
  nightMode: setting(t('Ativar modo noturno'), t('night mode leitura noturna fundo escuro contraste'), t('Modo noturno')),
  nightScope: setting(t('Onde aplicar o modo noturno'), t('modo noturno night mode documentos leitor lateral')),
  nightPreserveImages: setting(t('Preservar imagens'), t('modo noturno night mode cores originais fotos miniaturas')),
  nightMonochrome: setting(t('Preto e branco'), t('modo noturno night mode monocromático tons de cinza')),
  restoreTabsOnStartup: setting(t('Reabrir as abas da última sessão ao iniciar'), t('restaurar automaticamente inicialização')),
  showTabCount: setting(t('Contador de abas abertas'), t('quantidade número contagem')),
  splitColors: setting(t('Destacar as divisões e suas abas com cores'), splitKeywords, t('Divisões de notas')),
  splitFirstColor: setting(t('Cor da primeira divisão'), splitKeywords),
  splitGlyphs: setting(t('Mostrar ícones e números nas abas divididas'), splitKeywords),
  showSelectionIndicator: setting(t('Mostrar indicador de seleção'), t('contador contagem imagens mídias')),
  autoHideLibraryScrollbars: setting(t('Ocultar automaticamente as barras do painel de cadernos'), t('painel esquerdo árvore biblioteca favoritos rolagem scrollbar')),
  autoHideHorizontalScrollbars: setting(t('Ocultar automaticamente as barras horizontais'), t('rolagem scrollbar')),
  typedTags: setting(t('Ao digitar #tag'), t('hashtag digitação # etiquetas cabeçalho tags')),
  showTagCounts: setting(t('Mostrar contagem de notas nas tags'), t('etiquetas contador quantidade')),
  tagStyle: setting(t('Estilo das tags'), [t('Aparência'), ...tagStyleOptions.map(([, label]) => label)].join(' ')),
  linkNoteFolder: setting(t('Destino das notas de links pendentes'), t('pasta caderno padrão destino criar notas links pendentes')),
  linkSuggestionsExplicit: setting(t('Sugerir links ao digitar [['), t('autocomplete autocompletar wikilinks')),
  linkSuggestionsProse: setting(t('Sugerir notas e cadernos durante a escrita'), t('autocomplete autocompletar prosa links')),
  reviewLinksOnRename: setting(t('Revisar links após renomear'), t('atualizar nomes título alias renomeação')),
  showLinkCounts: setting(t('Mostrar contagem de links'), t('citações contador')),
  linkCountMode: setting(t('Contagem exibida'), t('quem cita este destino total biblioteca links')),
  autoLinkWebUrls: setting(t('Converter endereços da web em links automaticamente'), t('URL URLs http:// https:// www. autolink digitar colar')),
  openLinksOnClick: setting(t('Abrir links da nota com um clique')),
  confirmExternalLinks: setting(t('Pedir confirmação antes de abrir links externos'), t('navegador e-mail aplicativo endereço sair')),
  linkColors: setting(t('Cores dos links'), t('tema internos externos'), t('cores links')),
  highlightCurrentPage: setting(t('Destacar a nota atual na árvore de cadernos')),
  showCurrentPageIcon: setting(t('Mostrar o símbolo ◉ na nota aberta'), t('pin ícone indicador marcador painel esquerdo')),
  treeIconStyle: setting(t('Ícones da biblioteca'), t('pastas cadernos')),
  showPagePath: setting(t('Mostrar o caminho da nota na biblioteca'), t('cabeçalho')),
  pageDateFormat: setting(t('Formato da data da nota'), t('relógio hora regional dia mês ano cabeçalho')),
  includePageDateInMarkdown: setting(t('Incluir a data de criação no arquivo Markdown')),
  listFormat: setting(t('Personalizar Numeração'), t('listas bullets recuos modelos marcadores sequência')),
  listMarkersByLevel: setting(t('Usar marcadores por nível de recuo'), t('listas bullets numeração recuo modelo')),
  autoRenumberFollowing: setting(t('Atualizar a numeração dos itens seguintes'), t('renumerar automaticamente lista contagem')),
  leadingSpaces: setting(t('Impedir espaços no início do texto'), leadingSpaceOptions.map(([, label]) => label).join(' ')),
  taskMarkerReplacement: setting(t('Substituir pela caixa de tarefa'), t('bullets numerais')),
  taskCheckboxPosition: setting(t('Posição da caixa de tarefa'), t('antes depois marcador')),
  taskCheckboxShape: setting(t('Formato da caixa de tarefa'), t('tarefas quadrado circular círculo redondo')),
  showSelectedImageInfo: setting(t('Mostrar informações da imagem selecionada'), t('legenda descrição propriedades resolução largura altura pixels')),
  showOpenMediaInDefaultApp: setting(t('Mostrar “Abrir no aplicativo padrão” no menu de mídias e documentos')),
  localAnimationMode: setting(t('GIFs e WebPs anexados'), t('animação reprodução automática')),
  webAnimationMode: setting(t('Links diretos de imagens'), t('GIF WebP PNG JPEG animação reprodução automática')),
  enableImageOCR: setting(t('Reconhecer texto de imagens neste dispositivo (OCR)'), t('Tesseract extrair copiar pesquisar')),
  autoImageOCR: setting(t('Processar novas imagens automaticamente'), 'OCR'),
  enablePdfOCR: setting(t('Buscar texto em PDFs digitalizados'), 'OCR'),
  ocrLanguages: setting(t('Idiomas do OCR'), 'Tesseract.js'),
  includeImageSourceLink: setting(t('Colar o endereço da web abaixo da imagem')),
  pasteYoutubeCards: setting(t('Mostrar miniatura ao colar links do YouTube')),
  fetchYoutubeTitleOnInsert: setting(t('Buscar o título no YouTube ao inserir um vídeo'), 'Shorts'),
  includeYoutubeSourceLink: setting(t('Mostrar o endereço abaixo do vídeo do YouTube')),
  keepPdfOpen: setting(t('Manter PDFs abertos'), t('mudar aba')),
  keepWebsiteOpen: setting(t('Manter sites abertos'), t('mudar aba')),
  keepVideoPlaying: setting(t('Continuar reproduzindo vídeos (MP4, MKV e outros)'), t('mudar aba')),
  keepYoutubePlaying: setting(t('Continuar o YouTube em um player flutuante'), t('mudar aba')),
  keepAnimationPlaying: setting(t('Continuar GIFs e WebPs animados'), t('mudar aba')),
  playAnimationsOnOpen: setting(t('Reproduzir todos os GIFs ao abrir a nota'), t('webp animações')),
  rememberMediaSpeed: setting(t('Lembrar a velocidade de cada mídia'), 'YouTube GIF WebP MP4 MKV'),
  mediaFrameKeys: setting(t('Teclas para mudar de quadro')),
  mediaFrameWheel: setting(t('Roda do mouse quadro a quadro')),
  resumeYoutubeOnReturn: setting(t('Retomar o vídeo ao voltar à aba'), 'YouTube'),
  localMediaMode: setting(t('Áudio e vídeo anexados'), t('reprodução automática')),
  webMediaMode: setting(t('Links diretos de áudio e vídeo'), t('reprodução automática')),
  showLocalVideoThumbnails: setting(t('Mostrar miniaturas de vídeos anexados')),
  showWebVideoThumbnails: setting(t('Carregar miniaturas de vídeos por link')),
  pasteWebsiteCards: setting(t('Incorporar sites ao colar links'), t('web navegador')),
  pastePdfCards: setting(t('Incorporar PDFs ao colar links')),
  previewPdf: setting(t('Permitir abrir PDF dentro da nota'), t('prévia documentos')),
  pdfColors: setting(t('Cores do marca-texto de PDF')),
  pdfConfirmDelete: setting(t('Confirmar exclusão de marcações no PDF')),
  pdfSelectionLinks: setting(t('Permitir criar links ao selecionar texto'), 'PDF'),
  pdfResume: setting(t('Retomar PDF na última página lida')),
  pdfExpand: setting(t('Abrir PDFs ocupando toda a nota')),
  previewMarkdown: setting(t('Permitir abrir Markdown dentro da nota'), t('prévia documentos')),
  previewText: setting(t('Permitir abrir TXT dentro da nota'), t('prévia documentos')),
  fileAssociations: setting(t('Arquivos e anexos'),
    [t('associações extensões importar copiar vincular arquivos externos'), ...Object.keys(defaultFileAssociations())].join(' .')),
  storageIndicators: setting(t('Indicadores de armazenamento'), t('ícones glifos localização cópias biblioteca internet')),
  previewAseprite: setting(t('Mostrar prévia dos arquivos do Aseprite'), 'ase aseprite pixel art'),
  enableConversationImport: setting(t('Importar conversas salvas em HTML')),
  downloadConversationImages: setting(t('Baixar imagens externas ao importar HTML'), 'conversas'),
  markdownTyping: setting(t('Markdown ao digitar'), markdownKeys.map(key => markdownShortcuts[key][0]).join(' ')),
  fontFamily: setting(t('Fonte padrão'), t('família tipografia')),
  fontSize: setting(t('Tamanho padrão da fonte'), t('letra tipografia')),
  showActionNotices: setting(t('Mostrar avisos de ações da biblioteca')),
  versionHistoryEnabled: setting(t('Salvar versões automáticas das notas'), versionKeywords + ' ' + t('revisão revisões'), t('Histórico de versões')),
  versionIntervalMinutes: setting(t('Intervalo entre versões automáticas'), versionKeywords + ' ' + t('frequência minutos')),
  versionRetentionDays: setting(t('Prazo das versões automáticas'), versionKeywords + ' ' + t('retenção dias expiração')),
  versionStorageMB: setting(t('Espaço para o histórico de versões'), versionKeywords + ' ' + t('limite biblioteca armazenamento MB disco')),
  backupSetupReminder: setting(t('Lembrar de configurar o backup'), t('escolher pasta destino cópia de segurança')),
  backupSetupMonths: setting(t('Intervalo do lembrete de configuração'), t('backup frequência')),
  backupDriveReminder: setting(t('Sugerir outra unidade para o backup'), t('disco HD SSD drive')),
  backupDriveMonths: setting(t('Intervalo do lembrete de outra unidade'), t('backup frequência')),
  confirmMoveMultiple: setting(t('Pedir confirmação ao mover vários itens')),
  useTrash: setting(t('Enviar itens excluídos para a lixeira'), t('exclusão apagar remover')),
  confirmTrash: setting(t('Pedir confirmação ao enviar para a lixeira'), t('cadernos notas')),
}

export const palettePreferences = Object.values(preferenceFields)

export const nightScopeLabels: Record<Preferences['nightScope'], string> = {
  all: t('Notas e PDFs'),
  pdf: t('Somente PDFs'),
  notes: t('Somente notas'),
}
export const nightScopes = Object.keys(nightScopeLabels) as Preferences['nightScope'][]

export const nightOptions = [
  { key: 'nightPreserveImages', label: preferenceFields.nightPreserveImages.label,
    hint: t('Mantém as cores das imagens nas notas e nos PDFs. Desmarque para escurecer páginas digitalizadas.') },
  { key: 'nightMonochrome', label: preferenceFields.nightMonochrome.label,
    hint: t('Exibe o conteúdo em tons de cinza, exceto as imagens preservadas.') },
] as const
