# <img src="build/icon.png" width="40" height="40" align="top" alt=""> ArvoTsuki

[Português](README.pt-BR.md) · [Build from source](#build-and-run) · [Your first note](docs/getting-started.md)

ArvoTsuki is a **note-taking app for Linux and Windows**. Write in a visual editor, drag a PDF into a note, and search your notebooks offline. Each note is saved as a Markdown file on your computer.

**Build from source.** ArvoTsuki is in development. There are no official binaries yet. We’ve tested the app on Linux x64. A clean install on Windows x64 still needs testing.

[![A physics notebook with a graph of a sine wave, two points on the curve, and a checklist for the experiment.](docs/media/notebook.png)](docs/media/notebook.png)

[Plot this wave in a note](docs/README.md#plot-the-wave) · [Full-size screenshot](docs/media/notebook.png)

## Build and run

Install **Node.js 24 LTS** (24.15.0 or later in the 24.x series) with **npm**. Clone this repository or choose **Code → Download ZIP** and extract it. Stay online through the first launch so npm and Electron can finish downloading what they need.

Already use ArvoTsuki? Close it first. The development build can open an [existing library](docs/your-files.md#where-your-notes-live) on this computer. To keep your notes separate, [start with a test library](docs/getting-started.md#use-a-test-library).

Open a terminal in the folder containing `package.json` and run these commands from a desktop session.

```sh
npm ci
npm run dev
```

The first command installs the dependencies. The second builds ArvoTsuki and opens a window. After you [write your first note](docs/getting-started.md) and close the app, use `npm start` to reopen your usual library. For a [test library](docs/getting-started.md#use-a-test-library), repeat the command that includes its folder.

To compile without launching the app, use `npm run build` after `npm ci`. You can also [make a Linux AppImage or Windows ZIP](CONTRIBUTING.md#building-a-package).

## Turn a reading list into a table

1. Open **ArvoTsuki examples → Templates → Sample list**.
2. Select **Before reading** and **After reading** along with their questions.
3. Choose **Edit → Convert to table…** and keep **One column per block** in the preview.
4. Click **Create copy**. The table appears below the original list.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/list-to-table.png">
  <img src="docs/media/list-to-table.gif" alt="The questions under Before reading and After reading become two columns in a new table.">
</picture>

[View the finished table](docs/media/list-to-table.png) · [Move a group of items](docs/README.md#move-a-group-of-items)

## Working with your notes

- **Read a PDF alongside your notes.** Highlight a passage and link back to it from your writing.
- **Search a scan.** English and Portuguese OCR are built in. Enable image or PDF search in **Tools → Preferences**. For a single image, right-click it and choose **Extract text from image…** to review the result.
- **Keep a copy.** Export Markdown and attachments to use them in another editor. To preserve your notebooks, version history, and PDF annotations, [back up the whole library](docs/your-files.md).
- **Get help offline.** Open **Tools → Quick guide**. The interface and guide are available in English, Brazilian Portuguese, Spanish, Simplified Chinese, Hindi, and Japanese. You can also [browse the guides](docs/README.md) here.

## Project

[What’s changed](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Contribute or report a bug](CONTRIBUTING.md) · [Report a security issue](SECURITY.md)

## Licenses

Open **Tools → About ArvoTsuki** to check the version, read both licenses offline and find the third-party credits.

The [software](LICENSING.md#software) is licensed under the [GNU AGPL v3 or later](LICENSE). The [original documentation](LICENSING.md#documentation) is available under [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt). These terms do not change the rights to your notes.

[Name and icon](TRADEMARKS.md) · [Third-party credits](THIRD_PARTY.md)
