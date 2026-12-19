import { GlobalFonts, createCanvas } from '@napi-rs/canvas'
import { resolve } from 'node:path'

// PDF.js already ships this font. Pin both the language and the font so
// the same text fits on the same lines regardless of the system locale.
const font = resolve('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf')
if (!GlobalFonts.registerFromPath(font, 'FictionalPages')) throw Error('Missing PDF.js font')

function sheet(width: number, height: number, background = 'white') {
  const page = createCanvas(width, height)
  const ctx = page.getContext('2d')
  ctx.lang = 'pt-BR'
  ctx.fillStyle = background
  ctx.fillRect(0, 0, width, height)
  function text(x: number, y: number, value: string, size = 24, color = '#222222') {
    ctx.fillStyle = color
    ctx.font = size + 'px FictionalPages'
    ctx.fillText(value, x, y)
  }
  function line(x0: number, y0: number, x1: number, y1: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1)
  }
  function save(format?: 'jpeg' | 'webp') {
    return format ? page.encodeSync(format, 96) : page.encodeSync('png')
  }
  return { text, line, save }
}

export function sign() {
  const { text, save } = sheet(320, 80)
  text(28, 54, 'NOVA', 42)
  text(182, 54, 'LUA', 42)
  return save()
}

export function kiosk() {
  const { text, save } = sheet(880, 460, '#fdfdf9')
  text(34, 40, 'Agenda   Eventos   Mapas', 18)
  text(768, 40, 'Reservar', 18)
  text(34, 118, 'Museu do Vento', 34)
  text(34, 210, 'Oficina de pipas', 26)
  text(34, 260, 'As salas abrem no começo da tarde.', 17)
  text(34, 282, 'Cada visitante pode montar uma pipa', 17)
  text(34, 304, 'e pintar o papel com tinta natural.', 17)
  text(34, 400, 'Comprar ingresso', 21)
  text(590, 225, 'Jardim das nuvens', 22)
  return save('jpeg')
}

export function columns() {
  const { text, save } = sheet(960, 440)
  const rows = [
    ['Barcos de madeira', 'Navios de papel'],
    ['A madeira suporta o vento.', 'O papel permite dobras.'],
    ['Os remos ficam na praia.', 'As velas recebem cores.'],
  ]
  rows.forEach((row, i) => row.forEach((phrase, j) => text(40 + j * 500, 65 + i * 145, phrase, i ? 24 : 31)))
  return save()
}

export function ticket() {
  const { text, save } = sheet(560, 480)
  text(38, 60, 'BILHETERIA DO PARQUE', 30)
  const rows = [['Cinema', '18,50'], ['Teatro', '25,50'], ['Museu', '12,00'], ['TOTAL', '56,00']]
  rows.forEach(([show, price], i) => {
    text(38, 164 + i * 88, show, 26)
    text(435, 164 + i * 88, price, 26)
  })
  return save()
}

export function display() {
  const { text, save } = sheet(800, 390, '#1a2332')
  text(36, 55, 'Painel de sinais', 30, 'white')
  text(36, 128, 'Rádio central', 25, '#e0e2ee')
  text(36, 175, 'Antena externa', 21, '#9ba1b0')
  text(36, 243, 'Entrada de áudio', 21, '#888e96')
  text(36, 310, '240 Hz 1,25 m', 18, 'white')
  text(36, 348, '120 Hz 2,50 m', 18, 'white')
  text(660, 128, 'FM', 24, 'white')
  text(660, 244, 'USB', 24, 'white')
  return save()
}

export function flyer() {
  const { text, line, save } = sheet(720, 400)
  text(55, 60, 'Construção de um moinho', 29)
  text(55, 175, 'Ligar o motor ao eixo central.', 24)
  text(55, 315, 'Usar uma base de madeira.', 24)
  // Busy rectangles mimic the textured margin around isolated fragments.
  for (let i = 0; i < 80; i++) {
    const shade = ['#444444', '#aaaaaa', '#dedede', '#666666'][(i * 7) % 4]
    line(572 + i, 98 + (i % 13), 572 + i, 140 - (i % 9), shade)
    line(485 + i, 232 + (i % 8), 485 + i, 284 - (i % 5), shade)
  }
  return save()
}

