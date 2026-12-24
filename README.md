# <img src="build/icon.png" width="40" height="40" align="top" alt=""> ArvoTsuki

[Português (Brasil)](README.pt-BR.md) · [Documentation](#documentation) · [Build from source](#build-and-run) · [Roadmap](ROADMAP.md) · [Privacy](docs/your-files.md#privacy-and-network-access)

ArvoTsuki is a **note-taking app for Linux and Windows**. Read a PDF beside your notes, link a quote to its source, or plot a formula right in the editor.

Each note is a Markdown file on your computer. You can write, search and extract text from local images offline, without an account.

**[Download the 0.22.0-rc.3 pre-release](https://github.com/AttackButton/ArvoTsuki/releases/tag/v0.22.0-rc.3)** · [Check and open the package](#install-and-update) · [Coming from RC2?](docs/your-files.md#before-you-open-rc3)

[![A physics note with a sine wave, two points on the curve, and sliders for amplitude and time.](docs/media/notebook.png)](docs/media/notebook.png)

## Install and update

> [!IMPORTANT]
> **RC3 is a fresh start.** It doesn’t search for or migrate earlier profiles. Your RC2 files stay in place. Links starting with `folio-local://` won’t open. New internal links use `arvotsuki://`.
>
> [Back up each library](docs/your-files.md#back-up-your-library), keep the originals and close RC2. [Test RC3 in a separate profile](docs/getting-started.md#use-a-test-library) before opening any existing library. This is especially important if you already use `%APPDATA%\ArvoTsuki\` on Windows.

From the [release page](https://github.com/AttackButton/ArvoTsuki/releases/tag/v0.22.0-rc.3), download the package for your system and `SHA256SUMS.txt`. Both packages are unsigned. In the download folder, run the command below. Compare all 64 characters of the SHA-256 checksum with the entry for your file, ignoring case. If they differ, don’t open the package.

| System | Check the download | Open the app |
| --- | --- | --- |
| Linux x64 | `sha256sum ArvoTsuki-0.22.0-rc.3.AppImage` | In the AppImage properties, allow it to run as a program, then open it. |
| Windows x64 (PowerShell) | `(Get-FileHash .\ArvoTsuki-0.22.0-rc.3-windows-x64.zip -Algorithm SHA256).Hash` | Extract the entire ZIP into a new folder and open `ArvoTsuki.exe` there. |

**To uninstall**, close the app and delete only the AppImage or the extracted program folder. Leave your [profile and libraries](docs/your-files.md#where-your-notes-live) and your backups in place.

**YouTube on Windows.** When the same video is open in two tabs, resuming it in the other tab can leave it loading without sound. Minimizing the window with automatic resume off can collapse the floating player. [Playback controls](docs/manual.md#youtube-and-media-playback)

## Documentation

- [First steps](docs/getting-started.md) — Write a note, add a picture and find the note again.
- [Illustrated guides](docs/README.md) — Move a group of items, turn a list into a table or [plot the wave above](docs/README.md#plot-the-wave).
- [User manual](docs/manual.md) — [Edit Markdown in a card](docs/manual.md#edit-a-markdown-file), [find other notes with the same PDF](docs/manual.md#find-other-cards-for-the-same-pdf) or read in [night mode](docs/manual.md#night-mode).
- [Your files](docs/your-files.md) — Back up your library, recover a note or [export Markdown and attachments](docs/manual.md#export-notes-for-another-app).

For offline help, open **Tools → Quick guide**. The guide and interface are available in English, Brazilian Portuguese, Spanish, Simplified Chinese, Hindi and Japanese.

## Build and run

Install **Node.js 24 LTS** (24.15.0 or later in the 24.x series) with **npm**. Clone the repository or choose **Code → Download ZIP** and extract the archive. We’ve tested these steps on Linux x64.

Close ArvoTsuki first. By default, `npm run dev` and `npm start` use the installed app’s [profile](docs/your-files.md#where-your-notes-live). To keep your notes separate, [set up a test profile](docs/getting-started.md#use-a-test-library).

Open a terminal in the folder containing `package.json`. Run these commands from a desktop session and stay online through the first launch.

```sh
npm ci
npm run dev
```

`npm ci` installs the dependencies. `npm run dev` builds and opens ArvoTsuki. Next time, use `npm start` to reopen your usual library.

To build without opening a window, run `npm run build` after `npm ci`. You can also [package a Linux AppImage or Windows ZIP](CONTRIBUTING.md#building-a-package).

## Roadmap and contributions

See the [roadmap](ROADMAP.md) for current priorities and the [changelog](CHANGELOG.md) for what’s in this release.

[Contribute or report a bug](CONTRIBUTING.md) · [Report a security issue](SECURITY.md)

## Licenses

The [software](LICENSING.md#software) is licensed under the [GNU AGPL v3 or later](LICENSE) and the [original documentation](LICENSING.md#documentation) under [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt). These terms do not change the rights to your notes.

Open **Tools → About ArvoTsuki** to check your version, read both licenses offline, and find the third-party credits.

[Name and icon](TRADEMARKS.md) · [Third-party credits](THIRD_PARTY.md)
