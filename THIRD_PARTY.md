# Third-party materials

ArvoTsuki includes software, fonts, and language data from other projects. Each keeps its own copyright notices and license. The [project licenses](LICENSING.md) apply to ArvoTsuki’s original work.

## Where to find the notices

In a packaged Linux or Windows build, look in `resources/notices/`. Start with `README.txt`, `renderer.md` and `main.txt`. Electron’s `LICENSE.electron.txt` and Chromium’s `LICENSES.chromium.html` accompany the executable. The latter includes the FFmpeg notices.

When building from source, `package-lock.json` records dependency versions. The build generates `dist/THIRD_PARTY_LICENSES.md` and `dist-electron/THIRD_PARTY_LICENSES.txt`. The packaging list in `scripts/package-notices.mjs` combines these with individual notices from installed packages and `build/notices/`.

## Components with separate terms

- **Icons and fonts.** [Lucide](https://lucide.dev/license) includes work from Feather. Keep both the ISC and MIT notices. Inter and the KaTeX fonts have separate SIL Open Font License notices.
- **PDFs.** PDF.js ships character maps, color profiles, fonts and WebAssembly modules. Keep their individual notices, including the GPLv2 terms and specific exceptions for Liberation Sans 1.07.4. The Adobe Core 14 metrics have a separate attribution.
- **Text recognition.** Tesseract.js and its core include Apache-2.0 notices. The English and Portuguese data packages list MIT in their npm metadata. The [model repository](https://github.com/naptha/tessdata/blob/806cd9adc8c6e8abc11c782db1818c990576bebc/LICENSE) publishes Apache-2.0 terms for the [model set](https://github.com/naptha/tessdata/tree/806cd9adc8c6e8abc11c782db1818c990576bebc/4.0.0_best_int). Preserve those notices for the weights, including optional downloads.
- **Runtime and packaging.** The distribution includes separate notices for QuickJS, its bindings, compression code and WebAssembly support libraries. AppImage builds also carry launcher and system library notices under `linux/`.

## Night mode demonstration

The [night mode example](docs/manual.md#night-mode) uses material from the U.S. Fish and Wildlife Service (USFWS).

- The note shows [Northern cardinal](https://www.fws.gov/media/northern-cardinal-6), a public domain photograph by Dr. Thomas G. Barnes / USFWS.
- The PDF reader shows part of page 7 of the [Blackwater NWR Bird Checklist](https://www.fws.gov/media/blackwater-nwr-bird-checklist) by Thomas J. Miller. The checklist credits the indigo bunting photograph to USFWS.

## Redistributing a build

Keep the notices with the exact versions you ship. Check the source and relinking requirements for the libraries, fonts and runtime in each package. Where required, supply their corresponding source, patches and build instructions alongside the application source. Recheck the files when changing a dependency, platform or packager.
