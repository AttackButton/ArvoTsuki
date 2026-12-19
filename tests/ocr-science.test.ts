// @vitest-environment node
import type { Symbol as Glyph, Page } from 'tesseract.js'
import { expect, it, vi } from 'vitest'
import { formulaLine, fractionBand, readFormula } from '../electron/ocr-formula'
import { figureCandidates, mixedSegments } from '../src/editor/image-text-figures'
import { validOcrRegions, type OcrRegion } from '../src/shared/ocr'
import { validOcrResult } from '../electron/image-ocr'

function glyph(text: string, x0: number, y0 = 5, y1 = 29) {
  return {text,bbox: {x0, x1:x0+12,y0,y1}} as Glyph
}

it('gera uma sugestão TeX somente a partir dos caracteres da imagem', () => {
  expect(formulaLine('E = mc²', [])).toBe('E = mc^{2}')
  expect(formulaLine('H₂O', [])).toBe('H_{2}O')
  expect(formulaLine('10⁻¹²', [])).toBe('10^{-12}')
  expect(formulaLine('α×β', [])).toBe('\\alpha \\times \\beta')
  expect(formulaLine('\\href{url}{x}', [])).toBe('')
  expect(formulaLine('123', [])).toBe('123')
  expect(formulaLine('x = ?', [])).toBe('')
})

it('usa o alinhamento de dígitos menores sem transformar coeficientes comuns', () => {
  expect(formulaLine('H2O',[glyph('H',0),glyph('2',14,21,36),glyph('O',28)])).toBe('H_{2}O')
  expect(formulaLine('mc2',[glyph('m',0),glyph('c',14),glyph('2',29,0,15)])).toBe('mc^{2}')
  expect(formulaLine('2H2O',[glyph('2',0),glyph('H',14),glyph('2',28),glyph('O',42)])).toBe('2H2O')
  expect(formulaLine('12',[glyph('1',0),glyph('2',13,15,36)])).toBe('12')
})

it('exige uma única barra isolada e duas leituras não vazias para a fração', async () => {
  const data = new Uint8Array(80*80).fill(255)
  for (const y of [12,52]) for (let row = y; row < y+14; row++) data.fill(0,row*80+32,row*80+40)
  const raster = {width:80, height:80,data}
  expect(fractionBand(raster)).toBeUndefined()
  data.fill(0,80*39+10,80*39+70)
  expect(fractionBand(raster)).toEqual({top:39,bottom:40})
  const recognized = (text:string) => ({blocks:[{paragraphs:[{lines:[{text,words:[]}]}]}]} as unknown as Page)
  const read = vi.fn().mockResolvedValueOnce(recognized('x+1')).mockResolvedValueOnce(recognized('2'))
  const box = {x:0,y:0,width:1,height:1}
  expect(await readFormula(raster,box,read)).toBe('\\frac{x+1}{2}')
  expect(await readFormula(raster,box,read.mockResolvedValue(recognized('')))).toBe('')
  data.fill(0,80*45+10,80*45+70)
  expect(fractionBand(raster)).toBeUndefined()
})

const region: OcrRegion = {kind:'preserve',x:.02,y:.4,width:.3,height:.15}
const word = {from:0,to:1,confidence:.9,x:.1,y:.1,width:.2,height:.05}

it('separa pedido de TeX, revisão confirmada e modelo de áreas por imagem', () => {
  const request = {...region,kind:'formula'}
  const confirmed = {...region,tex:'x=1'}
  expect(validOcrRegions([request])).toBe(true)
  expect(validOcrRegions([request,region])).toBe(false)
  expect(validOcrRegions([request],'review')).toBe(false)
  expect(validOcrRegions([confirmed],'review')).toBe(true)
  expect(validOcrRegions([confirmed],'template')).toBe(false)
  expect(validOcrRegions([{...confirmed,tex:'a'.repeat(2049)}])).toBe(false)
  for (const alternative of [null, {text:'a b',confidence:.9}, {text:'x',confidence:91}])
    expect(validOcrResult({text:'1',words:[{...word,alternative}]} as never)).toBe(false)
})

it('distribui objetos entre parágrafos na ordem de leitura, inclusive após correção', () => {
  const source = {text:'A\n\nB',words:[word,{...word,y:.7,from:3,to:4}]}
  expect(mixedSegments('Novo A\n\nB',source,[region])).toEqual([
    {text:'Novo A',line:0},region,{text:'B',line:2},
  ])
  expect(mixedSegments('',undefined,[region])).toEqual([region])
  const columns = {text:'A\n\nB',words:[word,{...word,x:.65,y:.1,from:3,to:4}]}
  expect(mixedSegments(columns.text,columns,[region])[1]).toBe(region)
})

it('propõe uma faixa sem texto reconhecido e respeita colunas vizinhas', () => {
  const data = new Uint8ClampedArray(200*100*4).fill(255)
  function mark(x:number, w:number) {
    for(let y=30;y<66;y++) for(let dx=x;dx<x+w;dx++) data.fill(0,(y*200+dx)*4,(y*200+dx)*4+3)
  }
  mark(20,64)
  expect(figureCandidates(data,200,100,{text:'',words:[]})).toHaveLength(1)
  mark(145,46)
  const areas = figureCandidates(data,200,100,{text:'x=1 ABC', words:[
    {...word,from:0,to:3,y:.35}, {...word,x:.72,from:4,to:7,y:.4},
  ]})
  expect(areas.every(a => a.width < .6)).toBe(true)
})
