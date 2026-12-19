# ArvoTsuki changes

## Unreleased

- Export your settings from **Tools → Preferences** or use `arvotsuki-settings.json` from a new library backup. Choose which groups to restore in this library or another one and review the changes before saving.
- Click the library name at the bottom of the sidebar to create, open or switch local libraries. Each keeps its own notes, preferences and backup settings.
- Open **Tools → About ArvoTsuki** to see the app version, credits and both project licenses offline.
- If your backup folder has moved, you can select its new location from the notice that appears when you open the app.
- Search results stay visible as you refine a phrase. Opening a match brings the text or object to the center of the note when there’s room to scroll.
- You can skip the confirmation when removing a single media item or document. ArvoTsuki still asks before removing several items or deleting text with them.
- Pick a language at the bottom of a code block to highlight its syntax offline. **Copy** puts the entire snippet on the clipboard, including indentation and blank lines.
- If a backup fails, you can keep writing. Use the notice to try again, switch folders and start a new backup, or dismiss it with **Later**.
- Open **Library backup** from **Preferences** or the **File** menu. ArvoTsuki asks before turning off automatic backups and remembers up to three recent folders for each library. You can clear the list without deleting any backups.
- Backup settings stay locked during a copy. ArvoTsuki checks the destination again before reporting that a backup finished.
- Open **Resize** from the selection count next to the tabs to adjust several objects without scrolling back to them.
- When resizing images on lines with different indents, you can give them the same width in pixels or let each image follow its own line width.
- Added English and Brazilian Portuguese guides for building the app, finding a note, and recovering files. The user manual and reference guides are available in [English](docs/manual.md) and [Brazilian Portuguese](docs/manual.pt-BR.md), with an index by task.
- Added short demonstrations of [turning a list into a table](README.md#turn-a-reading-list-into-a-table) and [moving a group of items](docs/README.md#move-a-group-of-items).

## Development build 0.21.1

- The image and PDF previews keep verse and stanza breaks in more cases. You can restore line breaks that OCR joined without scanning again.
- Paragraph reconstruction handles more words split at the end of a line.
- Canceling a queued OCR request no longer waits for the active scan to finish.

See [Testing OCR](docs/ocr.md) for the cases covered by the automated checks.
