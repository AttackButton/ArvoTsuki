# <img src="build/icon.png" width="40" height="40" align="top" alt=""> ArvoTsuki

[Português (Brasil)](README.pt-BR.md) · [First steps](docs/getting-started.md) · [User manual](docs/manual.md) · [Privacy](docs/your-files.md#privacy-and-network-access)

ArvoTsuki is a **note-taking app for Linux and Windows**. Read a PDF beside your notes, link a quote to its source, or plot a formula right in the editor.

Each note is a Markdown file on your computer. You can write, search and extract text from local images offline, without an account.

Official binaries aren’t available yet. You can [build ArvoTsuki from source](#build-and-run).

[![A physics note with a sine wave, two points on the curve, and sliders for amplitude and time.](docs/media/notebook.png)](docs/media/notebook.png)

[Plot this wave](docs/README.md#plot-the-wave) · [Full-size screenshot](docs/media/notebook.png)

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

## Turn a reading list into a table

Your first library includes a reading guide. Here’s how to put its questions side by side using the English examples.

1. Open **ArvoTsuki examples → Templates → Sample list**.
2. Select **Before reading** and **After reading**, including the questions under both headings.
3. Choose **Edit → Convert to table…** and keep **One column per block** selected in the preview.
4. Click **Create copy**. The new table appears below the list, leaving the original in place.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/list-to-table.png">
  <img src="docs/media/list-to-table.gif" alt="The questions appear in two columns headed Before reading and After reading, with the original list above the table.">
</picture>

[Finished table](docs/media/list-to-table.png) · [Move a group of items](docs/README.md#move-a-group-of-items)

## Working with your notes

- **[Cite a PDF](docs/manual.md#cite-a-passage-and-return-to-it).** Turn on **Create link** in the reader, then highlight a passage. Click the citation in your note to jump back to the passage.
- **[Search images and scanned PDFs](docs/manual.md#search-images-and-pdfs).** Open **Tools → Preferences → Text recognition (OCR)** and choose what to search. English and Portuguese are built in. To [review a single scan](docs/manual.md#recognize-text-in-an-image), right-click the image and choose **Extract text from image…** in the menu.
- **[Back up your library](docs/your-files.md#back-up-your-library).** A backup keeps your notebooks, attachments, version history, and PDF annotations together. To use your notes in another editor, [export Markdown and attachments](docs/manual.md#export-notes-for-another-app).
- **[Browse the guides](docs/README.md).** For offline help, open **Tools → Quick guide**. Both the guide and the interface are available in English, Brazilian Portuguese, Spanish, Simplified Chinese, Hindi, and Japanese.

## Project

[What’s changed](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Contribute or report a bug](CONTRIBUTING.md) · [Report a security issue](SECURITY.md)

## Licenses

The [software](LICENSING.md#software) is licensed under the [GNU AGPL v3 or later](LICENSE) and the [original documentation](LICENSING.md#documentation) under [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt). These terms do not change the rights to your notes.

Open **Tools → About ArvoTsuki** to check your version, read both licenses offline, and find the third-party credits.

[Name and icon](TRADEMARKS.md) · [Third-party credits](THIRD_PARTY.md)
