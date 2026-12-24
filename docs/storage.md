# Architecture and local storage

[Português (Brasil)](storage.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

The Electron main process keeps one library open at a time in the local profile. If you launch ArvoTsuki again, Electron’s single-instance lock brings the existing window to the front. The renderer edits notes in memory through the TypeScript interface in `src/shared/api.ts`. The preload script exposes these operations through `contextBridge`. Only the main window at the app’s local URL can call the IPC channels. The window runs in a sandbox with context isolation enabled and Node integration disabled.

## Profile locations

Each operating system account has its own profile. The installed app, source build and command-line importer use the same [configuration](../config/identity.json). ArvoTsuki uses the locations below without searching for earlier profile folders.

**RC2 profiles stay in place.** Only `ARVOTSUKI_DATA_DIR` and `ARVOTSUKI_LANGUAGE` control the explicit profile and initial language. Update any launch scripts before testing. See [Before you open RC3](your-files.md#before-you-open-rc3).

**Linux.** The original library defaults to `~/.local/share/arvotsuki/libraries/original/`. Each XDG variable sets the corresponding base directory when its value is an absolute path. Empty and relative values leave the default in place.

| Purpose | Default directory | Base variable | Contents |
| --- | --- | --- | --- |
| Data | `~/.local/share/arvotsuki/` | `XDG_DATA_HOME` | `libraries/`, `library-catalog.json`, `markdown-drafts/` and `markdown-recovery/` |
| Configuration | `~/.config/arvotsuki/` | `XDG_CONFIG_HOME` | Electron’s `userData` and backup schedules in `backups/<key>/backup-location.json` |
| State | `~/.local/state/arvotsuki/` | `XDG_STATE_HOME` | Chromium sessions in `chromium/`, logs in `logs/`, crash reports in `Crashpad/` and reminders in `reminders/<key>/backup-notice.json` |
| Cache | `~/.cache/arvotsuki/` | `XDG_CACHE_HOME` | Per-library OCR and code caches in `libraries/<id>/ocr-cache/` and `libraries/<id>/code/` |

Preferences and state such as open tabs and reading positions stay with each library so a full restore can recover them. The key for schedules and reminders identifies the managed library folder, including the original. External libraries keep both files in their own root directory. Chromium sessions can contain persistent data and internal caches.

**Windows.** The original library lives at the root of the profile in `%APPDATA%\ArvoTsuki\`. This folder contains `library.sqlite`, `pages\` and `assets\`.

**Explicit profile.** Set `ARVOTSUKI_DATA_DIR` to select a single folder with the original library at its root. This overrides the default paths, including the XDG directories on Linux. To test with `npm run dev`, use an [empty temporary folder](../CONTRIBUTING.md#use-a-test-library).

To open another library, choose **File → Libraries → Open library…** and select the folder containing `library.sqlite`. If the database is missing, restore a full backup to recover the notebook hierarchy.

## Multiple libraries in one profile

The original library stays in place. Libraries created with the [library switcher](manual.md#switch-libraries) start empty and use the current language. Each occupies its own folder under `libraries/` in the data directory or in a location you choose. Each has its own notes, preferences, attachments, search index, OCR data, plugins and backup schedule.

The profile’s `library-catalog.json` records display names, absolute paths, directory IDs and the last library you selected. Automatic backups cover only the active library. They exclude the library list and all other libraries. Renaming an entry or removing it from the list leaves its directory intact.

When switching libraries, the main process waits for all tabs to confirm their saves and checks the destination before closing the window. An exclusive transaction in `library-session.sqlite` prevents a second profile running this version from editing the same directory at the same time. The lock is released when the process exits. Anyone with access to the directory can still read the files.

If the last library is unavailable at startup, ArvoTsuki warns you and opens the original library without recreating the missing directory. A command-line import stops if the selected library is unavailable. To import into another library, select it first and close the app.

## Files in each library

For Linux profiles with separate XDG directories, see [Profile locations](#profile-locations) for the OCR cache and, for managed libraries, the backup schedule and reminder files.

| Entry | Contents |
| --- | --- |
| `pages/<uuid>.md` | The canonical document, stored as UTF-8 Markdown. |
| `pages/.recovery/` | Pending writes and temporary copies made before cleanup or large edits. |
| `assets/<uuid>.<ext>` | Attached images (PNG, JPEG, GIF, WebP, SVG), video (MP4, MKV, WebM), audio (MP3, M4A), documents (PDF, Markdown, TXT) and copies of other files, including ASE, ASEPRITE, LDTK, PSD and XLSX. |
| `project_links` in `library.sqlite` | Maps each linked file’s UUID to the absolute path of the original. Backups include these records and copies in `assets/`. Back up external files and their dependencies separately. |
| `library.sqlite` | Hierarchy, dates and item order, headers and templates, note tags, collapsed headings, documents and independent copies, PDF annotations, playback progress, time markers, per-item playback speeds and the last valid copy of each settings file. |
| `ocr_reviews` in `library.sqlite` | Up to five manually saved revisions per SHA-256 digest of an image. Each revision holds up to 4 MiB, including the source text, selected regions, recovered passages, edits for each reading order and edited cells. |
| `ocr_dictionary` and `ocr_templates` in `library.sqlite` | Up to 500 text and correction pairs and 50 region templates per library. Each template holds up to 16 rectangles relative to the image dimensions. |
| [Note templates](manual.md#note-templates) in `library.sqlite` | Markdown, an optional header and manually assigned tag IDs for each personal template. Library and notebook defaults use stable IDs. Four built-in templates ship with the app. Each new note gets a separate file in `pages/`. |
| `backup-location.json` | Optional local schedule, ID of the last complete backup and up to three recent destinations with their IDs. Turning backups off preserves the destinations. Backups exclude this file. |
| `backup-reminders.json` | Whether each backup reminder is enabled and how often it appears. |
| `version-history.json` | Automatic snapshots for [note history](#note-version-history), minimum interval, retention period and library space limit. |
| `language.json` | [Interface language](languages.md) and additional regional date formats. For Spain, China, India and Japan, the general preferences file retains a format older versions can read. |
| `page-layout.json` | [Note width and position](manual.md#note-width-and-position), including per-note overrides by UUID. |
| `backup-notice.json` | Reference date, whether a destination exists and how many reminders have appeared since the current setup. Excluded from backups. |
| `library-icons.json` | Icon style and colors for notes and notebooks by UUID. |
| `current-page-icon.json` | Whether to show ◉ next to the open note. On by default. |
| `scrollbars.json` | Auto-hide settings for the notebook panel scrollbar and horizontal scrollbars. Both are independent and on by default. |
| `tab-count.json` | Tab count visibility and display mode, shared by the tab menu and Preferences. Defaults to **Automatic**. |
| `split-preferences.json` | `splitColors` and `splitGlyphs` control colors and symbols in split views. Both default to on. The first split’s color, `splitFirstColor`, uses `#RRGGBB` and defaults to `#c65362`. |
| `read-only-pages.json` | UUIDs of [read-only notes](manual.md#read-only-mode). The list travels with the library backup and survives restoration from Trash. Toggling the setting leaves Markdown unchanged. |
| `night-mode.json` | Library [night mode](manual.md#night-mode). By default, night mode and **Black and white** are off, **Preserve images** is on and the scope is **Notes and PDFs**. The legacy `nightPdf` field supports older versions. A value of `false` means **Notes only**. |
| `night-scope.json` | Stores `nightScope` as `pdf` for **PDFs only**. Other scopes use `night-mode.json`. |
| `table-colors.json` | Last two table fill colors. The note’s Markdown stores the colors applied to cells. |
| `table-editing.json` | Whether to confirm deletion of table data and show buttons for adding rows and columns. Both default to on. |
| `media-editing.json` | `confirmMediaDeletion` prompts before removing media and documents from a note. On by default. |
| `single-media-removal.json` | When media confirmation is on, `confirmSingleMediaDeletion` controls the prompt for a selection containing a single item and no other content. Defaults to on, including in older profiles. |
| `move-handles.json` | Visibility of the handle for moving blocks and selections in the note. On by default. Drag previews and drag history live only in editor memory. |
| `text-colors.json` | Up to six distinct hex text colors, newest first. The toolbar and context menu share this history. The note’s Markdown stores the color of each text span. |
| `task-appearance.json` | Checkbox position relative to the list marker. |
| `task-shape.json` | Task checkbox shape across all notes. Square by default, with a circular option. |
| `leading-spaces.json` | The options to [prevent leading spaces](lists.md#prevent-leading-spaces) in headings, bulleted items and numbered items apply per library. All three default to off when the file is absent. |
| `task-markers.json` | Which list markers a task checkbox replaces. Defaults to bullets only. |
| `links.json` | Whether a single click opens links in a note. |
| `web-url-linking.json` | `autoLinkWebUrls` controls automatic web address recognition in the editor. On by default. |
| `link-note-folder.json` | Destination for pending links. The end of the source notebook (`current`), immediately after the source note (`after`), the root (`root`) or a specific notebook UUID. |
| `pending-link-confirmation.json` | `confirmPendingNoteCreation` asks for confirmation before creating a note from a pending link. It defaults to `true`, including in libraries without this file. |
| `link-rename-review.json` | `reviewLinksOnRename` offers to review links after renaming a note. On by default, including in older profiles. |
| `tag-preferences.json` | `showPageTags` shows tags in the [note header](page-date.md). `showTagCounts` displays the note count for each tag. Both default to on. For tags typed with `#`, `typedTags` defaults to `inline` (text and header). Choose `header` for the header alone or `off` to keep plain text. |
| `tag-style.json` | `tagStyle` sets the tag button background in both themes. Options are neutral (`neutral`, default), colored (`colored`) and colored with an outline (`outlined`). |
| `heading-folds.json` | Folding for headings, including those with list markers. On by default. |
| `fold-controls.json` | Whether to show heading arrows on hover (on by default). ArvoTsuki ignores the old `showListFoldControls` setting and removes it when it saves these preferences. |
| `recent-items.json` | Up to 30 visited note UUIDs, newest first, and the path display setting. When reading older history, ArvoTsuki keeps active notes in order and drops notebooks from the list. |
| `search-preferences.json` | `searchScope` stores the last choice between the current note (`page`, default) and the entire library (`library`). Search terms and filters stay in memory. |
| `image-ocr.json` | Whether to recognize text locally in image attachments in this library. Off by default. |
| `ocr-options.json` | OCR languages in priority order, automatic processing of new images and search in scanned PDFs. Portuguese and English ship with the app. |
| `ocr-review.json` | `highlightOcrTitles` defaults to off. `highlightOcrParagraphs` defaults to on and also controls column highlighting. `ocrTableHighlight` selects cell background (`cell`, default), text highlighting (`text`) or both (`both`). |
| `ocr-layout.json` | Per-library preview settings. `ocrReadingOrder` sets reading order (`columns`, `rows` or `table`). `ocrListMode` sets marker handling (`literal`, `native` or `remove`). Defaults are `columns` and `literal`. `ocrBlankLine` and `ocrBulletPerParagraph` start on, `ocrCompactTable` off. Only presentation settings go here. |
| `ocr-lines.json` | `ocrPreserveLines` remembers whether to keep original line breaks in this library. Defaults to off, including when the file is absent. |
| `ocr-models/` | Optional models downloaded on request. ArvoTsuki checks each model’s size and SHA-256 before use. |
| `image-playback.json` | Image playback in notes. By default, attached GIFs and animated WebPs autoplay. Linked GIFs, WebPs, PNGs and JPEGs load on click. |
| `media-playback.json` | Audio and video playback by source. Attachments and links wait for a click by default. |
| `media-controls.json` | Playback speed and frame stepping. Keyboard shortcuts are on by default. Mouse wheel stepping and remembering playback speeds are optional. |
| `playback-continuity.json` | Five independent options to keep PDFs, sites, videos, YouTube and animations active across tab switches. All default to on. Playing all GIFs on entering a note defaults to off. |
| `video-thumbnails.json` | Video thumbnails by source. Attached videos show a frame by default. Fetching thumbnails from links is optional. |
| `youtube-title-lookup.json` | `fetchYoutubeTitleOnInsert` controls automatic title lookup for newly inserted YouTube cards without a title. It defaults to on. The note’s Markdown stores the titles. |
| `document-previews.json` | In-note viewing of PDF, Markdown and TXT documents. All three formats are enabled by default. Click the card to open the document. |
| `markdown-editing.json` | `markdownAutoEdit` opens local cards in editing mode by default. `markdownAutoSaveLinked` allows automatic saves to linked originals and defaults to off. The exported preferences file includes only the first option. |
| `pdf-reader.json` | Four highlight colors in `pdfColors` (`#RRGGBB` values). By default, the reader resumes reading (`pdfResume` on), opens inside the card (`pdfExpand` off) and skips confirmation for deletion of a single unlinked annotation (`pdfConfirmDelete` off). |
| `pdf-selection-links.json` | `pdfSelectionLinks` shows the option to create links with the text selection tool. It defaults to off. Destinations are local to the open reader. |
| `file-associations.json` | `fileAssociations` maps each lowercase extension without its dot to `copy`, `link` or `ask`. The saved map is complete. Removed extensions stay unassigned after restart and prompt when the rules apply. Choosing to copy or link a batch in [Insert files…](manual.md#insert-files-in-a-note) applies only to that insertion and leaves the map unchanged. `storageIndicators` sets the display mode for storage indicators to `external` (default), `always`, `hover` or `hidden`. Unavailable files always show a warning. |
| `project-files.json` | In profiles with no association map, the legacy `projectImport` option initializes the rules for `.ase`, `.aseprite` and `.ldtk`. `previewAseprite` shows the last frame as a thumbnail and defaults to on. |
| `embed-preferences.json` | Defaults for embedding pasted links, with per-note exceptions by UUID. Websites start as links and PDFs as cards. Each format can follow the default or use a note-specific choice. |
| `external-media.json` | Whether to show **Open in default app** in the media and document menu. On by default. |
| `external-media-cache/` | Previews of local images and documents, plus web downloads opened in the default app. At startup, ArvoTsuki removes unchanged previews older than 24 hours. Backups exclude this directory. |
| `ocr-cache/text.sqlite` | Up to 2,048 transcripts and 64 MiB of results, including word positions and confidence scores. The key combines content hash, segmentation, engine version, languages and model IDs. One-off extraction bypasses the cache when image search is off. To discard it, use **Clear OCR cache** in Preferences. |
| `conversation-import.json` | Permission to import browser-saved HTML and download external images during import. |
| `plugins/plugin-<id>.json` | Validated local copy of the manifest and optional script. Automatic backups exclude plugin packages. Keep the source projects to [reinstall them](plugins.md). |
| `plugin-settings.json` | Enabled state and settings by ID. Each local installation gets a new identifier so that even a project with the same name or ID requires activation again. |
| `calendar-dates.json` | Dates linked to notes through the [calendar](plugins.md#calendar). Included in backups and preference recovery. |
| `preferences.json` | Theme, panel state, expanded notebooks, last open note, last note visited per notebook, move and delete confirmations, highlighting, font, global and per-note zoom and shortcuts. |
| `window.json` | Normal window size and position, plus an optional `maximized` flag. Switching libraries preserves the window’s size, position, and maximized state. A restart uses the saved settings for the library that opens. |
| `trash/<uuid>.md` | Markdown of notes the user removed. |

To restore a single library, use a [complete backup](your-files.md#check-a-full-backup). To test a manual copy, close the app and copy the library folder with its SQLite sidecar files. Leave `library-catalog.json` out of the test copy because it can point to the original libraries.

## Note width and position

`preferences.json` stores the last fixed width for the library and whether notes are left-aligned or centered. When you choose right alignment, `page-layout.json` records it and the general preferences file reports centered alignment for older versions. The width mode and per-note exceptions also live in `page-layout.json`. Each exception stores the position, mode and last fixed width. These settings stay with notes in Trash and after restoration.

When no saved preference exists, `initialization.version` in `library.sqlite` distinguishes older libraries (version 1, left-aligned at 780 px) from new ones (version 2, centered at 700 px).

## Note creation dates

SQLite records a UTC timestamp in ISO 8601 format for every new note, including sample notes, copies and notes created by scripts. Editing, moving, renaming, reimporting the same note or restoring it from Trash preserves this timestamp.

The first time you open an older profile, ArvoTsuki estimates the date for each active or archived note from the earliest available timestamp on its Markdown file (creation or last modification). After an atomic save or backup, both timestamps may be later than the original creation date. The estimate also takes the date the note went to Trash into account when available. For a missing or inaccessible file, ArvoTsuki uses the date the note went to Trash, falling back to the migration time. Migration saves the estimate once in SQLite and leaves the Markdown files byte-for-byte intact.

## Pending links

The `pending_note_links` table maps titles to UUIDs reserved by the library. A reservation creates no tree entry or `pages/` file. ArvoTsuki reuses a reservation for the same title after trimming leading and trailing spaces and normalizing Unicode to NFC. Library backups include reservations. Copying just the source note’s Markdown to another library leaves its reservations behind.

Canceling the prompt keeps the reservation. When you create the note from the link or create a new note with the same title, ArvoTsuki uses the reserved UUID and protects any conflicting file. It consumes the reservation in the transaction that inserts the note and orders its siblings. Deleting that note later does not reactivate the reservation.

## Recovering links and renaming notes

The main process looks up the UUID in the link to determine whether the destination is active, in Trash, pending or missing. If a note went to Trash with a notebook, the lookup returns the note, its path when deleted and the group to restore. The Trash list includes the UUIDs in each group. This lets the app check references from active notes without duplicating citations in SQLite.

A missing destination may belong to another library or have been permanently deleted. Creating a replacement requires an explicit choice. The main process rechecks the UUID, generates a new one and uses the destination configured for pending links. It respects sibling order, including insertion immediately after the source note. If another pending link has reserved the requested title, the app asks for a different title. Only links updated with the new address open the replacement.

`previous_page_names` stores past titles by UUID starting with the first rename recorded in the app. Renaming a note leaves link text in Markdown intact. A manual update compares each link’s text with the current note title even when the history is empty. The history stays with the note in Trash, on restoration and in backups. Permanent deletion clears it.

After a rename, review covers text links to the note UUID, including work in progress in open tabs. It skips section and table links, media and text that already matches the new title. Markdown preserves the visible label without recording whether someone typed it as an alias. Bulk selection therefore covers only exact matches for the immediately preceding title. Select other labels individually. Changing multiple links or possible aliases requires additional confirmation. Before saving, ArvoTsuki checks the target title, source revisions and selected occurrences. Link addresses and alternative search names stay the same.

## Calendar dates

The `calendarDates` map in `calendar-dates.json` associates each note UUID with one optional local date (`YYYY-MM-DD`), without a time or time zone. Changing or removing the link preserves the Markdown and creation timestamp. The link survives renames, moves, trips to Trash and restoration. Permanent deletion removes it.

## Headers and templates

The built-in plugin stores custom headers by note UUID in `page_headers`. The `layout` field contains an ordered list of fields and a `hidden` flag that hides custom properties while retaining their values. A missing record means the default header. An empty list means the user chose a header with no fields.

Name, creation date, path and tags come from the live library. Only their positions are stored in the header. A header can contain up to 64 fields. Each custom property has a name (`name`), type (`kind`) and value (`value`). Names are limited to 80 characters and must be unique within the header, ignoring case and accents. Text, decimal numbers, local dates (`YYYY-MM-DD`) and checkboxes (`true` or `false`) use single-line values.

The `header_templates` table stores each template’s UUID, library-wide unique name, ordered fields and template text. Editing or deleting a template preserves copies already in use. Changes to a header or template alone leave the note’s Markdown and document revision intact. The main process checks `header_revision` and writes the change in a transaction.

`header_glyphs` stores the glyph for each property name in the library. For example, **Matéria** and **MATERIA** share the key `prop:materia` across notes and templates. Returning to automatic selection removes only the record for that name. Glyph choices share the header revision and travel with backups. Changing a glyph preserves the template text, field order and values, and note Markdown.

### Materials in header fields

Material fields share the property lists in `page_headers.layout` and `header_templates.fields`. All of them accept an empty value.

| Type | Contents of `value` |
| --- | --- |
| File (`file`) | Managed path `../assets/<uuid>.<ext>` to an image, audio, video, PDF, Markdown or TXT file, or a direct HTTP(S) link to a PDF, TXT, audio or video file. Imported JavaScript files become TXT files with the original name in `title`. |
| Link (`url`) | HTTP(S) address without credentials, up to 8,192 characters. |
| Formula (`formula`) | TeX text up to 8,000 characters, including line breaks. |
| Note (`note`) | Destination note UUID. The index looks up the current note name even when the field has a caption. |

Each material can have a caption or original name (`title`), a display mode (`display` set to `link` or `thumbnail`) and a reference note UUID (`referenceId`). For local attachments, `documentId` can point to an [independent copy](#attachment-identity-and-storage). Each field keeps its own `mark`. This is a PDF page number starting at 1, or a time in whole seconds starting at 0 for audio, video, YouTube videos and Spotify episodes.

When you link a reference note, the main process saves the link on the source and adds the material to the destination in a single transaction. Existing properties keep their names. The copy gets a numeric suffix if necessary. The command avoids adding the same material twice when the destination already contains it without another reference.

Backups include headers and templates, even when those are the only changes. A snapshot requires all local attachments used in these fields, including those in unused templates and notes in Trash. Remote links retain their addresses. Disabling the plugin preserves the records. Queries skip headers in Trash until restoration. On permanent deletion, the `purge_page_headers` trigger deletes only the affected note’s header.

## Note tags

The main process stores UUIDs, names, colors and parent IDs in `tags`. The library validates paths, checks for cycles and enforces a six-level limit. Sibling names are case-insensitive but accent-sensitive. Search and suggestions also find spellings without accents.

`page_tags` stores manual assignments. `inline_page_tags` collects the UUIDs of tags in the [note’s Markdown](markdown.md). The header and tag counts combine both sources, counting each note once per tag. Removing the last inline occurrence preserves any manual assignment. A literal `#` in typed or pasted Markdown does not establish an assignment by itself.

The main process updates inline assignments when creating, importing, opening and saving notes. It checks for external changes at library startup and when restoring notes from Trash. `indexed_tag_files` lets it skip files already checked. If a file is unavailable, changes during the read or exceeds 4 MiB, the check preserves known assignments. Opening or saving a larger note can still refresh the index.

Each change checks `tag_revision` in a transaction. Merging combines notes without duplicate assignments and moves child tags to the destination. Deleting a tag can promote retained children to the nearest surviving ancestor. A name, depth or revision conflict cancels the whole operation.

Renaming or merging tags preserves the content and revision of each Markdown file. The editor displays the current path by UUID and checks `tag_aliases` to resolve pre-merge UUIDs. If a tag is deleted, its saved label remains available in the note.

Assignments in Trash still count as direct use. On permanent deletion, the `purge_tag_references` trigger clears assignments and the index entry when the UUID enters `pending_purge`. Library backups include tags.

## Hierarchy and deletion

Each notebook and note gets a UUID. Renames and moves change metadata only. Notes and notebooks can appear at the root with a null `parentId` or inside a notebook. Each set of siblings has its own order. Foreign keys protect relationships, and a transaction updates the destination and sibling positions. Both the renderer and the main process use the same destination validation. Before accepting a move, the main process checks the destination, tests for cycles and verifies the height of the entire subtree.

A group move validates every destination before changing the tree. Items arrive in library order. When the selection contains both a notebook and one of its descendants, the notebook carries the whole subtree once. The transaction updates positions at the destination and in all source locations.

Sorting by name affects the direct children of one parent, identified by UUID or `null` at the root. The renderer preview and main process use the same algorithm. Numeric comparison in Brazilian Portuguese places **Aula 2** before **Aula 10** and preserves the relative order of equivalent names. You can choose a separate sort direction for each item type and decide whether notebooks or notes come first. Applying a sort reads the siblings and writes positions in one SQLite transaction. Subsequent drags, additions and renames follow the library’s manual ordering rules.

The tree importer shares the window’s library and write queue. A command-line import acquires the profile’s single-instance lock before opening SQLite. The importer checks destinations, names and supplied content for existing notes, creates files with exclusive access and flushes the data before committing all metadata in a single transaction. If an operation fails, it cleans up the files it created. Forced termination before commit can leave orphaned Markdown files in `pages/`. See the [user manual](manual.md#create-notebooks-and-notes-from-a-script) for the format and automation examples.

## Trash, restoration and permanent deletion

With **Send deleted items to Trash** enabled, SQLite archives IDs, names, parents and positions for every removed item in `trash_items`, including empty notebooks. Each selected root starts a group. The entry records the date of removal and the parent notebook’s path at that time. A note sent to Trash earlier keeps its own group even if its notebook is later deleted. Confirmations are configurable for notebooks, multiple notes and individual notes. Permanent deletion requires confirmation.

`pending_trash` queues files for transfer to `trash/<uuid>.md`. The same transaction logs the transfer and removes the item from the tree. If the operating system blocks a move, ArvoTsuki retries on the next launch.

The main process keeps an in-memory history of batches sent to Trash during the session. Each notification has its own ID. Undo validates the archived roots, restores all files in the batch through the transfer log and commits the hierarchy in a single transaction. Siblings return in their original order. If the parent is missing or cannot accommodate the branch, the fallback destination is **Recovered**. A failed restoration keeps the batch available for another attempt.

Redo rechecks the restored items, tree structure, file metadata, manual tags and headers before sending the batch back to Trash. A new deletion clears the redo stack. Manually restoring or permanently deleting any archived root invalidates its entire batch in the history. Other entries remain available in Trash. This history creates no extra Markdown copies and ends when the library closes.

In Trash you can restore or delete individual entries, select several or empty the list. The dialog requests confirmation for the affected items. Each entry is processed as a group. If any fail, ArvoTsuki reports which entries need another attempt and keeps those entries selected.

When restoring a batch, choose the original locations where available or a shared destination. If the batch includes a notebook containing a note’s original parent, that notebook returns first. An available original notebook receives the entry at its previous position, adjusted to fit the current order. A different destination receives the entry at the end. Choosing **Recovered** uses or creates a notebook at the root. A restored notebook brings all its group’s contents with their IDs and order intact. Individual notes can return directly to the root. Restores respect the ten-level notebook limit.

During restoration, the main process checks that all files in the group exist, reserves each destination path exclusively and logs the transfer in `pending_restore`. Committing the hierarchy completes the operation. Failure or interruption before commit sends transferred files back to Trash. If the operating system prevents an immediate rollback, ArvoTsuki retries on the next launch. The user needs to review any conflicting filenames at the destination.

Deleting with Trash disabled or permanently deleting a Trash entry queues physical file removal in `pending_purge`. Before removing active items, the main process checks that the current mode still matches the one confirmed in the UI. Locked files stay in the queue, and the UI receives the number still pending for that operation. Images in `assets` remain available because other notes may reference them.

Older libraries sometimes contain only `trash/<uuid>.md`. ArvoTsuki identifies these notes by UUID. If the original location is unknown, choose the root, another notebook or **Recovered**. The deletion date and original destination appear only when available. If legacy metadata lacks a deletion group, the app offers each item separately to preserve individual recovery choices.

The history in `preferences.json` maps each notebook to the last note visited directly inside it. ArvoTsuki discards references to moved or deleted notes when reading preferences and on the next JSON write. Older profiles start with an empty history map.

## Image editing

The editor calculates the crop in source pixels and generates a PNG in memory. When you confirm, the main process validates the bytes and stores them using the same deduplication as an image insertion. The new Markdown reference applies only to the selected occurrence or to a new image inserted beside it. The edit preserves alt text, link and display size. A new file has its own identity for OCR.

If the original belongs to the library, it stays in `assets/` for undo, version restoration and other references. Cropping leaves existing library and backup data intact. Inserting a transcript makes it part of the note’s Markdown, so it survives a cleared OCR cache.

**Scan again** runs OCR on the image or scanned page. If the scan fails, returns no text or is canceled, any previous cached transcript stays available. The cache stores the automatic result. The cache keys include `orders-v5` for images and `layout-v3` for PDF pages. ArvoTsuki refreshes older entries on demand and retains saved revisions. Each word can have an alternative reading with its own confidence score. Scanning selected regions bypasses the full-image cache.

When joining lines, OCR records the removed break in `breakBefore` on the first word of the next line, including the hyphen when needed. The preview can reconstruct physical lines without rescanning or changing the search index. Image revisions can store this choice in `preserveLines`. Older revisions remain readable. Rescan to recover line breaks that were never recorded.

Image history can contain crop coordinates and confirmed TeX. Region templates reuse only geometry and region type. Analyzing an individual formula bypasses the cache. Inserting the result or creating a note turns retained crops into attached PNGs and formulas into math blocks. Previewing creates no attachments.

**Save revision** stores corrections from the image preview in the library even with image search off. The preview opens the latest revision for the same content. Search and direct copying use the automatic scan. Clearing the cache preserves history, dictionaries and templates. Identical images share a history. Changing the attachment bytes starts another history. To delete a revision, open **History** and confirm deletion.

[OCR management](manual.md#manage-ocr) checks the current model and language keys without scanning. Selective clearing identifies content by the SHA-256 of the image file or the PNG rendered for each PDF page. A single transaction clears all model and language variants for that scan type. Copies with the same content and type share an entry across notes and notebooks. Clearing the entire library’s OCR cache also removes scans of missing files and earlier versions of modified attachments.

Library backups include OCR preferences and attachments. They exclude the cache and optional models. After restoring on another computer, open **OCR languages** to download the selected optional languages again or select the built-in ones. Search rebuilds transcripts on demand.

## Importing and exporting notes

[Migration](manual.md#import-and-export-notes) runs locally. The main process receives paths from the system file picker and keeps a preview in memory. The UI gets a summary and an ID for confirming or discarding the operation. A new preview invalidates the previous one. Canceling the export folder picker lets you try another destination.

Import assigns new UUIDs and indexes paths before converting links. Each note becomes a file in `pages/`. Conversion preserves the original YAML front matter, reads simple fields and matches tags by full path. The main process rechecks the source files and adds available attachments to shared storage. One transaction records the tree, sibling order, properties and tag assignments. If the batch fails, cleanup checks revisions before deleting any files it created. Undo moves the new notebook to Trash and keeps the attachments needed for restoration.

Export checks note and metadata revisions before writing to a new directory outside the library. It computes names and paths before conversion. The `_resources` directory holds the referenced local attachments. Use export to read notes in another application. To recover UUIDs, the database and library preferences, use a backup.

## Note version history

The file in `pages/` remains the source of the active note. In `library.sqlite`, `page_versions` links each version to its note UUID and records the capture date, optional name, original and compressed sizes and SHA-256. The `page_version_bodies` table stores DEFLATE-compressed Markdown. Listing versions reads metadata only. Preview and restore decompress the selected version and verify its size, digest and UTF-8 encoding. Restoring creates a separate note with a new UUID and preserves the original.

The main process records previous content only after saving a genuine body change. It skips empty notes, consecutive duplicates and edits confined to the managed date. A history failure produces a warning and leaves the completed save intact. When saving a named version, the main process checks the current disk revision. If the latest automatic version contains the same Markdown, it receives the name without duplicating the content.

The library limit counts compressed bodies. The SQLite file also contains indexes and other data and may reuse freed space without shrinking. Removing automatic versions to make room and inserting the new version happen in one transaction. Reducing the retention period or size limit may remove automatic versions. Named versions remain until explicitly deleted or until permanent deletion of the note. Version history is included in library backups and excluded from Markdown exports.

## Standalone backups

Creating a library marks its first session. The prompt to choose a backup folder appears only in that session. For an existing library after an upgrade, the reminder period starts on the first launch without pending recovery or setup notices. Choosing a different folder or turning backups off resets the count. ArvoTsuki measures intervals in calendar months, adjusting the day to the end of the month if necessary. Showing a reminder counts as a postponement. The local counter is excluded when checking for changes to back up.

When you choose a folder or a reminder about another drive is due, the main process compares source and destination volumes. On Linux it also checks the device topology under `/sys/dev/block` for partitions on the same physical disk. The suggestion appears only if there is evidence of a shared disk or volume. Checking the configured destination leaves the editor responsive.

Scheduling begins when you choose a folder in the system dialog. A daily check compares the hierarchy, settings file contents and metadata for notes and attachments. If nothing has changed and the last backup is available, ArvoTsuki skips the transfer. **Back up now** can still create another copy. The destination must exist outside the library and retain the identity of the selected folder.

Five seconds after loading an active schedule, the main process checks the folder path and identity. If the folder has disappeared or been replaced, ArvoTsuki warns you and checks again in an hour or at the next daily check, whichever comes first. An inconclusive read due to delays or insufficient permissions triggers a silent retry. This check skips recent destinations. Postponing the warning applies only to the current session and is independent of reminder preferences. Once ArvoTsuki recognizes the original folder, it resumes the daily schedule and runs any overdue check.

The local snapshot follows the library’s write order. The SQLite backup API includes committed transactions, even those still in the write-ahead log (WAL). The filesystem snapshot captures the current versions of notes, Trash, attachments and settings, using temporary hard links where possible to keep those versions available. The transfer reads data in chunks outside the library’s write queue. Each new dated backup includes `arvotsuki-settings.json` alongside `library.sqlite` so you can import selected settings.

Each complete backup contains independent files. Where supported, the transfer checks available space and leaves a 64 MiB margin. It flushes and rereads every file to compare its SHA-256 with the source. The temporary directory gets its dated name only after verification. Abrupt termination can leave a hidden `.arvotsuki-partial-…` directory at the destination. To restore a backup, select a completed folder named `arvotsuki-<date-and-time>-<uuid>`. The schedule stays with the source library.

The check includes document and progress records in SQLite. Editing a PDF comment can trigger a new backup even if the Markdown has not changed. On a volume with copy-on-write cloning, ArvoTsuki tries to clone an attachment from the previous backup and verifies the result against the current snapshot. Otherwise, it copies the whole file. You can restore a completed dated directory even after deleting earlier backups.

### Restoring a library

New backups include `arvotsuki-backup.json`. Its format version, timestamp, and checksum describe one completed snapshot. The checksum covers the sorted relative file paths and their verified contents. It can reveal changes since the backup was made. Anyone able to replace the files can also replace the manifest, so only restore backups from a source you trust.

**File → Restore backup…** reads the catalog without writing to the source. The app copies the data into a new folder, checks the files and database, then registers the library under a new ID. Note, attachment, and reading IDs stay the same. Backups made before the manifest was introduced still get structural and copy checks, but the app cannot compare their contents with a checksum from the day of the backup.

Restoring copies files in `pages/` and `assets/` byte for byte, preserving `data-notarium` attributes and saved addresses without converting protocols. ArvoTsuki recognizes only `arvotsuki://` addresses as internal links.

The backup schedule and plugin installations stay separate. The first session defers age-based cleanup of automatic versions and recovery copies. Storage limits still apply. If saving your current edits fails after registration, your current library stays open. The restored library remains available in **File → Libraries**.

## Saving and handling failures

Each open note keeps the SHA-256 of the bytes read as its revision. The main process serializes writes. A revision mismatch raises an error and leaves pending edits available in the editor for copying. The main process checks the digest when it receives the request and again after writing the temporary file. Filesystems lack a universal compare-and-swap operation, so two independent editors writing at the instant of the final rename can still conflict.

For an edit, the main process writes and flushes the bytes to `pages/.recovery/` first. The filename contains the note UUID, copy UUID, SHA-256 and type. If the pending content is already staged and intact, the main process reuses that file. After checking the original revision, it renames the file over the note and, on Linux, flushes both directories. Failure before the swap preserves the original. Creating a new note and writing other files use a temporary file in the destination directory. Interruption between Markdown creation and metadata insertion can leave an orphaned file in `pages`.

ArvoTsuki verifies recovery copies by SHA-256 and UTF-8 decoding before offering them. Interrupted writes (`.pending`) remain separately recoverable. Copies made before clearing (`.cleared` or `.kept` after confirmation) and before large edits (`.changed`) share a limit of one copy per note for up to seven days. Restoring creates another note with a new UUID. Permanent deletion of a note removes its recovery copies.

The editor checks the parts of the document touched by a transaction. It protects whole-note replacements and removals or replacements that meet any of these thresholds.

- At least 75% of the document with at least 16 characters affected
- 256 characters
- Four nonempty lines
- Six cells
- Two media items
- One media item together with text

The calculation discounts reinserted lines and objects. Batch replacements protect each changed note after checking its revision. A failed required copy stops the save.

On a normal close, the renderer gets a request to finish its queue. After five seconds without confirmation of an editor save or a preceding protective copy, a warning lets you copy the in-memory document without queuing another library operation. The main process can cancel the attempt to close the window while the save continues. Operating system shutdown follows its own deadline.

The `preference_backups` table holds one copy of each settings file with its SHA-256. Valid JSON files take precedence and refresh the copies. If a file is invalid at startup, ArvoTsuki preserves its bytes in `<name>.invalid-<uuid>.json`, checks the backup’s integrity and applies the usual settings validation. Without a valid copy, the affected group reverts to defaults. A missing file counts as a reset and its backup is discarded.

The preferences JSON stores tab IDs in display order, the active note ID, the last grouping choice (immediate or top-level notebook) and whether to color groups. New profiles and profiles that predate grouping start with colors off and group by immediate notebook. An empty tab list records the choice to close all tabs. Profiles that predate tabs start on the last visited note.

ArvoTsuki loads a tab’s content on activation and finishes saving the current note before switching. Returning to a tab during the session reuses its editor, selection and history while the disk revision matches the saved revision. If the file changed while the tab was inactive, the editor opens the new revision.

**Back** and **Forward** history lives in memory for the session. Each visit links the note UUID to its tab, even after reordering tabs. Moving or renaming a note updates its displayed path in history. Deleting a note removes its visits. Opening a background tab records a visit only when the tab becomes active.

The editor ignores saved fold positions for ordinary list items and paragraph groups in older notes. It preserves valid [`data-fold-group` attributes](markdown.md#editable-formats). These paragraphs stay visible unless a parent heading is collapsed.

Expanding or collapsing a [heading](manual.md#headings-and-lists) leaves the Markdown unchanged. The `heading_folds` table in `library.sqlite` stores the positions of collapsed headings by note UUID and Markdown revision. This state follows renames, moves and restores from Trash. If another editor changes the file, the new revision opens with everything expanded.

The preferences JSON also stores up to 20 recently closed tabs, newest first. The history follows notes by UUID across renames and notebook changes. When the library reopens, the menu shows the current path for each note. Reopened notes and notes moved to Trash leave the history. Older profiles start with this history empty.

## Attachment identity and storage

When copying images, audio, videos, PDFs, Markdown or TXT files into the library, the main process looks for files with matching format and size and compares the SHA-256 of their bytes. Editable projects such as Aseprite and LDtk files get separate copies. It can rebuild the in-memory index from `assets/`. Identical bytes with extensions that need different readers, such as TXT and Markdown, count as separate files. Existing UUIDs stay intact. Upgrading leaves earlier duplicates in place.

Each Markdown occurrence stores its own dimensions, caption and other display options. The file UUID identifies the original reading state. An independent copy gets a new UUID in `data-document-id` while referring to the same bytes. ArvoTsuki verifies the association between this UUID and the file before modifying data. The `attachment_documents` table records name, origin, dates, position and annotations. Copy names must be unique within the file. Until the first record exists, the local file supplies an estimate for the original’s date. Creation and modification dates of a copy start at duplication time. Editing annotations updates the modification date. Merely changing pages or advancing playback leaves it intact.

A full copy of a PDF’s reading state inherits the last saved page and annotations, each with a fresh UUID. Existing citations still point to the previous copy. A clean copy starts without a saved page or personal annotations. Removing a card or undoing its insertion preserves the reading state. To restore the associations, include SQLite, notes and attachments in the same backup.

### PDF reading position and annotations

The JSON for each copy in `attachment_documents.data` stores the last page in `position` (starting at 1, with 0 for no progress), a `marks` list and an optional per-copy `confirmDelete` preference. Deleting multiple annotations or one with citations always requires confirmation. Tabs and split views of the same copy share annotations but keep separate visible positions, zoom, search and local night mode.

Each annotation stores a UUID in `id`, the first page in `page`, a label in `label` and rectangles in `boxes`. The `color` and `comment` fields are optional. The `kind` field distinguishes a highlight (`highlight`), bookmark (`bookmark`), sticky note (`comment`), crop (`crop`) or reference with no visible highlight (`quote`). For older annotations without `kind`, an empty list of rectangles indicates a bookmark and a nonempty list indicates a highlight.

Coordinates range from 0 to 1 relative to the top-left corner of the displayed page. Rectangles use `[x, y, width, height]`. A crop stores a single rectangle and generates its preview from the PDF. A point location uses `point` with `[x, y]`. For a selection spanning several pages, `more` stores ordered pairs of `page` and `boxes` for subsequent pages.

The **Cited by** panel checks the library’s [PDF citation index](markdown.md#pdf-citations) and includes open edits. If you remove the visible annotation but keep citations, ArvoTsuki retains the target as a `quote` with the same UUID and passage location.

### Exporting an annotated PDF

**Export annotated copy…** writes a new PDF outside the library and preserves the attachment. The copy includes highlights, crop outlines and bookmarks appended to the original outline. **Include comments and sticky notes** starts unchecked and applies only to ArvoTsuki annotations. Annotations already present in the source file remain in the copy. Note links and `quote` references stay in the library. Export rejects encrypted or digitally signed PDFs.

## Attached and linked documents

A PDF, Markdown or TXT file copied to the library lives in `assets/` and opens offline. A card created from a direct link retains the URL. **Save a copy in the note** stores the contents in `assets/` and keeps the source on the card. For library documents and images, **Open in default app** prepares a temporary reading copy. To keep edits made in the other app, use **Save As** there. External file links open the original. Local audio and video open directly from the shared file. Use an exported copy to edit them in another program.

When you [edit a Markdown file](manual.md#edit-a-markdown-file) in `assets/`, the card automatically saves a new version and updates only its own reference. Undo in the note restores the previous reference. For a linked file, the card keeps a local draft until you choose **Save original** or press **Ctrl+S**, unless you enable autosaving to the original. Saving in the **Edit** window is always manual.

Library backups exclude two folders in the [profile data directory](#profile-locations). Back up your originals separately.

- `markdown-drafts/` stores one draft per library and file link, including the edited text, original text and an identifier for the original version. When you reopen the file, even after a restart, the app compares both texts with the current contents. If there is a conflict or the original is unavailable, you can recover the draft with **Convert to note**.
- `markdown-recovery/` retains the version before your most recent save for each linked original. Its name ends with a path identifier and `.bak`. To recover text, copy the file elsewhere and open the copy as a `.md` file.

While a linked file is open, the app listens for folder notifications so it can detect a replacement under the same name. It compares the text to recognize when the two versions match again. Before replacing the original, the app checks the exact revision it last read, including the file identity and bytes. Saving preserves UTF-8 with or without a BOM, UTF-16 with a BOM, Windows-1252 and the line ending convention. Saving stops on unrepresentable characters, a revision conflict or a conversion error.

In-note previews support PDFs up to 128 MiB and text documents up to 2 MiB. The PDF reader defaults to continuous scrolling and renders the visible and neighboring pages on demand. You can switch to single-page mode. Local search checks the text layer on every page. The **PDF outline** panel reads embedded chapters. To keep annotations on a PDF opened by URL, use **Save a copy in the note**.

Markdown cards display alt text for images. To follow a web link, **Ctrl+click** while editing or click once in reading mode. For larger files or password-protected PDFs, use the menu to open the full document in the system app.

## Images and links

Images selected through the file picker, pasted or dragged into a note go into `assets`. The main process receives clipboard data, reads a local file or downloads an HTTP(S) image, then checks the format and saves the attachment. Each image is limited to 32 MB. Markdown stores a relative path such as `../assets/<uuid>.png`. The editor loads that copy on subsequent opens. Resizing changes the display in the note and leaves the attachment bytes intact.

Pasting a direct GIF, WebP, PNG or JPEG address stores the URL in Markdown. This includes Tumblr image addresses ending in `.gifv`. By default, the editor fetches the image when you click **Play** or **Show image**. The image and thumbnail stay in memory during display.

For audio and video, the file picker and files pasted or dragged from disk preserve the original bytes in `assets`. Copying and playback read the data in chunks. Clips supplied only in memory by the clipboard have a 64 MiB limit. To attach a larger file, select the original on disk. Direct links store the URL in Markdown. During playback, the app requests ranges from the source site.

**Save a copy in the note** downloads the image, video or audio and switches to the attachment in `assets`. The `data-source-url` field keeps the original address in Markdown for the context menu’s open and copy commands. Interrupting a download leaves the link in the note. **Image from URL…** can also save an image from a URL without a file extension.

For SVG, ArvoTsuki validates the XML document and retains the vector file. The note loads it as an isolated image with scripts and external references disabled. Authors can embed images and fonts as data within the SVG.

The main process opens HTTP and HTTPS links in the default browser. A `mailto:` link with a valid recipient can open the email client with optional subject and body fields. YouTube cards load remote thumbnails and start the official player in an isolated frame on playback.

With **Get the title from YouTube when inserting a video** enabled, ArvoTsuki looks up each distinct video without a title once per insertion, even when you paste several links. The main process builds a URL from the video ID alone and sends it to YouTube’s oEmbed service. Saved titles are searchable offline. Reopening a note does not trigger another title lookup.

Website cards share an in-memory browsing session isolated from the library. The page has no access to the ArvoTsuki API. The app blocks new windows, downloads and site permission requests. If a site needs these features, use **Open in browser**. Card history and URLs typed in the navigation bar stay out of Markdown. To change the saved address, use **Edit original link…** in the card menu.

Website navigation, the current PDF page and video and animation players can stay in memory while a note tab is open. ArvoTsuki releases them when you close or replace the tab. **Play all GIFs when opening a note** also covers animated WebPs. It suspends animation continuity while preserving the previous setting.

When you replace a note in a tab, ArvoTsuki keeps a temporary record of each open PDF card alongside the note cursor. It stores the card position, page number and PDF.js fingerprint for this session. A different note revision invalidates the record. Opening the card checks the fingerprint before resuming, so returning to the note alone never fetches a remote PDF. Attached PDFs retain their normal reading position across sessions.

For YouTube, `youtube_positions` stores the last second watched by note, video, link start time and occurrence among identical cards. Cards starting at zero retain the key used by older versions. The position survives renames, moves and restoration from Trash. After a video ends, the next playback starts at the time defined on the card. Turning off **Resume where I left off** keeps saved progress and pauses updates.

The library stores [time markers](header-media.md#save-several-timestamps-for-one-recording) in `media_bookmarks`. Each record includes a UUID, media identifier, time in seconds and optional title of up to 200 characters. YouTube and Spotify use whole seconds. Attached and directly linked audio, video and animated GIFs or WebPs support milliseconds. Opening a library that stored `seconds` as `INTEGER` converts the column to `REAL` in a transaction, preserving markers and the order of markers at the same time.

For animated GIFs and WebPs, [bookmarking a frame by number](manual.md#bookmark-a-gif-or-webp-frame) stores the frame number in `frame`, starting at 1, and keeps the timestamp in `seconds`. The optional `frame` column is null for older bookmarks and bookmarks created by time. Copying the bookmarks to an independent copy of the animation preserves both values.

**Remember playback speed for each media item** (`rememberMediaSpeed`) allows speeds from 0.10× to 4× in `media_speeds`, depending on the player. Turning it off suspends reading and writing speeds while preserving previous values.

For local attachments, playback speed and the original bookmarks use the file reference in `assets`. Each [independent copy](manual.md#shared-attachments-and-independent-copies) of local audio, video, or animation shares the file’s playback speed and keeps its own bookmarks under a key combining the media type and document ID. When the library updates, copies that still shared a list keep the bookmarks they displayed before the update. Existing separate lists stay intact, including empty lists.

For web media, both tables share a media identifier across notes and start times. For YouTube and Spotify, the key combines the service with the video or episode ID. External files use the SHA-256 of the normalized URL without its fragment to avoid storing a second copy of addresses with access parameters. Changes to these tables go into library backups and leave Markdown, playback positions and starting marks in header fields intact.

`media-controls.json` also stores frame step shortcuts (`mediaFrameKeys`) and mouse wheel direction (`mediaFrameWheel`, default `off`). By default, click a video or animation and use `[` to go back one frame or `]` to advance (`brackets`). Other keyboard options are `auto`, `shift`, `punctuation` and `off`.

For a local MP4, MKV or WebM, ArvoTsuki can query `ffprobe` for presentation timestamps near the current position when stepping through frames. For an MKV converted for playback, it queries the copy in use. Timestamps stay in memory. If the query is unavailable or the video comes from a direct link, the step is approximate.

By default, a playing YouTube video stays visible in a floating player when switching tabs. Minimizing the window pauses the player in place. **Resume video when returning to the tab** defaults to off. When enabled, it can resume a video interrupted by minimizing the window or switching tabs with the floating player disabled. At least half the player must be in view.

`preferences.json` records which card was expanded in each note. On restart, the card reappears paused with controls available. **Collapse video** saves the choice to show the thumbnail.

**Remember reading position** defaults to on. The same JSON stores vertical and horizontal scroll positions by note UUID. Where possible, it also records the visible passage’s position in the document and the Markdown revision to compensate for width changes and image loading. When opening a note from search, the editor prioritizes the result. Turning this option off removes saved reading positions from the profile.
