import { t } from '../../i18n'
import { PropertyMessage } from './PropertyMessage'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  AudioLines, BookOpen, Bookmark, BriefcaseBusiness, CalendarDays, Clock, Code, FileText, Flag, Folder,
  Globe, GraduationCap, Hash, Heart, Image, Link, MapPin, Pin, Sigma, SquareCheck, Star, Type, UserRound,
  Video, type LucideIcon,
} from 'lucide-react'
import { headerGlyphs, type HeaderGlyph } from '../../shared/headers'
import { materialGlyph, type PropertyField } from '../../shared/header-index'
import { Dialog } from '../../ui/Controls'

const icons: Record<HeaderGlyph, [LucideIcon, string]> = {
  text: [Type, t('Texto')], number: [Hash, t('Número')], date: [CalendarDays, t('Data')], checkbox: [SquareCheck, t('Caixa de seleção')],
  person: [UserRound, t('Pessoa')], book: [BookOpen, t('Livro')], star: [Star, t('Estrela')], pin: [Pin, t('Alfinete')],
  flag: [Flag, t('Bandeira')], folder: [Folder, t('Pasta')], clock: [Clock, t('glyph::Relógio')], link: [Link, t('Link')],
  image: [Image, t('Imagem')], video: [Video, t('Vídeo')], audio: [AudioLines, t('Áudio')], file: [FileText, t('Documento')],
  code: [Code, t('Código')], formula: [Sigma, t('Fórmula')], globe: [Globe, t('Globo')], heart: [Heart, t('Coração')],
  briefcase: [BriefcaseBusiness, t('Trabalho')], location: [MapPin, t('glyph::Local')], graduation: [GraduationCap, t('Estudos')],
  bookmark: [Bookmark, t('glyph::Marcador')],
}

export function PropertyGlyph({ glyph, size = 15 }: { glyph: HeaderGlyph; size?: number }) {
  const [Icon] = icons[glyph]
  return <Icon size={size} aria-hidden="true" />
}

export function glyphLabel(glyph: HeaderGlyph) {
  return icons[glyph][1]
}

export function GlyphPicker({ field, current, save, close }: {
  field: PropertyField; current?: HeaderGlyph; save(glyph: HeaderGlyph | null): Promise<void>; close(): void
}) {
  const [choice, setChoice] = useState(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const group = useRef<HTMLFieldSetElement>(null)
  useLayoutEffect(() => {
    group.current?.querySelector<HTMLInputElement>('input:checked')?.focus()
  }, [])
  async function apply() {
    if (busy) return
    setBusy(true)
    try {
      await save(choice ?? null)
      close()
    } catch (cause) {
      setError((cause as Error).message)
      setBusy(false)
    }
  }
  const cancel = () => { if (!busy) close() }
  function option(key?: HeaderGlyph) {
    const label = key ? glyphLabel(key) : t('Automático por tipo')
    return <label key={key ?? 'auto'} title={label}>
      <input type="radio" name="property-glyph" aria-label={label} checked={choice === key}
        onChange={() => setChoice(key)} />
      <PropertyGlyph glyph={key ?? materialGlyph(field)} size={18} />
      {!key && label}
    </label>
  }
  return <Dialog title={t('Escolher glifo')} close={cancel} dismissOnBackdrop>
    <p className="glyph-description"><PropertyMessage name={field.name} message={t('O glifo de {0} vale para todas as notas e modelos desta biblioteca.')} /></p>
    <fieldset ref={group} disabled={busy} className="property-glyphs" aria-label={t('Glifo da propriedade')}>
      {option()}
      {headerGlyphs.map(option)}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" onClick={cancel} disabled={busy}>{t('Cancelar')}</button>
      <button type="button" className="primary" onClick={apply} disabled={busy || current === choice}>{t('Aplicar')}</button>
    </div>
  </Dialog>
}
