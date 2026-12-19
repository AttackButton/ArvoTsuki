import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { expect, type Page } from '@playwright/test'

export async function prepareMixedPdf(page: Page, dataDir: string, extraText?: string, caption?: string) {
  const png = (text: string) => page.evaluate(text => {
    const canvas = document.createElement('canvas')
    canvas.width = 1000
    canvas.height = 440
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#111'
    ctx.font = 'bold 72px sans-serif'
    ctx.fillText(text, 180, 220)
    return canvas.toDataURL()
  }, text)
  const pdf = await PDFDocument.create()
  const image = await pdf.embedPng(await png('AUTO LAYOUT'))
  pdf.addPage([500, 250]).drawText('Camada digital', { x: 50, y: 125, size: 20 })
  const mixed = pdf.addPage([500, 250])
  mixed.drawImage(image, { x: 0, y: 30, width: 500, height: 220 })
  mixed.drawText('Rodape', { x: 225, y: 10, size: 12 })
  if (extraText) {
    const extra = await pdf.embedPng(await png(extraText))
    const sheet = pdf.addPage([500, caption ? 320 : 220])
    sheet.drawImage(extra, { x: 0, y: caption ? 100 : 0, width: 500, height: 220 })
    if (caption) sheet.drawText(caption, { x: 80, y: 60, size: 16 })
  }
  const path = join(dataDir, 'misto.pdf')
  const original = await pdf.save()
  await writeFile(path, original)
  const state = await page.evaluate(async path => {
    const api = window.desktop
    const { src } = await api.importMedia(path)
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ enablePdfOCR: true, enableImageOCR: false })
    const figure = '<figure data-notarium="document"><a href="' + src + '">Misto.pdf</a></figure>'
    await api.savePage(id, figure, (await api.readPage(id)).revision)
    return { id, src, snapshot: await api.readPage(id) }
  }, path)
  await page.reload()
  return async function verifyOriginal() {
    expect(await page.evaluate(id => window.desktop.readPage(id), state.id)).toEqual(state.snapshot)
    const digest = await page.evaluate(async src => {
      const file = await window.desktop.readDocument(src, crypto.randomUUID())
      if (file.format === 'pdf') return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', file.bytes)))
    }, state.src)
    expect(digest).toEqual(Array.from(createHash('sha256').update(original).digest()))
  }
}
