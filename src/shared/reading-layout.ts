export const readingLayout = {
  lineHeight: { min: 1.2, max: 2.4, step: 0.01, initial: 1.6 },
  pageWidth: { min: 320, max: 1600, step: 1, initial: 700 },
  pageZoom: { min: 50, max: 200, step: 10, initial: 100 },
} as const

export type ReadingSetting = keyof typeof readingLayout

export interface PageLayout {
  pageAlignment: 'left' | 'center' | 'right'
  /** Retained while the note uses full or automatic width. */
  pageWidth: number
  pageWidthMode: 'fixed' | 'full' | 'auto'
}

export function pageLayoutFor(prefs: PageLayout & { pageLayoutOverrides: Record<string, PageLayout> }, id?: string): PageLayout {
  const { pageAlignment, pageWidth, pageWidthMode } = (id && prefs.pageLayoutOverrides[id]) || prefs
  return { pageAlignment, pageWidth, pageWidthMode }
}

export function clampPageWidth(pixels: number) {
  const { min, max } = readingLayout.pageWidth
  return Math.max(min, Math.min(max, Math.round(pixels)))
}

// 600 CSS pixels at the default 12 pt. Zoom scales both the paper and its
// text, so it must not be factored into this limit a second time.
export function automaticPageWidth(fontSize: number) {
  return clampPageWidth(600 * fontSize / 12)
}

export function pageWidthCSS(layout: PageLayout, fontSize: number) {
  if (layout.pageWidthMode === 'full') return '100%'
  return (layout.pageWidthMode === 'auto' ? automaticPageWidth(fontSize) : layout.pageWidth) + 'px'
}
