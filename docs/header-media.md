# Media, documents, and formulas in the note header

[Português (Brasil)](header-media.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

The [Properties plugin](page-date.md#properties-and-templates) is on by default. Use it to keep a handout beside your exercises, bookmark a moment in a lecture, or collect notes on a resource in one reference note.

## Add or edit a resource

Click **+ Add property** in the header. Name the field, choose its **Type**, and enter the value. Adjust **Caption** and **Display** if needed, then click **Save**.

| Type | What to enter | What opens when you click the value |
| --- | --- | --- |
| **File** | Click **Choose file…**, or drag or paste a file into the import area. Use **Reuse attachment** for a file already in the note or a property. | The image, document, audio, or video opens in the side reader. |
| **Link** | Paste the HTTP or HTTPS address of a website, YouTube video, Spotify episode, or direct file link. | The website or a compatible reader opens. You can also choose **Open in browser**. |
| **Formula** | Enter TeX, such as `f = \frac{v}{\lambda}`. Check the local preview. You can still edit the original expression if it has an error. | A larger view shows the formula and code, with **Copy TeX**. |
| **Note** | Choose the **Target note** by its path in the library. | The note opens in another tab. Renaming it preserves the link. |

Click a property’s name to edit it. If the field is empty, clicking the value also opens the editor. Use the selector beside the value to switch between **Link** and **Thumbnail** without losing the bookmark.

To hide or show the selectors, right-click anywhere in the header and choose **Show thumbnail/link selectors**. The command works on the title, tags, properties, empty space, and the bar for adding properties. It’s also in the **Header** menu. The setting applies to every note and keeps each resource’s display choice.

Even with the selectors hidden, you can right-click a property or click its glyph to change the display, edit the field, or choose **View notes with this material**. This search matches the destination regardless of caption, field name, or bookmark.

Press **Ctrl+Shift+F** and choose **Search in → Header**, or use the [link filters](tag-links.md#find-notes-by-header-field). Try searching for the caption, address, format, service, or TeX expression.

## Read alongside a note

Click **Expand reader** to fill the workspace or **Close reader** to return to your note. In narrow windows the panel overlays the note. Thumbnails can preview local images, PDFs, and videos. For external resources, the header identifies the type without loading a website to retrieve a cover.

- **Images and GIFs** open with zoom controls.
- **PDFs** open with page navigation. The preview accepts files up to 128 MB.
- **TXT, Markdown, and JavaScript** open as text with search and **Copy text**. In **Find in file**, use **Enter** and **Shift+Enter** to move between matches. The text preview accepts files up to 2 MB. Importing a local `.js` file stores a plain text copy. ArvoTsuki never runs that code.
- **Audio and video** open with playback controls. Support depends on the format and codecs. A direct link must serve the file itself.
- **Websites** open in an isolated temporary session. Edit the address and press **Enter** to navigate. Closing the panel keeps the original link. To replace it, choose **Update original link…**, check both addresses, and click **Update link**. This removes the old link’s timestamp.
- **YouTube and Spotify** open in a player. Choose **Open as website** to browse or **Open in browser** if the service restricts playback in the panel. Spotify may ignore a requested start time. If that happens, use the episode controls to find the passage.

## Set a starting page or time for each property

Two fields can point to the same PDF. **Questions** can open page 12 and **Answers** page 48. Reading on to page 51 leaves both bookmarks in place.

1. Enter a page or time in the reader. Page numbers start at 1. Use `mm:ss` or `h:mm:ss` for times, for example `03:15` or `1:07:30`. The reader checks the range when it knows the page count or duration.
2. Click **Go** to visit a spot without changing the bookmark. To set the opening position, click **Bookmark page** or **Bookmark time** directly. Saving a bookmark in an external player leaves playback where it is. Use **Go to bookmark** to request a jump.
3. When you reopen the resource, the bookmark takes priority. **Resume** appears if another position is available. **Remove bookmark** clears only this field’s starting position.

A YouTube or Spotify link containing `t=191` requests playback at **03:11**. Use **Back to 03:11** to return there after exploring. A time set with **Bookmark time** takes priority when you open the property. Removing that bookmark keeps the original link time.

The library remembers progress for attached PDFs, audio, and video. Direct links to external files lack this persistent resume position. YouTube can resume from the position the player reports during the session. Spotify doesn’t report episode progress to the reader. ArvoTsuki can’t check the duration in advance for either service.

## Save several timestamps for one recording

Open **⋯** (**Time bookmarks**) beside the audio or video controls in the side reader. This menu also works in read-only notes.

1. Choose **Bookmark this moment**. The form shows the time when you opened the menu. You can type another time in seconds, `mm:ss`, or `h:mm:ss`. For Spotify, read the time from the player and enter it yourself.
2. Optionally give the passage a title, then click **Save**.
3. Under **⋯ → Bookmarks for this media**, click a time or title to jump there. You can also edit or delete bookmarks. For web media, **Copy link** lets you share a passage.

The library stores these bookmarks and includes them in backups. The same YouTube video, Spotify episode, attachment, or direct link shares a bookmark list across notes. Links to **03:11** and **08:30** in one YouTube lecture share the list, for example. Each property keeps its own opening time set with **Bookmark time**.

For local audio and video, the list belongs to the [independent copy](manual.md#shared-attachments-and-independent-copies) the property uses. When you create a copy from a card in a note, **Copy time bookmarks and playback progress** duplicates the list and saved position. Choose **Start blank** to begin with an empty list and no saved position. Existing copies keep the bookmarks they displayed before the update. Later edits affect only the copy in use.

For audio, video, and YouTube, **⋯** also includes **Playback speed** and **Precision controls**. With a video focused, press `[` or `]` to pause and step by frame. Steps are approximate for YouTube and direct video links. Audio and video files support millisecond bookmarks. **Bookmark time** still stores the property’s starting position in whole seconds. Spotify provides its own controls.

## Create or link a reference note

Open the resource and choose **Create reference note…**. Under **Destination**, select an existing note or enter a name and notebook for a new one. The **Same material** options help you find references you already use. Click **Link note** or **Create reference**.

The resource appears in the reference note’s header too. A new note gets a link back to the source. Linking an existing note preserves its text and other properties. Each field keeps its own bookmark.

Clicking the value now opens the reference alongside the resource at the position set by the source property. Use **Back to…** in the reader to return. To stay in the source note, right-click and choose **Open in side reader**. The same menu offers **Change reference…** and **Unlink without deleting the note**.

## Fields in text and templates

In **Header → Edit header… → Text**, indented lines configure the field above them. A line starting with `|` continues a TeX expression. In this example, you’ll choose the handout when you fill in the note. Keep the Portuguese directives and type names as written.

```text
@nome
@tags
Handout [arquivo]:
  @exibição: miniatura
Source [link]: https://example.org
  @título: Lecture material
  @exibição: link
Formula [fórmula]: v = \lambda f
Reference [nota]:
```

When you choose a destination in **Fields**, the editor fills in the note ID or internal attachment path. The `@marca` line stores a page number or seconds from the start of the recording. A bookmark at `08:30` appears as `@marca: 510`. Keep the `@referência` and `@documento` lines to preserve links.

In **Templates**, a new template starts with empty resource fields and keeps their display settings. To include the note’s files, links, formulas, and destinations, check **Include materials and targets from this note in the template** before editing the text. The preview takes existing note properties into account because they take precedence when you apply the template.
