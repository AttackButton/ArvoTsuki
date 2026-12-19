# Testing OCR

[Português (Brasil)](ocr.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

Follow the [build requirements](../README.md#build-and-run) and run `npm ci` from the repository root. The recognition tests run offline with the same Tesseract.js engine and English and Portuguese models as the desktop app. The first desktop test run may need an internet connection to download Electron.

## Recognition and layout

Run `npm run test:ocr`. The [page generator](../tests/synthetic/ocr-unit/pages.ts) draws the text in memory using a font that ships with PDF.js. The inputs include a dark background, a ruled notebook, a receipt and a passage with eight paragraphs on 35 lines. The tests check how the engine groups lines, rejoins words split at the margin and locates text on the page.

For a recognition failure, compare the words and their coordinates with the lines in the generator. If the words are right but the reading order is wrong, check the [layout tests](../tests/ocr-layout.test.ts). Some checks supply word boxes directly so they can reproduce ambiguous readings consistently.

## In the app

Run `npm run test:e2e -- ocr`. This builds the app and opens Electron with disposable profiles. The [image and PDF tests](../tests/e2e/ocr-local.spec.ts) draw signs, scan selected areas and create a PDF with a scanned page. The [review tests](../tests/e2e/ocr-proofreading.spec.ts) and [output tests](../tests/e2e/ocr-output.spec.ts) also use controlled examples to check corrections, formatting and insertion into a note.

When adding a case, describe the layout with a few invented lines. Generate the input in memory or in the temporary profile. Keep scans, screenshots, personal documents and test output out of commits.

[Contributor guide](../CONTRIBUTING.md) · [Copy text from a picture](README.md#copy-text-from-a-picture)
