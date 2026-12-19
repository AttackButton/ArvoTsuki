# Branding and compatibility

[Português (Brasil)](branding.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

ArvoTsuki is the default public name. Folio is the stable internal name. A build from this repository uses the same settings as a packaged build. The project and app both show the public name. These settings are independent of the builder’s home directory.

| File | Controls | When to edit |
| --- | --- | --- |
| [branding.json](../config/branding.json) | Public name, Linux command, and PNG icon path | Changing the branding |
| [identity.json](../config/identity.json) | Internal name, application ID, profile directory, protocol, and environment variable prefix | Creating an independent application |
| [compatibility.json](../config/compatibility.json) | Profile names, environment variables, and protocols recognized from earlier versions | Adding compatibility with another version |

The [name and icon policy](../TRADEMARKS.md) covers official builds, community packages, and forks. If you distribute your own build, tell users who maintains it and where to get help.

## Change the branding

For a change in appearance, edit only `config/branding.json`. To try a different name, keep the default icon while testing.

```json
{
  "displayName": "Local Notebook",
  "executableName": "local-notebook",
  "icon": "build/icon.png"
}
```

Use letters and numbers in the public name, with spaces or hyphens between words. The Linux command must start with a lowercase letter and can contain lowercase letters, digits, and hyphens. Keep the PNG at the specified path relative to the project root when building.

1. Run `npm run build` and `npm start` with a [temporary profile](storage.md#profile-locations). Check the window, icon, guide, preferences, and name in the [About dialog](manual.md#check-your-version). Use [`{app}`](languages.md#write-a-message) in translated strings.
2. Build the packages with `npm run package:linux` and `npm run package:win`. The [electron-builder configuration](../electron-builder.js) reads these settings when naming the AppImage, ZIP, executables, and Linux menu entry.
3. Before distributing a build, review existing shortcuts, the project page, separately published plugin examples, documentation, and screenshots. Building the app leaves those materials as written.

The sample notes belong to the library from the first launch. Changing the name leaves those notes and user content intact. Old names may still occur in compiled packages because the app recognizes earlier profiles and links.

## Keep existing libraries accessible

The application ID is `app.arvotsuki.folio`. New installations use the `folio-local` profile. The desktop app and command-line importer follow the same [profile lookup order](storage.md#profile-locations). Leave existing files in place. Separate libraries never merge automatically.

For new documents, use the link builders for [notes and notebooks](../src/shared/note-link.ts), [PDFs](../src/shared/pdf-link.ts), [tags](../src/shared/inline-tag.ts), and [projects](../src/shared/link-scheme.ts). They share the `folio-local://` protocol. Electron uses the private `folio-asset`, `folio-media`, and `folio-player` protocols during a session.

Keep [Markdown attributes and comments](markdown.md), built-in plugin IDs, and older preference keys stable. Changes to any of these require a separate compatibility review. Take a full backup before switching versions. Older builds may be unable to open the new profile or follow new links.

For an independent application, choose your own identifiers and review profile discovery and legacy variables before the first launch. Two builds with the same identity may open the same library.

## Check two builds

Keep the unpacked distributions in separate directories. On Linux, run the following command to test two local builds in sequence.

```sh
node scripts/check-branding.mjs release/linux-unpacked/arvotsuki /path/to/second/local-notebook "Local Notebook"
```

The first executable must match the branding in the repository. The test creates a temporary library, saves a note with a link, switches to the light theme, and expands Calendar. The second build reopens that library, checks the preferences, and edits the note. The first reads the result and compares the Markdown with the saved file. The test removes the temporary profile when it finishes. With only the first path, all three launches use the same executable.
