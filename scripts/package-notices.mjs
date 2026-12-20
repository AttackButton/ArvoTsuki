import { statSync } from 'node:fs'

// Copy readable notices outside app.asar. Only listed files enter a package.
function notice(from, name = from) {
  const source = new URL('../' + from, import.meta.url)
  const file = statSync(source)
  if (!file.isFile() || !file.size) throw Error('Missing license or notice: ' + from)
  return { from, to: 'notices/' + name }
}

const pdf = [
  'cmaps/LICENSE', 'iccs/LICENSE',
  'standard_fonts/LICENSE_FOXIT', 'standard_fonts/LICENSE_LIBERATION',
  'wasm/LICENSE_JBIG2', 'wasm/LICENSE_OPENJPEG', 'wasm/LICENSE_PDFJS_JBIG2',
  'wasm/LICENSE_PDFJS_OPENJPEG', 'wasm/LICENSE_PDFJS_QCMS',
  'wasm/LICENSE_PDFJS_QUICKJS', 'wasm/LICENSE_QCMS', 'wasm/LICENSE_QUICKJS',
]
const credits = [
  'README.txt', 'KaTeX-OFL.txt', 'PDF-AFM-attribution.txt', 'Adobe-Core14-upstream.txt',
  'PDFjs-Brotli-MIT.txt', 'Emscripten-LICENSE.txt', 'musl-COPYRIGHT.txt',
  'compiler-rt-LICENSE.txt', 'libcxx-LICENSE.txt', 'libcxxabi-LICENSE.txt',
]
const linux = [
  'runtime-notices.txt', 'type2-runtime-LICENSE.txt', 'libfuse-LICENSE.txt',
  'SquashFuse-LICENSE.txt', 'mimalloc-LICENSE.txt', 'zlib-LICENSE.txt', 'zstd-LICENSE.txt',
  'libxss1-copyright.txt', 'libxtst6-copyright.txt', 'libappindicator3-1-copyright.txt',
  'libgconf-2-4-copyright.txt', 'libindicator3-7-copyright.txt', 'libnotify4-copyright.txt',
  'GPL-3.0-only.txt', 'LGPL-2.0-only.txt', 'LGPL-2.1-only.txt', 'LGPL-3.0-only.txt',
]

export const notices = [
  notice('LICENSE'),
  notice('LICENSES/CC-BY-SA-4.0.txt'),
  notice('LICENSING.md'),
  notice('TRADEMARKS.md'),
  notice('THIRD_PARTY.md'),
  notice('dist/THIRD_PARTY_LICENSES.md', 'renderer.md'),
  notice('dist-electron/THIRD_PARTY_LICENSES.txt', 'main.txt'),
  notice('dist/Inter-OFL.txt', 'Inter-OFL.txt'),
  notice('dist/quickjs-emscripten-core-LICENSE.txt', 'quickjs-emscripten-core.txt'),
  notice('dist/quickjs-singlefile-mjs-release-sync-LICENSE.txt', 'quickjs-singlefile.txt'),
  notice('node_modules/@jitl/quickjs-ffi-types/LICENSE', 'quickjs-ffi-types.txt'),
  notice('node_modules/pako/lib/zlib/README', 'pako-zlib.txt'),
  notice('node_modules/esbuild/LICENSE.md', 'esbuild.md'),
  notice('node_modules/rolldown/LICENSE', 'rolldown.txt'),
  notice('node_modules/vite/LICENSE.md', 'vite.md'),
  ...pdf.map(path => notice('dist/pdfjs/' + path, 'PDF-' + path.replace('/', '-') + '.txt')),
  ...credits.map(name => notice('build/notices/' + name, name)),
]

export const linuxNotices = [
  notice('node_modules/electron-builder/LICENSE', 'linux/AppRun-electron-builder.txt'),
  ...linux.map(name => notice('build/notices/linux/' + name, 'linux/' + name)),
]
