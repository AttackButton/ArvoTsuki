# <img src="build/icon.png" width="40" height="40" align="top" alt=""> ArvoTsuki

[Português (Brasil)](README.pt-BR.md) · [Documentation](#documentation) · [Build from source](#build-and-run) · [Roadmap](ROADMAP.md) · [Privacy](docs/your-files.md#privacy-and-network-access)

ArvoTsuki is a **note-taking app for Linux and Windows**. Read a PDF beside your notes, link a quote to its source, or plot a formula right in the editor.

Each note is a Markdown file on your computer. You can write, search and extract text from local images offline, without an account.

For now, you’ll need to [build ArvoTsuki from source](#build-and-run).

[![A physics note with a sine wave, two points on the curve, and sliders for amplitude and time.](docs/media/notebook.png)](docs/media/notebook.png)

## Documentation

- [First steps](docs/getting-started.md) — Write a note, add a picture and find the note again.
- [Illustrated guides](docs/README.md) — Move a group of items, turn a list into a table or [plot the wave above](docs/README.md#plot-the-wave).
- [User manual](docs/manual.md) — Cite a PDF, search scanned pages and read in [night mode](docs/manual.md#night-mode).
- [Your files](docs/your-files.md) — Back up your library, recover a note or [export Markdown and attachments](docs/manual.md#export-notes-for-another-app).

For offline help, open **Tools → Quick guide**. The guide and interface are available in English, Brazilian Portuguese, Spanish, Simplified Chinese, Hindi and Japanese.

## Build and run

Install **Node.js 24 LTS** (24.15.0 or later in the 24.x series) with **npm**. Clone the repository or choose **Code → Download ZIP** and extract the archive. We’ve tested these steps on Linux x64.

**Already using ArvoTsuki?** Close it first. The commands below can open your [existing library](docs/your-files.md#where-your-notes-live). To try the app without opening your notes, follow the [test profile instructions](docs/getting-started.md#use-a-test-library) instead.

Open a terminal in the folder containing `package.json`. Run these commands from a desktop session and stay online through the first launch.

```sh
npm ci
npm run dev
```

`npm ci` installs the dependencies. `npm run dev` builds and opens ArvoTsuki. Next time, use `npm start` to reopen your usual library.

To build without opening a window, run `npm run build` after `npm ci`. You can also [package a Linux AppImage or Windows ZIP](CONTRIBUTING.md#building-a-package).

## Roadmap and contributions

The [roadmap](ROADMAP.md) covers the first Linux and Windows packages and upcoming editor changes. See the [changelog](CHANGELOG.md) for what’s already available.

[Contribute or report a bug](CONTRIBUTING.md) · [Report a security issue](SECURITY.md)

## Licenses

The [software](LICENSING.md#software) is licensed under the [GNU AGPL v3 or later](LICENSE) and the [original documentation](LICENSING.md#documentation) under [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt). These terms do not change the rights to your notes.

Open **Tools → About ArvoTsuki** to check your version, read both licenses offline, and find the third-party credits.

[Name and icon](TRADEMARKS.md) · [Third-party credits](THIRD_PARTY.md)
