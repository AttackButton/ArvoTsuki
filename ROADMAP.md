# ArvoTsuki roadmap

You can [try the 0.22.0-rc.2 pre-release](README.md#install-and-update) on Linux and Windows x64 or [build ArvoTsuki from source](README.md#build-and-run).

## Testing priorities

- Test a new library, an upgrade, and recovery from a backup on clean Linux and Windows x64 installations. Check that notes, attachments, links, and PDF annotations survive the round trip.
- Test image and PDF search offline, with no separate OCR installation.
- Walk through the [first note](docs/getting-started.md) with a new reader and review the translations of the built-in guide.
- Check [third-party notices](THIRD_PARTY.md) and the corresponding source for every packaged component. Document where to get official builds, their checksums, source code and signing status.

## Attachments

We’re reviewing how attachments are stored. A notebook that travels to another computer should make it clear which files came with it and which still depend on the original folder.

## Further out

Community packages such as the AUR, macOS and ARM64 builds, and mobile access need separate testing. The first milestone is a desktop library you can use offline and restore on another computer.

[Project home](README.md) · [Contributing](CONTRIBUTING.md)
