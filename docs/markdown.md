# Markdown in ArvoTsuki

[Português (Brasil)](markdown.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

ArvoTsuki uses only `arvotsuki://` for internal links to notes, notebooks, headings, tables, tags, PDF citations and linked files. RC2 links starting with `folio-local://` won’t open. ArvoTsuki leaves those addresses unchanged when [restoring a backup](your-files.md#before-you-open-rc3). The `data-notarium` and `data-notarium-*` attributes and `notarium:` comments are part of the document format. See [Branding and application identity](branding.md).

Each note occupies one UTF-8 Markdown file at `pages/<id>.md`. Opening the note parses the file into a ProseMirror document in memory. On save, ArvoTsuki writes Markdown in memory, parses it back and compares the two trees. If content, marks or hierarchy still differ after a second attempt using a restricted set of HTML elements and attributes, the save fails and the previous file remains available.

When you enable creation dates in Preferences, ArvoTsuki appends a line containing the formatted date and a reserved HTML comment. The comment contains `notarium:created-at=` followed by the first 16 hexadecimal characters of the date text’s SHA-256. The editor checks both the line’s position and this value. Changing only the date format preserves the contents and relative position of the body, including any YAML or TOML front matter. See [date settings](page-date.md).

[Version history](manual.md#note-version-history) stores the Markdown body without the managed date line. Restoring a version uses the stored text directly, assigns a fresh UUID and applies the copy’s creation date according to current preferences. Previewing and comparing versions leave saved Markdown untouched.

When you copy text from a paragraph or heading in the editor, its spaces are preserved. On paste, the [Prevent leading spaces](lists.md#prevent-leading-spaces) options can remove spaces at the start of the destination line. Indentation and spaces between words are preserved.

## Editable formats

[Note width and position](manual.md#note-width-and-position) and line spacing are local reading preferences. New libraries start with a centered 700 px note and 1.60 line spacing. Resizing the note reflows text on screen. Saving preserves paragraph boundaries and explicit line breaks inserted with Shift+Enter.

Horizontal scrolling for deeply nested branches affects only the screen. It leaves the file, printed pages and PDF output unchanged. Indenting with Tab changes the structure of the note and is saved.

| Feature | Representation in the file |
| --- | --- |
| Paragraphs and headings | Blank lines and ATX headings at levels 1 through 6. |
| Bold, italic, strikethrough and code | CommonMark delimiters and GitHub Flavored Markdown (GFM) strikethrough. |
| Line break within a list item or paragraph | A Markdown hard break or a `br` element. |
| Lists | Hyphen bullets, decimal numbering and GFM task checkboxes (`[ ]` or `[x]`). |
| Task with a marker | `1. [ ] Review` keeps the number and checkbox. In `- [x] <!--notarium:bullet-->Reviewed` the comment indicates that the author also applied a bullet. |
| Table with a header | A GFM pipe table. The header separator records each column’s alignment. |
| Table with dimensions, cell formatting, visual groups, a link ID or multiple blocks per cell | An HTML table with `table`, `tr`, `th` and `td`. Tables without headers, tables with merged cells and nested tables also use HTML. |
| Explicit numbering format | An HTML list with the supported `data-list-format` attribute. |
| Numbering sequence or glyph chosen for one line | `data-marker-style` on the `li`, as in `<li data-marker-style="lower-roman"><p>Topic</p></li>`. |
| Blockquote, horizontal rule, code block | A quote starting with `>`, a thematic break or a code fence with an optional language. |
| Link | A Markdown link to an HTTP, HTTPS or mailto address, or to another library note at `arvotsuki://note/<uuid>`. |
| Inline tag | `[#Studies/Law](arvotsuki://tag/<uuid>)` or the HTML form `<span data-notarium-tag="<uuid>">#Studies/Law</span>`. |
| Inline formula | `$x^2 + y^2$` |
| Display formula | `$$` on separate lines before and after the TeX. The parser also accepts `$$y=x^2$$` on a line of its own. |
| Embedded website | `<figure data-notarium="website"><a href="https://example.org/">Example</a></figure>`. The note stores the HTTP or HTTPS address and link label. In each new app session the card waits for a click before loading the site. Navigation and full-screen mode preserve the original address. |
| Local image | `![description](../assets/<uuid>.png)` with an optional title. JPEG, GIF, WebP and SVG also work. |
| Independent copy of an attachment | The `img` or `figure` for a local attachment gets `data-document-id="<uuid>"`. The path in `src` or `href` points to the same bytes. Without the attribute, the document ID comes from the UUID in the path. |
| Local copy with source address | **Save a copy in the note** stores the HTTP(S) address in `data-source-url` on the `<img>` or the media or document card (`figure`). The relative attachment path works offline. The context menu lets you open or copy the source address. |
| Direct image link | `![Map](https://example.org/map.png)`. The note retains the address for PNG, JPEG, GIF and WebP images. |
| Audio or video | `<figure data-notarium="media"><a href="../assets/<uuid>.mp3">Interview.mp3</a></figure>`. A direct HTTP or HTTPS URL also works. Looping defaults to on for each card. Turning it off saves `data-loop="false"` on the `figure`. |
| PDF, Markdown or TXT document | `<figure data-notarium="document"><a href="../assets/<uuid>.pdf">Handout.pdf</a></figure>`. Direct HTTP and HTTPS links and files ending in `.md`, `.markdown` or `.txt` also work. The note stores the name and reference. Opening or collapsing the preview leaves saved Markdown intact. |
| [PDF citation](#pdf-citations) | A Markdown link to `arvotsuki://pdf/…` identifies the document copy, annotation and citation format. |
| [Aseprite or LDtk project](manual.md#aseprite-and-ldtk-projects) | `<figure data-notarium="document"><a href="../assets/<uuid>.aseprite">Planet.aseprite</a></figure>` for a copy or `<figure data-notarium="document"><a href="arvotsuki://project/<uuid>.ldtk">Worlds.ldtk</a></figure>` for a link. Both accept `.aseprite`, `.ase` and `.ldtk`. Resolving an external address requires the original library record. The preview and absolute path stay out of Markdown. |
| [Other files and links](manual.md#files-and-attachments) | For a copy without a built-in viewer, use `<figure data-notarium="document"><a href="../assets/<uuid>.psd">Cover.psd</a></figure>`. External file links use `arvotsuki://project/<uuid>.<ext>`, including PDFs, images, audio and video. Only the library that knows this ID can resolve the path. Removing an extension association keeps existing cards readable. |
| Half-width website or PDF | `data-half-size="true"` on the `figure` halves both preview dimensions for that card. The setting survives collapsing the preview and saving a PDF copy. Restoring normal size removes the attribute. |
| Website or PDF viewport | The `figure` can store `data-width="480"` or `data-width-percent="75"` with or without `data-height="320"`. Height alone also works. Explicit dimensions override half width. |
| Media display in a note | **Display in note…** saves `data-playback-mode="auto"`, `"click"` or `"file"` on an audio or video `figure` or on the `img` of an image with display controls. **Use app preferences** removes the attribute. Two occurrences of the same file can use different settings. |
| Resized image | `<img src="../assets/<uuid>.png" alt="Description" width="320">`. Use `height` to size by height or `data-width-percent` for relative width. The other dimension follows the original aspect ratio. |
| YouTube card | A Markdown thumbnail image linked to the video, with its title as alt text. |
| Resized YouTube card or fixed start time | A `<figure data-video-id="…">` contains the link and thumbnail `img` with optional dimensions. A `data-resume="false"` attribute on the `figure` disables resuming. |
| Resized MP4, MKV or WebM video | The video `figure` can store `data-width="480"`, `data-height="270"` or `data-width-percent="75"`. |
| Underline | `<u>text</u>` |
| Highlight color | `<mark style="background-color:#ffe082">text</mark>` |
| Font, size and color | `<span style="font-family:Georgia;font-size:18pt;color:#664422">text</span>` |
| Indentation and alignment | `<p data-indent="2" style="text-align:center">text</p>` and equivalent heading attributes. |
| Paragraph group from an older version | `<p data-fold-group="0edba6a3-d4bf-499e-8791-000000000009">Topic</p>`. Consecutive paragraphs can share the same UUID. |
| Indented list item without a preceding sibling | `<li data-item-indent="1"><p>Text</p></li>` inside a supported HTML list. |
| Indenting only the first line of an item with descendants | `<li data-line-indent="1"><p>Topic</p><ul><li><p>Detail</p></li></ul></li>` inside a supported HTML list. |
| Explicit empty paragraph | `<p></p>` |

ArvoTsuki still reads and saves valid `data-fold-group` attributes on paragraphs. The group stays visible in full unless it belongs to a [collapsed heading section](manual.md#headings-and-lists).

The library records each collapsed heading’s position for that revision of the note and, when needed, the end of its hidden content. Text added between closed sections stays visible when you reopen the note. Markdown preserves explicit blank paragraphs and all text in reading order.

Font names and sizes match the toolbar options. Text colors accept hexadecimal RGB. Highlights use the ten toolbar colors and seven soft OCR shades in the [allowed colors](../src/shared/highlights.ts). OCR uses the same `mark` element for paragraphs and cell text. **Remove highlight** keeps cell backgrounds and other formatting. Alignment can be `left`, `center`, `right` or `justify`. The `data-indent` attribute stores an integer number of visual steps. Other Markdown readers need explicit support to display this indentation.

OCR table output uses standard cell backgrounds. **One cell per column** creates a single-row table with line breaks inside each cell. Marker conversion produces the editor’s usual list, lettered item and task nodes. The rest of the recognized text remains literal, even when it contains HTML or Markdown syntax.

The editor treats each inline tag as a unit. Its UUID identifies the tag. The label records its path at insertion, with up to six levels separated by `/`. The library supplies the current path and color, even after renaming, moving or merging tags. These display changes preserve the note file and its history. For an unknown UUID the editor shows the saved label. HTML copying retains the UUID and label. Pasting as plain text keeps just the label.

A tag link takes a single plain text label starting with `#` and no link title. In HTML the `span` contains only this text and the `data-notarium-tag` attribute. Names may include accents, spaces and punctuation. The editor escapes special characters on save. When opening a file, unlinked text such as `#Studies` and examples in Markdown code remain literal.

Numbered lists keep counting across items with and without checkboxes. In hyphen lists, `- [ ] Review` and `- [x] Done` are simple tasks. The reserved `<!--notarium:bullet-->` comment lets ArvoTsuki reopen a task with an explicit bullet. Changing the display preference leaves the file intact. With the default **Bullets only**, the task command replaces a bullet with a checkbox and the bullet command reverses the change. Numbered items keep their numbers throughout the task cycle. The list marker precedes `[ ]` or `[x]` in the file, as specified by [GFM task lists](https://github.github.com/gfm/#task-list-items-extension-).

A task without text may include `<span></span>` after its checkbox so a GFM reader recognizes the empty item. For lists inside cells and lists with special formatting, ArvoTsuki writes HTML with `<input type="checkbox" disabled>` at the start of the task. The `checked` attribute marks a completed task.

In an HTML table, `align` on a `th` or `td` can be `left`, `center` or `right`. For example, `<th align="center">Total</th>` and `<td align="right">150</td>` can share a column. A paragraph’s own `text-align` takes precedence over cell alignment. When alignment becomes uniform per column and the rest of the table fits GFM, saving switches back to pipes.

Vertical alignment positions all blocks in the cell together and works alongside horizontal alignment. Top is the default. Center and bottom use `data-valign="middle"` and `data-valign="bottom"` alongside the `vertical-align` style for other readers. Pasting HTML also recognizes `valign`. Text rotation uses `data-cell-rotation` with `90` or `270` degrees.

Cells in a visual group retain separate `th` or `td` elements. They share a UUID in `data-visual-group`, prefixed with `h-` for horizontal groups or `v-` for vertical groups. The `data-hidden-borders` value adds up the hidden sides (top 1, right 2, bottom 4, left 8). For example, `data-hidden-borders="10"` hides both vertical sides. Readers that ignore these attributes can still read each cell.

In a table’s context menu, **Hide row dividers** and **Hide column dividers** affect the whole table while preserving its outline. The `table` element records the choice in `data-hidden-dividers` as `rows`, `columns` or `both`. **Show row dividers** and **Show column dividers** restore the corresponding per-cell borders. Restoring both directions removes the attribute and simple tables can return to GFM.

When you align a list independently within a cell, ArvoTsuki writes the same `text-align` on paragraphs and headings in items and subitems. The editor uses that value to position the whole list. Other readers may align the text of individual items.

A table can consist of one cell. When you resize a column or row, ArvoTsuki stores its dimensions in pixels before zoom. For example, `<tr data-row-height="48"><td data-colwidth="160"><p>Note</p></td></tr>` represents a 160 px cell in a row at least 48 px tall. Content can increase row height. External readers must recognize the attributes to reproduce these dimensions. Merged cells use HTML `colspan` and `rowspan`.

Backgrounds are stored per cell, as in `<th style="background-color:#dbeafe"><p>Deadline</p></th>`. Semitransparent colors use the last two digits of `#rrggbbaa` for opacity. The editor selects light or dark text against the background while retaining manually applied text colors. Removing all backgrounds returns GFM-compatible tables to pipe syntax.

A table pasted into an indented paragraph stores its indent level in `data-table-indent`, from 1 to 16. For example, `<table data-table-indent="2">` offsets the block two steps from the available margin. When the note narrows, the editor temporarily reduces the offset to make room for columns. Widening the note reveals the chosen indent again.

Indented tables also scale column widths proportionally to fit. Saved widths return when space allows or you remove the indent. If the narrower columns still do not fit, the table scrolls horizontally. Dragging a divider changes the saved width of the corresponding column.

When pasting HTML, column or cell widths and row heights can come from attributes or styles. ArvoTsuki uses available note width to resolve proportions and fit wide tables. Heights remain minimums so text can wrap. If the source supplies only an overall width, such as 420 px, ArvoTsuki stores it and the editor distributes space according to each column’s content. Simple Markdown tables remain in GFM until an edit requires HTML, such as setting a dimension manually. See [GFM tables](https://github.github.com/gfm/#tables-extension-).

The editor converts list markers into nested ProseMirror structures. Indentation in the file follows the parent marker’s width, including the change from 9 to 10. Each list owns its starting number. The reserved comment `<!-- notarium:list-boundary -->` separates adjacent independent lists where Markdown might merge them. Removing the marker from a multiblock item uses a restricted HTML wrapper, `<div data-notarium="unmarked-item">`, to keep the paragraph and descendants together until the next edit.

When Backspace at the start of text removes a marker, the wrapper can retain the horizontal text position in `data-marker-gutter`, even for single-paragraph items. In `<div data-notarium="unmarked-item" data-marker-gutter="3.57 0.2"><p>Text</p></div>`, the marker column spans 3.57 em and the gap before the text is 0.2 cm. The attribute accepts widths from 0 to 9 em and gaps from 0 to 1 cm, with up to three decimal places and a decimal point. ArvoTsuki reapplies these values when reopening the note.

When you remove a number or bullet with the button, menu or shortcut, the paragraph or heading returns to its own indent. A block that already had one level of indent keeps `data-indent="1"` even while the marker is visible. On the wrapper, `data-marker-gutter="children 3.57 0.2"` reserves the column only for subitems and continuations. The units and limits are the same as in the form without `children`.

If the removed marker was the widest in the list, remaining segments may retain the minimum column width in `<ol data-marker-width="3.57">` or `<ul data-marker-width="3.57">`. This preserves the alignment of neighboring items. The same range of 0 to 9 em applies.

When you dismiss a suggested wide number or checkbox, the wrapper can record extra space on the first line in `data-head-marker-space`. For example, `data-head-marker-space="2 1.125 0"` reserves another 1.125 em for text at the second indent level. The last two values give widths in em and centimeters, as in `data-marker-gutter`. Children keep their own columns.

Markdown lists use the numbering and bullet styles from local preferences. Choosing a style for the whole list from the toolbar dropdown stores hierarchy, glyphs, alignment and marker spacing in the list’s `data-list-format` attribute. Sublists inherit the style from the nearest ancestor with this setting.

**Markers by level** is a library preference. When unchecked, the editor uses the style for the first level at every indent. Toggling the checkbox preserves the note’s Markdown, including hierarchy and explicit item styles.

The [**Default** bullet style](lists.md#markers) has eleven levels. Changing the bullet style preserves the three numbering sequences in `data-list-format`. Older lists with explicit four-, six-, ten- or eleven-level styles keep their original cycle when saved and reopened.

**Chess (solid only)** uses `chess-king chess-queen chess-rook chess-bishop chess-knight chess-pawn` (♚ ♛ ♜ ♝ ♞ ♟). **Chess 2** adds `hollow-chess-king hollow-chess-queen hollow-chess-rook hollow-chess-bishop hollow-chess-knight hollow-chess-pawn` (♔ ♕ ♖ ♗ ♘ ♙) for twelve levels.

**Chess** keeps the order of **Chess 2** and replaces just the king, queen and pawn. Levels 1, 2 and 6 use `chess-king-2`, `chess-queen-2` and `chess-pawn-2`. Levels 7, 8 and 12 use `hollow-chess-king-2`, `hollow-chess-queen-2` and `hollow-chess-pawn-2`. Glyph IDs remain stable even if the style name changes.

**Chess and suits** combines the six solid **Chess** pieces with `spade heart club diamond` (♠ ♥ ♣ ♦) for ten levels. The previous sequence with the original pieces remains valid in existing notes.

Diamonds use `diamond` (♦) and `hollow-diamond` (♢). Triangles use `triangle-right` (▶), `hollow-triangle-right` (▷), `triangle-up` (▲) and `hollow-triangle-up` (△). The dash uses `dash` (–). These names work in both `data-list-format` and `data-marker-style`. For example, `<li data-marker-style="dash"><p>Topic</p></li>` fixes the dash on that line. A plain Markdown list’s hyphen follows the level’s style.

When adding, changing or removing a number or changing a numbered item’s indent, ArvoTsuki can recalculate subsequent numbers according to **Update numbering of subsequent items**. The editor stores the sequence starts needed to preserve numbers on other lines. Each start appears in the first decimal marker of a Markdown segment or in the `start` attribute of an HTML list. Correcting a gap can reunite adjacent segments of the same style into a single list.

Choosing an individual sequence or glyph in the same menu fixes the style of the item at the cursor. With several markers selected, each item gets its own `data-marker-style`. For example, switching the second item of a decimal list to letters displays **1., B., 3.** The editor accepts numbering sequences in `ol` and glyphs in `ul`. It validates these attributes on open and paste. Other HTML readers may show native `ol` and `ul` markers.

When you break a line or change its indent, the suggested marker continues the sequence above at the same level. If there is none, the editor looks below for the next marker at that level, scanning past nonempty subitems. A blank line at any indent or a line at a shallower indent ends the search. Without a reference, the suggestion can inherit the original marker type and use the style for the new level. `Ctrl+;` selects numbering and `Ctrl+.` selects bullets. Typing or pasting text accepts the suggestion and adds the marker to the saved note.

Changing, undoing or redoing indentation on an unmarked line can also suggest a bullet or the next number at that level. The suggestion remains visual until accepted. Click it to accept, or use Ctrl+Enter outside a table. On a nonempty line, editing the text or leaving the line also confirms it. A marker typed or pasted at the start takes precedence over a suggestion.

Esc dismisses the suggestion and keeps the indent. At the end of text, Enter opens another unmarked line at the same indent. At the start or middle of text or on an empty line, Enter dismisses the suggestion in place. Backspace at the start does the same. Each subsequent press removes one level and shows a new suggestion if a reference marker exists.

When no previous sibling can contain a sublist, `data-item-indent` records the item’s extra offset. On marked items the value is a nonnegative integer number of indent steps. In a `<div data-notarium="unmarked-item">` wrapper a negative value subtracts steps inherited from a parent. This lets an unmarked branch between two sublists change indent while preserving siblings and their sequences. The offset stops at the document margin. External readers that ignore this attribute may display normal list indentation. Ordinary nested lists still use Markdown markers.

With **Include subitems** unchecked, an item’s marker and first line can shift independently of its descendants. The `data-line-indent` attribute records whole steps, positive to the right and negative to the left. It can also appear on an `unmarked-item` wrapper when the marker is turned off. A zero adjustment needs no attribute. Other HTML readers may show ordinary list indentation. The toolbar preference stays in local settings. The note file stores the actual adjustment.

While typing or opening a note, the editor highlights literal addresses beginning with `http://` or `https://` without changing the Markdown. Pasting text creates explicit links and also accepts `www.` addresses, adding HTTPS. Pasting an address over selected text can use that text as the label. Addresses inside code stay literal.

Under **Preferences → Links**, **Automatically turn web addresses into links** controls recognition of literal addresses and creation of links on paste. Toggling it preserves saved content and explicit HTML and Markdown links. The `[label](https://example.org)` shortcut has its own setting under **Preferences → Markdown as you type**.

**Convert addresses to web links** creates explicit links for complete `http://`, `https://` or `www.` addresses in a selection. The editor validates syntax locally. Conversion also works with automatic recognition off.

**Convert web links to plain text** preserves the text and styles of labels such as “Manual”. To keep a visible address from being recognized again, the format supports `<span data-notarium-no-auto-link="true">www.example.org</span>`. Only `span` elements with the value `true` qualify. The address remains searchable as text. Creating an explicit link removes this exception from the linked range.

Under **Tools → Preferences → Embed pasted links**, choose whether to turn a standalone pasted address into a card. The default is off for websites and on for direct PDF links. To override either or both choices for the current note, open **Note options → Website and PDF embeds…**. To embed an existing link, right-click it. These preferences live in the local profile and apply to new pastes.

Website cards retain a plain text link for other readers. In-note search finds the label, and the links panel indexes the saved address. Confirming **Update original link…** replaces the card’s `href` with the URL of the page you visited. A label showing the old address updates with it. Custom titles stay intact.

Markdown excludes visited content, browsing history and `iframe` elements. The parser accepts a single HTTP or HTTPS link without credentials inside the `figure`. Unsupported structures remain available as recoverable Markdown source.

An internal link looks like `[Level plan](arvotsuki://note/0edba6a3-d4bf-499e-8791-000000000008)`. The UUID identifies the note in the library. Renaming or moving the target preserves the link and its label. If the target goes to Trash, restoring that note makes the link work again.

A notebook address takes the form `arvotsuki://notebook/<uuid>`. A heading link uses `arvotsuki://note/<note-uuid>#heading-<heading-uuid>`. The first link to a heading gives it an ID in the document, as in `<h2 data-heading-id="0edba6a3-d4bf-499e-8791-000000000009">Outline</h2>`. Ordinary headings keep standard Markdown syntax. Renaming, reordering or cutting and moving a section within the same note preserves its ID. A copied section gets a new one.

A table link uses `arvotsuki://note/<note-uuid>#table-<table-uuid>`. The target note stores the UUID in `<table data-table-id="0edba6a3-d4bf-499e-8791-000000000010">`. The table switches to HTML to preserve the address. A link inside another cell can point back to the original table.

Choosing a suggestion after `[[` inserts a Markdown link with text and a target. An alias becomes the label of that occurrence. Alternative names for target searches live in library metadata. The editor draws the count and external glyph outside the document.

Closing `[[Name]]` without a matching target creates an ordinary link to `arvotsuki://note/<uuid>`. The library [reserves the UUID](storage.md#pending-links) until you create the note. Pending links have a dashed underline and a button showing separated chain links. An unavailable note gets a wavy underline and a slashed link icon. Creating a reserved note, deleting a target or restoring one from Trash leaves the source notes’ Markdown and revisions intact.

When you [repair a link](storage.md#recovering-links-and-renaming-notes) by choosing another note or creating a replacement, the editor changes the address and preserves the label and formatting. **Also update…** includes other occurrences of the same address. If the old link pointed to a heading or table, the new address opens the chosen note without the previous anchor.

**Update link name** and **Tools → Review links… → Update names** replace the text of selected occurrences and preserve their addresses. **Delete pending link** and **Delete broken link** remove the link from one occurrence while keeping its text and formatting. **Ctrl+Z** undoes the removal.

A conversation copied as HTML may include labeled links and clickable images. ArvoTsuki keeps each destination and saves the image as a local attachment if the clipboard supplies its data or a reachable image address. Pasting a reply as Markdown preserves the label and address for both `[Manual](https://example.org/guide)` and references such as `[Manual][1]` with a matching definition.

Images copied to the library go into `assets`. Pasting, dragging or selecting multiple files with **Insert image** preserves image order. GIF and WebP files retain their original bytes and work offline. To move attachments with Markdown, keep `assets` beside `pages`.

To insert images, audio and video together, right-click the insertion point or press **Shift+F10**, then choose **Insert files…**. All formats start checked. Uncheck the ones you want to hide and click **Choose files…** to select one or more files. The JPEG filter includes `.jpg` and `.jpeg`. Extensions registered in Preferences also appear. To include a new format, use **Other files…**.

[**Insert files…**](manual.md#insert-files-in-a-note) defaults to copying files. If you choose **Link to original**, Markdown stores the filename and a reference with an ID and extension. The local path stays in the library catalog. The library backup includes only the link.

For MP4, MKV or WebM video and MP3 or M4A audio, paste the files, drag them into the note or use **More formatting → Insert audio or video…**. The note records the name and relative path of each local copy. Pasting a direct address with one of these extensions preserves the URL, including query parameters. Each item gets its own card. Under **Tools → Preferences → Audio and video files**, choose click-to-play, autoplay or display as a file or link.

In **Audio and video files**, **Show thumbnails of attached videos** defaults to on. MP4, WebM and MKV cards display a video frame when they come into view. Click the thumbnail to start playback. **Load thumbnails for linked videos** fetches a frame from the site and defaults to off. **Show as file** and **Show as link** display the item’s name.

Under **Tools → Preferences → Images, videos, and audio**, choose how to show attached GIFs and WebPs. Animations play on opening the note by default. You can also show a thumbnail with a play button or list the filename.

Pasting or dragging an HTTP or HTTPS address for a PNG, JPEG, GIF or WebP stores that address. The format can appear at the end of the path (`.png`, `.jpg`, `.jpeg`, `.gif` or `.webp`) or in the `format` query parameter. This also covers `.gifv` images on `media.tumblr.com` and its subdomains. **Direct image links** defaults to **Load on click**. Use **Show image** for PNG and JPEG or **Play** for GIF and WebP. You can also load automatically or show only the link.

Under **Tools → Preferences → Images, videos, and audio**, turn on **Show selected image information** for the original format and pixel dimensions. This option starts off. The information appears only while an image is selected and stays out of Markdown, even after resizing.

To use an image offline, choose **Save a copy in the note** on its card or enter its address under **More formatting → Image from URL…**. The option to include the source adds an editable link below the inserted image.

An SVG drawing in a conversation’s HTML becomes an attached `.svg` file. The note stores its Markdown reference and any hyperlink on the image. The vector stays sharp as you zoom in. **Copy image file** and **Save image as…** provide the vector. **Ctrl+C** also offers a PNG version for raster editors.

Turn on **Import conversations saved as HTML** under **Tools → Preferences** to show **File → Insert conversation from HTML file…**. ArvoTsuki imports messages in document order. When the HTML identifies each author’s role, the importer uses the labels **Você** (you) and **Assistente** (assistant). Images embedded in the HTML or stored in the page’s companion folder become attachments. A separate option, **Download external images when importing HTML**, also retrieves images available over HTTP or HTTPS. Both options start off.

With downloads off, the page linked from a thumbnail or caption remains accessible. **Paste the web address below the image** can also include **Open image** when there is a target page. If the HTML supplies only an image, **Open image** keeps its original address. To reproduce a dynamic panel’s appearance, the file must supply the drawing, an image or a screenshot.

Each occurrence in a note has its own dimensions. Pixel sizes are integers from 1 to 6,000 before zoom, allowing small sizes saved in earlier versions to reopen. Relative width is an integer from 1 to 100 without a percent sign and follows available column width. Choose either pixels or relative width. Images and videos store only one dimension to preserve aspect ratio. Websites and PDFs can also set the viewport height. Restoring automatic size removes the size attributes. The original files stay intact.

Automatic sizing respects column width and, on screen, caps image height at 75% of the window height before zoom. Handles and size-matching commands use the dimensions shown in the note. The editor rounds the selected dimension to the nearest logical pixel. Temporary adjustments to fit a narrow column preserve the chosen size.

When shrinking an image, the longer side stops at 64 px or at the original size if the file is smaller. Older images saved below that limit display at the limit. Opening a note preserves the saved value until you choose a new size.

When pasting a Joplin note, ArvoTsuki looks up each image reference in the active local Joplin profile, copies the bytes into `assets` and writes a relative path in the note. If the clipboard contains only a hexadecimal image name, the editor can also recover it when the name identifies exactly one attachment in the local Joplin catalog. If a resource is missing from mixed content, its description remains in the text and the editor displays a warning.

**Show a thumbnail when pasting YouTube links** defaults to on. A video link on its own line becomes a card. Turning this off keeps the address as a hyperlink. Links within sentences stay in place. When online, ArvoTsuki loads the thumbnail from `i.ytimg.com`. Offline, the card shows a video icon. Click play to expand the card and watch in the note. Click the title to watch in a browser, including when the video owner restricts embedding.

Markdown stores the title, thumbnail and video address as shown in the table above. A custom size applies to both the thumbnail and player and travels with a copied card. The player also works with older cards. Playback progress, expanded state and reading position stay in the local profile.

**Edit title…** updates the thumbnail’s alternate text, including the `alt` attribute on HTML cards. **Get title from YouTube** uses the video ID, including for Shorts links, and fills in the field for review. Saving makes that card’s title searchable offline. Other cards for the same video keep their own titles.

When you insert a link without a title, automatic lookup uses the same field. You can turn it off under **Images, videos, and audio**. Opening a note preserves the saved captions, including “YouTube video”. Use **Tools → Get YouTube titles…** to review updates to those captions. Long titles appear with an ellipsis on screen. The Markdown keeps the full name.

When you paste or insert a link with `t=191`, `t=191s`, `t=3m11s`, `start=191` or `#t=191`, the card stores **3:11** in the destination address as `&t=191s`. The same rule applies to links inside resized cards, with `&amp;` in HTML. Copying the card preserves the original start time. Watching leaves the link unchanged. The profile tracks resume positions by note, video, start time and order among identical cards. Once playback ends, the next play uses the link’s start time again.

**Edit start time…** changes the time in the card address. Zero removes the time parameter. **Resume where I left off** defaults to on, including in older notes. Turning it off saves `data-resume="false"` and always starts at the link time without reading or updating local progress. **Always from the beginning** sets the start time to zero and turns off resuming. Copying the card carries both choices. Copying just the link retains only the start time.

The [speed and frame controls](manual.md#playback-speed-and-frame-stepping) affect playback. Opening the bar, showing the current position, changing speed, or stepping through frames of an attachment leaves the document untouched. Library backups include per-item speed preferences, bookmarks with millisecond precision, and [bookmarks by frame number](manual.md#bookmark-a-gif-or-webp-frame) for animated GIFs and WebPs.

**Bookmarks for this media** are stored in the library database and included in backups. Adding, editing or deleting a bookmark preserves the note’s Markdown. For local audio, video, and animation, the `data-document-id` attribute identifies each [independent copy’s](manual.md#shared-attachments-and-independent-copies) bookmark list. Without that attribute, an attachment uses the original file’s list. ArvoTsuki groups web bookmarks by YouTube video, Spotify episode, or direct file URL without its time fragment. Two cards for the same YouTube video can start at different times and share the list. Exporting just Markdown retains the card’s start time and omits the bookmarks.

A thumbnail on its own line can identify a video through the link around the image or the ID in an official thumbnail URL such as `https://i.ytimg.com/vi/VIDEO_ID/hqdefault.jpg`. With **Show a thumbnail when pasting YouTube links** on, it becomes a card. With the option off, a linked image keeps both the image and destination, and a video address pasted alone becomes a text link.

## Markdown files in cards

When you [edit a Markdown file](manual.md#edit-a-markdown-file), the text stays in the file. The note stores a reference. Saving a library copy updates only the edited card’s address. For a linked file, the address stays the same. **Convert to note** creates an independent document from the current text.

A link to a heading in the same file uses a fragment such as `[Résumé](#résumé)`. Right-click the heading and choose **Copy section link** to get the correct fragment, including accents and a numeric suffix for repeated headings. In the card, click the link to follow it in reading mode or **Ctrl+click** while editing. The return arrow beside the heading stays out of the file.

The card and **Visual** mode in the **Edit** window preserve front matter and the syntax of untouched blocks. Content the editor cannot safely represent appears as source text. For simple edits, the editor tries to replace just the changed text and preserve the surrounding markup. For example, checking a task can change just `[ ]` to `[x]` while leaving the other list items intact.

When you move list items with **Alt+↑** or **Alt+↓** in the visual editor, numbers stay in their original positions. For example, a list written with `3)`, `4)` and `5)` keeps those numbers in that order. Formatting and nested items move with the text. Inside a code block, lines stay within the fences.

For larger edits, the editor may standardize spacing and delimiters or use HTML for a highlight or an empty paragraph. Before saving, it reads back the generated Markdown and checks that its structure matches the edit. If conversion fails, undo the change. For precise control over syntax, open **Edit** and change the text in **Source** or **Side by side**.

## PDF citations

A citation from an attached PDF is a Markdown link. Even when the label shows just a page number, the annotation UUID distinguishes two passages on that page.

```markdown
[P. 12](arvotsuki://pdf/0edba6a3-d4bf-499e-8791-000000000001/0edba6a3-d4bf-499e-8791-000000000002/0edba6a3-d4bf-499e-8791-000000000003/0edba6a3-d4bf-499e-8791-000000000001/0edba6a3-d4bf-499e-8791-000000000004/12/page/ffe596 "Handout · P. 12 · Definition")
```

The address follows the pattern `arvotsuki://pdf/<document>/<annotation>/<source-note>/<file>/<occurrence>/<page>/<format>/<color>`. The first five fields are UUIDs. The original document’s UUID matches that of the file in `assets/`. An independent copy has its own document UUID. Sending citations assigns an occurrence UUID to each new citation. Pasting the same link several times can repeat that ID.

The source note is the first place the reader checks. The reader matches the file, its reading state and the annotation against cards and file properties in active notes. Moving a card preserves the citation address. If several notes still contain that copy and the source note no longer does, the reader asks which note to open. A file property without a matching card opens in a separate reader.

The page number starts at 1 and records where the annotation was when you created the citation. If the reading or annotation disappears, the label and address stay in the Markdown. The link becomes unavailable even if the file remains in `assets/`.

| Format | Generated label |
| --- | --- |
| `panel` | A panel with the passage, title and page |
| `text` | Up to 100 characters of the passage, an ellipsis if truncated, and the page |
| `page` | Page |
| `title` | File title |
| `dots` | Ellipsis |

The color is a six-digit hexadecimal value without `#`, or `none`. Changing one occurrence’s format updates its label, link title and format field. Expanding the panel or viewing the preview preserves the Markdown. The library database stores [annotation positions, rectangles and comments](storage.md#pdf-reading-position-and-annotations). External readers can show the text saved in the note. Opening the passage requires ArvoTsuki and the matching library.

## Math formulas

Enclose TeX in dollar signs, as in `The area is $A = \pi r^2$.` Keep the dollar signs next to the expression. For a literal dollar sign in Markdown, use `\$`. Prices such as `R$ 12,50` and examples in code remain text. ArvoTsuki preserves the original expression even if the TeX contains an error.

Use a block for a display formula or several lines.

```tex
$$
\begin{pmatrix}
  a & b \\
  c & d
\end{pmatrix}
$$
```

Display formulas default to centered at 100%. Choose one of five alignments and adjust the size from 50% to 400% (4×). These settings leave the TeX intact. ArvoTsuki stores custom options in consecutive comments immediately after the closing delimiter, in this order.

- `<!-- notarium:graph=… -->` stores graph settings as URL-encoded JSON.
- `<!-- notarium:math-size=150 -->` sets the size to 150%. Returning to 100% removes this comment.
- `<!-- notarium:math-align=left -->` aligns the formula to the left. Use `right` for right alignment. The intermediate positions `center-left` and `center-right` leave 25% and 75% of the free horizontal space to the left of the expression, respectively. Centering removes this comment.
- `<!-- notarium:math-background=#ffcc00 -->` sets a background color using six hexadecimal digits after `#`. Restoring the default background removes the comment.

Other editors can still read the formula. Unrecognized comments remain available as source.

When formatting requires HTML or dollar signs would be ambiguous, the file uses `<span data-notarium-math="inline" data-tex="x^2">x^2</span>` or `<div data-notarium-math="block" data-tex="y=x">y=x</div>`. The text must match `data-tex` after decoding HTML entities. The optional attributes `data-graph`, `data-math-size`, `data-math-align` and `data-math-background` store graph settings as JSON, size percentage, alignment and background color, respectively.

Converting a display formula to inline makes it follow the surrounding text’s size and alignment. ArvoTsuki keeps custom options in the `span` so they return if you switch back to a block. Inline formulas without custom options still use `$…$`.

## Applying headings in the editor

The **Paragraph style** dropdown shows the current selection’s style. Choose **Paragraph** or **Heading 1** through **Heading 6** to apply it. The button to the left of the arrow remembers your choice so you can apply it to other lines. The dropdown shows **Mixed** when the selection spans different styles.

With the cursor inside a word, the heading applies to the whole paragraph. Dragging or extending a selection with Shift includes the paragraphs between the endpoints. For separate lines, click the first and Ctrl+click to add or remove others. The editor highlights the lines selected for headings and list markers. Esc or a plain click in the editor clears this selection. Clicking a link still opens its address.

Applying a heading creates one undo step. It changes the affected paragraphs and headings, even inside lists, while retaining indentation, alignment and character formatting. Shift+Enter breaks stay in the same paragraph. Code blocks and preserved Markdown source blocks keep their types.

## Code blocks

At the start of a paragraph, type three backticks or three tildes, an optional language and **Enter** or **Space**. The selector at the bottom lets you change the language later. The editor preserves the original name, including abbreviations such as `js` and unrecognized languages, until you choose another one. **Plain text** removes the language hint.

The file stores only code and language. Inside an HTML table, the `code` element carries the language in `data-language`. Controls and colors belong to the UI. Syntax highlighting works offline and may be skipped for very large blocks. Editing and copying remain available.

## Markdown as you type

Open **Tools → Preferences → Markdown as you type**. The main switch pauses or resumes conversion while remembering individual rules. Changes apply to open tabs. Opening a note still parses its Markdown, and toolbar commands remain available.

| To create | Type |
| --- | --- |
| Bold or italic | `**word**` or `__word__` for bold, `*word*` or `_word_` for italic. |
| Underline, strikethrough or highlight | `++word++`, `~~word~~` or `==word==`. |
| Heading | One to six `#` signs and a space at the start of the paragraph. |
| Bulleted list | `-`, `+` or `*` and a space at the start of the line. |
| Decimal numbering | At the start of the line, type one to nine digits, a period and a space. For example, `13. ` starts at thirteen in the style for that level. |
| Roman numbering | A Roman numeral from I through MMMCMXCIX, a period and a space. `IX. ` starts at nine in uppercase and `ix. ` uses lowercase. The list retains the style across saves, reopening and continuing with Enter. |
| Alphabetic numbering | A letter from a to z, a period and a space, as in `b. ` or `B. `. Lowercase letters also accept a closing parenthesis, as in `b) `. Counting starts at the letter you typed. |
| Bullet from a period | `.` and a space at the start of the line. Enabled by default, this uses the same marker for the indent level as `- `. |
| Task | `- [ ]`, `- []` or `- [x]` and a space. On an existing bullet, type just the bracketed part and final space. In a plain paragraph, `[ ]` and `[x]` also work and `[]` stays literal. A numbered task keeps its number. |
| Blockquote or horizontal rule | `>` and a space for a quote, or `---` for a rule. |
| Inline code or code block | One backtick at each end of inline code. For a block, start a paragraph with three backticks and press Enter. You can include a language after the backticks. |
| Link or image | `[name](https://example.org)` or `![description](address)`. |

The editor applies formatting when you close the pair of delimiters. Typing `* text *` removes the asterisks, keeps both spaces and italicizes only the word *text*. A space at just one end also works. Spaces between words share the formatting.

Under **Markdown as you type**, choose whether leading and trailing spaces receive bold, italic, underline, strikethrough, highlight or code formatting. Only highlighting includes them by default. The toolbar and shortcuts such as Ctrl+B format the entire selection, including any selected spaces.

In an unmarked paragraph or on a continuation line after Shift+Enter, the prefix creates a marker on that line. At the start of an item that already has a number, bullet or checkbox, typing a numeral changes that item’s style and value. Subsequent items follow the change while their format matches and automatic renumbering is on.

Some letters also represent Roman numerals. To interpret `d. `, the editor checks the sequence at the same visible indent, even if the file stores the items in nested lists. After `a., b., c.`, the marker `d.` means the fourth item. If you removed the first letter of a sequence, the next item’s letter can also indicate how to restore it. Outside a matching alphabetic sequence, `d.` means Roman 500. With `d) `, the letter always means the fourth item. See [changing a number marker](lists.md#change-a-number-marker).

Underlining with `++` is an ArvoTsuki typing shortcut. The note saves it as `<u>text</u>`. Opening an external file containing `++text++` displays those characters literally. Double underscores remain available for bold. Syntax examples inside a code block stay literal.

## Footnotes

A reference such as `Third edition[^source].` points to a definition at the end of the note, `[^source]: Published in 2024.` The superscript number follows reference order in the text. The file’s label identifies the footnote even after renumbering. References created in ArvoTsuki use `fn-` followed by a UUID. Multiple references to the same definition share text and number.

The editor reads GFM definitions with plain text, including multiple paragraphs, and labels made up of ASCII letters, digits, hyphens or underscores. Formatting characters typed in the footnote box are saved as literal text. HTML copying carries the ID and content in `<sup data-footnote-id="…" data-footnote-text="…"></sup>`. Rich blocks can also use this representation to keep the reference alongside paragraph formatting.

## Interoperability and limits

The integration uses the mdast ecosystem’s CommonMark parser with GFM extensions, an explicit mapping to the Tiptap schema and the mdast serializer. Tiptap also offers a beta Markdown extension. The explicit mapping lets ArvoTsuki validate custom marks, preserve unknown blocks and test the result across repeated round trips. [Tiptap Markdown documentation](https://tiptap.dev/docs/editor/markdown) · [mdast-util-from-markdown](https://github.com/syntax-tree/mdast-util-from-markdown) · [mdast-util-to-markdown](https://github.com/syntax-tree/mdast-util-to-markdown)

The first save after editing can normalize markers, escapes, delimiters and block separators. For example, a Setext heading can switch to `#`. Checks compare structure and text. For combinations of marks or spaces at selection edges that Markdown delimiters cannot reproduce, the writer uses an HTML block with escaped text, semantic elements and allowed styles. Readers with HTML disabled may hide these blocks or ignore their formatting.

Unreferenced, duplicate or incompatibly formatted footnote definitions stay in preserved source blocks. The same applies to reference link definitions, fenced YAML or TOML metadata, HTML outside the allowlist and unsupported tables, including tables exceeding 200 rows, 50 columns or 4,000 grid positions. These blocks appear as literal text. You can select them, move them when the selection allows or delete them. Use an external Markdown editor to change their syntax. The visual editing restriction applies to the block containing the unsupported structure.

Importing HTML from the clipboard uses DOMPurify and an allowlist of elements, attributes, styles and targets. Pasting drops executable elements, event attributes and external file paths. When opening existing Markdown, the reader represents unsupported fragments as inert source. Loading a note never executes HTML from the document.

When you copy a list hierarchy, ArvoTsuki includes each sequence’s starting number and the visible style of every marker. Pasting at a different level preserves numbers and glyphs. The Markdown file stores these details in the editor’s existing list attributes. See [copying and pasting a hierarchy](lists.md#copy-and-paste-a-hierarchy).

## Conversion performance

Saving reuses the Markdown of immutable ProseMirror blocks that stayed unchanged across transactions. Semantic verification rereads the entire note on every save, even when all but one block were reused.

In a local test with Node 24 on Linux, a synthetic note of 500 paragraphs, each with two sentences and one bold word, took about 28–32 ms to read and 31–32 ms to save again after a one-paragraph edit. With 1,000 paragraphs and about 148,000 characters, reading took 62–67 ms and a subsequent save 63–75 ms. Initial serialization of the 1,000 paragraphs took about 105 ms. These figures measure the in-memory codec alone, excluding layout, IPC and disk access. Results vary by hardware and content. Synchronous conversion can still delay a UI frame on long notes.
