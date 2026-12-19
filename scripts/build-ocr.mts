import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'

// The Node worker resolves its WASM files relative to __dirname. Keep the
// three CPU variants and both offline languages beside it, including in ASAR.
export async function buildOcr(directory: string) {
  await build({
    entryPoints: ['electron/ocr-worker.ts'],
    outfile: join(directory, 'worker.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    bundle: true,
  })
  for (const variant of ['', '-simd', '-relaxedsimd']) {
    const file = 'tesseract-core' + variant + '-lstm.wasm'
    await copyFile(join('node_modules/tesseract.js-core', file), join(directory, file))
  }
  for (const code of ['por', 'eng']) {
    const file = code + '.traineddata.gz'
    await copyFile('node_modules/@tesseract.js-data/' + code + '/4.0.0_best_int/' + file, join(directory, file))
  }
}
