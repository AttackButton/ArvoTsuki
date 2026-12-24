# Branding and application identity

[Português (Brasil)](branding.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

The display name is **ArvoTsuki**. The npm package and Linux command use `arvotsuki`. The installed app and source build share one identity.

| File | Controls | When to edit |
| --- | --- | --- |
| [branding.json](../config/branding.json) | Public name, Linux command, and PNG icon path | Changing the branding |
| [identity.json](../config/identity.json) | Application ID, Linux and Windows profile names, link protocol, environment variable prefix and internal Electron name | Creating an independent application |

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

The sample notes belong to the library from the first launch. Changing the branding preserves those notes and the user’s edits.

## Keep existing libraries accessible

The application ID is `app.arvotsuki.folio`. On Linux, `profileDirectory` sets the directory name to `arvotsuki` under each of the four XDG base directories. On Windows, `windowsProfileDirectory` selects `%APPDATA%\ArvoTsuki\`. The desktop app and command-line importer use the same [profile](storage.md#profile-locations). Neither searches for profiles under other names.

To test a build without opening your personal library, set `ARVOTSUKI_DATA_DIR` before running `npm run dev`. To test the language on first launch, also set `ARVOTSUKI_LANGUAGE`. See [Use a test library](getting-started.md#use-a-test-library).

Internal links use only `arvotsuki://`. Use the link builders for [notes and notebooks](../src/shared/note-link.ts), [PDFs](../src/shared/pdf-link.ts), [tags](../src/shared/inline-tag.ts) and [projects](../src/shared/link-scheme.ts). The `internalName` field keeps the value `folio` for Electron’s private resource protocols `folio-asset`, `folio-media` and `folio-player`.

Keep the [Markdown format’s](markdown.md) `data-notarium` and `data-notarium-*` attributes, `notarium:` comments, built-in plugin IDs and preference keys stable. Before you first launch an independent application, choose distinct identifiers and use a separate profile.

## Check two builds

Keep the unpacked distributions in separate directories. On Linux, run the following command to test two local builds in sequence.

```sh
node scripts/check-branding.mjs release/linux-unpacked/arvotsuki /path/to/second/local-notebook "Local Notebook"
```

The first executable must match the branding in the repository. The test creates a temporary library, saves a note with a link, switches to the light theme, and expands Calendar. The second build reopens that library, checks the preferences, and edits the note. The first reads the result and compares the Markdown with the saved file. The test removes the temporary profile when it finishes. With only the first path, all three launches use the same executable.
