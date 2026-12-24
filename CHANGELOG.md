# ArvoTsuki changes

## 0.22.0-rc.3

[Download RC3](https://github.com/AttackButton/ArvoTsuki/releases/tag/v0.22.0-rc.3) for Linux and Windows x64. Both packages are unsigned.

**Profile and link changes.** Back up your libraries and close RC2 before opening RC3. RC3 uses the XDG directories named `arvotsuki` on Linux and `%APPDATA%\ArvoTsuki\` on Windows. It leaves the `folio-local` profile in place and does not migrate it. New internal links use `arvotsuki://`. Old `folio-local://` links no longer open. A folder already at the new location can be reused. To try RC3 independently, [choose an empty test profile](docs/getting-started.md#use-a-test-library) with `ARVOTSUKI_DATA_DIR`.

- From a PDF card, find other occurrences of that reading and jump to the right note and card. You can also find where the same image, audio or video appears. Independent copies keep their own counts.
- In an embedded Markdown file, follow a section link with **Ctrl+click**, then return to the paragraph where you started. Right-click a heading and choose **Copy section link** to add it to a table of contents. This also works with accented headings.
- Edit Markdown in full screen, or choose **Fill note area** to keep the sidebar, tabs and other notes visible. **Esc** closes a local search first and then returns you to the previous view.
- Review time bookmarks in local media and return to a bookmarked frame in an animated image.
- The **Text color** and **Highlighter** buttons and arrows are disabled when only objects are selected. With text and objects selected together, color and highlighting apply only to the text.
- Right-click text in a note to find **Copy**, **Paste**, and **Paste options** together. Cells and objects keep their specialized commands. In read-only mode with no selection, **Copy** now uses the line or cell you right-clicked.
- Switching notes with **Ctrl+Tab** or the curved arrow keeps the formatting and tab controls steady while the next note loads. The toolbar then reflects that note’s selection and reading mode.
- You can use **Ctrl+Tab** or the curved arrow immediately after restarting when both of your last two notes reopen in the same library. **Back** and **Forward** still follow the current session.
- Adding or deleting lines above a YouTube video now preserves playback, including the exact position of a paused video.
- The curved arrow beside the tabs now switches between your last two notes, just like **Ctrl+Tab**. Hover over it to see the destination and your shortcut. To revisit the link or PDF citation that brought you to the current note, choose **Recently visited tabs → Return to source passage** or find the command in the command palette.
- The white progress line in video players now ends at the center of the playback handle at any note zoom level. Buffered video appears in a dimmer shade of gray.
- The **Trash** icon in the sidebar changes when it contains items. The number beside it counts all notes and notebooks, including nested items.
- Pending links now have a larger icon with two separated chain links. Click it to review the note’s title and destination before creating it. To skip future prompts, select **Don’t ask again** and choose **Create and open**. You can turn confirmation back on in **Tools → Preferences → Links**.
- Linked Markdown cards and the editor window show a green circled check when the text matches the original. A green message shows when ArvoTsuki last applied an external edit. In the card, click the underlined message to jump to the first visible change and briefly highlight the line.
- **Current note** also finds text in open Markdown and PDF cards. Use the card’s magnifying glass or press **Ctrl+F** inside it to search just that file. **Esc** resumes the note search where you left off. The Markdown editor also supports search in **Visual**, **Source** and **Side by side** modes.
- Open Markdown cards and the editor window follow changes saved to linked files by other apps. If you also have edits, ArvoTsuki protects your text and checks again when the file changes or the app regains focus.
- Press **Alt+↑** or **Alt+↓** in a Markdown file to move the current line or a selection of lines. In the visual editor, list items move with their children. The note keeps its own shortcuts and undo history.
- Edit Markdown directly in the card with its own toolbar, selection and undo history. Library copies save automatically. Linked files keep a local draft until you choose **Save original** or press **Ctrl+S**. In **Documents in notes**, you can turn on autosaving to linked originals or start cards in reading mode.
- Choose **Edit** for a separate window with **Visual**, **Source** and **Side by side** modes and an explicit **Save** action. **Convert to note** opens the current text, including unsaved edits, in an independent note below the current one. **Show in folder** is also available on linked file properties and in the linked Markdown editor.
- **Insert files…** starts with **Copy to library** each time. Choose **Link to original** to keep this batch outside the library, or **Use rules by extension** to apply your saved preferences. The dialog warns when only the link will be backed up.
- Only headings can collapse, including headings with list markers. When you open older notes, ordinary list items and paragraphs stay visible. Existing paragraph group identifiers are preserved.

## 0.22.0-rc.2

[Download and verify the pre-release](https://github.com/AttackButton/ArvoTsuki/releases/tag/v0.22.0-rc.2) for Linux and Windows x64. Both packages are unsigned.

**Known issues on Windows.** With the same YouTube video open in two tabs, **Resume in note** can return to the saved position but leave the video loading without sound. Minimizing the window with automatic resume off can collapse the floating player.

- Press **F2** right after clicking a note in the tree to rename it, even when the editor automatically restores the cursor or text selection.
- Drop anywhere along the bottom edge of an open notebook’s header to insert before its first item. If scrolling has hidden the start, this edge adds items at the end, like the highlighted center. To drop after the notebook, use the top edge of the next item at the same level or collapse the notebook and use its bottom edge. Choose **Show in tree** in the notification beside the sidebar to find the moved items without switching notes.
- Drag a note or notebook toward the top or bottom of the sidebar to scroll. Continue up to the menu bar or down to the status bar to scroll faster. Return to the tree to drop the item. Nested lists pause before scrolling the enclosing list at a shared edge. Scrollbars stay visible and the mouse wheel takes priority.
- Right-click a heading to expand or collapse its subheadings at every level, including in read-only mode. Other sections keep their fold settings.
- Drag a collapsed section, an object or a selection into the free space at the bottom of a note. Dropping adds only the missing lines. **Alt+↓** adds one blank line per step past the last line.
- Select across collapsed sections with **Shift+arrow keys** or the mouse in either direction. Copying a whole collapsed heading includes all hidden lines. You can edit part of the heading without opening the section.
- Indented headings align with body text at the same level after a paste or a move with the drag handle.

- Keep writing between collapsed headings. Trailing blank lines stay editable, and new text stays visible until you expand and collapse the section again. **Enter** at either end of a collapsed heading inserts a line above or below the section. Drag in either direction to select and move a section without opening it.

- The toolbar can collapse or expand every heading in the current note or just one level. Adjusting a heading inside a collapsed section leaves its parent closed.

- On an empty line, **Ctrl+V** adds the destination indent to each line of a copied or cut outline. Automatic markers adjust to their new levels. Manual marker choices stay in place. To keep the original layout, right-click and choose **Paste options → Paste as copied**.

- Fold arrows stay under the pointer when you collapse or expand a section, even near the end of a note.
- Right-click a heading to see its level at the top of the note menu, including in read-only mode.
- After **Enter** on an indented list item, **Tab** advances one level and **Shift+Tab** returns to the previous level. The marker preview stays aligned with the text you type.
- Heading numbers align to the left. Heading arrows share a column at the left margin, even in nested lists.
- Collapsing a heading stops at the next heading of equal or higher rank, with or without a list marker. Adding, changing or removing a marker keeps the section collapsed.
- **Preferences** now has separate controls for headings (on by default) and lists and passages (off by default). Expanded sections show their arrows on hover or keyboard focus by default. Collapsed sections keep their arrows visible.

- **Tools → Get YouTube titles…** finds older cards with generic captions, including Shorts. Select the videos to look up, then review and edit each title before saving. You can undo the batch. Custom titles and read-only notes are skipped.
- New links without a title get one lookup per video on insertion. You can disable this under **Preferences → Images and videos**. Long titles fit on one line and stay searchable in full, including offline.

- Choose **⋯ → Edit title…** on a YouTube card, including Shorts. Type a name or get a suggestion from YouTube before saving. Titles are searchable offline and editing keeps the current playback position. You can also look up a title when inserting a card.
- **Ctrl+T** selects a line, then its branch or section. **Ctrl+C** copies and **Ctrl+X** cuts a collapsed section without opening it. Pasting preserves nested folds within a note and across notes.
- When you select a whole collapsed heading or include hidden lines, typing reveals the content and inserts text before the original. **Ctrl+Z** undoes the insertion. **Delete**, **Backspace** and paste first reveal the content and keep the selection. Repeat the command to apply it.
- Move a collapsed heading one visible line at a time with **Alt+↑**, **Alt+↓** or the move handle. The preview shows two orange guides and counts only visible lines. You can drop a section between paragraphs or blank lines and expand it there.
- Collapsed lists and passages move as a group even with **Include subitems** off. **Tab** and **Alt+→** check the space for the visible line and count hidden descendants toward the 16-level limit.
- Removing a bullet or number with the list button, shortcut or context menu preserves the paragraph or heading style and restores its original indent. Subitems and neighboring items stay in their columns. At the start of a paragraph, **Backspace** still removes the marker first and reduces the indent one step at a time.
- At the start of a heading, **Backspace** removes any number or bullet first, keeping the heading style and text in place. Press it again, or once on a heading without a marker, to edit the level as in `##Plan`. **Space** confirms and **Esc** or **Ctrl+Z** cancels the preview. Removing the last `#` switches to a paragraph before further presses reduce the indent or join lines. Applying a style directly keeps the list marker.
- List markers scale with headings and return to normal size with **Paragraph**. Numbers align with the first line’s baseline and bullets center on its capital letters. Markers also center vertically beside standalone images, video, audio and file cards, and formulas.
- When **Delete** joins a heading to text above it, the merged line keeps the upper line’s style and marker. Bold and italic words keep their formatting. Deleting an empty line above a marked item still preserves the item’s marker.
- Choose **Tools → Preferences → Prevent leading spaces** for headings, bulleted items and numbered items independently. All three options are off by default. Once enabled, they affect only lines you create or edit. Other lines keep their original spacing.
- Select two or more consecutive paragraphs and choose **Edit → Make passage collapsible**, even without indentation. The first paragraph stays visible when collapsed. Reopening the note restores each passage’s state, and **Ctrl+F** reveals hidden matches.
- Collapse a bulleted or numbered list item with the arrow beside its marker. Reopening a note preserves numbering and collapsed branches. Find expands the path to a match.

- Link suggestions now open by default when you type `[[`. Suggestions during ordinary typing are off by default. Saved preferences are preserved.
- Ctrl+End now places the caret before you type, even just after a reload. It respects collapsed sections and reaches the bottom-right cell when a note ends with a table.
- Ctrl+Home now keeps the caret at the start of the note even immediately after returning from a link or switching tabs. Typing there no longer changes text at the previous caret position.
- At either end of a sidebar list, the next wheel turn scrolls the notebook under the pointer or the nearest enclosing list with room left. Reversing the wheel immediately follows the pointer, even while a notebook is moving past it.
- Trash and the backup preview now show both the number of groups and the total number of items, including the contents of deleted notebooks. Restore backup opens the library’s configured backup folder when available.
- Automatic backups now save playback positions in all open tabs before checking for changes, including when a backup is overdue at startup.
- Manual backups now save playback progress in open tabs after you confirm the destination. If a position cannot be saved, you can retry without replacing the last complete backup.
- Opening a second card for the same local video or audio in a note now resumes where the first player paused. Independent copies keep their own progress.
- Resuming YouTube in another note stops the previous player while the video loads. Open media now shows loading and muted states. If playback is blocked or stops advancing, retry from the same position in the card or in Open media.
- Minimizing ArvoTsuki pauses YouTube. When you restore the window, the video waits for you to press play unless automatic resume is on.
- Reopening a note or switching tabs keeps your place inside a video thumbnail as the previews load. Cancelling a window close also restores the passage you were reading.
- Drag adjacent PDFs, images and videos together after selecting them with **Ctrl+click**. If you skip a line, the handle explains how to move just the selected lines or the whole range. Clearing the selection also clears the outlines on moved cards.
- PDF citations follow a card when you move it to another note. If the PDF is missing from all active notes or the saved location is gone, the citation shows why it is unavailable. Pasting the card or undoing the change restores the link.
- Text typed into a new heading above existing content now survives editing, folding the section and reopening the note.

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