export const report = [
  ['O farol da ilha recebe visitantes durante a estação das chuvas.',
   'No primeiro domingo de março, a equipe prepara uma coleção',
   'de mapas com as trilhas que ligam a vila ao antigo porto.',
   'Uma seta azul indica o caminho mais curto até a praça.',
   'O grupo segue pela rua das oficinas.'],
  ['Cada barco leva uma caixa de ferramentas para o cais.',
   'Perto da torre, um pequeno guindaste transporta as caixas',
   'até o alto da escada. Os faroleiros conferem as etiquetas',
   'e anotam os horários antes de guardar o material.'],
  ['Durante a manhã, as turmas visitam a sala das lentes e',
   'aprendem a medir a distância entre o foco da luz e o vidro.',
   'Depois, escolhem uma cor para a capa do guia de viagem.',
   'Um selo em forma de estrela marca a primeira visita.'],
  ['As janelas da sala de leitura recebem a luz do sol poente.',
   'Uma mesa redonda guarda um conjunto de cartas antigas.',
   'No centro de cada carta aparece uma rosa dos ventos.',
   'As crianças procuram a direção do vento nos desenhos.',
   'Os adultos observam a curva das ondas.'],
  ['Quando a maré baixa, o guia abre o portão do jardim.',
   'Ali, uma pequena ponte de pedra atravessa o riacho.',
   'Uma família de garças descansa entre os galhos da margem.',
   'O roteiro inclui uma pausa para desenhar a paisagem.'],
  ['Na biblioteca, a equipe prepara uma lista de livros sobre',
   'a vida nas ilhas e a construção dos primeiros barcos.',
   'A lista segue para a biblioteca da escola municipal.',
   'Os alunos levam uma folha de papel para as perguntas.'],
  ['Antes da volta, os visitantes sobem ao mirante da torre.',
   'A vista alcança o outro lado da baía e a faixa de areia.',
   'Duas canoas voltam devagar com as lanternas acesas.',
   'Uma faixa de nuvens anuncia o fim da tarde na vila.',
   'O sino da praça toca duas vezes.'],
  ['No outro dia, a escola abre uma pequena exposição.',
   'Na parede ficam os desenhos da ilha e os mapas.',
   'Ao final do corredor, uma mesa guarda o caderno de obser-',
   'vações.'],
]

export function lighthouse() {
  const { text, save } = sheet(453, 832, '#f4f2eb')
  let baseline = 24
  for (const paragraph of report) {
    for (const row of paragraph) {
      text(14, baseline, row, 15)
      baseline += 19
    }
    baseline += 20
  }
  return save()
}

function ruled(size: number, lines: string[]) {
  const width = size * 28
  const pitch = size * 2
  const height = pitch * (lines.length + 1)
  const { text, line, save } = sheet(width, height)
  for (let row = 0; row <= lines.length; row++) {
    const y = row * pitch + size
    line(0, y, width - 1, y, '#b7d1ed')
  }
  line(size * 2, 0, size * 2, height - 1, '#d0969d')
  lines.forEach((row, i) => {
    if (row) text(size * 3, (i + 1) * pitch + size / 2, row, size)
  })
  return save('webp')
}

export const fieldNotes = [
  'No viveiro crescem ervas e flores.',
  'A fonte fica atrás da oficina.',
  '',
  'Cada muda recebe uma etiqueta.',
  'Uma cor marca a data do plantio.',
  'As folhas novas indicam o ritmo.',
  '',
  'O jardim abre aos domingos.',
  'A entrada fica perto da estação.',
]

export const fieldPage = () => ruled(26, fieldNotes)

export const journal = (size: number) => ruled(size, [
  'A oficina fica à direita da ponte.',
  'A próxima sessão começa às oito.',
  '',
  'À tarde temos música ao vivo.',
  'Uma canção encerra o encontro.',
])

export const numbered = () => ruled(24, [
  '1. Separar as peças de metal',
  '2. Medir a largura da roda',
  '3. Ajustar os dentes da engrenagem',
  '4. Conferir o movimento do eixo',
])

export function notebook() {
  const { text, line, save } = sheet(970, 278)
  for (let y = 26; y < 278; y += 52) line(0, y, 969, y, '#cad9e7')
  const rows = [
    ['Grupo laranja', 'Grupo verde'],
    ['Ponte suspensa', 'Mundo marinho'],
    ['Aves aquáticas', 'Flores do cerrado'],
    ['Clima da serra', 'Pintura com argila'],
  ]
  rows.forEach((row, i) => row.forEach((phrase, j) => text(55 + j * 480, 62 + i * 52, phrase, 25)))
  return save()
}
