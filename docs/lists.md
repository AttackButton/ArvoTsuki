# Lists, shortcuts and indentation

[Português (Brasil)](lists.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

Press **Ctrl+.** to toggle a bullet or **Ctrl+;** to toggle numbering. To move the text in or out a level, use **Tab** or **Shift+Tab**. The toolbar buttons work the same way.

ArvoTsuki uses Tiptap’s `bulletList`, `orderedList` and `taskList` nodes. Each numbered list keeps its own `start` value. A nested list belongs to the item above it. The editor uses this tree, the starting value and each line’s indent to work out which marker to display.

## Collapse a branch

Enable **Tools → Preferences → Expand or collapse lists and passages**. This option is off by default. If the item is a heading, it follows **Expand or collapse headings**, which is on by default. Hover over a line to see the arrow for an open branch. The arrow stays visible when the branch is collapsed.

Click **▾** to the left of a bullet or number to hide its descendants. Click **▸** to show them again. When the arrow has focus, **Enter** and **Space** also toggle the branch.

For example, collapse **a. Steps** and then **9. Plan**. **10. Delivery** keeps its number. Reopen the note and expand **Plan**. Both **a. Steps** and **b. Deadline** reappear, with **Steps** still collapsed.

- A branch includes continuation lines and deeper indents. A blank line or a marker at the same or a shallower indent ends it. Lists in quotes and table cells have separate boundaries.
- If collapsing a branch would hide the caret, it moves to the end of the visible item. Press **Delete** there or **Backspace** at the start of the following line to reveal the contents before joining lines.
- **Ctrl+T** selects the visible item. Press it again to include the whole branch. If the branch is collapsed, **Ctrl+C** includes its subitems as soon as you select the entire first line. **Shift+arrow keys** select across the branch without expanding it.
- **Ctrl+X** cuts the whole branch without expanding it. Nested branches keep their folds when you paste in the same note or another one.
- If you select the entire first line or include hidden lines, typing expands the branch and inserts text before the original. To delete or paste over it, check the selection after the branch opens and repeat the command. [Edit collapsed content](manual.md#edit-and-move-collapsed-content)
- **Ctrl+F** expands the branches leading to the match. Heading level commands preserve the state of list items.
- The library remembers collapsed branches for each note revision. Collapsing a branch preserves the Markdown, numbering and edit history.

## Prevent leading spaces

In **Tools → Preferences**, search for **Prevent leading spaces**. All three options are off by default. You can enable any combination.

- **Headings** applies to levels 1 through 6 in the note body.
- **Bulleted items** applies to the text after a bullet.
- **Numbered items** includes numbers, letters and Roman numerals such as `1.`, `a.` and `IX.`.

If a heading is also a list item, enabling either option is enough. For example, if you enable only **Numbered items**, the rule applies to the heading **1. Plan**. A heading without a marker still accepts leading spaces.

With the option enabled, the editor ignores spaces typed at the start of the text. It also removes leading spaces when you paste, convert the line to a heading or list item, or edit its text, even at the end of the line. **Ctrl+Z** undoes the edit and restores the original spaces. Indentation, tabs, the configured gap after the marker and spaces between words stay intact.

Enabling the option, opening a note or saving it leaves existing text intact. If you edit only the second item in an old list, the first and third items keep their leading spaces.

## Commands

With the cursor on a line, a list command toggles the marker on that line. You can mark lines separately after a break inserted with **Shift+Enter**, pasted with text or read from Markdown, even inside a numbered item. A long line that wraps to fit the note keeps a single marker.

For a continuous selection made with the mouse or **Shift**, the command applies to each line touched by the selection. Even one selected word counts. If the selection ends at the start of the next line, that line stays out.

The toolbar and keyboard both call `runEditorAction` in `src/editor/shortcuts.ts`. Marker commands live in `src/editor/lists.ts`. Shortcut preferences map action keys such as `bulletList`, `orderedList` and `outdent` to values like `Ctrl+.` and `Shift+Tab`. ArvoTsuki uses the character reported by the keyboard layout, including the semicolon key on a Brazilian ABNT2 keyboard. It ignores AltGr combinations and composition events.

**Cut or delete list items**

Select several complete list lines and press **Ctrl+X** or choose **Edit → Cut** to copy the hierarchy and remove those lines and their selected markers. **Delete** and **Backspace** remove them without copying. Subitems and continuation lines outside the selection keep their indents. **Ctrl+Z** brings everything back in one step.

At the start of a numbered or bulleted heading, the first **Backspace** removes the marker and keeps the heading style and text position. The second shows the `#` signs for the current level with no space before the text, as in `##Plan` for **Heading 2**. If the heading has no marker, the first press opens the preview.

In the preview, type `#` to add a sign, up to six, or press **Backspace** to remove one. **Space** confirms the level. **Esc** or **Ctrl+Z** cancels the preview. Removing the last `#` immediately converts the heading to a paragraph. Only then do further presses of **Backspace** reduce the indent and, at the margin, join the text to the previous line.

This sequence applies only to **Backspace**. Applying **Heading 1** or **Paragraph**, for example, keeps the number or bullet. Changing or removing the marker keeps the text style.

When you remove a number or bullet with the list button, its shortcut or the marker’s context menu, the paragraph or heading returns to its original indent. A line that started at the margin returns there. Subitems, continuations and other items at the same level stay in their columns.

At the start of a numbered or bulleted paragraph, the first **Backspace** removes the marker. The text and subitems stay in their columns, even on an empty item.

With **Update numbering of subsequent items** enabled, removing a number or indenting the item lets the next sibling take its place. For example, start with `a.` through `h.` and press **Tab** on `f.`. If it becomes the first subitem of `e.`, its marker changes to `i.` in the default per-level style. The next two items become `f.` and `g.`. If you just remove the marker instead, the line loses its number and the next two items still become `f.` and `g.`.

Renumbering affects siblings of the same format and level, including empty items. It skips over subitems and respects numbering restarts. **Shift+Tab** brings the item into the sequence at the destination level. With the setting off, other items keep their numbers.

At the start of a paragraph without a marker, each **Backspace** reduces the indent by one level. This works immediately after you remove a marker or when you return to the line after reopening the note. **Include subitems** controls whether children move too. **Shift+Tab** also reduces the indent on lines that still have markers.

At the left margin, the next **Backspace** removes one line break. The text joins the line directly above, leaving the cursor between the two parts. If the previous line is empty, the cursor goes to its start, keeping its indent.

**Delete** behaves differently depending on the two lines.

- At the end of a line, **Delete** removes the next blank line, including its spaces and indentation. Each press removes one blank line, keeps the cursor in place and dismisses the marker suggestion. This also works for blank lines created with **Shift+Enter**.
- On an empty line just above a marked item, **Delete** brings the item up to the cursor’s indent. It keeps its bullet, task box or number format. If a matching number sequence runs right up to the destination at the same indent, the item continues it. For example, an `8.` brought up after `3.` becomes `4.`. The automatic numbering preference controls the remaining items.
- At the end of a line containing text or spaces, **Delete** pulls up the next item’s text and removes its marker. If the next line is a heading, its text takes on the style and marker of the line above. Words keep any bold or italic formatting applied to them. The cursor stays at the join, after any spaces you typed. Following lines, including the subitems of the line that moved up, keep their indents. **Ctrl+Z** undoes the join in one step.

**Select separate lines and words**

Click the text of the first line, then **Ctrl+click** the others. You can also select a range and **Ctrl+click** a line in the middle to exclude it. If all chosen lines already have the requested marker, the list button or shortcut removes it from all of them. In a mixed selection, the command gives every chosen line the requested marker, including lines with no marker or another kind of marker.

Double-click to select a word. Triple-click to select the line from the first character to the last, leaving out the marker, task checkbox and indent. The selection ends at the end of the line. Use **Shift+←** to adjust it. **Shift+Enter** separates two lines, while wrapping to fit the window keeps them together.

With text selected, hold **Ctrl** to change part of your selection without losing the other lines.

- **Ctrl+click** adds or removes a word. On a fully selected line with several words, it keeps just the word you clicked on that line.
- **Ctrl+double-click** a word or space to select its entire line, replacing any selected ranges on that line. Repeat to deselect the line.
- **Ctrl+drag** selects part of a word, spaces or a range that includes a marker. On a link, **Ctrl+click** still opens the destination.
- Release **Ctrl** and press **Esc** to clear the selection. **Ctrl+Esc** keeps the selected ranges. A plain click places the cursor and ends the selection.

Bold, color and copy commands use the selected characters. Heading, marker and indent commands affect the lines containing those characters and keep the selection. With **Alt+↑** or **Alt+↓**, each group of selected lines moves past a neighboring line.

**Select and change markers**

Click a number or bullet directly to select the markers at the same indent before and after it. The group skips over subitems and ends at a less indented line or a blank line, even one that contains spaces or has its own indent.

- With only markers selected, **Ctrl+click** a marker in a different group to add the entire group, even at another level. If any marker in that group is already selected, **Ctrl+click** toggles only the marker you clicked.
- Repeated plain clicks in one group switch between the whole group and the single marker you clicked. Selections in other groups stay in place. A plain click in a different group selects just that entire group. Clicking a task checkbox toggles the task.
- With lines or text ranges already selected, **Ctrl+click** on a marker adds or removes only its line. Combine these gestures to [turn headings from different parts of a note into a table](tables.md#convert-blocks-in-a-note-to-a-table).

Use the arrow beside the numbering or bullet button to choose a sequence or symbol. The markers stay selected while you use those controls. Press **Esc** or click the text to clear the selection.

With markers selected, **Tab** indents the chosen lines one level and **Shift+Tab** moves them back. **Increase indent** and **Decrease indent** do the same. Enable **Include subitems** to bring descendants along. If you select both a parent and its child, each moves only one level. The selection stays active for further adjustments. **Ctrl+Z** undoes the whole indent change in one step. To use **Alt** with the arrow keys, click the text or select lines by their text.

The **Bullet of line** and **Numbering of line** panels both offer **Remove marker**. It removes bullets and numbers from the current or selected lines while keeping task boxes. Right-click a marker to remove just that one. For several markers, first left-click a marker in the group, then right-click one of the highlighted markers. The context menu action affects selected markers of the type you clicked.

With markers selected, **Ctrl+;** applies the default numbering for that level in the list style you clicked. **Ctrl+.** does the same for bullets. For consistency across a whole note, press **Ctrl+A** and use the desired shortcut. Each level then follows the library preferences while keeping numbering restarts.

When you number several lines by selecting their text or markers, **Ctrl+;** counts by visible indent. Three items separated by subitems become `1., 2., 3.` at a decimal level, even if Markdown stores them as different lists. Subitems have their own count. To fix a saved sequence such as `1., 1., 1.`, click one of those numbers and press **Ctrl+;**.

### Change a number marker

Place the cursor before the first character and type the new marker followed by a space. For example, in `a), b), c), d)`, typing `f) ` on the third line gives `a), b), f), g)` by default. The same rule applies to an empty line, a line with text or a bulleted line. Numbering continues through subsequent items at the same level and in the same format. It skips subitems and stops at a break such as a blank line or a different marker format at that level.

Under **Tools → Preferences → Customize numbering**, clear **Update numbering of subsequent items** to change just the selected lines. The same example now gives `a), b), f), d)`.

At the same position, type `- [ ] ` or `[ ] ` for an open task, or `- [x] ` or `[x] ` for a completed one. A numbered line keeps its number. Typing only `- ` on an item with a number and a checkbox replaces both with a bullet.

**Choose a value and format**

Double-click a number, or right-click and choose **Change number marker…**. With the cursor in the item’s text, you can also use the numbering menu on the toolbar. The preview shows the new marker before you apply it.

- Enter `vii` for lowercase Roman seven, `a` for the first letter or `III` for uppercase Roman three.
- Entering `8` keeps the current format. Entering `8.` selects decimal numbering.
- With **Format**, you can enter `8` and display it in Portuguese words as `Oito.` or `Oitavo.`.

**Apply format and numbering to subsequent numbered items** starts unchecked. If you change `2.` to `III` in `1., 2., 3., 4.`, you get `1., III., 3., 4.`. Check the box and you get `1., III., IV., V.`. Intervening bullets and unnumbered tasks keep their markers and don’t count as positions. A numbered task keeps its completion state. The sequence runs through items at the same level until it reaches a blank line, an ordinary paragraph at that level or a less indented line.

ArvoTsuki remembers the checkbox setting when you apply the change. Checking it lets you update the following items even with automatic renumbering off in Preferences. Prefixes typed directly into the note still follow the general preference and the format of the subsequent items.

To close a gap, click a marker once and open the numbering menu. If there’s a break in the sequence, the menu offers to continue from the first selected number. Each item keeps its style. Selecting the group alone leaves the numbers unchanged. **Ctrl+Z** undoes the renumbering in one step.

Lines you skipped retain their contents and markers. For example, numbering only the first and third of three ordinary paragraphs creates two lists with the middle paragraph between them. Children keep their own markers unless selected too. Undo or redo the whole operation in one step.

**Indent items and branches**

**Tab** nests an item and its descendants under the previous sibling. The first item can also nest under the last item of a different type of list immediately above it. Without a parent to nest under, the item gets one level of local indentation. In Markdown, ArvoTsuki represents this as a `data-item-indent` attribute on the `li` element, keeping the other siblings in place. **Enter** preserves this indent as you continue typing.

**Shift+Tab** first removes the item’s local indent and then any extra margin its paragraph or heading had before you added a marker. If there’s a parent list, the next step promotes the item along with its marker and subtree. At the outermost level, the marker stays in place.

Promoting a line whose marker type differs from the parent’s splits the marker groups there. Nesting it again can join matching groups that the move brings together. Numbered groups join only when the second group starts with the number immediately following the last number of the first group. For example, indent the first item of a list starting at `7.` with automatic renumbering on, and the next item starts at `7.`. Groups with their own restarts and boundaries away from the move stay independent.

When the parent has its own indent, **Shift+Tab** preserves the inherited margin as it promotes a child. The child moves back one column to become a sibling of its former parent. Use **Tab** to nest it again and the parent supplies that margin once more. An indent applied only to the parent’s first line stays with that line.

Paragraphs and headings store indentation as a nonnegative integer. **Shift+Tab** subtracts one, down to zero. Each step is `4ch` in CSS, based on the width of the digit zero in the editor font. The Markdown codec stores it as `data-indent` in the block’s HTML. The cursor stays at the same character offset from the start of the paragraph.

The editor lets you indent to level 16. A paragraph on the left margin is at level zero. Ordinary list text starts at level one. The limit applies to every line moving together, including hidden descendants. If any line would reach level 17, the whole branch stays in place and a message at the bottom explains the limit. You can still edit older notes with deeper indents and bring them back with **Shift+Tab**.

In a collapsed section, list or passage, **Tab** and **Alt+→** also check the space available for the heading or first visible line. Hidden text can wrap onto several lines when you expand the content.

Even in a narrow note, items keep enough space for about 24 characters. A horizontal scrollbar appears if an item needs more room and disappears once you reduce the indent or widen the note enough. Ordinary text still wraps, and you can scroll along long lines of code. Visual wrapping adds no line breaks to Markdown.

**Continue a list**

Press **Enter** in the middle of an item to split it into two. At the end of a numbered line, bullet or task, **Enter** creates an empty paragraph and shows a faint marker suggestion. A suggested checkbox starts unchecked. Type or paste text to accept it. Moving to another line or leaving the editor while the line is empty dismisses the suggestion. When you come back, the line is still a paragraph. Saving while a suggestion is visible also saves an empty paragraph.

After a line break or indent change, ArvoTsuki looks above for an uninterrupted sequence at the same level. For example, on a line between `1., 2.` above and `I., II.` below, the suggestion is `3.`. The search passes over more deeply indented lines containing text, images or video. Any blank or whitespace-only line breaks the sequence, even when indented.

If there’s no sequence to continue above, the editor looks below for the next marker at that level. Suppose you add a top-level line above several subitems and the next top-level item is `VIII.`. The suggestion is `VIII.`. The subitems keep their markers. When you accept the suggestion with **Update numbering of subsequent items** on, the original `VIII.` becomes `IX.`. A blank line at any indent or a line less indented than the level you need ends the search.

You can also click a blank line between two blocks and choose **Numbered list** or press **Ctrl+;**. This inserts the marker immediately, with the same order of preference. Between `II.` above and `1.` below, you’ll get `III.`. To set both the format and value yourself, type a marker followed by a space.

Without a reference at the same level in either direction, **Tab** takes the suggestion one level deeper, with the original marker type and the style for the new level. While the line is empty, **Ctrl+;** chooses numbering and **Ctrl+.** chooses a bullet.

### Accept or dismiss a suggestion

Outside tables, **Ctrl+Enter** accepts a marker anywhere on the line, even on an empty one. Inside a cell, the same shortcut [inserts a row below](tables.md). Accepting the marker keeps the cursor or selection at the same point in the text. You can also click the suggested marker. **Esc** dismisses it anywhere on the line and keeps the indent.

On a line with text, the first edit accepts the suggestion. Typing, pasting, deleting the first character with **Delete** or removing the previous one with **Backspace** all count. You can move the cursor within the text while the suggestion remains visible. Leaving a nonempty line or moving focus out of the editor accepts the marker.

If you type or paste a recognized marker at the start of the text, the editor uses that marker instead. With a suggested `d.` before `xxxx`, pasting `7. ` produces `7. xxxx`. Pasting `d. ` gives you just one `d.`. Press **Ctrl+Shift+V** to paste the prefix literally.

- **Enter** at the end of the text dismisses the suggestion and starts a line with the same indent. You can keep writing paragraphs without markers until you leave the line you’re editing or change its indent.
- With a suggestion visible, **Enter** at the beginning, in the middle or on an empty line dismisses the marker and leaves the cursor in the same column. **Backspace** at the start does the same.
- Each subsequent press of either key reduces the indent by one level. When you reach a level with a reference marker, a suggestion appears again. Accept it or press again to continue moving left. At the left margin, **Enter** resumes breaking the line and **Backspace** at the start resumes joining it to the previous line.

In a paragraph without a marker, **Backspace** at the start, **Tab** and **Shift+Tab** can also pick up a marker from an earlier line. When you return to the level of an item numbered `7.`, for instance, you may see `8.` even with subitems in between. If the reference is a parent, the first child starts with the style for that level, such as `a.` in the default style. A blank line or a less indented paragraph without a marker ends the search. Undoing or redoing the indent change restores the suggestion for the corresponding level.

On an empty item with a marker already in place, **Enter** reduces local indentation, moves up one structural level or, at the outermost level, ends the list and leaves a plain paragraph. **Shift+Enter** inserts a `hardBreak` within the text. These operations use ProseMirror transactions and go into the editor’s undo history.

## Select text, markers and indentation with the keyboard

**Shift+Home** selects to the start of the line as it appears on screen. **Shift+End** selects to its end. Even with all the text selected, the marker and indent remain outside the selection. Spaces you typed count as text. When a paragraph wraps, reach the marker at the beginning of the first line.

To include the marker, extend the selection to the start of the text and press **Shift+←** once more. On a numbered task, the first step includes the element closest to the text and the second includes both elements and the indent. On an indented line without a marker, one step selects the entire indent and highlights a square on the left. Keep pressing **Shift+←** to reach the previous line. **Shift+→** reverses each step.

If the cursor is already before the first character, **Shift+←** selects only the marker or indent on that line. **Esc** cancels the selection. **Ctrl+C** copies what’s highlighted and **Ctrl+X** cuts it. With nothing selected, **Ctrl+C** copies the whole line outside tables or the cell contents inside a table.

On a single line, **Delete** and **Backspace** remove just the selection. Deleting text alone leaves the marker and indent. Deleting only the checkbox of a numbered task keeps its number. Deleting the entire marker and indent moves the remaining text to the margin and leaves subitems in place. **Ctrl+Z** undoes the operation in one step.

## Copy and paste a hierarchy

Outside tables, **Copy** at the bottom of the right-click menu copies the selected passage. With just a cursor it copies the whole line you clicked, including the marker and media. With several markers selected, both **Copy** and **Ctrl+C** copy the chosen lines in note order, one below another, keeping their relative indents. **Paste** inserts content where you choose and is unavailable when the clipboard is empty.

The **Edit** menu also offers **Copy** and **Paste**. **Edit → Copy** follows the same rules as **Ctrl+C**, including in [tables](tables.md). Use **Select all** to copy the entire note or **Cut** to move a selected passage.

**Choose exactly what to copy**

A multiline copy starts and ends at the selected characters. For example, drag upward and stop just before the `d` in `7. Review draft`. The first line you copy is `draft`, without the number or indent. Whole lines between the two ends keep their indentation, including paragraphs without markers.

To include the first line’s marker, drag past the start of the text and onto the marker. The highlight shows what you’ll copy. On a numbered task, you can reach the element closest to the text first. Once you reach both, the copy includes both and the indent. Dragging back into the text before releasing the mouse takes the markers out of the selection.

On an indented line without a marker, dragging over the letters copies just the text, even if you select every character. Go a little to the left of the first character to include the indent. A square highlights that area and disappears when you return to the text. For one indented line, **Edit** and the right-click menu offer the alternative to your current selection, **Copy with indentation** or **Copy without indentation**. The latter lets you paste into a sentence while keeping the words’ formatting.

When you copy multiple ranges with **Ctrl+C** or the menu, they follow the order of the note even if you started on the last line. Words from the same line stay together, separated by a space. Each chosen line starts a new line in the copy, skipping any you left out. Spaces you selected by dragging stay intact. You can include a checkbox on one line and copy just a few words from another.

**Paste the outline**

When pasting from other editors, ArvoTsuki recognizes Markdown tasks and HTML lists that identify checkboxes and their state, including inside tables. **Ctrl+Shift+V** keeps the clipboard text literal.

After copying or cutting an outline in ArvoTsuki, place the cursor on an empty line in the same note or another one. **Ctrl+V** and **Paste** add that line's indent to each line of the outline. For example, pasting a parent at level 2 and its child at level 3 on a line with 4 indents moves them to levels 6 and 7. If a descendant would exceed level 16, the whole outline moves only as far as it fits. Tables keep their own indentation.

Automatic markers follow the destination level and your marker preferences. Numbering continues a compatible sequence or starts at 1. Manual marker choices, explicit numbering restarts, task states and text formatting are preserved.

To keep the original indentation and markers, right-click and choose **Paste options → Paste as copied**. In the example above, the parent and child stay at levels 2 and 3. **Match cursor indentation** places them at levels 4 and 5.

Paste a hierarchy in the middle of a paragraph and it goes between the two parts of the text. At the end of a line with subitems, the block goes before them. The subitems keep their indents. The cursor ends up at the end of the pasted passage. You can still copy part of a word and paste it into a sentence.

### Paste options

Right-click the destination or press **Shift+F10** and open **Paste options**. The submenu adjusts to the clipboard contents. Each choice applies just to this paste. **Ctrl+Z** undoes the entire paste so you can try another option.

| To… | Choose… |
| --- | --- |
| Change text styles | **Without highlighting** clears the background behind words. **Without colors** also removes text color. **Without text formatting** strips word styles while preserving links, lists and objects. **Match destination formatting** uses the styles at the cursor. |
| Remove markers or indentation | **Without markers** removes bullets and numbers and keeps indents. **Without indentation** aligns lines with the margin while keeping markers. **Without markers or indents** does both. To remove task boxes too, use **Customize…**. |
| Fit the block to its new position | **Match cursor indentation** lines up the first line with the destination and shifts all other lines by the same amount. If a line would go past the left margin or indent limit, the editor uses the closest position that fits the group. Three levels pasted at level 16 might occupy levels 14, 15 and 16. |
| Reshape the outline | **As subtopic** inserts the block below the cursor line, before any existing descendants. **Top-level lines only** leaves out subordinate levels. **Without blank lines** skips empty lines. **With tasks unchecked** lets you reuse a checklist. |
| Extract text or objects | **Text only** keeps words outside objects, without markers or formatting. **Ctrl+Shift+V** instead uses the literal text the source app placed on the clipboard. **Links only** collects addresses. **Media and objects only** keeps images, GIFs, videos, audio, documents and tables in the order copied. |

In a mixed selection, each table counts as one object. Text and structure filters leave its indentation, dimensions and cell contents intact, including colors and markers within cells. To paste a single table, rows or columns as text, use **Paste table**.

Under **Customize…**, select what to keep. The preview represents objects with labels and shows the beginning of long copies. Use **Save preset** to name and store your choices on this device. **Restore default** reselects every option. If the clipboard changes before you confirm, reopen the submenu to check the new contents.

## Include subitems

The **Include subitems** checkbox beside the indent buttons starts checked. **Tab**, **Shift+Tab**, **Alt+→**, **Alt+←** and the indent buttons use its current setting for expanded branches. In a collapsed branch or passage, hidden lines always move with the first line.

**With the box checked**, changing the indent of the first line moves its descendants up to the end of the branch or the first blank line. A series of more deeply indented paragraphs can belong to a branch even if Markdown stores them outside the list. The first line can have a number, bullet, text or media. To compare independent lines, the editor uses the marker column for list items and the text margin for paragraphs. The sequence ends when a line returns to the branch’s starting margin or farther left.

**With the box unchecked** and the cursor on an expanded item, changing the indent moves just the first line and its marker. Children keep their positions, parents, order and task states. Numbering follows the visible indent according to the automatic renumbering preference.

ArvoTsuki stores this relative adjustment in the item’s `data-line-indent` HTML attribute. Positive values move the line to the right, negative values back toward the starting margin. The display respects that margin even if you later move the group.

If selected siblings include a multiline item or one with a previous adjustment, each selected line gets its own adjustment in the same transaction. If every selected item fits on one logical line and has no adjustment, the commands still nest or promote items within the tree. Standalone paragraphs keep their block indentation.

An `unmarkedItem` keeps a line whose marker you removed connected to its dependent blocks. It follows the same setting. Toggling a marker off and back on preserves the line’s starting indent. **Enter** still splits an item or exits an empty one as appropriate. **Include subitems** affects indentation commands.

## Markers

**Markers by level** sits beside the list buttons on the formatting toolbar. The same setting appears as **Use markers by indent level** in **Tools → Preferences → Customize numbering**. It starts on.

Turn it off to use the list’s first number style and first bullet symbol at every indent. For example, the second item of a sublist changes from `b.` to `2.` with the default style. With **Legal**, all levels use `I -`, `II -`, `III -`.

This setting applies to open notes and carries over to future sessions. Each sublist keeps its own count. Any styles or symbols you chose for individual items on the toolbar take priority in either mode. Turn the setting back on to see the sequence of styles by level again.

**Choose a bullet style**

In **Tools → Preferences → Customize numbering**, choose the library’s **Default bullet style** or set a symbol for each level. To change just one list, put the cursor in it and click the **Choose bullet** arrow. Pick a style under **Style for entire list**. Changing the bullet style preserves numbering.

| Style | Sequence by indent level |
| --- | --- |
| **Default** | • → ◦ → ▪ → ▫ → ♦ → ♢ → ▶ → ▷ → – → ▲ → △. Level 12 starts again at •. |
| **Chess** | Six solid pieces in order of king → queen → rook → bishop → knight → pawn. Levels 7 through 12 use their outlines. Level 13 returns to the solid king. |
| **Chess 2** | The same twelve levels with the original designs (♚ ♛ ♜ ♝ ♞ ♟ ♔ ♕ ♖ ♗ ♘ ♙). Both styles share the same rook, bishop and knight. |
| **Chess and suits** | The six solid pieces from **Chess**, then ♠ Spades → ♥ Hearts → ♣ Clubs → ♦ Diamonds. The solid king returns at level 11. |
| **Chess (solid only)** | Under **More styles**, the earlier six-piece cycle. The solid king returns at level 7. |

Saved lists and preferences keep their chosen symbols. To update a list that combines older chess pieces with card suits, reapply **Chess and suits**.

The menu opens with the first four styles. **More styles** also shows **My template** if you customized bullets in Preferences, plus **From note (1)**, **From note (2)** and so on for the custom sequences used in the open note. Each appears once. Applying a sequence to another list keeps the destination’s alignment and gap between markers and text. **Fewer styles** hides the extra choices. Individual bullets remain available either way.

With text or markers selected, **Style for selection** offers the same styles above **Bullet from selection**. Each selected line gets the symbol for its level, even if you previously assigned one by hand. Applying **Chess** to lines at levels two and three gives you a queen and a rook. With **Markers by level** off, both get the king. To apply one symbol across the selection, choose it under **Bullet from selection**.

If you select a whole list including all its descendants, ArvoTsuki saves the style on the list for new items too. The same applies to a complete sublist. A partial selection changes only the lines you selected, however many there are. **Ctrl+Z** undoes the entire change.

For preferences saved before chess pieces were available, ArvoTsuki fills out four- and six-level styles with the default symbols. In older ten-level styles, it inserts **Dash** at level 9 and shifts the final two choices to levels 10 and 11. The six-piece chess style keeps its six levels.

The selectors and **Choose bullet** menu also offer individual pieces, the four suits and triangles pointing right or up. Look for **King 2**, **Queen 2** and **Pawn 2** for the newer designs on one line. Copy them to a plain text app and you get the corresponding chess symbols (♚ ♛ ♟ and ♔ ♕ ♙). In the editor, solid and outline versions of each diamond or triangle have matching dimensions.

**Choose a numbering style**

Numbering follows its own three-level cycle. **Default** uses `1.`, `a.` and `i.`. **Legal** uses `I -`, `a)` and `1.`, following the sequence of *incisos*, *alíneas* and *itens* in Article 12 of [Brazilian Decree No. 12,002/2024](https://legis.senado.gov.br/norma/38343574/publicacao/38349711).

Available sequences include decimal numbers, Roman numerals, letters, ordinals, numbers written out in Portuguese and numbers with leading zeros. Letters continue with `aa` after `z`. Roman numerals cover 1 through 3,999. Other values appear as decimal numbers.

With the cursor in the text, choosing a number sequence or symbol from the button’s arrow changes just that line. For example, changing the second decimal number to Roman gives `1., II., 3.`. In a plain paragraph, choosing a style adds a marker. **Use level default** restores the inherited style. To change the whole list, choose **Style for entire list** in the numbering menu. Sublists inherit that style and individually styled items keep their own settings.

**Spacing and alignment**

The default gap between a marker and its text is 0.20 cm. Numbers and bullets share the same gap and can align left or right within their column. Right alignment, the default, puts the punctuation near the start of the text. Very long numbers written out in words get their own line to leave room for writing.

The editor ignores leading spaces only when the corresponding option is enabled under **Prevent leading spaces**. Spaces between words remain editable. When saving Markdown, ArvoTsuki calculates indentation from the tree.

Toggling a marker keeps the same line spacing across paragraphs and list items. A heading can be the first block of an item and keeps its level and size. Changing the horizontal indent can shift the point where a long line wraps.

The marker scales with the heading. Numbers align with the first line’s baseline and bullets sit at the vertical center of its capital letters. Switching back to **Paragraph** restores the usual marker size.

When an item contains only an image, a video, audio or file card, or a formula, the marker sits halfway down the content. Tables, PDF panels and website panels keep their existing alignment.

## Tests

Run `npm test -- tests/lists.test.ts` to exercise editor transactions and send keyboard events to the ProseMirror view. The suite covers conversions, cursor movement, numbering, mixed levels, undo and redo, tasks, spaces and paragraph indentation.

The Electron tests exercise the same features in a running editor.

- `tests/e2e/lists.spec.ts` runs shortcuts in Electron’s Chromium window and reads the revision saved by the main process.
- `tests/e2e/list-descendants.spec.ts` measures each line’s position before and after indentation with **Include subitems** on and off. It covers unmarked continuation lines, grandchildren, tasks, headings and reopening a note.
- `tests/e2e/outline-range.spec.ts` moves images, videos and blank lines with the keyboard after a drag selection or **Shift+click**. The tests check all four directions, selection after undo and redo, and the indents saved in the note.

## Delete blank lines

Open **Edit → Delete blank lines…** and check the scope before clicking **Delete**.

- **Current note** is the default. It checks the whole note, even if you selected a passage. **Ctrl+Z** undoes the cleanup in one step.
- **Current note's notebook** checks only the notes directly in that notebook, excluding subnotebooks.
- **Selected notes** shows paths for the notes highlighted in the tree. Selecting notebooks alongside them leaves the scope unchanged.
- **Choose notes and notebooks…** lets you select several notebooks and notes. Each notebook includes its subnotebooks. A note covered by several choices counts only once.

The cleanup removes empty lines and lines containing only spaces or tabs, including indented lines and those created with **Shift+Enter**. Adjacent lines stay separate with their indents and markers intact. A bullet, number or task checkbox keeps a line in place even without text. Code blocks, media and headings targeted by links are protected. An empty note or cell keeps a paragraph for typing.

The result tells you how many lines were removed and how many notes changed. To restore the batch, click **Undo batch change** while the notification is visible. If a note has been edited since the cleanup, ArvoTsuki keeps the newer version and displays a warning.

## Organize lines and sections

Right-click a line or selection and choose **Organize lines…**. You can also use **Edit** or **Ctrl+Shift+O**. With the cursor on a parent, choose **Children of current line**. To select separate lines, use **Ctrl+click** or **Ctrl+drag** before opening the dialog. The sort exchanges selected lines among their existing positions within each group of siblings.

- **Move subitems with the line** starts checked. Each branch moves with its parent and retains its internal order. Clear the checkbox to leave children at their original positions while parents swap places.
- Moving tasks or media to the top or bottom preserves the relative order within each group. **Sort only lines with checkboxes (A–Z)** swaps tasks among themselves and leaves all other lines in place.
- Sorting lines within one paragraph preserves internal breaks, including those from **Shift+Enter**. When the selection spans paragraphs, lines separated by these breaks may become separate paragraphs to take up their new positions.
- To move entire sections, place the cursor in ordinary text and choose **All headings in note**. On a parent heading, choose **Subheadings of current heading** to keep that parent in place. **Heading level** sorts by level within each group of sibling sections. Alphabetical order compares the heading text. In either case, section contents move with their headings.
- **Date in text** uses the first valid date on a line, such as `7/3/2026` or `2026-03-07`. Undated lines come last in their original order. The library records a creation date for the note as a whole.

Press **Ctrl+Z** to undo the operation.

## Move blocks with the mouse

Hover briefly over an image, other media, a table, a document, a website or a code block. For a playing video or an open website, hover over the card’s footer. A four-arrow handle appears near the top right. Click it to select the object, or drag it to move the object.

**Choose a destination**

- Drag up or down past the neighboring line to move vertically. Each blank paragraph counts as a step, even with a tall table. Drag sideways to change the indent level or diagonally to move and indent together.
- Resizing an object moves the handle with it. When you select multiple lines of text or media, the handle appears near the group’s top-right corner, taking each line’s indent into account. If space is tight on the right, the handle sits above the selection inside the note.
- Dragging a media item by its handle moves just its line, even when it’s the first line of an item with several images. To move a whole range, click the first item and **Shift+click** the last. This includes any text and blank lines in between.
- Use **Ctrl+click** to pick individual objects. If the selection covers consecutive whole lines, drag the group by the **Move selection** handle. If you skip a line, the handle is disabled. Press **Alt+↑** or **Alt+↓** to move just the selected lines.
- An outline shows the size and indent of the object or media group. For a text selection, it covers the contents of all the lines that will move. The count tells you how many lines you’re dragging.
- The handle reaches the free space down to the bottom margin of the note. If two blank lines follow your block and you move down three positions, the editor adds just one line when you drop it. Move back to either existing line before releasing or press **Esc** to avoid adding lines. On the keyboard, **Alt+↓** adds one line per step past the last line. **Alt+↑** stops at the top.
- A horizontal guide appears above the outline as you move up or below it as you move down. Solid circles mark both ends. The guide spans the visible width of the note even for an indented object. Inside a cell it stays within the visible width of the cell. Return to the starting line and only the outline remains.

**Scroll during a drag**

Hold the pointer for 150 ms in the top or bottom 5% of the visible note area or beyond its edge. Scrolling speeds up gradually. The outline and guide stay near the edge as the line count advances. At the first or last allowed destination, the guide follows that line again.

If only the object crosses the edge, the note scrolls to show the destination without advancing another line. When there’s room, you’ll see both the entire outline and the guide. If the view is too short for both, the guide takes priority.

You can also use the mouse wheel to scroll the note under the pointer. The preview tracks the destination. The wheel takes priority over automatic scrolling until you move the pointer vertically again.

**Drop or cancel**

The preview stays orange even outside the note. **Limit** means ArvoTsuki has adjusted the destination to the closest allowed position. The indent accounts for zoom, note width and the reading space objects need, preserving their saved dimensions.

Release the mouse button to confirm the indicated position, even if the pointer is outside the note. **Esc** cancels and restores the initial scroll position. An image in the middle of a sentence moves with its whole line. An object inside a cell stays in that cell. Expand a collapsed section before moving content through it.

Dragging a range of text or media moves whole lines, including any blank lines between them. When you release the mouse, the text selection keeps its original endpoints. You can’t drag separate ranges together or move a partial cell selection this way.

**Undo a move**

Each completed drag takes one **Ctrl+Z** to undo. You can also right-click the handle and choose **Undo last move**. After two or more consecutive drags of the same block, **Return to original position** restores the order and indents from before the first drag in one step. You can undo that return too. This series ends when you edit the note’s content or move a different block. If you cleared the selection with **Esc**, press **Ctrl+Z** to bring back the selection and its handle.

To hide the handles, clear **Show handles for moving blocks in the note** in **Tools → Preferences**. Keyboard commands remain available.

## Move blocks with the keyboard

With the cursor on a collapsed heading, **Alt+↑** or **Alt+↓** moves the section one visible line at a time. Moving a collapsed H2 brings its H3 headings and their text along. You can stop between paragraphs and blank lines. When crossing a list, the editor keeps items with their children. In a collapsed list or passage, the shortcut moves the whole branch even when **Include subitems** is off.

**Alt+↑** and **Alt+↓** let a line move past its own parent, another list, a paragraph or a heading while keeping its indent level. A single line moves past its neighbor. Two complete sibling branches at the same level can swap places as blocks. **Alt+↑** works regardless of the previous line’s indent.

**What moves with the line?**

In either direction, the editor looks below the line you’re moving. If the next line is farther left, it stays in place. If the next subitem is farther right, the branch comes along, including descendants whose indents you adjusted individually. A branch can mix numbers, bullets and unmarked text. A text or media continuation in the same column stays attached to its item.

A blank or spaces-only line ends the branch above it, even if the blank line has an indent or marker. When several blank lines separate two images, the first image moves past one blank line at a time. A line containing an image or video counts as content.

To move an exact range, select from its first line to its last. **Alt+↑** and **Alt+↓** move it one position. **Alt+→** and **Alt+←** change its indent. Blank lines between the endpoints come along. Lines beyond the selected range stay put even if they’re more deeply indented. For a range of media, click the first image or the first video’s footer, then **Shift+click** the last image or video footer. **Ctrl+Z** undoes each move.

**Move several times in a row**

Hold **Alt** to move the same block through several positions. If an unrelated line ends up directly below the block along the way, you can pass it with the next arrow press. Release **Alt** and press it again to start a new move with the descendants at the new position. You can alternate vertical and horizontal arrows while holding **Alt**. In expanded branches, **Include subitems** controls whether children move with the horizontal arrows.

For example, take three lines with `abc` at level 1, `def` at level 3 and `ghi` at level 2. Press **Alt+↓** on `def` and `ghi` moves ahead of it. All three keep their levels. With an image selected, the same shortcut moves its whole line. You can move a video card that way too. A multiline selection keeps its direction and you can undo its move in one step.

To indent an image or video, click the image or an empty part of the video footer and press **Tab**. **Shift+Tab** reduces the indent. With media selected, numbering and bullet commands also act on its line.

With the cursor in text, a text range selected or media selected, **Alt+→** indents like **Tab** and **Alt+←** outdents like **Shift+Tab**. Each move is a separate action in the ProseMirror history. When you undo, ArvoTsuki saves the selection and active formatting marks so it can restore them on redo.

**Remove a marker while keeping a branch together**

Turning off the marker on a nested list line can leave a continuation paragraph inside the parent item. The toolbar shows that the line has no marker. **Tab** changes the paragraph’s indent. The list shortcut can join it to adjacent sublists of the same type. When you add a marker to a paragraph with its own indent, the margin shifts the whole item and the gap between marker and text stays constant.

When you remove a marker, any sublists or other blocks under that item stay with it. You can move the group, close the note and restore the marker later. The subitems keep their place.
