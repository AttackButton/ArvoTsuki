# ArvoTsuki roadmap

You can [build ArvoTsuki from source](README.md#build-and-run) today. We plan to offer downloadable packages for Linux and Windows once we have checked installation, recovery and the files that ship with each build.

## Before the first public builds

- Test a new library, an upgrade, and recovery from a backup on clean Linux and Windows x64 installations. Check that notes, attachments, links, and PDF annotations survive the round trip.
- Test image and PDF search offline, with no separate OCR installation.
- Walk through the [first note](docs/getting-started.md) with a new reader and review the translations of the built-in guide.
- Check [third-party notices](THIRD_PARTY.md) and the corresponding source for every packaged component. Document where to get official builds, their checksums, source code and signing status.

## Next in the editor

Collapsing a heading already hides its section. We’d like to extend that to nested lists and selected paragraphs, and reveal a hidden result when you jump to it from search.

We’re also reviewing how attachments are stored. A notebook that travels to another computer should make it clear which files came with it and which still depend on the original folder.

## Further out

Community packages such as the AUR, macOS and ARM64 builds, and mobile access need separate testing. The first milestone is a desktop library you can use offline and restore on another computer.

[Project home](README.md) · [Contributing](CONTRIBUTING.md)
