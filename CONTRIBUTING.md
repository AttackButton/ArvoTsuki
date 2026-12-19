# Working on ArvoTsuki

A short example is often the most useful contribution. If a list loses its indentation, for instance, show the two or three lines you started with, the keys you pressed, and what you expected to see.

## Report a problem

Use a fresh library and made-up content if you can. Include your operating system, the version shown in **Tools → About ArvoTsuki** or the source commit, and the steps that reproduce the problem. For a translation, mention the interface language and where you saw the text.

Please keep personal notes, backups, and library databases out of public reports. For a potential vulnerability, follow the [private reporting instructions](SECURITY.md).

## Use a test library

For a library you can reopen across sessions, follow the [first note guide](docs/getting-started.md#use-a-test-library).

To reproduce a bug in a fresh temporary folder, check the [build requirements](README.md#build-and-run) and run `npm ci` once from the repository root. Close ArvoTsuki, open a new terminal in the project folder and use one of the examples below.

**Linux**

```sh
if profile=$(mktemp -d); then
  export FOLIO_LOCAL_DATA_DIR="$profile"
  npm run dev
fi
```

**Windows (PowerShell)**

```powershell
$profilePath = Join-Path ([System.IO.Path]::GetTempPath()) ([System.Guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $profilePath -ErrorAction Stop | ForEach-Object {
  $env:FOLIO_LOCAL_DATA_DIR = $_.FullName
  npm run dev
}
```

If creating the folder fails, stop and check the error before launching the app. After a successful first launch, use `npm start` in the same terminal to reopen the test library without rebuilding. After source changes, use `npm run dev` again. Close the app and the terminal when you’re done. The folder stays on disk until you remove it or your system clears temporary files.

## Find your way around

| If you’re changing… | Start with… |
| --- | --- |
| A menu, dialog, or preference | [React components](src/ui/) and [translations](src/i18n/) |
| Editing, shortcuts, or Markdown | [Editor](src/editor/), [list commands](src/editor/lists.ts), and [keyboard shortcuts](src/editor/shortcuts.ts) |
| Saving, recovering, or opening files | [Electron main process](electron/), [preload](electron/preload.ts), and [typed API](src/shared/api.ts) |
| Recognition of scanned text | [OCR engine](electron/ocr-engine.ts) and [sample cases](docs/ocr.md) |

For translations, use the [language guide](docs/languages.md) and check the result in the running app. For extensions, the [plugin guide](docs/plugins.md) includes a local example.

## Check your change

The tests create their own sample documents. For audio and video tests, put FFmpeg and ffprobe on your PATH. Use a build with the lavfi input, AAC, MPEG-4, libx264 (including High 10), libmp3lame, libopus, and libvpx-vp9. Frame timing checks use ffprobe’s `fd` protocol. You can build the app and run [the OCR tests](docs/ocr.md) without these media tools.

Run `npm test` for the unit tests. Run `npm run test:e2e` to check types, build the application, and exercise it in Electron with isolated profiles. Desktop tests run headless on Linux and use a graphical session on Windows. For OCR changes, `npm run test:ocr` checks the recognition engine and layout. Run `npm run test:e2e -- ocr` to exercise the previews in Electron.

If you change how notes are saved, reopen a note written by an earlier build and check that editing, saving, and reopening preserve its content and attachments. Keep any real library out of this test.

In a pull request, explain the problem, show how to reproduce it, and mention which checks you ran. A cropped screenshot is useful for a visible change.

English is the default for the [manual](docs/manual.md) and [guides](docs/README.md). When the steps change, update the matching `.pt-BR.md` page too. To contribute another language, use the same filenames with your language code before `.md`, link the translations to one another, and check the section links in each language.

## What happens to your contribution

You keep the rights to your work. By submitting original work for inclusion, you agree to share it under the [license for that part of the project](LICENSING.md). Code, tests, interface translations and code examples use AGPL-3.0-or-later. Guides, their translations and original documentation illustrations use CC BY-SA 4.0.

Only submit work you have the right to share. If you bring in a library, font, model, or artwork, include its source, version, license, required notices and any changes you made. Tell us how you created new artwork. Use fictional examples that can be recreated from source. Leave personal files and test captures out of the repository.

## Building a package

After `npm ci`, run the command for your platform from the repository root.

| Platform | Command | Output in `release/` |
| --- | --- | --- |
| Linux x64 | `npm run package:linux` | AppImage |
| Windows x64 | `npm run package:win` | ZIP containing the app folder |

Each command builds the app before packaging it. On Linux, mark the AppImage as executable. On Windows, extract the entire ZIP and open `ArvoTsuki.exe`. The Windows build is currently unsigned.

If you distribute a build, review the [name and icon policy](TRADEMARKS.md) and [third-party notices](THIRD_PARTY.md). Check that the source, build instructions and notices match the files you ship.

[Back to ArvoTsuki](README.md) · [Documentation](docs/README.md)
