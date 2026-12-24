import { readFile, readdir } from 'node:fs/promises'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import branding from './config/branding.json' with { type: 'json' }
import identity from './config/identity.json' with { type: 'json' }

// The name also appears in HTML, Markdown and native filenames. Keep the
// executable and icon local and valid on both supported platforms.
if (!/^[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+)*$/u.test(branding.displayName) ||
    !/^[a-z][a-z0-9-]*$/.test(branding.executableName) ||
    !/^(?:[\w-]+\/)+[\w-]+\.png$/.test(branding.icon))
  throw Error('Confira o nome, o executável e o caminho do ícone em config/branding.json.')
if (!/^[a-z][a-z0-9-]+$/.test(identity.protocol) ||
    !/^[a-z][a-z0-9-]+$/.test(identity.profileDirectory) ||
    !/^[a-z][a-z0-9-]+$/i.test(identity.windowsProfileDirectory) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(identity.windowsProfileDirectory) ||
    !/^[A-Z][A-Z0-9_]+$/.test(identity.environmentPrefix) ||
    !/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)+$/.test(identity.applicationId))
  throw Error('Identidade técnica inválida em config/identity.json.')

export default defineConfig({
  base: './',
  resolve: { alias: { '@product-icon': fileURLToPath(new URL(branding.icon, import.meta.url)) } },
  worker: { format: 'es' },
  plugins: [
    react(),
    {
      name: 'product-branding',
      transformIndexHtml: {
        order: 'pre',
        handler: html => html.replace('__PRODUCT_NAME__', branding.displayName)
          .replace('__PRODUCT_ICON__', './' + branding.icon),
      },
    },
    {
      name: 'pdf-reader-assets',
      async generateBundle() {
        const base = new URL('./node_modules/pdfjs-dist/', import.meta.url)
        for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
          for (const name of await readdir(new URL(dir + '/', base))) {
            // The reader uses the JavaScript image decoders and leaves PDF scripting disabled.
            if (dir === 'wasm' && !name.endsWith('_nowasm_fallback.js') && !name.startsWith('LICENSE')) continue
            const path = dir + '/' + name
            this.emitFile({ type: 'asset', fileName: 'pdfjs/' + path, source: await readFile(new URL(path, base)) })
          }
        }
      },
    },
    {
      name: 'extra-licenses',
      async generateBundle() {
        // The CSS asset is outside Vite's JavaScript dependency license report.
        const source = await readFile(
          new URL('./node_modules/@fontsource-variable/inter/LICENSE', import.meta.url),
          'utf8',
        )
        this.emitFile({ type: 'asset', fileName: 'Inter-OFL.txt', source })
        // Vite's main chunk report does not include dependencies of the plugin worker.
        for (const name of ['quickjs-emscripten-core', '@jitl/quickjs-singlefile-mjs-release-sync']) {
          const license = new URL('./node_modules/' + name + '/LICENSE', import.meta.url)
          this.emitFile({ type: 'asset', fileName: name.split('/').pop() + '-LICENSE.txt', source: await readFile(license) })
        }
      },
    },
  ],
  build: {
    license: { fileName: 'THIRD_PARTY_LICENSES.md' },
    // CSP only permits local font files, including the smaller KaTeX faces.
    assetsInlineLimit: file => /\.woff2?$|\.ttf$/i.test(file) ? false : undefined,
  },
})
