import type { EmbedPreferences, Preferences } from './api'

export function embedPreferences(
  prefs: Pick<Preferences, keyof EmbedPreferences | 'pageEmbedOverrides'>,
  pageId: string,
): EmbedPreferences {
  const overrides = prefs.pageEmbedOverrides[pageId]
  return {
    pasteWebsiteCards: overrides?.pasteWebsiteCards ?? prefs.pasteWebsiteCards,
    pastePdfCards: overrides?.pastePdfCards ?? prefs.pastePdfCards,
  }
}
