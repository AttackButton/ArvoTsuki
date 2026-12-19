import { build } from 'esbuild'
import { buildOcr } from './build-ocr.mts'
import branding from '../config/branding.json' with { type: 'json' }
import { copyFile, readFile, writeFile } from 'node:fs/promises'
await build({
  entryPoints: ['electron/main.ts', 'electron/preload.ts', 'electron/pdf-export-worker.ts'],
  outdir: 'dist-electron',
  outExtension: { '.js': '.cjs' },
  format: 'cjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  external: ['electron'],
})
await build({
  entryPoints: ['electron/youtube-bridge.ts'],
  outfile: 'dist-electron/youtube-bridge.js',
  platform: 'browser',
  format: 'iife',
  bundle: true,
})
await buildOcr('dist-electron/ocr')
// Dependencies bundled into Main are outside Vite's renderer license report.
const licenses = [
  'parse5/LICENSE', 'entities/LICENSE', 'xmlchars/LICENSE', 'image-size/LICENSE', 'js-yaml/LICENSE',
  'pdf-lib/LICENSE.md', '@pdf-lib/standard-fonts/LICENSE.md', '@pdf-lib/upng/LICENSE',
  'pako/LICENSE', 'pdf-lib/node_modules/tslib/LICENSE.txt',
  'tesseract.js/LICENSE.md', 'tesseract.js-core/LICENSE', 'wasm-feature-detect/LICENSE',
  'regenerator-runtime/LICENSE', 'bmp-js/LICENSE', 'is-url/LICENSE-MIT',
]
const notices = await Promise.all(licenses.map(async path =>
  path.slice(0, path.lastIndexOf('/')).replace(/^.*node_modules\//, '') + '\n\n' +
    await readFile(new URL('../node_modules/' + path, import.meta.url), 'utf8'),
))
// The saxes npm distribution omits the license included in its source release.
notices.push('saxes\n\n' + await readFile(new URL('../build/saxes-LICENSE.txt', import.meta.url), 'utf8'))
notices.push(await readFile(new URL('../build/tesseract-core-NOTICES.txt', import.meta.url), 'utf8'))
notices.push('Tesseract OCR · tessdata_best (4.0.0_best_int) · @tesseract.js-data version 1.0.0\n' +
  'Bundled: por, eng. Optional downloads: spa, fra, deu, ita, jpn, chi_sim, hin.\n' +
  'https://github.com/naptha/tessdata · https://github.com/tesseract-ocr/tessdata_best\n' +
  'Apache License, Version 2.0 (see tesseract.js-core above)')
await writeFile(new URL('../dist-electron/THIRD_PARTY_LICENSES.txt', import.meta.url), notices.join('\n\n'))
await copyFile(new URL('../' + branding.icon, import.meta.url), new URL('../dist-electron/icon.png', import.meta.url))
