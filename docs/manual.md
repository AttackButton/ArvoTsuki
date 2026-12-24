# ArvoTsuki user manual

[Português (Brasil)](manual.pt-BR.md) · [Home](../README.md) · [All guides](README.md)

[Open ArvoTsuki](#open-arvotsuki) and [write your first note](#your-first-note), or [import notes and attachments](#import-and-export-notes) from another app.

Each note is a Markdown file on your computer. Group notes in notebooks, search them offline, and switch between [libraries](#switch-libraries) to keep projects separate.

## Find a task

| Topic | Jump to |
| --- | --- |
| Organizing | [Notes and notebooks](#use-your-library) · [Templates](#note-templates) · [Tags](#tags-in-notes) · [Calendar](#calendar) · [Sorting](#sort-notes-and-notebooks) |
| Writing | [Format text](#select-and-format-text) · [Collapsed sections](#edit-and-move-collapsed-content) · [Headings and lists](#headings-and-lists) · [Tasks](#task-lists) · [Tables](#tables) · [Links and footnotes](#links-and-footnotes) · [Code](#code-blocks) |
| Math | [Formulas](#math-formulas) · [Interactive graphs](#interactive-graphs) |
| Files | [Attachments](#files-and-attachments) · [Markdown files](#edit-a-markdown-file) · [Images, audio, and video](#images-audio-and-video) · [Websites](#websites-and-documents) · [Aseprite and LDtk](#aseprite-and-ldtk-projects) |
| Reading | [PDF reader](#pdf-reader) · [Citations](#cite-a-passage-and-return-to-it) · [Read-only mode](#read-only-mode) · [Night mode](#night-mode) |
| Search | [Find a passage](#search-notes-and-passages) · [Search scans](#search-images-and-pdfs) · [Extract text from an image](#recognize-text-in-an-image) · [Manage OCR](#manage-ocr) |
| Workspace | [Tabs](#tabs-and-navigation) · [Split panes](#split-panes) · [Note width](#note-width-and-position) · [Move blocks](#move-blocks-and-paste-tables) · [Copy excerpts](#paste-excerpts-from-notes) |
| Recovery | [Autosave](#autosave) · [Version history](#note-version-history) · [Trash](#delete-and-restore-notes) · [Recover edits](#recover-notes) · [Backups](#automatic-library-backups) |
| Settings | [Language](languages.md) · [Shortcuts](#keyboard-shortcuts) · [Command palette](#command-palette) · [Plugins](#plugins) · [Transfer settings](#restore-settings) · [App version](#check-your-version) |
| Development | [Create notes from a script](#create-notebooks-and-notes-from-a-script) · [Architecture and data](#architecture-and-data) · [Tests and packaging](#test-and-package-the-app) |

## Open ArvoTsuki

[Download and verify the Linux or Windows package](../README.md#install-and-update) to run ArvoTsuki without installing Node.js.

**Coming from RC2?** RC3 leaves older profiles in place without searching for them or migrating them. Links starting with `folio-local://` won’t open. [Keep the originals and back up your libraries](your-files.md#before-you-open-rc3). Use a [separate test profile](getting-started.md#use-a-test-library) for RC3. The installed app and source build share the same [default profile](storage.md#profile-locations).

### Run from source

Install Node.js 24 LTS (24.15.0 or later in the 24.x series) and npm. From a desktop session, open a terminal in the folder containing `package.json`. Stay online through the first launch.

To test the app without opening your personal notes, set `ARVOTSUKI_DATA_DIR` to an [empty test folder](getting-started.md#use-a-test-library) before running `npm run dev`.

```sh
npm ci
npm run dev
```

`npm ci` installs the dependencies. `npm run dev` builds and opens ArvoTsuki. To build without opening the app, run `npm run build` after `npm ci`.

Next time, use `npm start` to reopen the last library in your usual profile. To reopen a [test profile](getting-started.md#use-a-test-library), repeat the command that specifies its folder.

### Run a local build

A packaged copy runs without Node.js installed. If you [built the package yourself](#test-and-package-the-app), look in `release/`.

- **Linux x64** — Open the AppImage. If it won’t start, check the file’s properties and allow it to run as a program.
- **Windows x64** — Extract the entire ZIP and open `ArvoTsuki.exe` in the extracted folder.

### Your first note

On first launch, choose a folder for [automatic backups](#automatic-library-backups) or click **Set up later**. ArvoTsuki starts in dark mode and uses your system language if available.

1. In the English interface, open **ArvoTsuki examples → Start here**.
2. **Ctrl+click** the **Sample list** link to open the reading guide in **Templates**. Try changing a question or checking off a task.
3. To start your own note, select a notebook, click **New note**, type a title, and press **Enter**. Click in the note to start writing.

You can edit or delete the sample notebook. ArvoTsuki creates it only once, in your original library. Next, try the [book club example](getting-started.md) or practice [restoring a note from the Trash](your-files.md#restore-a-deleted-note).

**Change the interface language.** Open **Tools → Preferences → Interface language**. Choose English, Português (Brasil), 简体中文, हिन्दी, Español, or 日本語. Click **Save** and reopen ArvoTsuki. Your notes and existing examples stay in their original language. See [how to change the language or add a translation](languages.md).

**Work offline.** You can write, search, open local files, and use **Tools → Quick guide** offline in all six languages. ArvoTsuki includes its own fonts. Websites, YouTube thumbnails and videos, linked online media, and additional OCR language downloads use the network.

### Switch libraries

Click the library name at the bottom of **Notebooks** or open **File → Libraries**. Select the library you want to open. ArvoTsuki saves your edits before switching. If it can’t save, the current window stays open.

The window keeps its size and position when you switch libraries. If you maximized it, it stays maximized. When you start ArvoTsuki again, it restores the window on an available screen.

- **New library…** creates an empty library in a folder named after it. By default, that folder goes under `libraries/` in your profile’s data directory. Select **Choose another folder** to put it elsewhere. Once the library opens, click **Create first notebook** in the sidebar or **Create note** to start writing.
- **Open library…** lets you choose a folder that already contains an ArvoTsuki library. Only open libraries you trust. Linked media can access the internet and scheduled backups can resume.
- **Restore backup…** [opens a dated backup as a new library](your-files.md#check-a-full-backup).
- **Manage libraries…** lets you open a library’s folder, change its display name or choose **Remove from list**. Removing an entry leaves the files in place. Your original library and the one you’re using always stay on the list.

Your profile remembers your libraries and which one you used last. If that library is unavailable at startup, ArvoTsuki opens the original and displays a warning. If you disconnected a drive, reconnect it and select the library again.

ArvoTsuki uses your operating system account. It has no separate password and saves notes and backups unencrypted. On a shared computer, each person can use a separate operating system account.

### Check your version

Open **Tools → About ArvoTsuki** to see the version number beside the app icon. From the keyboard, press **Ctrl+P**, type `version`, and select **About ArvoTsuki**.

Under **Licenses and credits**, expand **App code** or **Original guides** to read the full license text offline. **Third-party credits** tells you where to find the notices for installed components.

## Use your library

**Create a note or notebook**

In **Notebooks**, click the page with a **+** for **New note** or the folder with a **+** for **New notebook**. Hover over either icon to check where the new item will go.

- Select a notebook to create an item inside it, or a note to create one alongside it. If you select several items, the last one you selected determines the location.
- For a top-level item, click a blank area in the tree or press **Esc** while the tree has focus. Your tab stays open.
- A new note starts as **Untitled**, with the name selected in the tree. Type a new name and press **Enter**, or press **Esc** to keep the original. Click **New note** again to create another in the same place.
- Click a note or notebook in the tree and press **F2** to rename it. If several items are selected, **F2** renames the focused row.
- If clicking a note restores the text cursor, **F2** still works as your first command. After typing, moving the cursor or clicking in the text, click the tree row again to rename the note. This also works if you assign another available function key to Rename.

**Find your way around**

Click a notebook’s name to reopen the last note you visited there. On your first visit, it opens the first note directly inside the notebook in tree order. If there are no notes at that level, you’ll see **Create note**.

An arrow appears beside any notebook with notes or subnotebooks. Click it to show or hide the contents. With the notebook focused, **→** expands it and **←** collapses it. **Collapse all** and **Expand all** affect the whole tree. ArvoTsuki remembers which notebooks you left open.

Double-click a tab title to find the note in the tree. The sidebar opens, expands the path, and highlights the note while keeping other items selected. To locate a note without switching tabs, right-click its tab and choose **Show note in tree**. If your system reduces motion or forces a color palette, a temporary outline marks the row.

Click the clock at the top of **Notebooks** to open **Recent**. It lists your last 30 notes. Reopening a note moves it to the top, even when you open it by clicking a notebook. Hover over a note for its full path or right-click the clock and select **Show path in list**.

**Collect favorites**

Click the star to open **Favorites**, a separate tree of folders and shortcuts. Right-click a note or notebook in the library and choose **Add to favorites**. This also works on a note in **Recent**. Select a folder or use **New folder…** to create one inside it.

You can also drag an item onto the star or into an open favorites folder, or use **Copy to Favorites** and **Paste here**.

A folder can hold shortcuts from several notebooks. Drag folders and shortcuts to rearrange them. A shortcut to a whole notebook always shows its current contents. Use the search box at the top to find shortcuts. From a folder or notebook menu, open all its notes in tabs or choose a few.

**Show in library** takes you to the original. In the library, **Find in Favorites** lists the folders containing that shortcut and shows whether the note belongs to a favorite notebook.

**Customize and scroll the tree**

- Under **Tools → Preferences → Library icons**, choose the original icons or display all notebooks as folders. Right-click a note, notebook or selection and choose **Icon color…** to use the palette, pick a color visually, enter a hex code or restore the default.
- Expanded notebooks with nine or more items directly inside them scroll independently, showing eight rows at a time. Both notes and subnotebooks count. A subnotebook can have its own scrollbar.
- Keep the pointer still and turn the wheel continuously in one direction to scroll the same list to the top or bottom. Turn once more to scroll the notebook under the pointer or the nearest enclosing list with room left. Reversing direction immediately follows the pointer. Over a notebook’s notes, the wheel scrolls its contents if there’s room. Over its title, the wheel scrolls the list containing that title.
- Under **Tools → Preferences → Scrollbars**, one setting hides the sidebar scrollbars when the pointer leaves. Another does the same for the horizontal scrollbars on the toolbar, tabs, and note. Both start on. The note’s vertical scrollbar stays visible whenever you can scroll.
- While dragging a note or notebook, hold the pointer over the first or last visible row of the main list to scroll. Move closer to the edge to speed up. For longer moves, keep going up to the **File** or **Edit** menu, or down to **Trash** or the word count.
- The scrolling zones also extend to the right of the sidebar up to the left edge of the note. Move back toward the middle of the list to stop. Releasing over **Trash**, the menus, the status bar or the space beside the sidebar cancels the drag. The **Favorites** star and folders still accept shortcuts.
- When the notebook reaches its limit, the enclosing list starts scrolling after a pause if the pointer is also near its edge. The scrollbars stay visible. The mouse wheel takes over until you move the pointer again. Check the insertion line and the destination at the bottom of the sidebar before releasing. To open a closed notebook, pause over the center of its row. Press **Esc** to cancel the drag.

### Tabs and navigation

The active tab matches the note’s background and has a colored line along its bottom edge.

**Open and select notes**

- Click a note in the tree to open it in the current tab. Middle-click to open it in the background. To switch to a new tab right away, press **Ctrl+Enter** or right-click and choose **Open note in new tab**. If the note is already open, ArvoTsuki reuses its tab.
- **Ctrl+click** or **Ctrl+Space** adds or removes an item from the selection. **Shift+click** selects a range and **Shift+↑/↓** adjusts it. A range between two notes includes only visible notes.
- With the tree focused, **Ctrl+A** selects all notes directly in the selected note’s notebook. This also works at the top level. Selection shortcuts keep your current note open.
- A single selection has a gray-green background. Select two or more items and they all turn lilac with a ✓. A green bar on the left and a ◉ on the right mark the open note, even within a group. You can keep the group selected while switching tabs or browsing your history.
- To keep just the row highlight and green bar, clear **Show ◉ on the open note** in **Tools → Preferences**. The symbol is on by default when **Highlight the current note in the notebook tree** is enabled.

**Open several notes at once**

- Middle-click any selected note to open the whole group in the background. Your current tab, focus, and selection stay in place. Middle-click outside the group to open just that note. Selecting a notebook alongside the notes doesn’t add its contents to the group.
- Right-click the selection and choose **Open selected notes in new tabs**. If the current note is outside the group, ArvoTsuki switches to the first selected note.
- Right-click a notebook and choose **Open all notes in new tabs** for just the notes directly inside it. Choose **Open notes in this notebook and its subnotebooks in tabs** to include all levels.
- The number in parentheses counts all notes the command covers. ArvoTsuki adds missing tabs in tree order. If it needs to open more than ten new tabs, it asks for confirmation, even when you middle-click.

**Return to a note**

Use **Back** (**Alt+Shift+↑**) and **Forward** (**Alt+Shift+↓**) to the left of the tabs to retrace your steps during this session. The history includes notes you visited in the same tab and notes whose tabs you’ve closed. Visiting a different note after going back clears the forward history.

Click the down arrow for **Recently visited tabs**. The list of notes starts with **Current** and the note **Back** would open, if any. The remaining notes appear once each, most recent first. Hover over a note for its full path, such as *Studies › Law › Constitutional law › Article 5*.

- Click the curved arrow **Switch to last visited note** or press **Ctrl+Tab** to switch between the last two notes you visited, even if you read both in the same tab. Hover over the arrow to see the destination and your assigned shortcut. After a restart, you can switch immediately if both notes reopen in the same library. If either is missing, the arrow stays disabled until you visit another note. A tab opened in the background counts only once you visit it.
- **Return to source passage** takes you back to the link or PDF citation that brought you to the current note. When there’s a source passage to return to, the command appears in **Recently visited tabs** and in the [command palette](#command-palette) (**Ctrl+P**).
- Outside a table, **Ctrl+Shift+T** reopens the last closed tab. Under **Tab menu → Recently closed tabs**, choose from the last 20 by library path, even after closing all tabs. If you closed a group that included the active tab, that one reopens first.
- By default, ArvoTsuki restores tabs in their previous order and returns to the active note at startup. To start with no tabs, clear **Reopen tabs from the last session at startup** in **Tools → Preferences**.
- With that setting off, use **Recent → Open notes from last session** to reopen notes still in your library without closing any current tabs. **Remember reading position** brings each note back to where you left off, even when you reopen it on its own.

**Manage open tabs**

- Right-click a tab and choose **Rename** to rename the note without switching to it. This command is unavailable for read-only notes.
- Right-click a tab to [split the editor](#split-panes), close other tabs on either or both sides, close all tabs, or locate the note in the tree. **Ctrl+W** closes the active tab or pane. Middle-click a tab to close it.
- When tabs overflow, use the mouse wheel over the strip or drag a title sideways to scroll without switching notes or rearranging tabs. You can also drag the thin scrollbar that appears along the top when you hover.
- Hover over a tab for its name and path. The **…** button at the right of the tab strip opens **Note options** for the current note.
- In a tab’s right-click menu or the **Tab menu**, hover over **Open tabs** to see notes in tab order. The current note appears in gray-green, with ◉ if enabled. Click a note to switch to it. From the keyboard, press **→** to enter the list, **↑** or **↓** to move, **Enter** to open, and **Esc** to return to the menu.

**Show the tab count**

Click the number or arrow at the right end of the strip and choose **Show tab count**. You can also right-click a tab or go to **Tools → Preferences → Tabs → Open tab count**.

- **Automatic** (the default) keeps the count visible when tabs overflow.
- **Temporary** shows it for two seconds after you open or close a tab.
- **Always visible** and **Hidden** keep it on or off.

In the first two modes, you can also see the count by hovering over the strip or focusing a tab or the menu button with the keyboard. The count fades in and out unless your system uses reduced motion.

**Organize tabs**

- In **Tab menu → Organize tabs**, choose **Group by parent notebook** or **Group by top-level notebook**. The latter keeps subnotebooks with their top-level notebook. Groups follow the order in which notebooks first appear on the strip. Notes in each group keep their relative order. **Sort by name (A–Z)** alphabetizes all tabs. These commands affect only the tabs open at the time.
- **Color tab groups** alternates two colors by parent notebook or, if grouped that way, by top-level notebook. It starts off and works in any tab order.

### Move notes and notebooks

Drag the selected items to their new location. To pick a destination from a list, right-click a selected item or press **Shift+F10** while it has focus, then choose **Move to…**. You can change **Ask before moving multiple items** in **Tools → Preferences**.

A notebook takes all its notes and subnotebooks with it. A child selected alongside its parent moves just once. Items arrive in tree order, with a limit of ten notebook levels.

## Sort notes and notebooks

Click **Move selection up** or **Move selection down** to move items one position in the sidebar. **Shift+click** selects a range. Use **Ctrl+click** or **Ctrl+Shift+click** to add or remove individual items. Each group moves within its notebook or the library root. Groups already at the edge stay put.

Pause briefly at the top edge of a notebook’s row to see the insertion line **before the notebook**. The center highlights the notebook immediately. Drop there to add items **at the end of its contents**.

- For an **open notebook**, drop anywhere along the bottom edge of its header to insert before the first item when the list is at the top. If scrolling has hidden the start of the list, this edge works like the center.
- For a **closed or empty notebook**, the bottom edge places items **after the notebook**. To place items after an open notebook, use the top edge of the next item at the same level, or collapse the notebook first and use its bottom edge.

**Ask before moving multiple items** applies to dragging and the arrows.

When a drag changes the position of items, even within the same notebook, a notification appears to the right of the sidebar. Click **Show in tree** to expand the enclosing notebooks, select the moved items and highlight them. The first item gets focus without opening another note.

To sort by name or group by type, select an item and click the sort button beside **Expand all** or **Collapse all**. The color indicates the level. Hover over the button to see what will be sorted.

For example, select a note under **Studies › Law** to sort the notes and notebooks directly inside **Law**. Select **Law** itself to sort everything at its level under **Studies**. Clear the selection to sort the library root.

The dialog defaults to ascending order for the selected type. You can set each option independently.

| Option | Choices |
| --- | --- |
| Notebook order | Keep current order, A → Z, or Z → A |
| Note order | Keep current order, A → Z, or Z → A |
| Position of notebooks and notes | Keep positions, Notebooks first, or Notes first |

To alphabetize only the notes and keep notebooks at the top, choose **Keep current order** for notebooks, **A → Z** for notes, and **Notebooks first**. To group items without sorting, keep both current orders and choose which type comes first. Numbers sort naturally, so **Lesson 2** precedes **Lesson 10**. Check the first four items in the preview before clicking **Sort**.

The library remembers the new order. You can drag items again or repeat the sort. With multiple items selected, the last one determines the parent and level.

To select every item at that level under the same parent, right-click an item or press **Shift+F10** and choose **Select siblings**. Double-clicking a name works like a single click. Use the arrow beside it to expand or collapse a notebook.

## Note templates

1. Select a notebook and choose **File → New note from template…**. You can also click the layout icon beside **New notebook** or right-click **New note**.
2. Choose **Reading notes** in the gallery, check the preview, and click **Create note**.
3. Name the note, fill in the sections, and add a quotation to the table.

The gallery also includes **Class summary**, **Meeting**, and **Journal**.

### Set a default

In the gallery, open **Defaults** to choose what **New note** creates.

- **All notes** sets the default for the whole library. It starts with **Blank note**.
- **In this notebook** overrides that choice for notes created directly in the selected notebook. Pick a template, **Blank note** or **Use global default**. Each subnotebook can have its own setting.

Click **Save defaults** to keep your choices across restarts. A star marks the default for the destination. Picking a different template for one note leaves the default unchanged.

Notes created from the calendar or through links also use the destination’s default. Copies, imports and restored notes keep their original content.

### Create and reuse a template

- **Save an open note.** Choose **File → Save as template…**. Choose **Selection** to save just the selected text. For a whole note, you can include the header, its property values, and any manually assigned tags. Tags in the body stay with the text.
- **Start from scratch.** Click **New template** in the gallery and write plain text or Markdown. Check the preview as you go. Use `{{data}}` for the local date, `{{hora}}` for the time, and `{{caderno}}` for the destination notebook’s name. At the top level, `{{caderno}}` gives the library name. Keep these spellings even in English. Variables in code and addresses stay literal.
- **Update a template.** Edit a copy as you would any note. Choose **File → Save as template…**, select the personal template to replace under **Save to**, and confirm. You can also rename or delete personal templates in the gallery. Existing notes stay as they are.
- **Insert a template into the current note.** Choose **Edit → Insert template…**. The body goes at the cursor or just after the selected text. The header stays in place. **Esc** cancels and **Ctrl+Z** undoes the insertion in one step. In read-only mode, you can still save a template and create another note.

These actions also appear in the [command palette](#command-palette). Templates work with plugins disabled. To edit custom properties, enable [Properties](#properties-and-header-templates).

New notes have independent content and fields. Links keep their destinations, and attachments share the same files. The preview shows the structure and identifies media without loading websites or starting playback.

[Back to the task index](#find-a-task)

## Write and format notes

### Select and format text

**Select a word, line or section**

- Press **Ctrl+T** to select the current line. Press it again to include its subitems and continuation lines, or the whole section if it’s a heading. The next press selects the entire note, like **Ctrl+A**. The shortcut skips steps that would select the same text twice.
- Use **Shift+arrow keys** or drag the mouse to select in either direction. When you cross a collapsed section, the selection includes the entire section and leaves it collapsed. To select specific lines inside it, expand it first.
- **Ctrl+↓** moves to the start of the next paragraph or top-level branch. **Ctrl+↑** returns to the start of the current one, or the previous one if you’re already there. Navigation skips blank lines, subitems, cells and collapsed content.
- **Ctrl+Home** moves the caret to the start of the note and **Ctrl+End** to the end of the visible text. If the last section is collapsed, the caret stops at the end of its heading. If the note ends with a table, it moves to the end of the bottom-right cell. Inside a table, the first press goes to the edge of the table and the next to the edge of the note.
- Double-click a word to select it. Triple-click to select the line’s text without the marker, task checkbox or indent. With text already selected, **Ctrl+click** toggles words and **Ctrl+double-click** toggles lines. To keep just one word from a selected line, **Ctrl+click** that word.
- Drag over text to select part of a word or include spaces. Use **Ctrl+drag** for additional ranges. When you copy separate words on one line, a space joins them. Selected lines stay in note order, one per line.

**Find or recover a selection**

Select two or more lines or objects to see a count beside the tabs. When you select several objects, the count excludes any text between them. Click the count to jump to the last item selected. Use the arrow to jump to either end or clear the selection. To hide the count, turn off **Show selection indicator** in **Tools → Preferences → Tabs**.

- Indenting, formatting, cutting, or removing a selection keeps your reading position as close as possible to where it was, even if the selection is offscreen.
- **Esc** closes the open menu or dialog first. With neither open, **Esc** clears the selection. **Ctrl+Esc** keeps it. Cutting clears the highlights and count.
- After **Esc** or **Clear selection**, press **Ctrl+Z** to recover the selection, even if you’ve scrolled or moved the cursor. **Ctrl+Y** or **Ctrl+Shift+Z** clears it again and restores the cursor position. This works for single words, lines, images, markers, and table cells too.
- During a session, each note remembers selected text, markers, objects, and cells. Return via the tree, a tab, a link, or history to see your selection, even after closing the tab. Opening a specific heading, search result, or media item takes you directly there.
- Click a note in the tree or select its tab to resume typing or paste with **Ctrl+V** where you left the cursor, even at the start of the first line after pressing **Home**. If text was selected, you can copy or format it from the keyboard. Opening a note with **Enter** or **Space** keeps focus in the sidebar for arrow-key navigation.
- If you cleared a selection before leaving, press **Ctrl+Z** on return to recover it. A new selection, edit, or formatting change in that note ends this option. If the saved note changes while you’re away, both the active and the last cleared selection are lost. **Undo** in a notification still applies to the edit described there.

**Format and highlight text**

The toolbar formats the selection or the text you type next. **More formatting** includes quotes, code, horizontal rules, YouTube cards and an option to clear formatting.

- If you select only images, videos, or other objects, the **Text color** and **Highlighter** buttons and arrows turn gray and their palettes become unavailable. Click in text or on a blank line to use them again. If you select text and an image together, only the text gets formatted.
- Click the **T** beside the font size to reuse your last text color. Its arrow shows six distinct swatches, recent colors from this library first. Under **More colors…**, click the swatch to open the picker or enter a hex code and click **Apply**. **Theme color** restores the light or dark theme’s text color, preserving other formatting.
- Right-click in the note or press **Shift+F10** and choose **Text color** or **Highlighter**. Either applies to selected words or lines, even across separate ranges. Without a selection, the color applies to the clicked line up to the line break. On an empty line it applies to your next text. Check the palette title to see what will change.
- **Highlighter** offers the same ten colors as the toolbar arrow. The toolbar button and **Ctrl+Shift+H** use the last color from either palette. Applying the same color to a fully highlighted passage removes the highlight. Otherwise it covers the whole selection. **Remove highlight** clears highlighting across colors and preserves other formatting.
- Highlighting a text range or changing its highlight color leaves the cursor at the end. The next character has no highlight. **Ctrl+Z** restores the selection and previous color. **Ctrl+Y** reapplies the color and returns to the end. Separate ranges, lines selected by their markers, and table cells stay selected.
- Type `* text *` to italicize just the word and keep the spaces. With `== text ==`, the current highlighter color covers the spaces too. Adjust this behavior for each style under **Tools → Preferences → Markdown as you type**. Toolbar commands format every selected character.
- **Change case** (Aa) converts text to uppercase or lowercase. It can also capitalize the first letter of each word or line and lowercase the remaining letters. Under **Apply to**, choose the selection, its whole lines, the note, a folder and its subfolders, the top-level notebook, the entire library, or specific notes and notebooks. Check the note count before applying the change.

### Code blocks

At the start of a paragraph, type three backticks (```` ``` ````) and press **Enter**. To set the language as you type, try ```` ```bash ```` or ```` ```python ```` before pressing **Enter**. You can also use **Ctrl+Alt+C** or **More formatting → Code block**.

Click the language name at the bottom of the block to change syntax highlighting. Choose **Plain text** to remove the colors. Choosing **Bash** only changes the highlighting. ArvoTsuki won’t start a terminal or run your code.

- **Tab** indents by four spaces. **Shift+Tab** reduces the indent. Press **Ctrl+Enter** to continue writing below the block.
- Click **Copy** to copy the whole block as text, including indentation and line breaks but leaving out the backticks. This works in read-only mode too. To copy part of the code, select it and press **Ctrl+C**.

### Links and footnotes

**Web links**

As you type, ArvoTsuki turns addresses starting with `http://` or `https://` into links. When you paste text, it also recognizes `www.` and uses HTTPS. To turn this off, clear **Automatically turn web addresses into links** in **Tools → Preferences → Links**. Formatted links keep their destinations. Websites, videos, and PDFs have separate settings for embedding them as cards.

- To choose the link text, type `[Search Google](https://www.google.com)`. This shortcut has its own setting under **Tools → Preferences → Markdown as you type**.
- To link addresses in existing text, select a passage that includes the complete addresses, right-click, and choose **Convert addresses to web links**. This works with `http://`, `https://`, and `www.` even if automatic conversion is off. ArvoTsuki checks the text locally and skips code, existing links, and partially selected addresses. **Ctrl+Z** undoes the whole conversion.
- To remove web links, select a passage containing at least one and choose **Convert web links to plain text** from the right-click menu. Labels, formatting, internal links, email addresses, and objects stay in place. Any unselected part of a link still opens the original destination. **Ctrl+Z** undoes the batch.
- **Ctrl+click** (**Cmd+click** on macOS) opens a web link in your default browser. You can also right-click and choose **Open in browser**, or place the cursor in the link and press **Shift+F10** for the same menu. By default, a plain click in edit mode positions the cursor. To open links directly, enable **Tools → Preferences → Links → Open note links with one click**.
- The **↗** symbol marks external links. In **Preferences → Links**, choose separate colors for internal and external links in the current theme. To check the address before leaving ArvoTsuki, turn on **Ask before opening external links**. This option is off by default. In the prompt, choose **Open link** to proceed or **Cancel** to stay in ArvoTsuki.
- When you paste a conversation, HTML and Markdown links keep their labels and destinations. ArvoTsuki saves linked images as attachments so you can open the website from the image. Recognized video thumbnails follow **Show a thumbnail when pasting YouTube links**.

**Link notes and notebooks**

Right-click the destination note in the tree or right-click its tab, then choose **Copy note link**. Paste in the source note to insert its title as a link. For a custom label, select text before pasting.

**Ctrl+click** or **Open linked note** takes you to the destination. To go back to the link, choose **Recently visited tabs → Return to source passage**. The link follows the note when you move or rename it, and you can edit its label.

- Type `[[` and part of a name to search for notes and notebooks. Check the path to tell identical names apart. Use **↑/↓** to choose, **Enter** to insert, or **Esc** to keep what you typed.
- By default, link suggestions are on for `[[` and off during ordinary typing. To get suggestions after three characters without typing `[[`, enable **Suggest notes and notebooks while typing** in **Tools → Preferences → Links**. In this mode, press **↓** to enter the list and **Enter** to confirm.
- To link several destinations, check their boxes and click **Insert selected links**. To create a note as you write, type `[[` and its name, choose **Create note…** and confirm the notebook. You can keep writing in the source note.
- Press **Ctrl+K** to choose a destination or enter an address. Select a phrase first to use it as the label. Right-click and choose **Edit alias…** to change the label for that occurrence. Saving the alias on the destination as well makes it searchable when you look up notes and notebooks.
- To link to a section, type `[[Note name#` and choose a heading. Use `[[#` for a heading in the same note. The **Note outline** also lets you jump to a heading or copy its link. A notebook link shows the notebook in the tree.

**Create a note later**

With explicit link suggestions enabled, type `[[Note name]]`. A single matching name or alias links immediately. For multiple matches, pick one by path.

If there’s no match, ArvoTsuki marks the pending link with a **dashed underline** and a button showing two separated chain links. Pending links with the same title point to the same future note. You can also choose **Insert pending link** in suggestions or in the **Ctrl+K** search.

Hover over a pending link to check the destination. To create the note and open it in a new tab, **Ctrl+click** the text (**Cmd+click** on macOS), click the button beside the link or press **Shift+F10** and choose **Create and open note**. A plain click on the text always places the cursor for editing, even with single-click opening enabled.

By default, ArvoTsuki asks for confirmation. Check the title and destination, then choose **Create and open**. To skip this step next time, select **Don’t ask again** before confirming. **Cancel** keeps the link pending and leaves the setting unchanged, even if you selected the checkbox.

To restore the prompt, turn on **Ask before creating a note from a pending link** in **Tools → Preferences → Links**.

New notes from pending links go at the end of the source notebook by default. Under **Tools → Preferences → Links → Destination for notes created from pending links**, you can choose a position just below the source, the library root or a specific notebook. If that notebook is unavailable, the source notebook takes its place.

**Repair links and update names**

A **wavy underline** and a **slashed link icon** mean the note is unavailable. **Ctrl+click** (**Cmd+click** on macOS) or right-click for recovery options.

- If the note is in the Trash, **View in Trash** locates the entry. **Restore and open** reactivates all the original links. If the note went to the Trash with a notebook, the dialog warns you that the entire group will be restored.
- If the destination is missing, choose **Link to an existing note…** or **Create new note…**. The link text supplies a suggested name. A new note uses the same location setting as pending links.
- Only the clicked link changes destination by default. Select the **Also update** option to fix the other links to that address while keeping each label and its formatting.
- To keep the text and remove only the link, right-click and choose **Delete pending link** or **Delete broken link**. **Ctrl+Z** restores the link.

When a label differs from a note’s current title, right-click it and choose **Update link name**. This also works for custom labels. It changes only that occurrence. Press **Ctrl+Z** to undo.

When you rename a note, ArvoTsuki asks about links only if a label differs from the new title. Choose **Keep text** to leave the labels alone. To update them, follow these steps.

1. Click **Review links…**. All links start unchecked.
2. Use **Select links with the previous title** for exact matches. Select possible aliases individually.
3. Click **Check selection**. If you chose several links or a possible alias, check the extra confirmation box.
4. Click **Update names**.

To skip the prompt, clear **Tools → Preferences → Links → Review links after renaming**.

- **Tools → Review links…** searches the library or specific notebooks and notes. Filter by text or path. In **Pending** and **Broken**, click a link to jump to it. The review also finds links to deleted headings and tables. Under **Update names**, compare labels and aliases with current titles. Select the ones to replace, click **Check selection**, and confirm with **Update names**.
- **Tools → Orphan notes…** finds notes with no incoming links from other active notes. Search by name or path. **Isolated notes only** also excludes notes that link to other notes. Links to headings and tables count. External links, notebook links, and links to the same note don’t.

**Find notes that link to a destination**

By default, the number beside a link counts references to that destination across the library. Pending and unavailable links show a count only when there are at least two references. Once you create or restore the note, a single reference shows as 1 again.

Click the number to open **All links in library**. Select **Links to this target** to see just the references to the destination you picked. If the number is hidden, right-click the link and choose **Explore in library… → Links to this target**.

Under **Tools → Preferences → Links**, use **Count to display** to show the library’s total number of links instead, or clear **Show link counts** to hide the number.

- Click the link text or path to open the source note at the reference. ArvoTsuki scrolls the passage or card near the top of the reading area when possible and briefly highlights the note in the tree.
- The icon on the right opens the destination. External links also show the domain. A preview image and a YouTube card, for example, can point to different addresses.
- In **Links to this target**, clicking a row marked **Current note** closes the panel and keeps your place. In **All links in library**, click **All links** to switch between all, external, and internal links. Use **Sort A to Z** or **Sort Z to A** to change the order. Close with **×**, **Esc**, or a click outside the panel.

**Add a footnote**

Place the cursor in the text or select a passage and press **Ctrl+Shift+N**. You can also choose **Insert footnote…** from **Edit** or the right-click menu. Write your footnote in the box. The button at the bottom right expands it if you need more space.

Under **Destinations**, choose whether to include the footnote in this note and which other notes should receive independent copies. Select **Use these destinations for future insertions** to reuse the list of other notes.

Click **Insert**. The number appears after the selected text. Click it to read the footnote and click the number beside the footnote to return. Right-click to edit the footnote or copy it to another note.

In **Tools → Preferences**, change the shortcut or press **Delete** in its field to clear it. You can also disable footnote creation. Existing footnotes remain available to read and navigate.

### Edit and move collapsed content

Only [headings](#headings-and-lists) can collapse a section, including headings with numbers or bullets. To group several paragraphs, add a heading above them. Lists and paragraphs that were collapsed on their own in older notes are visible unless they sit inside a collapsed section.

Blank lines after the last block of a section stay visible, including at the end of the note. On a blank line between two collapsed headings, press **Enter** as many times as you like to push the second heading down. Blank lines between paragraphs in the body collapse with them.

- At the start of a collapsed heading, **Enter** inserts a line above it. At the end of the heading, **Enter** inserts a line just after the entire collapsed section.
- Anything you type outside the section stays visible, even after you reopen the note. When you expand the heading and collapse it again, the editor includes the text and subheadings up to the next heading of equal or higher rank. Trailing blank lines remain available.
- Click below the last collapsed heading to place the cursor on the nearest visible line. Drag in either direction to select text. Dragging across a section selects its hidden content without expanding it.
- To drag a collapsed section, select the whole heading and use the move handle. Two orange guides frame the preview. The thicker line marks the drop position. The counter includes only visible lines. Include blank lines in your selection to move them with the heading.
- You can drop the heading between paragraphs or within a series of blank lines. The hidden content moves with the heading. Expanding it pushes the following lines down to make room. Headings and body text use the same indent width regardless of font size.

The editor protects the original text when you select the entire heading of a collapsed section or include hidden lines in a selection.

- **Ctrl+C** copies and **Ctrl+X** cuts the entire section in one step without expanding it. **Ctrl+Z** restores the cut section with the same folds.
- **Ctrl+V** keeps headings and subheadings expanded or collapsed, even when you paste into another ArvoTsuki note. Expand the pasted section to see the same subheadings that were visible in the original. Existing text below the paste stays visible.
- On a blank line, the destination indent adds to each pasted line's indent. Automatic markers adjust to the new level. Manual markers keep their chosen style.
- **Delete**, **Backspace** and **Ctrl+V** over a selection containing hidden content first reveal and select the entire section. The clipboard stays intact. Release the keys and repeat the command to delete or paste.
- Typing reveals the content and inserts your text at the start of the selection. The original text follows it. **Ctrl+Z** undoes the typing.
- If you select part of the heading text, typing, deleting or cutting affects only those characters. The section stays collapsed.
- With the cursor on a collapsed heading, **Alt+↑** or **Alt+↓** moves the section one visible line at a time. Another collapsed heading counts as one line. List items stay with their children when moving past the section.
- **Tab** and **Alt+→** indent the whole group. The 16-level limit includes hidden subitems. The space available for the visible line may limit the indent sooner. Hidden text wraps to fit when you expand the group.

### Headings and lists

Click the arrow beside the style button on the toolbar and choose **Heading 1** through **Heading 6**. The button reapplies your choice. In a narrow window, hover over the arrow to see the current style. Drag or hold **Shift** and click to select a range. For separate lines, click the first and **Ctrl+click** the others.

Right-click a heading to see its level at the top of the menu. This also works in read-only mode.

If the section has subheadings, choose **Expand subheadings** or **Collapse subheadings** just below the level. Each command opens the heading you clicked and adjusts all levels of subheadings in that section. A command is disabled when its result is already in effect.

At the start of a numbered or bulleted heading, the first **Backspace** removes the marker and keeps the heading style and text position. The second shows the level with no space before the text, as in `##Plan`. If the heading has no marker, the first press opens the preview.

To change **Heading 2** to **Heading 3**, add one `#` to the preview and press **Space**. You can use up to six signs. **Esc** or **Ctrl+Z** cancels the preview. Each **Backspace** removes one sign. Removing the last one switches to **Paragraph**. Only then does **Backspace** reduce the indent and, at the margin, join the text to the previous line.

This sequence applies only to **Backspace**. Choosing a style such as **Heading 1** or **Paragraph** keeps the number or bullet, indent and subitems. Changing or removing the marker keeps the text style.

Click **▾** beside a heading to collapse its section or **▸** to expand it. The arrow stays under the pointer so you can click it again. Near the end of a note, any extra space below the text shrinks as you scroll up. With the arrow focused, press **Enter** or **Space**. The section ends just before the next heading of equal or higher rank or at the end of the note. Subheadings keep their own state when you reopen the parent. Jumping to a search result expands the headings that contain it.

To use a [numbered, lettered or bulleted heading](lists.md#headings-in-lists), type `1. `, `a. ` or `- ` at the start of a line and apply a style such as **Heading 2**. The heading level determines the section boundary, even beyond the list. An H2 hides text and subheadings up to the next H2 or H1, with or without a marker. Adding, changing or removing a marker keeps the section collapsed.

Under **Tools → Preferences → [Prevent leading spaces](lists.md#prevent-leading-spaces)**, choose **Headings**, **Bulleted items** or **Numbered items**. All three options are off by default. For a numbered heading, for example, either **Headings** or **Numbered items** is enough. The editor removes leading spaces only on lines you create, edit, convert or paste. Opening and saving a note leaves unedited lines intact.

On the toolbar, choose **Collapse or expand headings** next to the paragraph style. This panel is also available in reading mode. **Collapse all** and **Expand all** affect all headings in the current note, including nested headings.

Click a level to change just that level. Only levels with collapsible content appear. If H2 shows **1 / 3**, one of the three H2 sections is collapsed. Click **Collapse** to close all three, then **Expand** to open them. If an H2 is inside a collapsed H1, you will see the change when you expand the H1. The panel stays open until you click outside it or press **Esc**.

Use **View → Expand or collapse headings** to adjust several levels at once. For example, **Collapse from H2** expands H1 sections and collapses H2 through H6 wherever they have content. **Expand all sections** reveals the entire note.

Under **Tools → Preferences**, **Expand or collapse headings** is on by default. Turn it off to show every section and hide the arrows. Turning it back on restores the collapsed sections.

**Show folding arrows on hover** is on by default. Hover over the line or focus its arrow with the keyboard. A **▸** stays visible whenever content is hidden. Clear the option to show all available arrows.

All heading arrows share a column along the left margin of the note, including indented headings and those with numbers or bullets. Each table cell has its own margin. A heading immediately followed by a heading of equal or higher rank has no content to collapse and shows no arrow.

**Choose list markers.** **Ctrl+.** toggles bullets and **Ctrl+;** toggles numbering on the current line or selected lines. After **Ctrl+A**, the same shortcuts apply the defaults for each level throughout the note.

Open the arrow beside the numbering or bullet button to choose a marker for the current line. To change several markers, click one first. ArvoTsuki highlights markers at the same indent within the branch. **Ctrl+click** another group to add it. Use **Tab** or **Shift+Tab** to change the selection’s indent. Under **Customize numbering**, choose the default sequences and bullets for each level. See [Lists, shortcuts, and indentation](lists.md).

**Markers by level** appears as **By level** in narrower windows. It’s on by default. Clear it on the formatting toolbar to use the first level’s style at every indent. With the default style, all numbered sublists then use decimal numbers and all bulleted sublists use •. Markers you chose manually keep their format.

In **Choose bullet**, the **Style for entire list** section offers four options.

| Style | Sequence |
| --- | --- |
| **Default** | Eleven levels (• ◦ ▪ ▫ ♦ ♢ ▶ ▷ – ▲ △) |
| **Chess** | Six solid pieces followed by their outlines, with wider crowns and a revised pawn |
| **Chess 2** | The same sequence with the original designs |
| **Chess and suits** | The six solid pieces from **Chess**, followed by ♠ ♥ ♣ ♦ |

**More styles** includes **Chess (solid only)** and custom sequences from preferences or the open note. Choosing bullets leaves numbering alone.

With text or markers selected, **Style for selection** applies the symbol for each line’s indent. If you select an entire list or sublist with all its descendants, new items follow that style too. To use one symbol for every selected line, choose it under **Bullet from selection**.

**Change a number.** Double-click it or right-click and choose **Change number marker…**. Enter `a`, `vii`, or `III` to set both the format and the position in the sequence. Check **Apply format and numbering to subsequent numbered items** to continue in that format even if the following numbers use another one. The dialog remembers this choice. See [Markers and numbering](lists.md#change-a-number-marker).

**Remove a marker.** Use the list button, its shortcut or the marker’s context menu to remove a number or bullet. The paragraph or heading keeps its style and returns to its original indent or to the margin if it had none. Subitems and other items at the same level stay in their columns.

At the start of a regular paragraph, press **Backspace** to remove the marker and keep the text in its column. Each subsequent **Backspace** reduces the indent by one level. At the left margin it joins the lines and leaves the cursor at the join, even if the previous line was empty. To reduce the indent while keeping the marker, use **Shift+Tab**.

**Work with suggestions.** When you start a new line or change the indent, the editor suggests the next marker at the same level. It looks above first, then below, skipping deeper items. A blank or less indented line ends the search. If there’s no match, the suggestion can inherit the original marker type and use the destination level’s style. Undoing or redoing an indent also shows a suggestion.

- Outside tables, **Ctrl+Enter** accepts the suggestion from anywhere on the line without moving the cursor. Clicking the marker, typing, or pasting text also accepts it. On a line with text, deleting a character or leaving the line confirms it too. Type or paste a different marker at the start to use your own.
- **Esc** dismisses the suggestion and keeps the indent. At the end of the text, **Enter** lets you continue with unmarked lines at that indent. At the start or in the middle, **Enter** dismisses the suggested marker on that line.
- **Backspace** at the start dismisses the suggestion. Each further press moves back one level and suggests a marker if there’s a matching item at that level.

### Task lists

Click **Task list** or press **Ctrl+L** once to add an unchecked box, again to complete the task, and a third time to remove the box. Click the box itself to check or uncheck it. Even a blank line or an empty cell can hold a checkbox.

- Open the arrow beside **Task list** or go to **Tools → Preferences → Task checkbox shape**. Choose **Square** (the default) or **Round**. Round tasks get a green circle with a ✓ when complete. This changes the appearance of tasks in all notes, including existing tasks. Their state and Markdown stay the same.
- The arrow also offers **Remove task checkbox**, even for unfinished tasks. Right-click a line to add or remove its box. Right-click inside a selection for task commands that apply to the selected lines. **Ctrl+Z** restores the previous boxes and completion states.
- Select a range or add separate passages with **Ctrl+drag**. **Task list** first adds any missing boxes, preserving completed tasks. Once every selected line has a box, the command checks any remaining tasks. When all are complete, it removes the boxes.

**Type a task**

Type `- [ ]` or `- []` and press **Space** for an open task. Use `- [x]` and **Space** for a completed one. On a bulleted line, just type `[ ]`, `[]` or `[x]` at the start of the text and press **Space**. In a plain paragraph, `[]` stays literal and the `[ ]` and `[x]` shortcuts still work.

By default, a checkbox replaces a bullet without moving the text. Applying a bullet to a task replaces the box. In a numbered list, the number stays in place. The box goes where the text began and only that line’s text shifts over. Under **Tools → Preferences → Replace with task checkbox**, choose **Bullets only**, **Bullets and numbers** or **None**. A hidden number still counts in the sequence.

On a numbered task, type `- ` to replace both the number and box with a bullet. On a task, type `1. ` to continue numbering from the previous item at that level. When both a marker and a box are visible, click between them or press **←** at the start of the text. **Backspace** removes the element on the left, **Delete** removes the one on the right and **Esc** returns to the text.

**Organize lines**

Place the cursor on a parent item or select lines, using **Ctrl+click** for separate lines. Choose **Organize lines…** (**Ctrl+Shift+O**) and pick a sort order. Leave **Move subitems with the line** checked to keep each group together. To group tasks or media, choose the type and whether it should come first or last. **Ctrl+Z** undoes the sort in one step.

Without a selection, choose **All lines in note** or **All headings in note**. On a parent heading, choose **Subheadings of current heading** to sort sections with their text and media. **Date in text (oldest first)** and **Date in text (newest first)** use the first valid date on each line or heading, such as `15/03/2026` or `2026-03-15`.

**Edit → Delete blank lines…** removes empty lines, including those with indents, spaces, or tabs. Lines with a marker or checkbox stay. Neighboring lines remain separate and keep their indents. Choose the current note, the notes directly in its notebook, the notes selected in the tree, or a mix of notes and notebooks. Check the note count in the dialog. [Choose the scope and undo a cleanup](lists.md#delete-blank-lines).

### Tables

**Create a table**

Place the cursor where you want the table and choose **Insert table** from the toolbar or the right-click menu. Choose the size, starting at **1 × 1**, and whether to use the first row as a header.

Inside a table, the same button and menu let you add or delete rows and columns. Right-click a cell or open **Table options** to see the dimensions at the top of the menu in **rows × columns**.

To [turn blocks of a note into a table](tables.md#convert-blocks-in-a-note-to-a-table), right-click a line with subitems and choose **Convert to table…**. For blocks in different places, select part of the first heading, then use **Ctrl+click** or **Ctrl+drag** on the others. Open the preview from the right-click menu or **Edit**.

By default, each block becomes a column with the heading at the top and its items in the cell below. Choose **Convert** to replace the original blocks or **Create copy** to keep them and insert the table below.

**Write and navigate**

| Key | What it does |
| --- | --- |
| **Enter** | Move down one row in the same column. In the last row, add another row. |
| **Tab** | Advance in reading order. In the last cell, add a row and go to its first column. |
| **Shift+Tab** | Go back one cell. In the first cell, leave the table at the start. |
| **Shift+Enter** | Start a new line within the cell. After a nonempty list item, ArvoTsuki [suggests the next marker](tables.md#lists-in-a-cell). Type, paste, or click the marker to accept. Press **Esc** to dismiss it. |
| **Ctrl+Shift+Enter** | Break the line within the same list item, even at the end of the text. |
| **↑/↓** | Move through the displayed lines of text and the cells in this column. At the top or bottom, move into the surrounding note. |
| **←/→** | In an empty cell, move in reading order. Press **←** at the start of the first cell or **→** at the end of the last to leave the table, even in a cell with text. |
| **Ctrl+Home** / **Ctrl+End** | Go to the start of the first cell or the end of the last cell. Repeat there to reach the beginning or end of the note. |
| **Alt+Home** / **Alt+End** | Go to the start or end of the current row. |
| **Alt+Shift+Enter** / **Alt+Enter** | Insert a paragraph above or below the table. These commands are also at the top of the cell menu. They always add a blank line, even between tables or beside an empty paragraph. |

If a table starts or ends the note, moving past that edge shows a temporary cursor. Type, paste, press **Enter** or start a list with **Ctrl+.** or **Ctrl+;** to create a paragraph. Press **Esc** or the arrow back toward the cell to return without changing the note.

Indent a line within a cell with **Alt+→** or **Alt+←**, the toolbar or the right-click menu. After **Shift+Enter**, changing the indent turns the continuation into a separate paragraph. In a list, **Alt+→** can create a subitem. Indent spacing shrinks in narrow columns and returns to normal when you widen them.

**Select text, cells, rows or columns**

- In a cell, press **Ctrl+T** repeatedly to select the current line, all text in the cell, the cell itself, the row, the table, and finally the whole note. The second press selects the cell itself if it has just one line. In an empty cell the first press does.
- **Ctrl+Shift+T** starts with the cell and expands to the column, table and note.
- Move the pointer to the top or left edge of the table. Click the arrow to select a column or row, or click it again to clear a single selection. Click the top-left corner for the whole table.
- You can also drag from a cell. Cross the first divider vertically to select rows or horizontally to select columns.
- **Ctrl+click** adds or removes rows and columns, even after selecting cells, rows or columns with the keyboard. When you remove a row or column, any cells selected separately or covered by another selection stay selected.
- Double-click an arrow to select every other column or row, including the one you clicked. Double-click again to return to just that one. **Ctrl+double-click** adds the alternating group to a selection. Repeat to remove the whole group. **Ctrl+Z** undoes each selection gesture. **Ctrl+Y** or **Ctrl+Shift+Z** redoes it.
- With cells selected, press **Ctrl+I** or right-click and choose **Invert selection**. This deselects those cells and selects all the others in the table, including header cells. If everything was selected, the selection clears. **Ctrl+Z** brings it back. With the cursor in text or a range of text selected, **Ctrl+I** still toggles italics.

**Add or remove rows and columns**

- **Ctrl+Enter** inserts a row below. **Alt+Shift+←/→** inserts a column on the chosen side. For several at once, open the cell menu and use **Insert rows…** or **Insert columns…** to pick the number, position and size. **Ctrl+Z** undoes the batch.
- The **+** buttons to the right and below the table append a column or row. **Shift+click** inserts after the active cell and **Alt+click** inserts before it. Right-click for all three options. If the table has no reference cell, the buttons appear on hover and clicks always append at the end. To hide both buttons, clear **Show buttons for adding rows and columns** in **Preferences**.
- In any cell, **Alt+Delete** deletes the row and **Alt+Shift+Delete** deletes the column. With whole rows or columns selected, the matching shortcut deletes all of them. **Ctrl+Z** restores them.
- Press **Delete** twice in the leftmost cell of an empty row to remove it, or **Ctrl+Delete** twice in the top cell of an empty column. Every cell in that row or column must be blank, with no spaces, line breaks or custom formatting.
- ArvoTsuki asks for confirmation before deleting a table, row or column with content. You can change this in **Tools → Preferences → Deletion confirmation**. The last row and column are protected. To remove either, choose **Delete table**.

**Adjust size and alignment**

- An automatic column starts at 128 px when space permits. As the text reaches its edge, the column grows up to 384 px or the note width, whichever comes first. Wrapping changes only the display. You can set a width of 36 to 4,096 px manually.
- Drag a cell’s right edge to set the column width or its bottom edge to set the minimum row height. To adjust several at once, use **Select rows or columns…** and choose all, every other one or a range. **More table actions** also lets you set sizes, fill, sort and subdivide.
- To [match sizes](tables.md#match-sizes-and-restore-automatic-sizing), right-click a reference cell and choose **Use this width for all columns** or **Use this height for all rows**. To limit the change, select the columns or rows first. **Restore automatic table size** fits the whole table to its contents again.
- To [align cell contents](tables.md#cell-alignment), press **Ctrl+Shift+L** for left, **Ctrl+Shift+E** for center or **Ctrl+Shift+R** for right. This affects the current cell or the selected cells. A text selection aligns only the paragraphs and lists it touches. Each list moves as a unit, including markers, task boxes and subitems. The toolbar and context menu also offer **Default**.
- Right-click and choose **Align top**, **Center vertically** or **Align bottom** with any horizontal alignment. **Borders and orientation…** also lets you rotate text either way and choose which dividers to show.
- To center a heading across several rows or columns, select adjacent cells with at most one filled in and choose [**Group visually**](tables.md#group-cells-visually). For merged cells in an older or imported table, preview the result of splitting them under **More table actions → Convert to regular grid…**.

**Change dividers and backgrounds**

Right-click a cell and choose **Hide row dividers** or **Hide column dividers**. Both apply to the entire table. You can hide both sets and restore them independently with **Show row dividers** or **Show column dividers**. The outer border stays visible and ArvoTsuki remembers custom borders.

Click a cell or select several and open **Table background…** on the toolbar or from the right-click menu. Fill the selection, row, column, entire table or just the header. Alternating rows, alternating columns and checkerboard patterns use two colors you choose. Check the preview before applying. **Remove color** clears the background within the chosen area.

**Find, copy and clear cells**

- Choose **Edit → [Find cells…](tables.md#find-cells-by-text)** to search all tables in this note for partial or exact text. For just one table, right-click a cell and choose the same command. Copy the results as a table, a column, a row, or separate lines of text. Clearing contents or deleting rows and columns from search always requires confirmation. **Ctrl+Z** undoes the whole batch.
- **Ctrl+C** copies selected text. With just the cursor in a cell, it copies the cell’s entire contents. With several cells selected, it copies their contents in reading order, one below another, including formatting, indents, and markers. **Copy contents without markers** keeps the indents and leaves out list symbols, numbers, and task boxes.
- To include the grid, right-click and choose **Copy selection as table**. Hover over the table for half a second to reveal the two-page icon, which also offers **Copy entire table**. If you select the table by its top-left corner, **Ctrl+C** copies the entire grid.
- To [create a copy below the table](tables.md#create-a-copy-below-the-table), right-click a selected cell and choose **Create table from selection…**. For the other cells, use **Invert selection** before opening the dialog. Under **Grid size**, choose **Fit copied cells**, **Pack left** or **Keep all rows and columns**. Check the preview before creating the copy.
- With cells selected, **Delete** or **Clear cell contents** empties those cells and preserves the grid and clipboard. **Ctrl+Z** restores the contents. If you chose **Select table** or clicked the top-left corner, **Delete** removes the entire table. Use **Clear cell contents** to keep the grid.

**Combine tables or link to another one**

To combine tables, **Ctrl+click** each top-left corner in the order you want. Check the numbers below the tables, right-click any selected table and choose **Merge vertically** or **Merge side by side**. The result takes the place of the first table you chose. **Ctrl+Z** undoes the merge in one step.

To refer to another table, right-click it and choose [**Copy table link**](tables.md#links-and-nested-tables). Paste the link into text or a cell. To put a copied spreadsheet inside a cell, choose **Paste table → Paste as nested table**.

### Move blocks and paste tables

Select the lines you want to move. Press **Alt+↑** or **Alt+↓** to move the group, and **Alt+←** or **Alt+→** to change its indent. You can also drag the four-arrow handle. A guide shows where the group will land. In this example, **Photo walk** moves up with both of its tasks. **Ctrl+Z** undoes the move.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/move-list.png">
  <img src="media/move-list.gif" alt="Photo walk and its two tasks move above Photo review. Undo returns them to their original position.">
</picture>

You can drop a collapsed section, an object or a range of lines in the empty space down to the bottom margin of the note. The editor uses existing lines first and adds only the missing lines when you release the handle. Each **Alt+↓** step past the last line inserts one blank line above the block. If you expand the section there, the note grows to fit its contents.

- To move a table, image, video or audio clip, right-click and choose **Select table** or **Select media**. **Alt+↑/↓** moves the item up or down in the note. **Alt+←/→** decreases or increases the indent. This also works with attached and linked animated GIFs and WebPs. An image in the middle of a sentence moves with its entire line.
- With media selected in the editor, **Tab** increases the line’s indent and **Shift+Tab** decreases it. Click a GIF or WebP image, its caption, or the title of a local video or PDF to select the card. Select several lines to adjust their indent together.
- When a player or PDF reader control has focus, **Tab** and **Shift+Tab** move between controls. If you reach an animated image by keyboard, keep using these keys to navigate. Once focus returns to the editor, the same keys adjust the selection’s indent.
- To drag an object or several selected lines, pause over them and grab the four-arrow handle at the top right. The rectangle shows the indent and the line with two circles marks the insertion point. Use the wheel or hold the pointer near an edge to scroll. Release to drop at the nearest valid location, even if the pointer is outside the note. **Esc** cancels and **Ctrl+Z** undoes the entire drag.
- **Ctrl+click** PDFs, images and videos that occupy consecutive whole lines, then drag the **Move selection** handle. If you skip a line, use **Alt+↑** or **Alt+↓** to move just the selected lines. To include everything in between, click the first object and **Shift+click** the last.
- To hide the handle, clear **Show handles for moving blocks in the note** in **Tools → Preferences**. See [Move blocks with the mouse](lists.md#move-blocks-with-the-mouse).
- Right-click the handle and choose **Undo last move**. After consecutive drags of the same block, you can also choose **Return to original position**. Another edit ends that sequence. If you cleared the selection with **Esc**, press **Ctrl+Z** to restore it and get back to the menu.

**Paste a table**

Press **Ctrl+V** to paste a grid copied as HTML or Markdown. ArvoTsuki uses the dimensions and background colors copied from a website, spreadsheet, or Joplin. A cell’s own color takes precedence over the row or column background.

Wide tables scale to fit the note, keeping the supplied proportions. In a simple Markdown table, widths follow the contents, so a long description can take more space than a column of codes. Drag the dividers to adjust them.

- To put all the nonempty cells in a single column or row, right-click in the note and open **Paste table**. For plain text, choose tabs, em dashes, one cell per line, a hierarchical list or labels. **Customize…** lets you preview separators, reading order and formatting and remembers the last options you confirmed.
- In Obsidian, copy the rendered table or its Markdown lines with vertical bars.
- For a PDF with selectable text, try **Ctrl+V**. If the reader copies columns as text aligned with spaces, choose **Paste table → Paste as table** and check the row and column counts before inserting. **Convert text to table…** opens the same dialog with an empty text box. If the clipboard holds only an image, [use OCR to get editable cells](tables.md#copy-a-table-from-an-image).
- A pasted table can take on the indent of its destination line. To change an existing table’s indent, right-click and choose **Select table**, then press **Tab** or **Shift+Tab**. Click a cell to resume navigating between cells.

### Paste excerpts from notes

Right-click text to find **Copy**, **Paste**, and **Paste options** together, in that order. An option to copy with or without indentation appears next when available.

In read-only mode, **Copy** uses the current selection. If nothing is selected, it copies the line or cell you right-clicked. The paste commands are hidden.

On an empty line, **Ctrl+V** and **Paste** add the line's indentation to the outline you copied or cut in ArvoTsuki. Automatic markers adjust and manual choices stay in place. Right-click and open **Paste options**. Choose **Paste as copied** to keep the original indentation and markers or **Match cursor indentation** to align the first line with the destination.

Under **Paste options**, you can remove just the highlighting, keep indents without markers, or paste only objects. Choose **Customize…** to combine filters, preview the result, and save a preset. These choices apply only to the current paste. **Ctrl+Z** undoes it in one step.

A table copied with text or media stays intact, including its indent and cell formatting. To convert a table on its own, choose **Paste table**. See [Copy and paste a hierarchy](lists.md#copy-and-paste-a-hierarchy).

## Math formulas

For an inline formula, type `$x^2$` in a sentence. The preview updates as you type. The closing `$` or **Enter** inserts the formula. **Esc** keeps the text as typed.

For a centered formula, type `$$y=x^2$$` in its own paragraph. You can also start a paragraph with `$$` and press **Enter** to open the formula editor. Use inline formulas in lists and tables.

To turn selected text into a formula, press **Alt+=**, click the ∑ button on the toolbar, or find **Insert formula** in the command palette. In the editor, type TeX without dollar signs, choose **Inline** or **Block**, and press **Ctrl+Enter**.

- The buttons below the code insert a fraction, root, power, subscript, sum, integral, matrix, or wave. Try selecting `x+1` and clicking **Root**. For a simple fraction, type `a/b` and press **Tab** in the formula editor.
- Click a formula to select it. Double-click it or press **Enter** or **Space** to edit it. A single click opens an incomplete expression for correction.
- Right-click or press **Shift+F10** for options such as **Copy TeX**. Library search can find the TeX too.
- To see the source TeX instead, turn off **Enable math formulas in notes** in **Tools → Preferences**. You can turn it back on at any time. [Markdown storage](markdown.md#math-formulas) preserves formulas either way.

### Formula layout and appearance

Right-click a formula and choose **Convert to inline** or **Convert to block**. If you switch back to inline in the same session, ArvoTsuki rejoins the sentence as long as the surrounding text is intact. If you reopen the note first, the formula stays in its own paragraph when you switch back.

For multiline TeX, **Convert to inline** opens the editor. Choose **Inline** to preview it with spaces in place of line breaks and confirm with **Save formula**. Check any `%` comments before joining lines. Formulas in headings, lists, and tables stay inline.

- **Size.** Right-click and choose ½×, 1×, 1.5×, 2×, or 4×. The **−** and **+** buttons adjust the size by ten percentage points at a time. The circular arrow resets it to 100%.
- **Alignment.** In the editor, position a **Block** formula at the left, center-left, center, center-right, or right. You can also right-click the formula to reposition it. The intermediate positions stay halfway between the center and the corresponding edge as you resize the note or formula. The graph keeps its own size and position.
- **Background.** Pick a color in the editor or the right-click menu, or use the eyedropper. The circular arrow beside the colors restores the theme background.

Inline formulas follow the surrounding text size and alignment and keep their background color. ArvoTsuki remembers the block size, alignment, and graph for the next time you switch to block display. **Ctrl+Z** undoes your changes.

### Interactive graphs

1. In an empty paragraph, press **Alt+=**, click **Wave** (∿), and press **Ctrl+Enter**. This inserts `y = A\sin(x-t)` with the graph open. For an existing block function, click **Show graph** below it.
2. Drag the point along the curve or use **←** and **→**. Hold **Shift** for larger steps. Click **Pin point** and move the other point to compare two values of `f(x)`.
3. Under **Animate**, choose `t` and click **Play**. Watch the height change at the same `x`. Move the `A` slider to change the amplitude. Select **Point** and check **Trail** to trace the curve. You can pause, advance one step, restart, or adjust the speed.
4. Zoom with **−** and **+** or set the ranges under **Axes**. The note remembers points, parameters, and limits. Animations reopen paused. In read-only mode, you can explore the graph without saving adjustments.

[![A physics note with two marked points on a sine wave and sliders for amplitude and time.](media/notebook.png)](media/notebook.png)

*Above the graph, each value has the same color as its point on the curve.*

The preview uses [KaTeX](https://katex.org/docs/supported) offline. You can plot numeric functions of one variable with up to four parameters, such as `y=ax+b`, `f(x)=\frac{1}{1+x^2}`, and `y=\sqrt{x}`. Group arguments with parentheses. You can still display matrices and integrals as formulas.

[Back to the task index](#find-a-task)

## Media and websites

### Images, audio, and video

Drag image files into the note or paste a screenshot or file path. ArvoTsuki keeps image files in their original format (PNG, JPEG, GIF, WebP, or SVG). You can also paste a direct image URL. For URLs without a file extension, choose **More formatting → Image from URL…**.

Click the number in the corner of an image or after the name of a video or audio file to [find other uses of that attachment](#find-other-uses-of-local-media).

Under **Tools → Preferences → Images, videos, and audio**, choose how images appear.

- **Attached GIFs and WebPs** play automatically by default. For animations, you can show a thumbnail with a play button or just the filename instead.
- **Direct image links** load when you click **Show image** or **Play**. This works with GIF, WebP, PNG, and JPEG links, including Tumblr media links ending in `.gifv`. You can also load images automatically or display just the links.
- Turn on **Show selected image information** to see the format and original dimensions below an image when you select it. This is off by default.

**Audio and video.** Paste a file or direct link, drag in several files at once, or choose **More formatting → Insert audio or video…**. ArvoTsuki supports MP4, WebM, and MKV video and MP3 and M4A audio. Attachments work offline. For a link, **Play** loads the file from the site.

Under **Tools → Preferences → Audio and video files**, set playback separately for attachments and links. Attachments default to **Play on click** and links to **Load on click**. When you open a note, only the first item set to autoplay starts playing. You can also display just the filename or link.

If the player can’t decode a track, use **Save file** to try a copy in another player or **Open link** to visit the source.

If an MKV plays sound but shows no picture, ArvoTsuki can use FFmpeg on your system to prepare a temporary copy with both video and audio. Long videos can take a few minutes. The original attachment stays intact.

**Loop playback** is on by default for attached and linked audio and video. Right-click an item to change it.

**Show thumbnails of attached videos** is on by default. Click the thumbnail to play. Turn on **Load thumbnails for linked videos** to fetch a frame from the site when the card comes into view.

To move a video while it plays, click its name or a blank area of the gray footer. Use **Alt+↑/↓** to move the card and **Alt+←/→** to adjust its indent. When the video itself has focus, **←/→** still seek backward and forward.

### Websites and documents

**Browse a website.** Paste the URL, right-click the link, and choose **Open website in note**. The card’s toolbar lets you go back or forward, reload, or return to the original address. To visit another page, enter a URL and press **Enter**. Right-click inside the page and choose **Full screen** to enlarge it. Press **Esc** to return to your note.

Leaving full screen or restoring a PDF that filled the note returns you to your previous position if the card was fully visible. Otherwise, ArvoTsuki centers the card or aligns its header with the top of the view if it’s too tall to fit.

**Change the saved address.** Browsing leaves the original link intact. To save the current page’s address, open **…** next to **Go** or right-click the address bar or page. Choose **Update original link…**, check both addresses, and click **Update link**. This option appears whenever the addresses differ, even in full screen. Your custom title stays in place. **Ctrl+Z** in the note undoes the update.

To type a different address or edit the title, right-click the card header and choose **Edit original link…**. **Show as link** replaces the card with its saved link. When you reopen a note, click **Open website in note** to load the page again.

**Resize a preview.** A collapsed website card is up to 560 px wide by default. An open website uses the available width. To set the width before loading the site, drag the right handle or choose **Resize → Object size…**. Choose **Restore automatic size** to reset it.

A collapsed card leaves room for the address and link count. In narrow notes, some buttons switch to icons. Hover over a shortened title to see the full URL. The site opens at the width you chose.

To shrink a website or PDF preview, right-click the card and choose **Resize → Halve width**. This halves both dimensions, down to the minimum size, even before you open the card. The **50%** setting applies only to this card and takes effect again when you leave full screen. Choose **Resize → Restore full width** to reverse it. Resizing in full screen returns you to the note.

**Choose what to embed.** Under **Tools → Preferences → Embed pasted links**, set what happens when you paste an address on its own. By default, website addresses stay as links and direct PDF links become cards. If you enable website embeds, the page loads as soon as you paste the URL.

For one note, open **Note options → Website and PDF embeds…**. For each format, you can follow the default, embed automatically, or keep the link. To embed an existing PDF link, right-click it and choose **Show document in note**.

**Read a document.** Choose [**Insert files… → Copy to library**](#insert-files-in-a-note). You can also paste or drag in a file if its rule is set to copy, or paste a direct web link on a line of its own. Use the button on the card to open the preview.

- **Open PDF in note** displays the [PDF reader](#pdf-reader) with page controls and **Full screen**.
- **Open Markdown in note** lets you [edit directly in the card](#edit-a-markdown-file), including files linked from your computer.
- **Open TXT in note** preserves spaces and line breaks.

All three formats are enabled under **Tools → Preferences → Documents in notes**. A document linked from the web downloads only when you open the preview or request a copy. To read it offline, choose **Save a copy in the note**.

**Open a file elsewhere.** Right-click a document or media card and choose **Open in default app**. This option is on by default under **Tools → Preferences → Images, videos, and audio**. For images, documents, and web media, ArvoTsuki opens a temporary copy. Use **Save As** in the other app to keep your edits. Attached audio and video files open directly from disk.

### Select, copy, and remove objects

**Remove objects.** Right-click an item and choose **Remove**. For a media selection, this removes all selected media and leaves any text between them. Attached files stay in the library.

Under **Tools → Preferences → Deletion confirmation**, you can set separate prompts for media and documents and for tables with content. Both are on by default. If either applies, **Remove**, **Delete**, and **Backspace** ask once per operation and show a count by type. **Esc** cancels. **Ctrl+X** cuts without a prompt.

When removing one media item or document, you can check **Don’t ask again when removing a single item**. ArvoTsuki saves that choice when you click **Remove**. Selections that include text or multiple items still prompt you. To bring the prompt back, enable **Also confirm removal of a single item** under **Deletion confirmation**.

After a removal without a prompt, the footer offers **Undo** for six seconds or until you edit or switch notes. **Ctrl+Z** undoes the entire operation even after the message disappears.

**Select several objects.** Hold **Ctrl** (**Cmd** on macOS) and click each image or card. Click again with the same key to deselect. **Shift+click** extends the selection to the object you click, including any text in between. An outline marks each selected object.

- To select a video without affecting playback, **Ctrl+click** the picture or click the footer. You can also select thumbnails, GIFs, and PDF and TXT previews without opening, collapsing, or resuming them.
- For a website with focus inside the page, use the card header. On a hyperlinked image, **Ctrl+click** still opens the destination.

**Send objects to another note.** Open the arrow next to the selection count and choose **Copy selected objects to note…** or **Move selected objects to note…**. Find the destination and confirm. The objects appear at the end of the note in their original order. If the range includes text, clear **Also include selected lines** to take only the objects.

Copying keeps your selection. Moving removes the originals after ArvoTsuki saves the destination note. Each note has its own undo history.

**Change playback or display.** Right-click inside the selection. **Enable loop for selection** and **Disable loop for selection** affect audio and video. Under **Display in note…**, choose how to show supported images and media or return to the app defaults. Your choices apply to the selected occurrences. **Ctrl+Z** undoes them together.

By default, a media link stores its address. To use it offline, choose **Save a copy in the note** on the card. You can still right-click to open or copy the original address. To turn an existing direct link into a card, right-click the link in its own paragraph and choose **Show media in note**.

**Insert several files.** Right-click where you want to add images, audio and videos together and choose [**Insert files…**](#insert-files-in-a-note). You can copy the batch to the library, link to the originals or use the rules for each extension.

**Copy from other apps**

- **Diagram from a conversation.** Select the diagram and surrounding text in your browser and copy them. ArvoTsuki can import an SVG embedded in the HTML. If you get only text, try **Copy image** in the browser or drag the file into the note.
- **Joplin note.** Select the contents and press **Ctrl+C** in Joplin, then **Ctrl+V** in ArvoTsuki. Pasting supports formatted text and Markdown, preserves lists, and copies available images from the active local Joplin profile. **Ctrl+Shift+V** pastes plain text.

**Import a conversation from your browser**

1. Turn on **Tools → Preferences → Import conversations saved as HTML**.
2. In your browser, expand the messages and panels you want. To [save the page in Firefox](https://support.mozilla.org/en-US/kb/how-save-web-page), press **Ctrl+S** and choose **Web Page, complete**. Keep the companion folder beside the HTML file.
3. Place the cursor in your note, choose **File → Insert conversation from HTML file…** and open the saved page.

The messages appear in order, including any available tables, links, and diagrams. **Ctrl+Z** undoes the insertion.

**Copy an image out of a note.** Click the image and press **Ctrl+C**. Paste it into an image editor to get the original resolution and transparency. Pasting back into ArvoTsuki preserves the size you chose for the note and the hyperlink. To paste the original file into a folder, right-click the image and choose **Copy image file**. **Save image as…** lets you choose the name and destination.

### Resize images and other objects

Click an image or hover over a video, video thumbnail, open PDF, or open website. Drag the right handle for width, the bottom one for height, or the bottom-right corner for both. Images and videos keep their proportions. For PDFs and websites, you can adjust the width and height of the viewing area independently. **Esc** cancels the drag. **Ctrl+Z** undoes the resize in one step.

Minimum sizes at 100% note zoom vary by object.

| Object | Minimum size |
| --- | --- |
| Image | 64 px on the longer side. Smaller icons keep their natural size. |
| Video thumbnail | 128 px wide. Collapsing the player restores the thumbnail width you chose. |
| Open video | 240 px wide for files, 360 px for YouTube |
| Open PDF or website | 320 × 240 px |

**Set a size.** Right-click an image, video, website, or PDF and choose **Resize → Object size…**. Enter a width or height in pixels, or a percentage of the width available at that point in the note. Choose **50%**, **75%**, or **100%**. For images, you can also choose **25%**. For images and videos, the dialog estimates the other dimension when possible. Resizing a website or PDF changes its viewing area without changing its zoom.

In the dialog, **Restore automatic size** clears the fields. Click **Apply** to confirm or **Cancel** to keep the previous size. Each occurrence remembers its own size. The original file stays intact.

**Halve the current width.** For an image, GIF, or video, including YouTube, right-click and choose **Resize → Halve width**. Each use halves the displayed width and scales the height proportionally. The command is unavailable at the minimum size or without a measurable preview. For a fraction of the note width, use **Object size…** and enter a percentage.

**Match sizes in a note.** The **Resize** submenu lists the largest and smallest size for each dimension. Sizes exclude captions and note zoom.

- **Match this object to the smallest width in the note**, for example, changes only the object you clicked. It uses the smallest displayed width among compatible objects. Matching is unavailable if the object already has the target size or has reached its limit.
- **Apply this width to other objects in the note** and **Apply this height to other objects in the note** leave the reference object alone. Even when it uses a percentage, the other objects get its displayed size in pixels.

**Resize a selection.** Open the arrow next to the selection count by the tabs and choose **Resize**. This works even if some selected objects are out of view. The command appears in edit mode when at least two compatible objects are selected. With two images and an audio file, for instance, only the images change.

Right-click inside the selection for the same submenu. **Match the smallest height in this selection** uses only the selected objects as its reference. Objects already at that height keep their settings. Right-click outside the selection for an individual object’s options.

Under **Resize → Object sizes…**, enter a width in pixels or percent, or a height in pixels. The fields start blank. **Apply** resizes the selection in one step. Each percentage normally uses the space available to that object. **25%** appears when the selection contains only images.

For example, select images on lines with different indents and choose **75%**.

- Check **Set the same fixed width for all images** to apply the width shown in pixels. ArvoTsuki starts at 75% of the widest line and reduces the width until all the images fit. They keep their indents and proportions.
- Clear the checkbox to size each image relative to its own line. In tables, percentages remain relative to each cell.

The box starts checked if the images already have the same visible width and none uses a percentage.

Each object stays within the available space and its size limits. Images and videos, including YouTube, keep their proportions. When you change the width of a website or PDF, its height stays the same, and vice versa. You can size a collapsed card, but you can use it as a reference only if the preview can be measured. Audio, text documents, and text between objects stay untouched.

Hover over **Resize**, click it, or press **→** to open the submenu. **Esc** or **←** goes back. In this menu, **Restore automatic size** takes effect immediately. After a batch change, the footer shows how many objects changed and offers **Undo** for a few seconds. **Ctrl+Z** undoes the whole batch.

**Resize by type or across notes.** Under **More formatting → Object sizes**, check the types to change and choose the smallest or largest displayed width or height. Measurements exclude captions and collapsed website and PDF cards. **Image size** and **Video size** are shortcuts for those groups. **Video size** covers local videos, direct links, and YouTube cards. **Restore automatic size** clears custom sizes.

A collapsed website card shows the new width right away. Open it to see the new height, or open a PDF to see its preview size.

**Apply to other notes…** takes the reference size from the whole selection, including closed notes. For closed notes, ArvoTsuki uses saved website and PDF dimensions without loading the content. After a batch resize or a change in letter case, click **Undo batch change** in the message to reverse it. If you’ve edited a note since then, ArvoTsuki flags the conflict and keeps the later edit.

### YouTube and media playback

**New videos and Shorts.** When you paste a link or insert a card without a title, ArvoTsuki looks up each video once per insertion. It sends the video ID to YouTube and saves the title in the note. Reopening or searching the note uses the saved title. To turn this off, clear **Get the title from YouTube when inserting a video** under **Tools → Preferences → Images, videos, and audio**.

**Existing cards.** If the caption still says “YouTube video”, click **Get title**. Review the suggestion and click **Save**. Choose **⋯ → Edit title…** to type your own name, even offline. **Cancel** keeps the previous title and **Ctrl+Z** undoes the edit. Long titles fit on one line with an ellipsis. Hover over a title to see the full text.

**Update several cards.** In **Tools → Get YouTube titles…**, choose the current note, open tabs, the entire library, or specific notes and notebooks.

1. Click **Find cards** to list the current titles locally. This skips custom titles and read-only notes.
2. Clear any cards you want to keep and click **Get titles**. ArvoTsuki looks up each selected video once, even across multiple notes.
3. Review and edit the suggestions. For missing titles, click **Try again** or type a name. You can give different titles to clips of the same video.
4. Click **Save selected** to confirm or **Cancel** to discard the preview. After saving, click **Undo batch change** in the results message to revert the batch. If a note has changed since the preview, ArvoTsuki keeps the latest version and alerts you.

Each card stores its own title in the note. Use **Ctrl+F** to search for a word in the title within the current note or the entire library, even offline. Choose **Filters → Videos** to limit results to videos.

Paste a YouTube link on a line of its own to get a card with a thumbnail. This also works when you paste a whole note. Links within sentences stay clickable. To keep all YouTube URLs as links, turn off **Show a thumbnail when pasting YouTube links** under **Tools → Preferences → Images, videos, and audio**.

Click the play button to watch in the note. Click the title or choose to watch on YouTube to pause playback in ArvoTsuki and open the video at the same point in your browser. **Collapse video** brings back the thumbnail. If you leave a card open, it reopens at the saved position when you return to the note.

**Start and resume times.** Suppose the link starts at **3:11** and you stop watching at **8:25**. The thumbnail says **Resume at 8:25**. Click play to continue or **Back to 3:11** to revisit the excerpt. ArvoTsuki tracks your progress from there. Once you finish the video, it opens at **3:11** next time. You can paste the same lecture at several points and track each excerpt separately.

YouTube cards use only the [link count](#links-and-footnotes). With **References to this destination** selected, the address includes the start time. For example, three cards for the same video starting at **15 s**, **60 s**, and **15 s** show **2**, **1**, and **2**, respectively, if there are no other references to those addresses.

- Open **⋯** on the card or right-click the thumbnail or title. Choose **Edit start time…** and enter seconds, `mm:ss`, or `h:mm:ss`. For example, `191` and `3:11` are equivalent. **Save** updates the link in place without interrupting playback. **Ctrl+Z** undoes the change.
- Clear **Resume where I left off** to open at the link’s start time every time. To always open at **0:00**, choose **Always from the beginning** and save. ArvoTsuki keeps your previous progress for each excerpt while resume is off.
- For a one-time restart, choose **Play from the beginning** or **Play from 3:11** in the card menu.

**Bookmark several moments.** On a YouTube card, local audio or video file, or direct media link, choose **⋯ → Bookmark this moment**. You can also right-click the thumbnail or caption. ArvoTsuki captures the time when you open the menu. Adjust it if needed, add an optional title, and click **Save**. For animated GIFs and WebPs, you can also [bookmark a frame by number](#bookmark-a-gif-or-webp-frame).

**⋯ → Bookmarks for this media** lists bookmarks in time order. Click a time or title to play from there. You can edit or delete a bookmark and, for web media, copy a link to that moment. Bookmarks appear in every note in the library that uses this media. Each [independent copy of local audio, video, or animation](#shared-attachments-and-independent-copies) has its own bookmark list. Saving a bookmark preserves the card’s start and resume times.

In the [properties side reader](header-media.md#save-several-timestamps-for-one-recording), **⋯** opens the same list, including for Spotify episodes. With Spotify, check the time in the player and type it in yourself. **Bookmark time** in the reader still sets the opening position for that particular property.

**Keep your place.** A video keeps its size when you collapse, move, or copy it, or reopen the note. Right-click its footer and choose **Resize → Restore automatic size** to reset it. By default, the editor remembers your position in the note, including horizontal scrolling. If a video was partly visible at the top, switching back to the tab or reopening the note brings the same part of the card into view as its thumbnail loads. Scrolling or editing stops this adjustment. Turning off **Tools → Preferences → Remember reading position** clears saved positions.

**Manage open media.** Choose **View → Open media…** or use the **…** menu beside the tabs. The panel counts open media across tabs and groups them by note. Click a title to jump to the item. Search or filter by type, **Playing**, or **Paused**. Thumbnails and still images stay out of the list.

- **Pause** keeps videos, audio, YouTube, GIFs, and animated WebPs in the list at their current position. Use **Pause selected**, **Pause others**, or **Pause all** to pause several at once. The counts show how many items in the current results each command affects. Documents and websites stay open.
- Click the **Resume** triangle to continue without switching tabs. When playback requires the original tab, hover over the triangle to see **Resume in note**. Use it for a suspended YouTube player or a video or animation with playback across tabs turned off. When you resume a YouTube video in its note, the previous player stops while the selected video loads. Click the title to find the card and keep it paused.
- In **Open media**, **Loading…** means YouTube is still preparing playback. You can pause while you wait. If YouTube blocks playback or the video stops advancing for ten seconds, choose **Try again** on the card or in the panel. Playback starts from the last second recorded for that card. **Sound off on YouTube** means the player is muted or its volume is zero. Use the video's own controls to turn sound back on.
- **Resume selected**, **Resume others**, and **Resume all** leave playing items alone and skip items that require a tab switch. These commands can resume several animations, the last audio or video paused in each note, and one loaded, paused YouTube player, including the floating one.
- In the note, **Pause** freezes a GIF or WebP on the current frame. **Stop** returns to the thumbnail. With playback across tabs turned off, switching tabs keeps the animation paused on its current frame. To save resources, animations stop updating frames while out of view.
- To control a note without switching to it, right-click its tab and open **Media in this tab**. Choose **Pause all**, **Resume all**, or **Close all**. **View media in this tab…** limits the panel to that note, with the same search, selection, and filters.
- Click **×** beside an item to close it. Select the items to keep and choose **Close others**, or choose **Close selected** to close the ones you marked. **Close all** affects only the current results. For example, filter by **Websites** to close just the browsers.

Closing an item leaves its card in the note. Closing a website may discard a form you were filling in. Your autoplay preferences apply again next time you enter the note.

**Switch tabs.** Under **Tools → Preferences → When switching tabs**, choose whether PDFs and websites stay open and whether videos, YouTube, and animations keep playing. All five options start on and apply while the note’s tab is open. Turn one off to collapse that type of document or site, or pause that type of media, when you switch tabs.

To keep watching a YouTube video while taking notes elsewhere, open the other note in a new tab. The video moves to a floating player. Choose **Go to note** to return to the original card or **Collapse video** to close the player. Local videos keep playing in their own tab. You can pause them from **Open media…**.

**Open another note in the same tab.** Playback stops. When you return, the YouTube card opens paused. Click play on a local video to continue from the saved position. If you’ve set a file to play automatically when the note opens, that setting still applies.

**Switch windows.** YouTube keeps playing while the operating system considers ArvoTsuki visible. This can happen even when another window covers the whole app. Minimizing ArvoTsuki keeps local videos playing and pauses YouTube. Turn on **Resume video when returning to the tab** to resume YouTube when at least half the player comes back into view. This also works when you switch tabs with the floating player off. Videos you paused yourself stay paused.

**YouTube on Windows.** If you open the same video in two tabs, **Resume in note** may show the correct frame but keep loading without sound. To avoid this, play the video in one tab and use the floating player while you write in the other. Minimizing the window with automatic resume off can collapse the floating player.

**Play all GIFs when opening a note** is off by default. Turn it on to start GIFs and animated WebPs whenever you enter a note, even for links set to play on click. This may contact the original sites. Items set to appear only as files or links stay closed. You can stop any animation until you return to the note. Turn this option off to restore your usual playback settings across tabs.

### Playback speed and frame stepping

To use the playback controls in the note, choose [**Insert files… → Copy to library**](#insert-files-in-a-note) and select an MP4, MKV, WebM, GIF or animated WebP file. With the default rules, you can also drag or paste the file into the note.

The white line ends at the current playback position. Hover over the video timeline to reveal the handle centered on that point. The gray bar ahead shows how much video has loaded.

For an animated GIF or WebP, turn on **⋯ → Show current frame** to see the current frame and total below the animation, for example **Frame 15 of 48**. In other players with precision controls, turn on **⋯ → Show current time** to follow playback time below the media.

The menu highlights active options. The indicator is off by default and applies only while that card is open. Turning it on leaves the note unchanged and doesn’t load web media.

Drag the handle to seek. Click the picture to pause or resume. To move the card, use the handle in its footer. To select the video along with other lines, start dragging in the text above or below it and drag across the card.

1. Open **⋯ → Precision controls** on the card. The bar shows the time down to milliseconds, speed, and playback controls. For GIFs and WebPs it also shows the current frame and frame count. With the bar open, pixel art GIFs stay sharp when you zoom in.
2. With the video or animation in focus, press `[` to step back one frame and `]` to step forward. The first press pauses playback and moves one frame. For video, this works right after you click the thumbnail, **Play video**, the picture or the player's play button. You can also press **Tab** to focus the media or **Ctrl+click** to select a single card. If you select several items together, the brackets leave the group intact. With the cursor in text, they type as usual.
3. Choose **Bookmark this moment** in the bar or menu. Audio and video files, GIFs, and WebPs accept milliseconds, for example `0:01.250`. In **Bookmarks for this media**, an animation bookmark returns to the paused frame. An audio or video bookmark in a note starts playback at that time.

Use **⋯ → Playback speed** to choose a speed from **0.1×** to **4×**. **−** and **+** change it by 0.1×. **Reset speed** returns to 1×. Audio has a speed control too. You can also open the menu by right-clicking a thumbnail or caption.

Under **Tools → Preferences → Speed and frames**, turn on **Remember playback speed for each media item** to save the speed in the library. Choose brackets, arrows, or comma and period for frame stepping, or turn shortcuts off. If you choose arrows while paused, use **Shift+←** and **Shift+→** during playback.

You can also enable the mouse wheel and reverse its direction. The wheel steps through frames when the video or animation has focus and the pointer is over it. Elsewhere, it scrolls the note.

| Media | How stepping works |
| --- | --- |
| Attached MP4, MKV, and WebM | Uses timestamps for nearby frames when a compatible `ffprobe` is available. Otherwise, look for **Approximate step** on the bar. |
| GIF and animated WebP | Uses the animation’s frames and their durations. The first long jump may require reading earlier frames. |
| Direct video link | Estimates the interval from displayed frames. |
| YouTube | Offers speeds supported by the player and tries to move about 1/30 of a second per step. YouTube may land on a different frame. Bookmarks use whole seconds. |

Changing the speed, pausing, or stepping through frames leaves the Markdown and the card’s start time intact. Each property keeps its own opening time. See [how the side reader works](header-media.md#save-several-timestamps-for-one-recording).

#### Bookmark a GIF or WebP frame

1. Open an animation in the note. If it’s from the web, load it first. Open **⋯**. If the animation is on frame 15, the menu shows **Bookmark this moment (Frame 15)**. ArvoTsuki keeps that number even if the animation continues playing.
2. Choose **Bookmark this moment**, then select **Frame** once the frame count is available. In **Frame number**, keep the suggested value or enter a number from 1 through the total number of frames. If the current frame was unknown when you opened the menu, the suggested value is 1.
3. The title is optional. If you chose frame 15, for example, you can add *Start of jump* alongside **Frame 15**. Click **Save**.
4. Open **⋯ → Bookmarks for this media** and choose the bookmark. The animation pauses on that exact frame.

Choose **By time** to enter a timestamp such as `0:01.250`. Existing time bookmarks remain available.

[Back to the task index](#find-a-task)

## Files, PDFs, and OCR

### Files and attachments

#### Insert files in a note

Right-click where you want the files or press **Shift+F10**. Choose **Insert files…** and decide how to store this batch. You can also search for **Insert files** in the command palette to insert at the cursor.

- **Copy to library** starts selected every time you open the dialog, even if the extension’s rule is set to link. The copy goes into `assets/` and travels with your backup. For images, audio, videos, PDFs, Markdown and TXT files, ArvoTsuki [reuses the copy](#shared-attachments-and-independent-copies) if the library already has identical content in a compatible format.
- **Link to original** adds a card that opens the file in the system’s default application. You can also [read and edit Markdown in ArvoTsuki](#edit-a-markdown-file). Choose a copy to read PDFs and TXT files or play media inside a note. The library backup includes only the link. Keep the original accessible and back it up separately. Use the card menu to [repair the link or save a copy](#repair-a-link-or-copy-the-file).
- **Use rules by extension** follows the [library’s preferences](#rules-by-extension). If an extension has no rule or its rule is **Ask when inserting**, you choose how to store those files before inserting them.

Your choice applies only to this batch and works with either button.

- **Choose files…** shows the checked formats. To limit the list, click **Deselect all** and check the formats you want. **Select all** restores the full selection.
- **Other files…** lets you browse for files outside that filter.

The file picker opens in your home folder. On Windows and Linux, **Ctrl+click** selects individual files, **Shift+click** selects a range and **Ctrl+A** selects all files shown.

#### Edit a Markdown file

Click **Open Markdown in note** and type directly in the card for a local `.md` or `.markdown` file. This works with both library copies and links to files on your computer. For a document linked from the web, choose **Save a copy in the note** before editing. The file size limit is 2 MiB.

**Fill note area**

Click **Fill note area** on an open or collapsed card. The Markdown file fills its pane while your notebooks and tabs stay visible. With two notes side by side, you can type in the other note and keep the Markdown file large. The formatting toolbar follows the active editor.

Click **Restore size** or press **Esc** inside the Markdown file to return to the card. If you enter **Full screen** from the enlarged pane, press **Esc** once to return to the pane and again to restore the card. If a search box or menu is open, **Esc** closes it first.

**Edit in full screen**

Click **Full screen** on the card, even when the file is collapsed. You can also right-click and choose **Show full screen**. The formatting toolbar, search and links stay available. Full screen respects the file’s reading mode and save settings.

Click **Exit full screen** or press **Esc** to return to the previous view with the card open. The editor keeps your selection and undo history.

**Search this Markdown file**

Click the magnifying glass on the card or press **Ctrl+F** inside the Markdown file. Select a word first to start with that word. Press **Enter** to move forward, **Shift+Enter** to go back and **Esc** to close the search. Temporary highlights update as you type or when the linked file changes.

The card and **Visual** mode search the formatted text, including in reading mode. In the editor window, **Source** and **Side by side** search the Markdown source. Each match counts once, even with the preview open.

**Jump to a section and back**

To build a table of contents, right-click a heading and choose **Copy section link**. For example, `## Meeting notes` gives you `[Meeting notes](#meeting-notes)`. Paste it into the same file with **Ctrl+V**. The card and **Visual** mode show a working link. The source editor shows the Markdown syntax.

Click the link in reading mode or in the **Side by side** preview to jump to the heading. While editing in the card or in **Visual** mode, hold **Ctrl**. The pointer turns into a hand over the link, even if it’s already there. Keep holding **Ctrl** and click to follow the link. You can also right-click the link and choose **Go to section**.

Click the **Back to source link** arrow beside the heading to return to the link you followed. If you scrolled to the heading, the arrow takes you to the first link that points to it. Only linked headings show the arrow. It stays out of the saved file.

When writing the destination, use lowercase letters, keep accents and replace spaces with hyphens. For repeated headings, use `#summary`, `#summary-1`, `#summary-2` and so on. If you rename the heading, update the link too.

**Edit in the card**

Click the text to use the Markdown formatting toolbar. **Ctrl+A** selects the contents of the file. **Ctrl+Home** and **Ctrl+End** move to the beginning and end of the file. Hold **Shift** as well to extend the selection. **Ctrl+Z** and **Ctrl+Y** undo and redo edits within that file. To follow a web link, **Ctrl+click** it while editing or click it once in reading mode.

Press **Alt+↑** or **Alt+↓** to move the current line. Select parts of several lines to move them together. A selection ending at the start of the next line leaves that line in place. In the card and in **Visual** mode, list items move with their children and keep their nesting level. In **Source** and **Side by side**, the shortcut moves entire source lines, including indentation and markers. These shortcuts work independently of the note shortcuts.

| File location | What happens when you pause or leave the text |
| --- | --- |
| Library copy | ArvoTsuki saves your changes and updates only this card. Other cards using the same file keep the previous version. **Ctrl+S** saves immediately. |
| Linked file | By default, ArvoTsuki saves a draft on this device. Collapse and reopen the card to continue. To update the original, click **Save original** or press **Ctrl+S** with the cursor in the card’s text. |

If the same file link is open in several cards, only the first card allows editing. Collapse it to continue editing in another card.

Under **Tools → Preferences → Documents in notes**, keep **Allow opening Markdown in notes** enabled. The following two settings control editing in the card.

- **Open Markdown files in editing mode** is on by default. Turn it off to start in reading mode. On the open card, use **⋯ → Enable editing** or **⋯ → Disable editing**. A read-only note also protects its cards.
- **Automatically save linked Markdown files** is off by default. Turn it on to save edits made in the card directly to the original files linked in this library.

**Follow a linked file**

When another app saves the file, open cards and the editor window show the changes after a pause of about half a second. This works even with autosave off. ArvoTsuki listens for file notifications from the operating system and checks the file again when you return to the app. A shared folder may take additional time to deliver changes.

The **green circled check** in the card toolbar and the editor footer means the text matches the last verified version of the original. Hover over it to see **Synced with the original file**. The check disappears while edits are pending, a local draft exists, a save is in progress, a conflict is unresolved or the file is unavailable.

When ArvoTsuki applies new text from another app, **External edit received at** appears in green with the local time. It stays visible until you edit the text or close the document. The time updates with each external edit. Saving in ArvoTsuki or saving identical text in another app leaves this notice unchanged.

In the reader inside a note, click the underlined notice to jump to the first visible change in the latest update. The line is briefly highlighted and your selection stays intact. If a passage was deleted, the reader shows where it was. Changes to hidden metadata alone leave the notice without an underline. In the separate editor window, the notice only shows the time.

The editor tries to keep your scroll position, cursor and selection. Loading new external text resets the file’s undo history to prevent **Ctrl+Z** from reverting someone else’s work. Saving your own edits keeps this history.

If you also have changes, ArvoTsuki keeps your text and suspends writes to the original. It checks again when it detects a change or when you return to the app.

- If the original returns to the text you started editing, you can continue editing or save your changes.
- If the original matches your version, the warning disappears and your text is already saved.
- If the versions still differ, use **Convert to note** to keep your work separately. To drop the card’s draft and reload the original, choose **⋯ → Discard draft…** and confirm.

Your profile keeps [card drafts and one previous version of each original you save](storage.md#attached-and-linked-documents) outside library backups.

**Edit in a separate window**

Click **Edit** on the card or **Edit Markdown** beside a linked file property in the header. The window opens the local draft if one exists. Use **Save** or **Ctrl+S** to write changes made in this window, even when autosave is enabled for the card. For a linked file, this updates the original. When you close the window with unsaved changes, you can save, discard or keep editing.

- **Side by side** shows the source on the left and a live preview on the right. The preview follows your typing and scrolling. On narrow windows, it appears below the source.
- **Source** shows the file as plain text. Use this mode to edit metadata, HTML or syntax from other editors.
- **Visual** lets you edit formatted text. If a change would affect content the editor cannot represent, undo it and edit that section in Source.

In both the card and the window, the Markdown toolbar supports bold, italic, strikethrough, headings, lists, tasks, quotes, code, links, images by URL and simple tables. Highlighting uses `<mark>`. The editor displays alt text for images and keeps their addresses in the source. See [how visual editing preserves Markdown syntax](markdown.md#markdown-files-in-cards).

**Convert to note** creates a separate note immediately below the current one and opens it in a new tab. Check the suggested name and click **Create note**. The note receives the current text, including unsaved changes. The source file and its card stay intact. Conversion skips neighboring files and external images.

#### Rules by extension

Under **Tools → Preferences → Files and attachments**, choose the rules for the current library. They also apply when you paste or drag files into a note or use **Insert image** or **Insert audio or video**.

- **Copy to ArvoTsuki** stores a copy in the library. Images, audio, videos, PDFs, Markdown, and TXT files use this option and the built-in viewers by default.
- **Link to original** adds a card that opens the file in its working folder. The library backup includes the link. Back up the source files separately.
- **Ask when inserting** lets you decide each time. It’s the default for PSD, XLS, XLSX, DOCX, PPTX, ODT, ODS, BLEND, KRA, Aseprite, and LDtk. Existing Aseprite and LDtk preferences carry over.

To add a rule, enter one or more extensions, such as `.xcf, .dwg`, or select, paste, or drag files into this panel. Only the extensions go on the list. Use the checkboxes to change several rules at once. The trash button removes a rule and leaves existing attachments alone. **Restore default** replaces custom rules.

When ArvoTsuki asks how to store the files, choose once for the whole batch or click **Choose by extension…**. For example, you could link ten drawings and copy two spreadsheets with one choice per extension. Check the association box to remember your choice.

Canceling at any stage leaves the note and rules unchanged. Files without a source path can only be copied. ArvoTsuki blocks known executable, script, and shortcut extensions.

#### Repair a link or copy the file

Click **⋯** on the linked file’s card or right-click the card.

- **Copy only this file to the library** keeps your current rule.
- **Associate .psd and copy to the library**, for example, also sets the rule for future PSDs to copy. Both options preserve the original file and all other links.
- If you move the original, use **Locate file…** or **Change link…** and choose a file with the same extension.

#### Where a file is stored

By default, an amber chain marks a link to an original file on disk. A red broken chain means the file is unavailable. This warning stays visible in all modes.

In **Tools → Preferences → Files and attachments → Storage indicators**, choose **Always visible** to also mark library copies with a box and web content with a globe. Other options are **On hover** and **Hidden**.

Hover over the icon on a card, image, or file in the header to see what the backup covers and, for a linked file, the path to the original. Right-click to see the location even with indicators hidden. When you copy a file into the library, the indicator updates.

Press **Ctrl+F** and open **Filters → Location** to find files in a note or library, even without a search term. Combine location with content type and, in library search, tags. A broken link appears under both **External file links** and **Unavailable files**. Availability checks cover files on disk only.

### Aseprite and LDtk projects

To add an `.aseprite`, `.ase` or `.ldtk` file to a note, use [**Insert files…**](#insert-files-in-a-note). The dialog starts with **Copy to library** selected. To decide by extension, select **Use rules by extension**. The default rule for these projects is **Ask when inserting**. You can also paste or drag the file into a note or select it in a **File** property in the header.

- **Link to original** keeps the file in its working folder. This works best for LDtk projects with separate images, tilesets, or level files. Moving or renaming the source breaks the link. Include the project folder in your own backup.
- **Copy to ArvoTsuki** creates an editable, independent copy of each selected file. Other resources in the folder stay behind. The copy goes into library backups and note exports that include attachments.

**Open** uses the default app to edit the file shown on the card. The preview updates when you return to ArvoTsuki. LDtk cards show a map icon and the number of levels when available.

Aseprite previews show the visible layers of the final frame in the saved file, including tilemaps with embedded tilesets. ArvoTsuki doesn’t read external files referenced by the project. If a layer needs an external tileset, the card shows the available layers with a **Partial preview** warning. Files larger than 32 MiB or without a viewable image still show the icon and buttons.

Aseprite previews are on by default under **Tools → Preferences → Documents in notes**. Set insertion rules for each extension under **Files and attachments**.

### Show in folder

External file cards and properties have a **Show in folder** button. The linked Markdown editor has one too. Your file manager opens the location of the original. For other local attachments or links to notes, right-click and choose **Show in folder**. Web links without a local file and virtual notebooks have no folder to open.

### Shared attachments and independent copies

When you [copy a file into the library](#insert-files-in-a-note), the original on your computer stays independent. For images, audio, videos, PDFs, Markdown and TXT files, attaching identical content in a compatible format reuses the library copy, even if the filename differs. Each occurrence of an image can have its own size. Editable projects such as Aseprite and LDtk files get separate copies.

Copying and pasting a document between notes in the same library with **Ctrl+C** and **Ctrl+V** keeps both notes linked to that document. This also applies to an independent copy.

To keep separate sets of annotations on the same PDF, right-click its card and choose **Create independent copy…**. Give the copy a different name. By default, it inherits bookmarks, highlights, comments, and the last page read. **Start blank** leaves those out. Annotations embedded in the PDF itself remain visible.

The copy appears after the attachment. **Ctrl+Z** undoes the insertion. **Attachment details** shows the source, dates, and ID. To restore a reading copy you removed from a note, open the details of another occurrence of the same file, choose the document, and click **Insert reference**.

Cards linked to the same local audio or video share a saved position. If one is playing and you start a collapsed card for the same recording in that note, the first player pauses and the second continues from that point. A player that is already open keeps the position you see on its timeline.

To keep separate lists of time bookmarks, right-click the local attachment and choose **Create independent copy…**.

- For **audio** (MP3 and M4A) and **video** (MP4, MKV, and WebM), choose **Copy time bookmarks and playback progress** to duplicate the list and saved position. Each copy saves its own progress.
- For **animated GIFs and WebPs**, **Copy time bookmarks** duplicates only the list. Still images don’t offer this choice.
- **Start blank** creates an empty list. Audio and video play from the beginning.

Existing copies keep the bookmarks they displayed before the update. Adding, editing, or deleting a bookmark affects only the copy you’re using. Direct links and web media continue to share bookmarks as before.

#### Find other cards for the same PDF

When two or more cards share the same reading copy of a local PDF, each shows the total in a circle. For example, two cards in *Lecture* and one in *Summary* each show **3**, including the current card. An [independent copy](#shared-attachments-and-independent-copies) in *Review* has its own count, even if it uses the same file.

The circle is labeled **Other notes with this PDF** or, if all the cards are in one note, **Other occurrences in this note**. Click the number to see the cards grouped by note, with each note’s path and the current card marked. Choose a section heading or, if there’s no heading, a label such as **Card 1** or **Card 2**. ArvoTsuki takes you to that card and selects it.

The count covers cards in the body of each note, including those in tables. It excludes note properties, citation links, and notes in the Trash. To hide the number, clear **Show the number of occurrences on the PDF card** in **Tools → Preferences → PDF reader**.

#### Find other uses of local media

When you use a local attachment at least twice, a circled count appears in the corner of an image or after the name of a video or audio file. For very small images, the circle sits alongside the image to keep it visible. The total includes the current occurrence and repeats within a note. ArvoTsuki groups uses of the same file that share the same reading copy. An [independent copy](#shared-attachments-and-independent-copies) has its own count.

The count covers local images, videos, and audio files (MP3 and M4A) in the body of each note, including tables. Animated GIFs and WebPs count too. It excludes note properties and notes in the Trash.

Click the number to open the same menu as for [PDFs](#find-other-cards-for-the-same-pdf). Use the note path and section heading to find the occurrence. If there’s no heading, look for a label such as **Image 2**, **Video 1**, or **Audio 3**. Choose an entry to jump to that occurrence and select it.

Under **Tools → Preferences → Images, videos, and audio**, all three options are on by default. You can turn each one off separately.

- **Show the number of occurrences on local images**
- **Show the number of occurrences on local videos**
- **Show the number of occurrences on local audio files**

### PDF reader

To jump to another card that shares this PDF, [click the circled number on the card](#find-other-cards-for-the-same-pdf).

Click **Open PDF in note**. The reader opens in text selection mode with continuous scrolling. ArvoTsuki remembers the last page of each local reading copy unless you turn off **Resume PDFs at the last page read** in preferences. A link to a passage takes you straight there.

With **Keep PDFs open** and **Resume PDFs at the last page read** on, you can switch tabs and keep reading. If you open a different note in the same tab, the reader closes. When you come back, click **Resume · page 2**, for example, to reopen the PDF. A PDF linked from the web loads only when you open it.

- **Navigate.** Use the page number, arrows, or the document’s table of contents. With focus in the PDF, use **Page Up** and **Page Down** to move through it. Select the hand tool or hold **Space** to drag the page. Hold **Ctrl** and scroll the wheel to zoom. Move the pointer outside the reader to scroll the note.
- **Search.** Press **Ctrl+F** in the reader to search the open PDF. **Enter** and **Shift+Enter** move between matches. **Esc** clears search highlights. For attached scans, turn on [Search for text in scanned PDFs](#search-images-and-pdfs). OCR highlights matches. Selecting text with the mouse still requires the PDF’s original text layer.
- **Text on this page.** With scanned PDF search on, open this panel from a local PDF’s toolbar to read or copy the current page’s text. The reader uses the PDF’s own text when the page body contains text. On scanned pages, **Previous scan** identifies a reused result. **Scan again** reruns OCR for that page. **Create note from extracted text** opens a note in the same notebook with the page’s content and the page number in the name.
- **Adjust the view.** Open the arrow beside the moon to choose **Match ArvoTsuki**, **Light**, **Dark**, or **Preserve images** for this reader. **Fill note area** expands the PDF within its current pane. In **Full screen**, this button is disabled and panels remain available in the **…** menu.

#### Annotate and comment

In an attached PDF, click the bookmark to save a page or the pin to name a spot. To highlight text, choose a color and drag over the passage, or select the passage first and click a color. You can change the four colors in preferences. Use **Capture area** to mark a figure or part of a scanned page.

Choose **Add sticky notes**, click the page, write your comment, and save. The tool stays active for the next comment. Switch to the selection arrow and double-click a sticky note to edit or close it.

#### Cite a passage and return to it

**To copy text**, choose the selection arrow and drag over the passage. Press **Ctrl+C** or right-click the selection and choose **Copy**, even in full screen. If the note’s selection includes the card, opening the PDF or clicking inside the reader clears that selection. To copy the whole card, right-click its title.

For a single citation, select the passage and choose **Send to note…**. To cite each selection without highlighting the page, turn on **Tools → Preferences → PDF reader → Allow creating links when selecting text**, then check **Create link** in the reader.

**To highlight and cite**, pick a color before dragging across the text. The highlighter starts with **Create link** checked. On your first highlight, choose one or more notes or copy the link. If you cancel, the highlight stays in the PDF and you can keep highlighting without creating links until you check the box again.

The arrow beside **Create link** opens **Destinations and appearance**. Click **Done** to apply changes or click the arrow again to discard them. Text selection and highlighting have separate link settings.

By default, citations go at the end of the note. You can also insert one at the beginning or at the cursor in the current note. To place it after a specific block, open **Preview** and click the block. **Insert here** marks the spot before you confirm.

A citation normally appears in a panel showing up to four lines, with an arrow to expand longer text. Right-click the link to show a panel, the passage and page, the page alone, a title, or an ellipsis.

Click the citation to return to the passage. ArvoTsuki opens the source note and the exact copy of the PDF you cited. A collapsed notebook stays collapsed in the sidebar. Inside the note, only the headings needed to reveal the card expand. The passage is highlighted for two seconds. If it’s too long to fit, you’ll see the beginning.

When you cut a PDF card and paste it into another note, the citation follows it. If the original note still contains the same copy, ArvoTsuki opens it there. If several other notes contain that copy and the original note no longer does, you can choose which one to open.

After you cut or delete the last card, the citation becomes unavailable unless an active note still includes that copy as a file property. Notes in Trash do not count. Paste the card, undo the removal, or restore the note to reconnect the citation.

To look up several passages in a row, keep your references in a separate pane. **Recently visited tabs → Return to source passage** returns focus to the citation in that pane and keeps the PDF on the page you were reading. If you close the references pane, the command takes you back to the citation in a tab.

Under **… → Bookmarks and highlights**, click an item to locate it on the page. **Cited by** lists references and takes you to each passage in its note. Right-click an annotation to see just its references. Expand entries for details and use the controls to send, move, or remove links.

#### Delete, undo, and export

- With **Select annotations**, click items, hold **Ctrl** to combine them, or drag a rectangle. Drag a sticky note or pin to move it. Select a highlight or captured area and click a different color to change it in the PDF. Existing citations keep their original color.
- Press **Delete** to remove the selection. By default, deleting a single annotation without links skips confirmation. Change this in preferences or use the gear in the panel for this PDF.
- ArvoTsuki asks for confirmation when you use the panel’s trash button, remove several annotations, or delete an annotation with links. The checkbox lets you include the links or the corresponding annotation. If you remove a highlight and keep its citations, the reader saves the passage as an uncolored selection. The links still take you to the exact spot. If the saved location itself disappears, the citation becomes unavailable and its text stays in your note.
- With focus in the PDF, press **Ctrl+Z** repeatedly to undo annotations and link changes made through the reader during this session. If one of the notes has changed since, undo stops to preserve that edit.
- **Save file** saves the original PDF. **Export annotated copy** creates a separate PDF with highlights, captured areas, and bookmarks. Check **Include comments and sticky notes** to share those too. Internal links and notes stay in the library. You can also right-click a collapsed card to export. Annotated export is unavailable for encrypted or digitally signed files.

### Crop images and extract text

Right-click an image and choose **Crop and edit image…**. Drag to select an area. Use the edge and corner handles or pixel fields to adjust it. Drag the center to move the selection. With focus on the preview, an arrow key moves the crop one pixel and **Shift+arrow** moves it ten. Measurements use original image pixels, even when the note shows a thumbnail.

Use the buttons above the preview to rotate and flip. Adjust brightness, contrast, and grayscale in the side panel. **Entire image** clears just the crop. **Restore** resets all changes in this window.

- **Apply** replaces the image at that spot in the note. Other occurrences and the original file stay intact.
- **Insert as copy** puts the result immediately after the image. It’s the only option for SVGs and animations. An animation copy uses the first frame.
- **Ctrl+Z** undoes the edit in the note. **Cancel** or **Esc** closes the editor without saving.

The result is a PNG containing only the selected pixels. To share just the crop, right-click the result and choose **Save image as…**. The library and its backups may still contain the original.

The editor accepts images up to 32 megapixels, with a maximum of 16,384 pixels per side. The resulting PNG must fit the 32 MB limit per image attachment.

#### Recognize text in an image

Right-click an attached PNG, JPEG, or WebP image of up to 16 megapixels and choose **Extract text from image…**. If image search is off, confirm **Extract text** for a one-time scan. This leaves search off and skips the transcription cache.

Check the preview, then choose **Copy text** or **Insert below image**. Inserting keeps the image and the line breaks in the transcription. Inside a list or table, the text stays in the same item or cell.

**Choose the reading order.** The first scan uses **By column**, reading each column to the end before moving to the next. For screenshots and forms, try **By row** to read from left to right before moving down. Headings and paragraphs stay together. Nearby buttons share a line, while groups farther apart appear one below the other.

**Keep line breaks.** The preview tries to keep lines of verse separate and join prose into paragraphs. If it joins two lines of a poem, check **Preserve original line breaks**. This restores breaks and hyphens recognized at the margin without rerunning OCR. With automatic bullets, each recognized stanza gets a single bullet.

This option appears only when lines have been joined and starts unchecked. The library remembers your choice for future scans and **Copy image text**. For an older revision missing line break information, use **Scan again**.

**Check uncertain words.** With **Highlight possible errors** on, click an underlined word to see an enlarged crop, check the confidence score, and compare an alternative reading when available. Correct the word and choose whether to save the correction in the dictionary.

**Keep illustrations and formulas**

1. Choose **Areas → Keep crop** and drag around an illustration. **Suggest crops** looks for mathematical symbols or strokes where no text was recognized. Check the boundaries before applying. Keep crops separate from one another and from excluded areas. Click **×** to remove a crop.
2. For an isolated expression, click **Suggest TeX** on the crop. Check subscripts, superscripts, signs, and numbers in the preview. **Chemistry** uses KaTeX’s local `mhchem` module, for example `\ce{2H2 + O2 -> 2H2O}`. Edit the code before choosing **Use formula**, or choose **Keep image** if unsure.
3. Click **Scan areas**. Use **Insert below image** or **Create note from extracted text** to place editable formulas and images alongside the text in column or row order. **Copy text** includes TeX for confirmed formulas and omits images.

**Preview settings.** The library remembers your reading order, **One cell per column**, highlights, bullets, spacing, and marker settings, even if you click **Cancel** or quit the app. If a mode doesn’t fit the current image, the preview uses **By column** and returns to your preferred mode on the next compatible image.

**Small print and ruled paper.** For a single column of small print, ArvoTsuki adjusts contrast, enlarges the lines, and tries to rejoin words split at line endings. Check names, accents, and hyphenated words.

For a single column on light, evenly ruled paper, ArvoTsuki fades the rules and margin in a temporary copy. It reads each line and starts a new paragraph after a blank line. Use **Scan again** to compare a new reading with a saved revision. The previous revision stays in the history.

#### Review and correct text

Click the preview text to edit it, or press **Tab** to reach the preview and **Enter** to edit. Click outside the box or press **Esc** to return to the preview. **Copy text** includes a plain text version. Lists can stay editable when pasted into a note. **Insert below image** applies the selected formatting.

- **Possible noise.** Hover over a fragment to locate it. Check it or click its rectangle on the image to include it. Clear **Filter possible noise** to bring back all the fragments.
- **Areas.** Choose **Scan only** or **Exclude** and drag over the image. Click **Scan areas**. Excluded areas take precedence where selections overlap. To reuse the selection on similar images, give it a name and click **Save template**. To start over, choose **Clear areas** and **Scan entire image**.
- **Dictionary.** Enter the recognized text and the correction. ArvoTsuki suggests the correction for exact matches of the whole term, including case, in other images in this library. **Apply** corrects one occurrence at a time in the current reading mode.
- **Save revision** keeps your corrections, recovered fragments, and scan areas for the next time you open that image. **History** lets you open or delete any of the last five revisions and view the original scan. Closing without saving discards changes to the transcription.

**Blank line between paragraphs** starts checked. Clear it for consecutive lines. The choice carries across **By column**, **By row**, and **As a table** and applies when copying, inserting, or creating a note. Changing the spacing leaves your edits intact and requires no new scan.

#### Columns and tables in the preview

When the scan finds blocks side by side, **As a table** offers an editable grid. Check the columns and click a cell to correct it. **Insert table** creates a table in the note. Switching modes reuses the same scan. Each mode keeps its own edits while the window stays open.

By default, **As a table** places blocks in separate rows. Check **One cell per column** to group the blocks in each column. Gaps no longer take up rows, and merged content appears once in the first column it spans. In both layouts, paragraph spacing stays inside cells without adding grid rows.

Use **Copy table** in either layout. You can also press **Ctrl+C** in the preview when no cell is being edited and no text is selected. In another note, press **Ctrl+V** in a paragraph to paste an editable table with your corrections, line breaks, and highlights. To copy it again, right-click a cell and choose **Copy entire table**. To copy a passage, select the text and copy as usual.

When you paste into a plain text editor, tabs separate the columns. Line breaks stay intact, with no added or doubled quotation marks. To keep the boundaries of multiline cells, paste into an app that accepts HTML tables.

#### Paragraphs and lists in the preview

**Bullet per paragraph** is on by default. Each ordinary paragraph gets a bullet from the list containing the image or, outside a list, from the library’s bullet style. A single line break within a paragraph continues the same item. With **One cell per column**, each block keeps its own bullet even if you turn off spacing. Empty paragraphs, recognized lists, and tasks get no extra bullet.

Click the text to edit it without the automatic bullets. You can toggle them without losing corrections. When you insert the result, create a note, or paste into the editor, the generated bullets become editable lists. Plain text copies include the symbols.

**Choose highlights.** The library remembers these preferences.

- **Highlight paragraphs** starts on and alternates soft highlight colors between blocks.
- In tables, **Highlight columns** defaults to **Cell background**. Choose **Highlighter**, combine both with **Background and highlighter**, or turn highlighting off. After insertion, use **Table background… → Remove color** for cells and **Remove highlight** for text.
- **Emphasize headings when inserting** is off by default. It applies bold and a heading font size to recognized headings whose text you haven’t changed.

**Markers** appears for text that starts with bullets, numbers, letters, or task boxes, including inside cells.

- **Keep as text** preserves the original symbols and is the default.
- **Editable lists and tasks** creates native lists when you insert, create a note, or paste the table. You can check and uncheck tasks in the note. Plain text copies keep the symbols.
- **Without markers** omits recognized prefixes. You can change your mind before inserting. The editing field still shows the symbols so you can correct them.

Leave a space between a marker and its text. If OCR misses a checkbox, type `[ ] Read` or `[x] Read` in the preview. Double-check names, numbers, and tasks in handwritten notes. Tesseract works best on printed text.

#### Reuse a scan

With image search on, **Previous scan** means the transcription came from the local cache. **Scan again** rereads the image. If you’ve edited the preview, you can keep your changes or confirm their replacement. A failed or empty scan leaves the previous result intact.

Search and **Copy image text** use the automatic scan of the whole image. To copy your corrected version, open the preview and choose **Copy text** or **Copy table**.

**Create note from extracted text** opens a new tab in the same notebook. The new note contains the current preview with your corrections and chosen highlights. In **As a table** mode, the cells remain editable. The image stays in the original note.

ArvoTsuki includes Tesseract.js and processes images on your computer. English and Portuguese work offline from the first launch. To search several images or copy a result directly, see [Search images and PDFs](#search-images-and-pdfs).

[Back to the task index](#find-a-task)

## Arrange your workspace

### Split panes

Right-click a tab and choose **Split tab**, then **Split right**, **Split left**, **Split up**, or **Split down**. The note opens in another pane. The main pane, **Tab navigation**, still shows the selected tab.

To keep two references beside your current note, try this layout.

1. Open three tabs, including **Trails** and **Gear**. Split **Trails** to the right.
2. In the new pane, choose **Split pane → Split down**.
3. In the lower pane, open the arrow beside the title and choose **Gear**.

You can now switch tabs on the left while both references stay visible on the right.

**Navigate and edit.** Each pane has its own cursor and scroll position. If two panes show the same note, edits appear in both. They share the same undo history and save together. The formatting toolbar follows the focused pane.

- Click a pane’s title or number to return to the cursor. A colored line marks the active pane. The down arrow lists tabs with the current note marked. Choose another note with the mouse or the arrow keys and **Enter**. **Esc** closes the list without switching.
- Right-click a pane’s title and choose **Go to original tab** to select and briefly highlight its tab. If you’ve closed that tab, the pane stays open and the menu offers **Open in tab bar**. The diagonal arrow in the title does the same.

**Arrange panes.** Combine horizontal and vertical splits for up to six panes, including the main one. Drag a divider or use the arrow keys when it has focus. Hold **Shift** for larger steps. Double-click or press **Enter** to return to equal sizes.

- To swap places, right-click a title. The menu shows the available direction. In the example above, **Move pane up** on **Gear** swaps it with **Trails** without moving the note on the left.
- To change orientation, right-click a title and choose **Stack panes** or **Place panes side by side**. The left pane becomes the top one and the right pane becomes the bottom one. Right-click the divider to rearrange two entire groups.

**Focus on one note.** With different notes open in split panes, right-click a tab or pane title and choose **Show only this note’s panes**. Other split panes disappear. You can still navigate tabs alongside the chosen note’s panes. Use the same command on another tab to focus on that note instead.

Click **Show all** on the tab bar or **Show all split panes** in the menu to restore the layout. Temporary changes to size, order, and orientation are lost. Your edits, new panes, and closures persist.

Switching the note in a split pane, splitting a different note, or closing the last visible or hidden split ends this mode. Hidden panes still count toward the six-pane limit.

**Close panes**

- Click **×** on a pane title or press **Ctrl+W** with focus in that pane’s text to close just that pane.
- Right-click a tab, even an inactive one, and choose **Close this note’s splits** to close its split panes. The tab and other notes’ panes stay open.
- To keep one of a note’s split panes, right-click its title and choose **Close this note’s other splits**. This appears when the note has at least two split panes, excluding **Tab navigation**.
- Right-click any tab or empty space on the tab bar and choose **Close all split panes** to return to one pane. The tabs stay open. When you restart ArvoTsuki, your tab restoration preference still applies, and the window starts with a single pane.

Under **Tools → Preferences → Split panes**, choose the color of the first split. You can hide pane colors and the icon and number indicators independently. Closing one pane leaves the others’ numbers unchanged.

### Note width and position

Open **Text width** on the toolbar, even in read-only mode. Choose **Left**, **Centered**, or **Right** and set the width. The note narrows to fit a small window and returns to your chosen width as space becomes available.

For a single note, check **Apply only to this note** before adjusting the width. You might choose **Full width** for a note with tables while keeping a comfortable reading width elsewhere. Clear the checkbox to return to the library width and position. Changes under **Tools → Preferences** always apply to the library.

| Option | Width | When to use it |
| --- | --- | --- |
| Reading | 600 px | Long passages |
| Balanced | 700 px | Everyday notes |
| Wide | 900 px | Lists and formulas |
| Full width | All available space | Tables, graphs, PDFs, and videos, even on wide screens |
| Automatic | 600 px at the default 12 pt, 750 px at 15 pt | Follow the library font size, within a range of 320 to 1,600 px |
| Custom | 320 to 1,600 px | Enter a pixel value and press **Enter**, move the slider, or drag the outline |

**Text width → Show note outline in the editor** controls the edges for all notes. You’ll find the same setting in **Tools → Preferences**. The toolbar still works with the outline hidden.

Drag either edge of a centered note, the right edge of a left-aligned note, or the left edge of a right-aligned note. Right-click the edge to open the width panel. When the edge has focus, use **←** or **→** to move it and **Shift+F10** to open the panel.

A manual adjustment takes you out of **Automatic** or **Full width**. Click **Custom** to recall the last fixed width. Resetting returns to 700 px and keeps the position. Zoom scales the whole note independently.

New libraries start centered at 700 px. Older libraries keep their saved settings or, if none exist, the original left alignment at 780 px. Width and position are saved in preferences, leaving the Markdown unchanged.

### Spacing, zoom, and the note header

Use **View** to position the note on the left, in the center, or on the right. Under **Tools → Preferences**, you can turn off the note outline in the editor and the highlight in the tree independently. Each tab shows the note name. Hover over it to see the notebook path.

- **Line spacing** and [**Text width**](#note-width-and-position) on the toolbar each have a slider and a reset button.
- **Note zoom** starts at 100% and ranges from 50% to 200% in steps of 10 percentage points. It applies to the library. Check **Zoom this note only** to save further adjustments just for the open note. Clear it to use the library zoom again.
- Open **Header** on the toolbar to choose what appears above the text. **Note name**, **Creation date**, and **Note tags** start checked. Double-click the name to rename the note in the header, tree, and tab. Check **Note path** to show a path such as `Projects › Law › Administrative Law` below the date. Tags appear after these fields. Hiding tags keeps them assigned to the note and leaves the icon beside the tabs visible.
- In **Tools → Preferences → Note date format**, choose the region, clock, and visible date and time fields. Check **Include the creation date in the Markdown file** to write the date when you create a note or next save it. You can press **Ctrl+S** to save it now. See [Note name and date](page-date.md).

Check the status bar for [autosave](#autosave). **Saved** means your changes have reached the note file. If another editor changes it, **Save a copy** preserves both versions.

### Editing preferences and theme

Under **Tools → Preferences → Markdown as you type**, choose which prefixes to convert.

- At the start of a line, type `-` or `.` followed by a space to add a bullet at the current indent. **Dot bullet** is on by default and can be turned off separately.
- Type `13.` to begin at thirteen, `IX.` for Roman numerals starting at nine, or `a.`, `A.`, or `a)` for letters. Follow the marker with a space. Decimal numbers, Roman numerals, and letters each have their own checkbox. Neighboring lines keep their indents, even if separated by **Shift+Enter**.
- Use `**text**` for bold, `##` followed by a space for a heading, and optionally `++text++` for underline. **Ctrl+U** is always available.

Click the sun or moon to change the theme. Set the default font under **Tools → Preferences**. Drag the edge of the sidebar to resize it.

Use **Search settings** in **Tools → Preferences** to filter the available options. For example, enter `clock` to find **Note date format**. If one setting depends on another, both appear together. With focus in the search field, **Esc** clears the filter and restores the sections you had open.

## Read-only mode

To protect a note from accidental edits, press **Ctrl+Shift+M**, click the open book beside the tabs, or choose **View → Read-only mode**. ArvoTsuki saves pending edits first. If the save fails, the note stays editable so you can resolve the problem.

A book icon marks the protected tab. Each note keeps its own setting, even after you restart the app. You can keep a reference note open in one pane while you write in another.

- **Read and navigate.** Copy text, search with **Ctrl+F**, browse the outline, collapse headings, zoom, and play media. Click a link once to open it or drag across it to select the text.
- **Protected content.** The note body, tasks, objects, title, header fields, and tag assignments are locked. Plugins can read the note. ArvoTsuki blocks plugin writes and batch edits to protected notes.
- **Resume editing.** Click **Edit note**, press **Ctrl+Shift+M** again, or use the [command palette](#command-palette). You can change the shortcut under **Tools → Keyboard shortcuts → Read-only mode**.

Read-only mode still lets you organize the library, use the Trash, manage shared tags, and annotate PDFs. File permissions on disk stay the same.

## Night mode

Night mode adjusts the appearance of notes and PDFs independently of the interface theme.

To darken the page, press **Ctrl+Shift+D** or click the book with a moon and star in the top bar. The moon button beside it switches between light and dark themes.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/night-mode.png">
  <img src="media/night-mode.gif" alt="The note and PDF darken while the toolbar stays light. With Black and white on and Preserve images off, both bird photos appear in grayscale.">
</picture>

*On the left, a note with a photo of a northern cardinal. On the right, a PDF bird guide open in the side reader.*

To choose what gets darker, click the arrow beside the book or right-click the book. You’ll find the same settings in **Tools → Preferences → Night mode**.

- **Apply to** offers **Notes and PDFs** (the default), **PDFs only**, and **Notes only**. With **PDFs only**, the surrounding note keeps its colors whether you read inline, full screen, or in the side reader. If you previously disabled night mode for PDFs, you’ll start with **Notes only**.
- **Preserve images** keeps the original colors of photos, thumbnails, and PDF images. It’s on by default. If a scanned page stays bright, uncheck it to darken the scan too.
- **Black and white** switches to grayscale. Uncheck **Preserve images** to include images.

Each library remembers its settings. Changes take effect immediately if night mode is on, or the next time you turn it on. You can also use **View → Night mode** or the [command palette](#command-palette).

Night mode works while editing and in [read-only mode](#read-only-mode). It leaves Markdown, attachments, and copied rich text unchanged. Embedded websites and playing videos keep their own colors.

[Back to the task index](#find-a-task)

## Tags in notes

Type `#review` in a note. Press **Space**, **Enter**, or **Tab** to confirm the tag and keep writing. For names with spaces, type `#"Civil Law"` or `#"Studies/Civil Law"` and close the quotes before confirming. Use **↑** and **↓** to pick a suggestion or click it. **Esc** keeps the text as typed. A single `#` followed by a space still starts a Markdown heading.

While a suggestion is open for `[[`, `#`, or `$`, press **Ctrl+Space** to [switch between links, tags, and formulas](tag-links.md#switch-between-tags-links-and-formulas). Each press moves from **Link** to **Tag** to **Formula** and back, skipping disabled features. You can start with `[[` and decide later. Switching keeps your text until you confirm.

By default, a tag stays where you typed it and appears once in the header. Check **Header only** in the suggestion to associate it with the note without inserting it in the body. To change the default, look for **When typing #tag** in **Tools → Preferences**. **Keep as plain text** disables hashtag suggestions. Hashtags pasted as plain text also stay as written.

**Add a tag from the header**

Click the tag icon beside the tabs or press **Ctrl+Shift+G**. Type `Studies/Law/Civil` and press **Enter**. ArvoTsuki reuses existing levels, creates any missing ones, and assigns **Civil** to the note. You can choose a color, type another tag, or click **Done**. The leading `#` is optional. Paths can be up to six levels deep.

Check **Also insert into text** to insert the tag at the cursor as well. If you’ve selected text, the tag goes after it. A manually assigned tag stays in the header even if you delete its last occurrence in the text.

Choose a suggestion with **↑** or **↓** and press **Enter** to confirm. Press **→** to start a subtag under the selected path. For example, type `stu/law`, choose **Studies/Law**, press **→**, and type `Criminal`.

**Browse and edit tags on a note**

Tags appear below the title. Click a tag or its count, or right-click its icon and choose **View notes with this tag**. Filter by title or path, switch between **A → Z** and **Z → A**, and click a note to open it in a tab. The list identifies notes in the Trash so you can locate and restore them. To hide counts, uncheck **Show note counts on tags** in **Tools → Preferences**.

To jump to a tag in the body, right-click the tag and choose **Find in text**. Repeat to visit the next occurrence.

- **Remove this occurrence** deletes only the tag you clicked in the body. Removing the last occurrence also removes the header tag unless you assigned it manually.
- **Keep in header** and **Keep only while in text** control whether the tag stays in the header after you remove its last occurrence.
- **Remove from this note** clears a header-only assignment.

To [find a link destination by name and tags](tag-links.md), type `[[`, press **Ctrl+K**, or right-click and choose **Insert link…**. For example, `article #"Civil Law" #review` finds notes with “article” in their name or an alias and both tags. You can toggle **Name** and **Tags** without losing the query.

**Manage tags across the library**

Open **Tools → Manage tags…**.

- Search by name or path, set minimum and maximum note counts, and sort by hierarchy, name, or usage. Click the pencil to change a tag’s color, name, or parent.
- Under **Similar**, review groups such as `Review` and `Reviews`. Select the tags you want and choose **Merge…**. Use an existing tag or create a new one. If the tags have different parents, check the destination in the preview. Merging preserves subtags and counts each note once.
- Choose **Name format** when editing a tag or using **Batch rename…**. In a batch, the format also applies to optional prefixes and suffixes. Only selected names change. Check the new subtag paths in the preview. Use **Back** to adjust, **Cancel** to stop, or **Confirm rename** to save. Tags under the same parent need distinct names.
- **Orphans** lists tags with no notes directly assigned. Notes in the Trash count as uses. **Delete all orphans…** includes tags outside the current search. Subtags in use move up to the nearest remaining ancestor or to the root. Review the affected tags and resolve any name conflicts before confirming.

| Format | Result for `lab-notes_MAY` |
| --- | --- |
| UPPERCASE | `LAB-NOTES_MAY` |
| lowercase | `lab-notes_may` |
| Capitalize each word | `Lab-Notes_May` |
| camelCase | `labNotesMay` |
| PascalCase | `LabNotesMay` |
| snake_case | `lab_notes_may` |
| kebab-case | `lab-notes-may` |
| Separate with spaces | `lab notes may` |

The last three formats also split joined words. For example, **Separate with spaces** turns `examReviewNotes` into `exam review notes`.

Library backups include tags. Markdown stores [inline tags](markdown.md) with a stable ID. Renaming, recoloring, or moving a tag updates its display without rewriting notes. If you delete a tag from the library, the saved label remains in the text.

## Search notes and passages

Press **Ctrl+F** or click the magnifying glass and start typing. **Ctrl+Shift+F** searches the entire library without changing your preferred scope.

With a note open, the first search defaults to **Current note**. Choose **Entire library** or **Current note** under **Search scope** to set the default for this library. Other scopes apply only to this search.

In a note, press **Enter** for the next highlighted match or **Shift+Enter** for the previous one. Matches can span changes in formatting. Search ignores case and accents, so `cafe` finds “Café”.

**Current note** searches the note text and open Markdown and PDF cards in reading order. If the file name also contains your search term, it counts as a separate match. You can still find collapsed cards by name without opening the files.

You can browse matches while the reader searches PDF pages. When you reach a PDF match, the reader opens the page and highlights the passage. Search on scanned pages follows your OCR settings.

To look for something else within a document, click the magnifying glass on the card or press **Ctrl+F** inside it. This pauses the note search and hides its highlights. Press **Esc** in the document search to return to your previous term and position in the note.

If you followed the [book club example](getting-started.md), press **Ctrl+Shift+F** and search for `train station`. The result shows the words around the match.

[![A library search for “train station” shows the matching question in Reading → Book club.](media/result.png)](media/result.png)

**Other search scopes**

- **Open tabs** searches in tab order, including tabs restored at startup. This scope also works for batch case changes and resizing images, videos, PDFs, and websites.
- **Current folder** searches notes directly in the current note’s folder.
- **Current notebook** includes nested notebooks.
- **Choose where to search** lets you combine notes, folders, and notebooks.

Search covers text, captions, TeX, and custom properties. Library search also includes note names. You can find edits in the open note before they’re saved.

Click a result to open it. From the search box, **Enter** opens the first result. Use **↓** and **↑** to pick another and **Enter** to open it. The last one you opened stays highlighted until you change the query, scope, or filters, or close search.

Results stay visible while you refine a phrase. ArvoTsuki centers the matching passage or object when there’s enough room to scroll. If a table is taller than the window, you’ll see its top. If a word matches inside a table, you’ll go to the cell.

Click outside search to collapse the results and filters while you read. Click the bar or press **Ctrl+F** to reopen the list. The arrow beside **×** also toggles the list. With the list already open, **Ctrl+F** returns to the current note. Press **Esc** or click **Close search** to end the search and clear the filters.

### Search by content type

Open **Filters** to narrow a search. Leave the query blank and select a type to list every item of that type. If you select several types, a match can be any of them. Tag, date, and header filters narrow the set of notes. Collapse **Filters** to keep a summary above the results.

- To list every YouTube video, press **Ctrl+Shift+F** and choose **Filters → YouTube**. Under **Filter by tags**, select a tag such as **Study**. You’ll see each video from matching notes, even if one note contains several.
- **Videos** includes YouTube and video files. **Audio files** includes Spotify episodes. You can also search for images, PDFs, files, internal links, and web links. A word can match a caption or link destination. ArvoTsuki uses data in the note without opening files or loading a player.
- **Tables** searches cells. **Text** searches paragraphs outside tables. **Formulas** matches TeX fragments such as `\frac` and `x^2` in inline and block formulas.
- Under **Search in**, choose **All**, **Name**, **Content**, or **Header**. Combine **Header** and **Videos** to find videos added as properties.

Choose **Location → Unavailable files** to find missing attachments. **Location** can also narrow results to library files, external file links, or items on the internet.

To use [Find and apply](#find-and-apply) from search, set both **Content types** and **Location** to **All**. **Clear filters** resets every filter but keeps the search term and scope.

#### Search header fields

With the **Properties** plugin enabled, choose **Search in → Header** to search field names and values. For example, `author` finds a field named **Author**, and `jose` matches “José Ávila”. New properties appear automatically in **Header field**. Hiding a property leaves its value searchable.

Pick a field and check **Exact value** to match its entire value, ignoring case and accents. With this option on, a blank query finds only notes where the field exists and is empty.

To find notes with `summary` in the title and `jose` in the author field, choose **Search in → Name** and type `summary` in the search box. Select **Author** under **Header field** and enter `jose` under **Header value**. Leave that value blank to include every note with the field, even if it’s empty.

You can combine a header filter with content, tags, locations, and dates. When you open **Find and apply**, it searches the bodies of the notes that matched the header filter at that moment.

#### Search images and PDFs

Open **Tools → Preferences → Text recognition (OCR)**. In a new library, these options are off by default. Updates keep your previous image search setting.

- **Recognize text in images on this device (OCR)** includes attached PNG, JPEG, and WebP images in note and library searches. Click an **Image text** result to jump to the image. Right-click the image to **Copy image text** or [review the transcription](#crop-images-and-extract-text).
- **Process new images automatically** prepares text in the background when you save a note with new images. Older images are processed on demand.
- **Search for text in scanned PDFs** includes attached PDFs in library searches and works with **Ctrl+F** in the reader. Keep **Allow opening PDFs in notes** enabled. Click a result to open its page.

The reader uses selectable text first and falls back to OCR for scans or damaged text layers. On pages with both text and images, it checks large images for text outside areas already covered. Photos, tiny print, and low contrast can lead to missed text.

With scanned PDF search on, open **Text on this page** in the reader to copy the text or create a note. For selectable text, line positions help recover line breaks and spaces between stanzas. If OCR joined lines in a scan, check **Preserve original line breaks** before copying.

Under **OCR languages**, choose one to four languages. Portuguese and English are selected by default. To add Spanish, French, German, Italian, Japanese, Simplified Chinese, or Hindi, click **Download**, check the language, and save. Downloads and removals take effect immediately. Before removing a language in use, uncheck it and save.

Recognition runs offline on your CPU. Only extra language downloads need a connection. ArvoTsuki verifies the downloaded data and keeps images, PDFs, and transcriptions on your computer. Search processes copies in the library without downloading linked files from the web. A long scan can take several minutes. Closing search cancels the current query.

See [Manage OCR](#manage-ocr) to check pending scans or clear specific results. Turning search off keeps the cache for later.

#### Filter by date or tag

Under **Creation date**, choose **All dates**, **Before**, **After**, or **Date range**. Before and after exclude the specified day. A range includes both dates in your local calendar. Leave the query blank to list notes created during that period.

Under **Filter by tags**, select **All tags** or **Any tag**. Check **Include subtags** so a search for `Studies` also finds notes tagged `Studies/Law/Civil`. Leave the text blank to list notes, or combine tags with text, notebooks, and dates. **Find and apply** keeps these filters.

### Manage OCR

Choose **Edit → Note OCR…**. You can also right-click a tab or a note in the sidebar and choose **Note OCR…**. The panel lists each local PNG, JPEG, WebP, or embedded PDF once. **Without OCR** shows attachments that still need recognition in the current languages. PDF pages with selectable text can skip OCR.

Checking for pending pages in a large PDF can take a while. This check alone doesn’t run OCR. To start a scan, enable search for that file type and click **Scan** beside the attachment. For a PDF, pick a page or keep **All pending pages**. **Cancel** stops the scan and keeps completed results.

| What to clear | Where to find the command |
| --- | --- |
| One image | Right-click the image and choose **Clear OCR for image…** below **Extract text from image…**. |
| A PDF or selection | Right-click and choose **Clear OCR for PDF…** or **Clear OCR for selection…**. You can also select attachments in **Note OCR**. |
| A note | Leave the checkboxes empty and click **Clear OCR for note…**. |
| A notebook or a selection in the sidebar | Right-click and choose **Clear OCR for notebook…** (includes subnotebooks) or **Clear OCR for selection…**. |
| Search results | Choose **Clear OCR for search results…** in the search bar for matching images and PDF pages. For note-only results, **Clear OCR for matching notes…** covers all attachments in those notes. |
| The whole library | Use **Edit → Clear OCR for library…** or **Clear OCR cache** in Preferences. |

Check the scope before confirming. Identical images share a transcription, as do identical PDF pages. Clearing the cache affects all copies of that content. Files, notes, inserted text, and saved revisions stay intact. To delete a revision, open **History** in the image preview. Searching again can generate new transcriptions.

### Find and apply

Press **Ctrl+H** or choose **Edit → Find and apply…**. Selected text fills the first field. Open the panel from quick search to reuse your term, scope, and dates.

- **Replace** accepts paragraphs and blank lines. Give each term a replacement or leave its replacement blank to delete matching text. Each batch matches the original text. If two terms start at the same position, the longer one wins.
- **Format** lets you set **Font color** with the picker or a hex code, choose a **Highlighter**, or combine **Bold**, **Underline**, and **Strikethrough**.

Use **Search filters** to match bullet symbols, numbering styles, whole words, case, or accents. **First word** and **Last word** follow the line breaks in the note, regardless of zoom or note width.

To color the first word of each level 2 heading, choose **Format**, pick a font color, and leave a single search term blank. Under **Search filters**, choose **Heading**, **Heading 2 (H2)**, and **First word**.

Click **Generate preview** to compare before and after. **Show in note** takes you to a passage. Choose **Apply to current match** or **Apply to all**. If changing the line count would disrupt a heading or list hierarchy, you’ll see **Requires manual editing**.

Use **Undo batch change** to reverse the changes, even if you canceled partway through. If a note has changed since the preview or the last batch edit, ArvoTsuki flags the conflict and keeps the latest edit.

**Batch limits**

Each batch supports up to 32 terms, 4,096 characters and 100 lines per field, 4 MiB per note, 1,000 matches per note, and 10,000 matches in total. Changes and undo data share a 32 MiB allowance. Splitting or joining many paragraphs can exceed the per-note limit. With an incomplete preview, you can still inspect and apply individual matches.

[Back to the task index](#find-a-task)

## Save and recover your work

Need a copy of your notes? See [when to export and when to back up your library](your-files.md).

### Autosave

ArvoTsuki saves as you type. **Saved** means the change has reached the note file. Before restarting your computer, press **Ctrl+S** and wait for **Saved**.

**If a save stalls or fails**

After five seconds without progress, you’ll see **Saving is taking longer than usual**. The save continues, and the window stays open even if you tried to close it. The warning clears when the save progresses.

To protect your work, choose **Emergency copy…** in the warning or the **File** menu. It reads directly from the editor, even if the disk is unavailable.

1. If both versions are available, select **Current content** or **Before change**.
2. Click **Copy Markdown**. If conversion fails, click **Copy JSON** to preserve the document structure. If copying fails, press **Ctrl+C** to copy the selected text.
3. Paste into another app and save the file on a working drive. The copy references the original attachments. Back up those files separately.

**When ArvoTsuki saves**

ArvoTsuki starts saving when you first add text or an object to a blank note, paste content, or edit after a second of inactivity. Pasted files are saved once the editor inserts them. Clearing a note gives you up to half a second to replace its contents.

During continuous typing, ArvoTsuki groups edits and tries to save after a 200 ms pause. It spaces these saves at least 400 ms apart and schedules a save within 800 ms of the first pending edit. If a save is already running, ArvoTsuki waits for it to finish before writing the latest version.

For edits still pending after 120 ms, ArvoTsuki tries to prepare a [recovery copy](#recover-notes). It does this at most once a second while you type and reuses the copy for the save if the contents still match.

ArvoTsuki tries to save pending edits when the window loses focus, the note becomes hidden, or the system signals a restart or a switch to sleep mode. Closing the app normally waits for the save to finish. A power cut or forced shutdown can interrupt it.

### Note version history

Choose **Version history…** from **File** or **Note options**. If the note won’t open, right-click it in the notebook tree to reach the same command.

1. Pick a date and time. Use **↑** and **↓** to browse versions. Choose **Named** to see only versions you saved manually.
2. Read the earlier text in **Preview**. In **Changes**, **−** marks lines removed since that version and **+** marks lines added to the current note. The arrows above the comparison jump between changes.
3. To recover a passage, select it in **Preview** or **Markdown** and click **Copy excerpt**. With nothing selected, **Copy Markdown** copies the entire body, including markup. Markdown stays available even when a note is too long to compare.
4. To recover the whole version, choose **Restore in new note**. ArvoTsuki opens a copy in the same notebook, leaving the original and the saved version intact. This also works in [read-only mode](#read-only-mode).

Before a major rewrite, click **Save named version…**, enter a name, and click **Save version**. You can also find the command in the [command palette](#command-palette) with **Ctrl+P**. Named versions never expire. To delete one, click the trash icon and confirm. Permanently deleting a note also deletes its local history.

When you change a nonempty note, ArvoTsuki saves the previous text. By default, automatic versions are at least **5 minutes** apart. History starts with your first edit in a release that supports it. It follows the note when you rename it, move it, or restore it from the Trash.

In **Tools → Preferences → Note version history**, adjust the interval, the **90-day** retention period, and the **256 MB** limit for compressed history across the library. The oldest automatic versions go first. If named versions fill the allowance, raise the limit or delete some. Even with automatic versions off, existing history remains subject to these limits and you can still save named versions.

Each version contains the note body in Markdown, including links, formulas, inline tags, and attachment references. It leaves out header properties, tags assigned only in the header, and the attachment files themselves. To protect the whole library on another drive, set up [automatic backups](#automatic-library-backups).

### Recover notes

After an interruption, ArvoTsuki offers to recover any complete copies it finds at startup. You can also choose **File → Recover notes…** at any time.

Check the notebook, date, and preview. **View Markdown** opens the full text so you can copy a passage. **Recover as new note** creates a note ending in **(recovered)** in the same notebook. The original stays intact. Both notes refer to the same attachments.

- **Pending save** contains an edit that hasn’t reached the note file. This can happen if another program changed the original. The copy stays available until you recover or discard it, or the note file matches it.
- **Before cleanup** contains the text and objects you cleared or cut from the entire note, including pending edits. After a normal close, the copy stays in the menu without prompting you at startup.
- **Before change** preserves the note before you replaced all its contents or removed a large passage, a large table, or a group of media items. **Find and apply → Apply to all** protects every note it changes, including closed ones.

ArvoTsuki keeps one **Before cleanup** or **Before change** copy per note for up to seven days. The next protected operation replaces it. Restoring the same content removes the redundant copy. **Pending save** is separate.

**Later** closes the window and keeps the copies. **Discard copy…** asks you to confirm. Copies of notes in the Trash stay hidden until you restore those notes. Permanent deletion removes their recovery copies too.

Drafts live in `pages/.recovery/` inside the library. Include hidden folders when backing up. Local recovery depends on that disk and the original attachments, so keep a copy of your library on another device too.

### Restore settings

Choose **Tools → Preferences → Export settings…** and save the file outside your libraries and backups. The export includes any changes you’re still reviewing, even before you click **Save**. Each new dated [backup](#automatic-library-backups) also contains `arvotsuki-settings.json` with your saved preferences.

To restore your settings or use them in another library, open the destination library first.

1. Choose **Tools → Preferences → Import settings…** and select the JSON file you exported or the one in a backup.
2. Select the groups to import. **External connections** and **Deletion and history** start unchecked. Review them carefully. They can allow web media to load automatically or remove older versions if you reduce the history limits.
3. Click **Review changes**. Check the values, then click **Save** to apply them or **Cancel** to discard the draft. If you changed the interface language, reopen ArvoTsuki.

The JSON contains personal preferences, including those for built-in plugins. It excludes notes, open tabs, note and notebook IDs, and backup paths. External plugins keep the settings of the destination library. If a selected OCR language is missing, ArvoTsuki keeps your current selection without downloading models.

When you open a library, ArvoTsuki checks preferences, shortcuts, and window placement. If a file is damaged, it keeps the original with `.invalid-` in its name and looks for the last valid copy of that file. If recovery fails, only the affected settings return to their defaults. A notice lists the files involved. Intentionally removing a settings file still resets its options.

### Automatic library backups

The first time you open a profile, click **Choose folder…** or **Set up later**. To set up or change backups at any time, open **File → Library backup…**. Each library has its own schedule. Only the open library runs scheduled backups. Updates keep your settings.

Choose a private folder outside the library, preferably on a different physical drive. Anyone with access to the backup folder can read your notes. If the folder is on the same disk or volume, ArvoTsuki warns you that a drive failure could cost you both copies. You can keep that folder, choose another, or cancel.

The first backup starts when you confirm the folder. To make another copy after an important session, wait for **Saved**, then click **Back up now**. You can close the dialog and keep working. Leave ArvoTsuki open until **Last full backup** shows the new copy.

You can leave media playing. ArvoTsuki saves playback positions for local audio and video in all open tabs when you confirm the folder, click **Back up now**, or a scheduled backup is due. A scheduled check creates a backup even if playback progress is the only change.

If a position cannot be saved, the last complete backup stays intact. Click **Try again** or leave the library open to retry automatically in an hour. ArvoTsuki checks the current positions on each attempt.

Wait for the backup to finish before moving the folder or unplugging the drive. During the copy, you can’t switch libraries, change the destination, turn off backups, or clear folder history. If the destination disappears or gets replaced, the backup fails. **Last full backup** still shows where the last copy was saved. ArvoTsuki can’t recover a folder deleted outside the app.

#### What gets copied

ArvoTsuki checks for changes every 24 hours. If you miss a scheduled check, it runs the next time you open that library. Changes to [settings](#restore-settings), annotations, or reading progress count even if you haven’t edited a note.

Each dated folder (`arvotsuki-…`) contains a complete library, including notes, notebooks, local attachments, Trash, version history, preferences, and recovery copies. It also includes every reading session, even when several share one PDF.

**Back up linked files separately.** External files and websites remain links. ArvoTsuki saves plugin preferences. Keep your local plugin projects separately so you can [reinstall them](plugins.md) on another computer.

On supported drives, identical attachments in separate backups can share disk space. On other drives, allow room for a full copy each time. Check free space, especially for large videos. ArvoTsuki keeps all completed backups until you remove them yourself.

#### If the destination is missing

A few seconds after startup, ArvoTsuki checks the active backup folder, even after a recent backup. If the folder is missing or has been replaced, a warning shows its path and the last successful backup date, if available. ArvoTsuki skips this check when backups are off and ignores folders kept only in your history.

- If you unplugged the drive, reconnect it and click **Check again**. ArvoTsuki resumes the schedule and checks for changes if a backup is due.
- If you moved the folder, click **Choose another folder…** and select its new location. Confirming starts a new backup and leaves earlier copies in place.
- **Later** hides the warning until you reopen the app. ArvoTsuki keeps checking once an hour. To check sooner, open **File → Library backup…**.

#### If a backup fails

You can keep writing. Reconnect a missing drive before retrying. In the notice or the backup panel, click **Try again** to make a fresh copy in the current folder or **Choose another folder…** to start a backup elsewhere. Click **Later** to dismiss the notice. If you leave ArvoTsuki open, it tries again an hour after the failure.

#### Reminders and recent folders

Search for **backup** in **Tools → Preferences**. Above **Backup reminders**, **Library backup…** shows the status and folder. It opens the same panel as the **File** menu. Changes there take effect immediately. For reminders, click **Save** in Preferences.

Both reminders are on by default. A banner appears the first time you open ArvoTsuki after the interval has passed.

- **No folder configured.** The automatic interval starts at two months and increases to six months after two unanswered reminders. You can also choose a fixed interval of 2, 6, or 12 months.
- **Backups on the same volume or disk.** ArvoTsuki suggests a different drive every 12 months. You can shorten this to six months.

Choose **Set up now**, **Remind me later**, or **Don't remind me again**. Closing the app also postpones the reminder. Turning off one reminder leaves the other reminder, backup schedule, and failure alerts in place.

To switch destinations, click **Change folder…**. To stop the schedule, click **Turn off** and confirm. Your backups stay on disk. If backups were already off when you opened the dialog, **Done** asks you to confirm or go **Back** and choose a folder.

To resume, look under **Recent folders**. ArvoTsuki remembers up to three per library and preselects the last one. Select a folder and click **Turn on backups**. If the drive is disconnected, reconnect it or click **Choose another folder…**.

Click **×** beside a folder to forget that path, or **Clear history** to forget all suggestions. This leaves your folders and files intact. While backups are on, expand **Recent folders** to clear earlier destinations. The active folder stays separate. To forget it too, turn off backups first.

#### Check a backup

Choose **File → Restore backup…**. The folder picker starts in the current library’s backup folder. If backups are disabled or the folder is unavailable, ArvoTsuki suggests your home folder. Select the dated folder you want to restore.

Check the preview, name the new library, and confirm that you trust the backup. **Restore and open** creates an independent copy with its own notebooks, links, PDF annotations, and [Trash](#delete-and-restore-notes). To bring just your preferences into the current library, choose **Settings only**. See [how to check a full backup](your-files.md#check-a-full-backup).

On the first opening, you can review older automatic versions and recovery copies before the usual age limits apply again. Save anything you want to keep before switching libraries or closing the app.

## Delete and restore notes

When the **Trash** contains items, its sidebar icon shows lines inside the bin and a count appears beside the label. A notebook with three notes counts as **4**. The lines and count disappear when the Trash is empty. The tooltip and screen readers report the total even when it’s zero.

In **Notebooks**, select the notes or notebooks you want to remove. Right-click the selection or press **Shift+F10** and choose **Move to trash…**. For the open note, the **Note options** button (⋯) offers the same command. Pressing **Delete** in the notebook tree leaves the selection in place.

**Just moved the wrong note?** Click **Undo** in the notification or press **Ctrl+Z** while the notebook tree has focus. Once you return to the editor, **Ctrl+Z** undoes text edits instead.

### Restore items from the Trash

1. Open **Trash** at the bottom of the sidebar.
2. Click **Restore** beside an entry. For several entries, check the ones you want or click **Select all**, then choose **Restore selected**.
3. Choose the original locations if available, or pick one destination for the entire selection. Click **Confirm restore**.

![The Restore from Trash dialog for Book club with Original location selected.](media/restore-modal.png)

Each row in **Trash** is a group you can restore. The item count includes every notebook, subnotebook, and note. For example, four individual notes and a notebook containing three notes appear as **5 groups · 8 items** in both Trash and the backup preview. The selection has its own group and item counts.

Restoring a notebook brings back the notes and subnotebooks it contained when you deleted it. A note you deleted earlier has its own entry. To put that note back where it was, restore the notebook first. You can also send the note to **Recovered**, the library root, or another notebook.

**Delete selected** permanently removes the checked entries. **Empty Trash** removes everything in the Trash, including the contents of deleted notebooks. Review the affected links and confirm carefully. You can’t undo a permanent deletion.

### Undo or redo a move to the Trash

During the same session, you can undo a move even after the notification disappears. Press **Ctrl+P** and look for **Undo move to Trash** or **Redo move to Trash** to see how many items each command affects. After you restart ArvoTsuki, use the [Trash](#restore-items-from-the-trash).

- **Ctrl+Z** in the tree restores the last batch. **Undo** in a notification restores that specific batch. Items whose original location is unavailable go to **Recovered**.
- Restored items briefly light up. If two items at the same level have the same name, labels such as **(1/2)** and **(2/2)** distinguish them. Their saved names stay the same.
- **Ctrl+Y** or **Ctrl+Shift+Z** moves the items back to the Trash. ArvoTsuki stops if you’ve edited a restored note or added notes to a restored notebook. Moving another item to the Trash clears the redo history.

Custom undo and redo shortcuts work in the tree too. If you restore or permanently delete part of a batch from the Trash, use the Trash to recover the rest.

### Choose when to confirm deletion

The Trash is on by default. In **Tools → Preferences**, choose when ArvoTsuki should ask before moving items to the Trash.

| Selection | Ask by default |
| --- | --- |
| One note | No |
| Several notes | Yes |
| One or more notebooks and their contents | Yes |

For a mixed selection, any matching rule can trigger the prompt. Check all three boxes to confirm every move. If you turn off the Trash, the command changes to **Delete permanently…** and always asks for confirmation. Items already in the Trash stay there.

The confirmation shows how many links from other notes will break. Click the count to see the references and open a citation in its source note. You can also check the references for each entry in the Trash.

Library notifications appear in the lower left except when you move items by dragging. They count all affected notes and notebooks, including items inside notebooks. Moves within the library also show the destination. Click **×** to dismiss a notification, wait six seconds, or turn off **Tools → Preferences → Show library action notifications**.

[Back to the task index](#find-a-task)

## Import and export notes

Open **File → Import notes…** and click **Choose folder** to bring over notes and attachments together. Leave **Include subfolders as notebooks** checked to preserve the folder structure. For a few notes, click **Choose files** and select Markdown (`.md`, `.markdown`), HTML (`.html`, `.htm`), or plain text (`.txt`) files.

| Source | What to select |
| --- | --- |
| [Obsidian](https://obsidian.md/help/links) | The vault folder. Include the targets of links such as `[[Lesson 2\|next lesson]]` and embeds such as `![[Book.pdf]]`. |
| [Joplin](https://joplinapp.org/help/dev/spec/interop_with_frontmatter/) | The folder exported as **Markdown with Front Matter**. Leave `_resources` inside it. |
| [Evernote](https://help.evernote.com/hc/en-us/articles/209005557-Export-Notes-and-Notebooks-as-ENEX-or-HTML) | The multi-page HTML export, with one file per note and the resources folder. An HTML index also becomes a note. |
| OneNote | A folder of pages converted to Markdown or HTML. [OneNote Markdown Exporter](https://github.com/alxnbl/onenote-md-exporter) is a separate tool for generating Markdown. |

Extract ZIP files before you start. Convert ENEX, JEX, ONE, and ONEPKG files first. You’ll also find instructions under **How do I import notes from another app?** in the import dialog.

### Check the import preview

Review the new notebook, totals, and warnings for each file. For example, if a link points to a missing `Review.md`, click **Back** to include the target folder or **Import notes** to keep the reference as text.

ArvoTsuki makes local copies and leaves the originals intact. Repeating the import creates a new notebook with a suffix such as `(2)`. When the import finishes, choose **Open first note** or **Undo import**. The latter moves the entire notebook to the Trash and requires the Trash to be enabled.

- **Markdown.** ArvoTsuki keeps headings, lists, tasks, tables, code blocks, formatting, and the original YAML front matter. It imports the title, creation date, nested tags, and supported simple properties into the library. If the creation date is missing or invalid, it uses the file’s last modification time.
- **Links and attachments.** Include target notes in your selection. Check warnings for missing or ambiguous references. A link to a section without a compatible ID may open at the top of the note. ArvoTsuki copies supported local images, PDFs, audio, and video referenced in the notes. Remote images become links. Hidden files and symbolic links are skipped.
- **Other formats.** HTML becomes simple Markdown and may lose styling and layout. Plain text keeps its punctuation. Plugin blocks stay as text or code. ArvoTsuki doesn’t run the plugin.
- **Large collections.** Split the import if you exceed 10,000 notes, 16 MiB per note, 128 MiB of text in total, or 100,000 items examined. The new notebook counts as the first of ten available levels.

### Export notes for another app

Open **File → Export notes…** and choose the current note, a notebook with its subnotebooks, or the entire library. Click **Review export**, then **Choose folder and export**. You can also right-click a note or notebook in the tree. Both import and export are in the command palette (**Ctrl+P**).

The export creates a new folder with readable names, `.md` files, relative links between selected notes, and one copy of each shared attachment in `_resources`. Move the whole folder to keep links working. Links to notes outside the selection still depend on ArvoTsuki.

Existing fields in the original YAML take precedence. Special properties may become text or links. Exported PDFs omit annotations made in the reader. To preserve preferences, version history, and reader data, use a [library backup](#automatic-library-backups).

## Create notebooks and notes from a script

To try a JSON import, choose **File → Import structure…** and open the [sample file](../exemplos/estrutura.json). It creates **Curso de História → Brasil → Aula 1** and fills the note with Markdown.

### Run an import from the command line

The command uses the last library you selected in this profile. Check its name at the bottom of **Notebooks**, then close ArvoTsuki. If that library is unavailable, the import stops. To experiment in a [test profile](getting-started.md#use-a-test-library), set `ARVOTSUKI_DATA_DIR` before running the import.

After `npm run build`, run this command from the project root.

```sh
npm run --silent importar -- exemplos/estrutura.json
```

A packaged copy can import the same file without Node.js. Substitute the filename of your build.

```sh
./release/ArvoTsuki-0.22.0-rc.3.AppImage --importar-arvore exemplos/estrutura.json
```

For a scheduled Linux task without a graphical session, add `--ozone-platform=headless` before `--importar-arvore`.

### Generate notes with Python

Pass `-` to read UTF-8 JSON from standard input. This example creates a **Study notes** notebook with three lessons. On Windows, set `executable` to the path to `ArvoTsuki.exe` in the extracted folder.

```python
import json
import subprocess
import sys

executable = "./release/ArvoTsuki-0.22.0-rc.3.AppImage"
command = [executable]
if sys.platform == "linux":
    command.append("--ozone-platform=headless")
structure = {"items": [{
    "kind": "notebook",
    "name": "Study notes",
    "children": [
        {"kind": "page", "name": f"Lesson {n}", "markdown": f"# Lesson {n}\n"}
        for n in range(1, 4)
    ],
}]}
process = subprocess.run(
    [*command, "--importar-arvore", "-"],
    input=json.dumps(structure), capture_output=True, encoding="utf-8", check=True,
)
result = json.loads(process.stdout)
print(result["created"], result["items"][0]["id"])
```

### Repeat an import

The command returns JSON with `created` and `reused` counts and an `items` array. Each item includes its UUID, parent, name, type, and position. Running the example again with the same content reuses the notebook and notes, so the first number printed is `0`. The notebook keeps its UUID.

- **Structure.** Put top-level entries in `items`. A notebook (`notebook`) can have `children`. A note (`page`) can include `markdown`. You can nest notebooks up to ten levels deep. Notes can go at the root or inside any notebook, including one at level ten.
- **Destination.** To import into an existing notebook, put its UUID in `parentId` alongside `items` or include the path of notebook names in the tree. New items appear after existing siblings in the order you list them.
- **Matching.** Names are case-sensitive within a notebook. An ambiguous name, a different item type, or a mismatch between the supplied Markdown and the saved note stops the whole import. Line breaks count. ArvoTsuki ignores the creation date it added itself.
- **Existing notes.** Omit `markdown` to reference a note regardless of its contents. If the note doesn’t exist, ArvoTsuki creates an empty one.

On error, the command writes an explanation to standard error and exits with a nonzero status.

[Back to the task index](#find-a-task)

## Plugins

Open **Tools → Preferences → Plugins** to configure the calendar, adjust reading statistics, customize templates, or [install a local plugin](plugins.md). Press **Ctrl+Shift+P** to search for a plugin command.

### Properties and header templates

The **Properties** plugin is on by default. Click **+ Add property** below the header and choose text, number, date, checkbox, file, link, formula, or note. To reorder properties, drag the handles on the left or use the arrows in **Header → Edit header…**.

In **Header → Edit header…**, open **Text** to enter one field per line, such as `Author: Machado de Assis` or `Year [número]: 1881`. The field type `[número]` uses the same spelling in every language. In **Templates**, save, edit, or reuse a header with optional text for the note. [See examples and preview the result](page-date.md#properties-and-templates).

Click a file or link in the header to [open it alongside your note](header-media.md), mark a page or time, and create a reference. For a more compact header, right-click it and clear **Show thumbnail/link selectors**. You can still switch views by right-clicking the property.

Click a [property’s icon](page-date.md#choose-a-glyph-or-search-from-a-property) or right-click its row to find all notes with that field or the same value. Use **Choose glyph…** to change that field’s icon across the library or restore the default for its type.

Properties appear in [library search](#search-header-fields) and [link destination searches](tag-links.md#find-notes-by-header-field). Try typing `[[Author: Machado` in another note.

To see only the body of your notes, check **Header → Hide header in all notes** on the toolbar. This also hides **+ Add property**. The setting applies to every tab and stays on across restarts. Uncheck it to restore the fields you had on display. You can also show or hide the header from the command palette (**Ctrl+P**).

### Calendar

Click the icon beside **Trash** to show or hide the [calendar](plugins.md#calendar). The sidebar remembers your choice. The arrows beside the month move by a month, those beside **Today** by a day. Click the month and year to jump to a date.

A dot marks each day with notes. Select a day and click the note count to see the list or link your open note to that date. Click **+** to create a note in the selected notebook with the date as its title. Use the gear icon to choose which day starts the week and what to highlight.

## Command palette

Press **Ctrl+P**, click **Commands** in the top bar, or choose **Tools → Command palette…**. Type a few words, use **↑** and **↓** to select a result, and press **Enter**. Press **Esc** to return to where you started.

- **Run a command.** Place the cursor where you want a table and search for `table`. To format a passage, select it first and search for `bold`. The command uses your original selection.
- **Open a note or notebook.** Type words from its title and path in any order. For example, `review article` finds **Article** in **Review**. Check the path below the title to tell results apart. Use **Ctrl+Enter** or **Ctrl+click** to open a result in a new tab.
- **Change a preference.** Search for `remember reading position`. When you select the result, **Preferences** opens with the search filled in.

Filter results by **Commands**, **Notes**, **Notebooks**, **Preferences**, or **Plugins**. Choose **All** to clear the filter. With a note open, **Ctrl+Shift+P** takes you straight to [plugin commands](plugins.md).

Looking for a phrase inside a note? Use [Search library](#search-notes-and-passages) or press **Ctrl+Shift+F**.

If the palette won’t open, close any other dialogs. If an embedded website captures the keyboard, click **Commands**. ArvoTsuki keeps any earlier assignment of **Ctrl+P**. Check **Command palette** in **Tools → Keyboard shortcuts** to see your current shortcut.

## Keyboard shortcuts

[Navigation and search](#navigation-and-search) · [Writing and formatting](#writing-and-formatting) · [Tables](#table-shortcuts) · [Moving and indenting lines](#move-and-indent-lines)

### Change a shortcut

1. Open **Tools → Keyboard shortcuts** and search by command name or key combination.
2. Click a shortcut and press the new keys. **Esc** cancels recording. **Delete** clears the shortcut.
3. If another command uses those keys, review both commands. **Replace** transfers the shortcut to the new command.
4. Click **Save**. If you came from **Tools → Preferences → Keyboard shortcuts**, click **Back to preferences** first.

To reset one command, click the circular arrow beside it. **Restore all** resets every group, including commands hidden by the current search. The **Replaced** filter shows which commands lost a shortcut, their previous keys, and which commands use those keys now. Entries stay there until you assign new shortcuts or restore all defaults.

Alternate shortcuts have separate entries. The footnote shortcut in **Preferences** uses the same setting as the shortcut manager. Text fields keep their usual editing keys, and mouse gestures keep working.

### Navigation and search

| Action | Default shortcut |
| --- | --- |
| Open the command palette | Ctrl+P |
| Search the current note or library | Ctrl+F |
| Search the entire library | Ctrl+Shift+F |
| Find and apply | Ctrl+H |
| Preview changes in Find and apply | Ctrl+Enter |
| Open plugin commands | Ctrl+Shift+P |
| Go back or forward in note history | Alt+Shift+↑ / Alt+Shift+↓ |
| Switch between the last two notes | Ctrl+Tab |
| Close the active tab | Ctrl+W |
| Reopen the last closed tab (outside tables) | Ctrl+Shift+T |
| Open the context menu in the notebook tree | Shift+F10 |
| Rename the focused note or notebook | F2 |
| Toggle read-only mode for this note | Ctrl+Shift+M |
| Toggle night mode | Ctrl+Shift+D |
| Zoom in or out | Ctrl++ / Ctrl+- or Ctrl+mouse wheel over the note |
| Reset zoom to 100% | Ctrl+0 |

### Writing and formatting

| Action | Default shortcut |
| --- | --- |
| Save the note | Ctrl+S |
| Undo | Ctrl+Z |
| Redo | Ctrl+Shift+Z or Ctrl+Y |
| Paste as plain text | Ctrl+Shift+V |
| Select the line, then its branch, then the note | Ctrl+T |
| Jump between block starts | Ctrl+↑ / Ctrl+↓ |
| Bold / italic / underline | Ctrl+B / Ctrl+I / Ctrl+U |
| Strikethrough | Ctrl+Shift+X |
| Insert a link | Ctrl+K |
| Add a tag to the note | Ctrl+Shift+G |
| Switch suggestions while typing `[[`, `#`, or `$` | Ctrl+Space |
| Insert or edit a formula | Alt+= |
| Insert a footnote | Ctrl+Shift+N |
| Confirm the footnote text | Ctrl+Enter |
| Toggle bullets | Ctrl+. |
| Toggle numbering | Ctrl+; |
| Cycle through open task, completed task, and plain text | Ctrl+L |
| Start a new item or split the current one | Enter |
| Break a line within an item | Shift+Enter |

### Table shortcuts

Some shortcuts depend on focus. For example, **Ctrl+Shift+T** extends a selection by column inside a table and reopens a closed tab outside it.

| Action | Default shortcut |
| --- | --- |
| Extend the selection by row or column | Ctrl+T / Ctrl+Shift+T |
| Invert the cell selection | Ctrl+I with cells selected |
| Insert a row below | Ctrl+Enter |
| Insert a column to the left or right | Alt+Shift+← / Alt+Shift+→ |
| Delete the current or selected rows | Alt+Delete |
| Delete the current or selected columns | Alt+Shift+Delete |
| Delete an empty row from its leftmost cell | Press Delete twice |
| Delete an empty column from its top cell | Press Ctrl+Delete twice |

See [Tables](#tables) for cell navigation, line breaks, and selections.

### Move and indent lines

| Action | Default shortcut |
| --- | --- |
| Move a line, branch, or selection up or down | Alt+↑ / Alt+↓ |
| Increase indent | Tab or Alt+→ |
| Decrease indent | Shift+Tab or Alt+← |
| Organize subitems or selected lines | Ctrl+Shift+O |

To move a line with its subitems, put the cursor on the first line and press **Alt+↑** or **Alt+↓**. A blank line ends the branch, even when indented. Keep **Alt** down and press the arrow again to move the same group several times.

To move just the lines you want, select the range first. It can include images, videos, and blank lines. For a group of images or videos, click the first image or video footer, then **Shift+click** the last one. Use **Alt+←** and **Alt+→** to change the indent. See [Move blocks with the keyboard](lists.md#move-blocks-with-the-keyboard) for examples.

**Include subitems** appears as **Subitems** in narrower windows. It starts checked and remembers your choice. When you indent a line or selected list markers, their subitems move too, even those without markers. Uncheck it to leave those subitems in place or select text to limit the change to the selected lines. [Collapsed content](#edit-and-move-collapsed-content) moves with its heading.

With **Include subitems** on, **Tab** nests an item under the preceding item when possible. On the first item, it shifts the branch one step. Each step is `4ch`, up to 16 levels. Scroll horizontally to read deeply indented lines. At the left margin, **Shift+Tab** leaves the marker in place. Press **Ctrl+.** or **Ctrl+;** to remove it.

[Back to the task index](#find-a-task)

## Architecture and data

Each library keeps its notes in `pages/`, local attachments in `assets/` and its own preferences. On Linux the profile separates data, configuration, state and cache. The original library defaults to `~/.local/share/arvotsuki/libraries/original/` on Linux and `%APPDATA%\ArvoTsuki\` on Windows. If you [set a profile with `ARVOTSUKI_DATA_DIR`](storage.md#profile-locations), the original library lives at the root of that folder.

Use **File → Library backup…** in each library. To copy a profile manually, close ArvoTsuki and include the data, configuration and state directories, including hidden files. Copy external libraries and linked originals separately.

### Where to find the code

| Component | Responsibility |
| --- | --- |
| [Main process](../electron/main.ts) | Window management, sandboxing, IPC origin checks, attachments, and opening links |
| [Preload](../electron/preload.ts) and [shared API](../src/shared/api.ts) | Typed interface exposed through `contextBridge` |
| [Storage](../electron/storage.ts) | SQLite for notebook structure and order, UTF-8 Markdown for notes, and JSON for preferences |
| [Recovery](../electron/recovery.ts) | Local drafts, integrity checks, and a copy of the note before its contents are cleared |
| [Version history](../electron/note-versions.ts) | Compressed history by UUID, integrity checks, and retention limits |
| [Plugin loader](../electron/plugins.ts) and [plugins](../src/plugins/) | Local installation, command registration, and isolated script execution |
| [Editor](../src/editor/) | Tiptap and ProseMirror schema, Markdown conversion, structural commands, and sanitization |
| [Interface](../src/ui/) | React components, note sessions, and the save queue with revision checks |

The editor converts CommonMark and GitHub Flavored Markdown (GFM) into document nodes and checks that the content survives conversion before saving. Simple tables with headers use GFM. Resized tables, colors, and fonts use a limited set of HTML. Unsupported syntax stays in literal blocks. Saving may change how the same formatting is written. See [Markdown compatibility](markdown.md) and [Lists and indentation](lists.md).

[Branding and application identity](branding.md) explains how to change the display name and icon and check that the same library still opens. Electron uses `folio-asset`, `folio-media` and `folio-player` to access resources during a session.

## Test and package the app

Run `npm ci` in the project root. For the full suite, check the [FFmpeg and ffprobe requirements](../CONTRIBUTING.md#check-your-change) first. Audio and video tests generate temporary samples.

| Task | Command |
| --- | --- |
| Run the Vitest suite | `npm test` |
| Build and test the interface in Electron | `npm run test:e2e` |
| Test images and PDFs with the [OCR engine](ocr.md) | `npm run test:ocr` |
| Build a Linux AppImage | `npm run package:linux` |
| Build a Windows x64 ZIP | `npm run package:win` |

Packages appear in `release/`. The Windows x64 package is unsigned. Open **Tools → About ArvoTsuki** to read the [software and documentation licenses](../LICENSING.md) offline. The distribution includes [third-party notices](../THIRD_PARTY.md).

### How the tests run

Vitest covers Markdown conversion, editor commands, save revisions, SQLite databases, and temporary files. Playwright launches Electron with an isolated library to test keyboard input, dragging, formatting, conflicts, attachments, and reopening notes. On Linux, Electron runs headless by default to keep test input separate from your desktop.

Each test checks that its Electron processes exit before removing the temporary profile. If a Playwright worker disappears, the [test entry point](../tests/e2e/electron-main.cjs) shuts down that instance. Playwright checks the recorded process IDs after the run and reports any instances still running.

**Media tests on Linux**

The [Electron tests](../tests/e2e/electronFixture.ts) use `--disable-audio-output` and `--mute-audio`. The player still decodes audio and advances the video. Audio plays normally when you launch ArvoTsuki from the desktop or with `npm run dev`.

- When `pactl` is available and connected, the [media startup test](../tests/e2e/open-default-media.spec.ts) checks whether any process in that instance created a playback stream. To repeat it, run `npm run test:e2e -- tests/e2e/open-default-media.spec.ts`.
- To test 10-bit H.264 MKV playback on your Wayland session’s GPU, run `ARVOTSUKI_TEST_WAYLAND=1 npm run test:e2e -- --grep "High 10"`. The test opens a temporary profile and checks the displayed color and silent audio decoding.

[Back to the task index](#find-a-task) · [All guides](README.md) · [Project roadmap](../ROADMAP.md)
