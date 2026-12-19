import type { Locator } from '@playwright/test'

// Continuous viewing pre-renders neighboring pages. Assertions about a jump,
// selection or restored position must not match an offscreen neighbor.
export const currentPdfPage = (reader: Locator) => reader.locator('.document-pdf-page[data-current]')
