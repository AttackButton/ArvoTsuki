# Note names, creation dates, paths, and tags

[Português (Brasil)](page-date.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

To hide everything above the text, open **Header** on the toolbar and check **Hide header in all notes**. This hides the property controls too. It also works in read-only mode and stays on after you close the app.

Uncheck it to bring back the fields you had on display. Each note keeps its values and field order. While the header is hidden, you can still search by field and, in edit mode, use **Header → Edit header…**. In the command palette (**Ctrl+P**), search for **Show header in all notes** to bring it back.

## Choose which fields to show

With the header visible, use the same menu to toggle individual fields. **Note name**, **Creation date**, and **Note tags** start checked. Turn on **Note path** to see where the note lives in your library. The default order is name, date, path, and tags. ArvoTsuki remembers your choices when you switch notes or reopen the library.

**Note tags** appears only on notes with at least one tag. Click a tag to see the notes that use it. Hiding the row keeps the assignments and the **Add tag** button beside the tabs. **Show note counts on tags** controls just the numbers.

Under **Tools → Preferences → Appearance → Tag style**, compare the three previews. **Neutral background** is the default and uses color on the icon. To color the whole button, choose **Colored background** or **Colored background with outline**. Click **Save**. The setting applies to the header and **Add tag** dialog in both themes. Inline tags keep their original appearance.

When you [type a tag](manual.md#tags-in-notes) such as `#"Civil Law"` and press **Space**, it appears once in the header, even if it occurs several times in the body. Right-click the tag and choose **Find in text** to step through occurrences. Choose **Keep in header** to keep the tag after removing its last occurrence. Tags added with the button or **Ctrl+Shift+G** already work this way.

To [create a link by name and tags](tag-links.md), press **Ctrl+K** and try `article #"Civil Law"`. The filter uses the destination note’s tags even when its header is hidden.

The path runs from the library root to the note name, for example `Projects › Law › Administrative Law`. You can select and copy it. It updates when you move or rename the note or any parent notebook. Showing the path only changes the app display. The tab shows the note name. Hover over it to see the parent notebooks.

Double-click the name to edit it, or focus it and press **Enter** or **Space**. Press **Enter** to confirm or **Esc** to cancel. The tree, tab, and header show the same name, including after renaming with **F2** in the tree. The name is library metadata. A Markdown heading such as `# Fundamental rights` in the body can be different.

The creation date records when the note was created. The time is shown in your computer’s current time zone.

## Properties and templates

The [Properties plugin](plugins.md#properties) is on by default. Click **+ Add property** and enter a name, type, and value. Names used in other headers and templates appear as suggestions. Click the name to edit the field. Click the value to edit text, numbers, or dates, toggle a checkbox, or [open a resource](header-media.md). Review the confirmation before removing or renaming a property.

Drag a row by the handle on the left to reorder it in this note. A colored line marks the insertion point. Drop it on the first field or the gap above to move it to the top. You can also use the arrows in **Header → Edit header…**. The button next to **+ Add property** opens the same editor.

- **Fields** lets you move rows with the arrows, add fields, and remove rows. Removing an automatic field keeps the underlying note data. Click the field’s name below the list to put it back.
- **Text** shows the same header as editable lines. **Save header** applies changes to the note. **Cancel** discards the draft.
- **Templates** lets you reuse a layout across notes. You can also open **Header → Header templates…** directly.

### Choose a glyph or search from a property

Click a custom field’s glyph, right-click anywhere on the row, or focus the field and press **Shift+F10**. Use the arrow keys to navigate and **Esc** to close the menu.

- **View notes with this property** searches the entire library, including notes with hidden or empty fields.
- **View notes with this value** matches the whole value in the same field, ignoring case and accents. **José** matches **JOSE**. Uncheck **Exact value** to include **José Silva** too.
- **View notes where this property is empty** appears for fields without a value. Notes that never had the field are excluded. An unchecked box has the value **No**.

Refine the results by date, folder, or tag. Starting a search from the menu replaces the previous filters.

Under **Choose glyph…**, select one of 24 symbols and click **Apply**. The choice follows the field name throughout the library, including template previews. **Café** and **CAFE** share a glyph. If you rename the field to **Location**, it uses the glyph for **Location**. **Automatic by type** restores the default symbol for each type. Template text and note values stay intact.

### A reading log example

```text
@nome
@data
@caminho
@tags
Author: Machado de Assis
Year [número]: 1881
Review [data]: 2026-12-20
Read [caixa]: não
```

Keep the directives, bracketed types, and checkbox values in Portuguese, even in the English interface. The four `@` lines display current note data and respect the toolbar’s visibility settings. Each property takes one line. The first `:` separates its name and value. The default type is text. Use `YYYY-MM-DD` for dates and `sim` (yes) or `não` (no) for checkboxes. Check the preview for values and errors before saving.

### Reuse a template

In **Templates**, choose a saved template or start from the current header. Name it and edit the lines. To include plain text, try `Summary of {{@nome}} by {{Author}}` under **Template text (optional)**. The preview fills in the fields. Unknown variables stay visible.

**Save template** stores the definition in the library. To save a variation, choose **Duplicate template** and give it another name. Editing or deleting a template leaves existing notes with their own copies.

**Apply to note** uses the template’s order and automatic fields. Existing note properties take precedence, even empty ones. Extra properties go at the end. To add the preview text to the body, place the cursor without selecting text before opening the editor and check **Insert text at the cursor when applying**. **Ctrl+Z** undoes the text insertion. The header layout is saved separately.

### Visibility, search, and backups

Right-click the header or open **Header** and toggle **Show thumbnail/link selectors**. This applies to every note. Even with selectors hidden, you can right-click one resource and choose **Thumbnail** or **Link** just for that item.

To hide properties in one note, check **Hide properties for this note only** in the editor. **Header → Show properties** controls visibility across notes. Hidden fields still work in **Ctrl+Shift+F → Search in → Header** and [link filters](tag-links.md#find-notes-by-header-field).

The local library database stores fields and templates. Library backups include both. Copying only the Markdown file leaves custom fields and templates behind. You can set creation date storage separately.

## Choose a date format

Open **Tools → Preferences → Note date format**. **Regional format** sets the date order and the language of month and weekday names independently of the [interface language](languages.md). **Clock** lets you choose 12 or 24 hours in any region.

| Region | Full date | 24-hour clock |
| --- | --- | --- |
| Brazil | Terça-feira, 30 de julho de 2024 | 16:28 |
| United States | Tuesday, July 30, 2024 | 16:28 |
| United Kingdom | Tuesday, 30 July 2024 | 16:28 |
| Spain | Martes, 30 de julio de 2024 | 16:28 |
| China | 2024年7月30日 星期二 | 16:28 |
| India | मंगलवार, 30 जुलाई 2024 | 16:28 |
| Japan | 2024年7月30日（火曜日） | 16:28 |

Choose any combination of **Day of week**, **Day of month**, **Month**, **Year**, and **Time**. Watch the preview as you select each part. In the Brazilian format, **Month** and **Year** give **Julho de 2024**. **Time** alone gives **16:28**. The first word is capitalized. To hide the row, uncheck **Creation date** under **Header**.

## Write the date to Markdown

**Include the creation date in the Markdown file** starts unchecked. Turn it on to add a line in your chosen format to new notes and to existing notes the next time you save them. To apply it to the open note without editing, press **Ctrl+S**. The toolbar setting for displaying the date works independently.

ArvoTsuki writes the line after any initial YAML or TOML metadata. An HTML comment at the end identifies the generated line. Turn the option off and save again to remove it. Dates you typed yourself and generated lines whose text you changed outside the app stay in the document.
