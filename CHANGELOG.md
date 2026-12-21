# ArvoTsuki changes

## 0.22.0-rc.1

- Use **File → Restore backup** to preview a complete backup and open an independent library. You can also review and apply just its settings. Choosing the backup or its `pages/` folder while importing notes or opening a library takes you to the same preview.
- Select a formula with one click and press **Enter** to edit it. Use its menu to switch between an inline formula and a block.
- Press **Home** and switch notes in the tree. The cursor stays at the start when you return. Moving right and back over the first letter of a heading also keeps the cursor where you put it.
- When you choose **Resume in note** for a YouTube video, the other tab’s floating player closes before playback starts. This prevents a brief overlap in audio.
- When you switch libraries, the current window stays visible while the next library loads. The new window opens in the same place and keeps its size and maximized state.
- Follow a PDF citation from a separate pane and use **Back to source note** to return to the citation without losing your place in the PDF. **Cited by** also uses the open references pane.
- Click a GIF or animated WebP to select it, then use **Tab** and **Shift+Tab** to change its line’s indent. When you reach the image from a playback control using the keyboard, the same keys continue moving focus between controls.
- In **Open media**, choose **Resume in note** to return to a suspended YouTube video or a paused video or animation that needs its own tab. Clicking the title keeps the item paused.
- GIFs and animated WebPs now keep their current frame when you switch tabs with playback across tabs turned off.
- Drag the video timeline to seek without moving the card. Dragging from text above or below the player still selects the video along with the surrounding lines.
- Select text in a PDF and choose **Copy** from the right-click menu, including in full screen. Opening the PDF or clicking inside it clears the note’s selection around the card.
- After clicking a video’s thumbnail, play button or picture, press `[` or `]` to pause and step one frame in either direction.
- **Back to source note** stays in place when you switch tabs. Double-clicking a tab to reveal its note in the sidebar no longer moves the close button under your pointer.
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
- Added short demonstrations of [turning a list into a table](docs/README.md#turn-a-list-into-a-table) and [moving a group of items](docs/README.md#move-a-group-of-items).

## Development build 0.21.1

- The image and PDF previews keep verse and stanza breaks in more cases. You can restore line breaks that OCR joined without scanning again.
- Paragraph reconstruction handles more words split at the end of a line.
- Canceling a queued OCR request no longer waits for the active scan to finish.

See [Testing OCR](docs/ocr.md) for the cases covered by the automated checks.
