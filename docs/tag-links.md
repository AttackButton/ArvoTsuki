# Find a link destination by name, tag, or header field

[Português (Brasil)](tag-links.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

Type `[[` in a note, press **Ctrl+K**, or right-click text and choose **Insert link…**. In a library with tagged notes, **Name** and **Tags** let you search either field or both. **Name** includes aliases. Searches ignore case and accents.

| Query | Matches |
| --- | --- |
| `review` | Matching names and aliases first, then notes with “review” in a tag path. |
| `deadlines #civil` | Notes with “deadlines” in their name or an alias and “civil” in a tag. |
| `#"Studies/Civil Law" #review` | Notes that match both tags. Quote paths containing spaces. |
| `#review` | Headings in the current note and notes with the matching tag. Leave only **Tags** checked to see just the notes. |
| `Deadlines#Appeals` | Headings matching “Appeals” in the note “Deadlines”. The `#` touches the note name. |

With **Tags** selected, you can search directly for `Civil Law` or `Studies/Civil Law`. Try `deadlines #civil` and uncheck **Name** to ignore “deadlines”, or uncheck **Tags** to ignore “#civil”. The complete query stays in the box. The colored icon beside each path identifies the tags that matched. The link points to the chosen note and keeps working if the tag changes.

While typing, use **↓** and **Enter** to insert a destination from the list, or **Esc** to keep the text. If suggestions during ordinary typing are on, a fragment of at least three characters also searches names and tags. Outside `[[`, typing `#tag` adds a tag to the current note.

Closing `[[name]]` creates the link automatically when exactly one name or alias matches. If only tags match, pick a note from the list. To repair a broken link, choose **Link to another note…**. You can combine notebook paths and tags there too.

## Find notes by header field

With the **Properties** plugin enabled, type `[[Author: Machado` to find a note by author. In **Insert link…** or **Link to another note…**, enter just `Author: Machado` in **Search library**. Recognizing a field name turns on **Header** and shows the matching value in each result. If there are results, closing the brackets still lets you choose a destination.

| Query | Notes found |
| --- | --- |
| `Author:` | Every note with an **Author** field, even if empty. |
| `Publication year: 1881` | Notes containing “1881” in **Publication year**. |
| `memoirs @Author: Machado de Assis #novel` | Notes matching “memoirs” in the name or an alias, “Machado de Assis” as the author, and the tag **novel**. |
| `Author: Machado @Read: yes` | Notes matching both fields. |

Use `@` before the field name if the query already contains text or another filter. Use the full field name. A partial value is enough. To search by value without typing the field name, check **Header** and choose **All fields** or a specific field. Uncheck **Name** and **Tags** to search only the header. With **All fields**, a property name can match too.

The picker includes name, path, creation date, tags, and custom properties, even hidden ones. Dates appear as `20/05/2027` and checkboxes as **Yes** or **No**. To link several notes at once, check each destination and click **Insert selected links**. The links appear in the order you checked them. Later property changes leave their destinations intact.

## Switch between tags, links, and formulas

With a suggestion open for `[[`, `#`, or `$`, press **Ctrl+Space** to cycle through **Link → Tag → Formula → Link**. To jump straight to a type, click **Switch to tag**, **Switch to link**, or **Switch to formula**. You can do this with just the prefix.

| What you typed | First press | Second press |
| --- | --- | --- |
| `[[` | `#` | `$` |
| `[[x^2` | `#"x^2"` | `$x^2` |
| `#review` | `$review` | `[[review` |
| `[[Civil Law` | `#"Civil Law"` | `$Civil Law` |
| `#"Study notes/Civil Law"` | `$Study notes/Civil Law` | `[[Study notes/Civil Law` |
| `[[article #"Civil Law"` | `#“article #"Civil Law"”` | `$article #"Civil Law"` |

Each press changes the suggestion and keeps the cursor at the end. Cycle back without editing to recover the original delimiters, including unfinished quotes. **Esc** leaves the current draft as text. **Ctrl+Z** undoes the switch separately.

- To insert a link, choose a destination.
- To confirm a tag, close any quotes and press **Space**, **Tab**, or **Enter**.
- To insert a formula, check the preview and press **Enter** or close with `$`. In lists and tables, **Tab** still controls indentation or cell navigation.

The cycle skips disabled types and any that can’t represent the text without losing information. With formulas off, **Ctrl+Space** switches directly between tags and links. If no switch is possible, the text stays intact and the panel explains why. The command is unavailable in ordinary typing suggestions, in the **Ctrl+K** dialog, or after you select destinations or enter display text.

To change the shortcut, look for **Cycle between link, tag and formula suggestions** under **Tools → Keyboard shortcuts**. In the library tree, **Ctrl+Space** still toggles item selection.
