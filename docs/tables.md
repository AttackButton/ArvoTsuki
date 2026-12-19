# Tables and cells in ArvoTsuki

[Português (Brasil)](tables.pt-BR.md) · [User manual](manual.md) · [All guides](README.md) · [How tables are saved](markdown.md)

## Show or hide dividers

Right-click any cell. **Hide row dividers** removes the horizontal lines inside the table. **Hide column dividers** removes the vertical ones. Hide both to keep just the outer border. Choose **Show row dividers** or **Show column dividers** to restore the previous borders. Each table remembers its own settings, even inside another table. You can undo and redo these changes.

## Copy a table from an image

In **Extract text from image…**, choose **As a table** when available. Click any cell to correct the text. Under **Highlight columns**, choose a cell background, text highlighting, or both. Check **One cell per column** to combine the blocks in each column.

**Blank line between paragraphs** starts checked. Clear it to separate paragraphs in the same cell with a single line break. The number of rows and columns stays the same. The preview remembers this choice and **One cell per column** for future scans in this library.

Choose **Insert table** to place the table next to the image, or **Copy table** to paste it into another note with **Ctrl+V**. Both keep the cells, highlights, and lists you've chosen. In a plain text editor, the copy keeps the original quotation marks, separates columns with tabs, and preserves line breaks.

## Fill in a table

1. Open **Insert table** and choose **Quick table** to start with one cell. To start with more, set the number of rows and columns in the same dialog.
2. Type **Subject**, press **Alt+Shift+→**, type **Topic**, and press **Tab**. The cursor moves to the start of the second row, under **Subject**.
3. Use **Tab** to fill each row from left to right, or **Enter** to add several topics down the same column. Use **Shift+Enter** to add a comment on another line in the same cell.
4. From any cell, press **Alt+Enter** to create a paragraph just below the table or **Alt+Shift+Enter** to create one above it.

To check the table size, right-click a cell or open **Table options** on the toolbar. The top of the menu shows the dimensions, for example **8 rows × 3 columns**. The count includes the header and every position covered by merged cells. Inside a nested table, the menu shows that table's dimensions.

## Convert blocks in a note to a table

**One block.** Right-click the marker or anywhere on the line you want to use as a heading. Choose **Convert to table…**. You can also place the cursor on that line and use **Edit → Convert to table…** or **Shift+F10**. With nothing selected, the command is available when the line has subitems.

The heading's indent defines the block at any level, with or without markers. The table includes its descendants and stops before the next line of text at the same or a shallower indent. Parent levels stay outside the table.

**Consecutive lines.** Select the lines to include. Empty paragraphs between blocks act as separators, even if they contain spaces or retain the indent of a removed marker. A visible marker or task box still counts as an item.

**Headings from different parts of the note.** Select part of the first heading. Hold **Ctrl** and click the text or marker of each additional heading. You can also **Ctrl+drag** across part of a heading. To start with two whole lines, click the text of the first and **Ctrl+click** the text of the second. Release **Ctrl**, then choose **Convert to table…** from **Edit** or by right-clicking a selected line.

Each heading brings along its own subitems, even when the headings sit at different levels. Columns follow the order of the note. Selecting a heading inside another block starts a new column without duplicating content. The table replaces the first heading. Any text between blocks that falls outside them stays in place. If a drag spans multiple lines, the conversion uses the lines selected without adding descendants.

If you start with a marker, one click selects its group. Click the marker again to keep just that item. When you've already selected lines or text, **Ctrl+click** on a marker adds or removes just its line.

**Try it.** Select these lines in a note.

```text
Law
    Civil law
        Contracts
    Criminal law
Economics
    Markets
```

By default the preview shows two columns and two rows. **Law** and **Economics** are the headers. The cell below **Law** contains **Civil law**, **Contracts**, and **Criminal law** on separate lines, with **Contracts** indented under **Civil law**. The other cell contains **Markets**.

If you right-click **Civil law** with nothing selected, only **Civil law** and **Contracts** go into the table. **Law**, **Criminal law**, and the **Economics** block stay as they were.

- Under **Contents of each block**, choose **One cell per main item** to put **Civil law** and **Criminal law** on separate table rows. **Contracts** stays with **Civil law**. The cell beside **Criminal law** is empty.
- Under **Layout**, choose **One row per block** to put the headings on the left. If the entire selection has the same indent, each line gets its own cell and the header option starts unchecked.
- **Keep heading markers** starts unchecked. **Keep item markers** starts checked and includes subitems. Task boxes keep their checked or unchecked state either way.
- Turn off the header to put block headings in ordinary cells. This is independent of the marker options. When all lines have the same indent, the first counts as a heading only if you enable the header.
- Clear **Keep internal hierarchy** to remove differences in indentation inside cells.

**Convert** replaces the current block or selected lines. **Create copy** keeps the originals and inserts the table below the last block without splitting lists or quotes. **Ctrl+Z** undoes the operation in one step. Conversion is unavailable if the passage already contains a table or is inside a cell.

## Keyboard shortcuts in a cell

| Key | What it does |
| --- | --- |
| **Enter** | Move to the start of the cell below in the same column. On the last row, add a row. |
| **Tab** | Move to the start of the next cell in reading order. At the end of a row, go to the first column of the next, creating a row if needed. |
| **Shift+Tab** | Move in reverse. From the first cell, return to the preceding content or, if the note starts with the table, let focus return to the previous control. |
| **Shift+Enter** | Break the line in the cell. At the end of an item with text, suggest the next marker. |
| **Ctrl+Shift+Enter** | Break the line within the same item without suggesting a marker. |
| **Alt+→** and **Alt+←** | Increase or decrease the text indent. A continuation after **Shift+Enter** can have its own indent. |
| **Home** and **End** | Go to the start or end of the current visual line. |
| **Alt+Home** and **Alt+End** | Go to the start of the first cell or the end of the last cell in the current row. |
| **Ctrl+Home** and **Ctrl+End** | Go to the start of the first cell or the end of the last cell in the table. From there, go to the start or end of the note. |
| **Ctrl+T** | Extend the selection from the current text line to the cell's contents, the cell in the grid, the row, the table, and the whole note. Skip duplicate steps. |
| **Ctrl+Shift+T** | Extend the selection from cell to column, table, and whole note. Outside a table, reopen the last closed tab. |
| **Ctrl+I** | With cells selected, invert the selection across the whole table. With a text selection or just the cursor, toggle italics. |
| **Alt+Delete** | Delete the current row or the fully selected rows. |
| **Alt+Shift+Delete** | Delete the current column or the fully selected columns. |
| **Delete** twice | Delete a row if every cell is empty and has no custom formatting. |
| **Ctrl+Delete** twice | Delete a column under the same conditions. A single press in text deletes the next word. |
| **Ctrl+Enter** | Insert a row immediately below and stay in the same column, even in the middle of a table. |
| **Alt+Shift+←** or **Alt+Shift+→** | Insert a column on the left or right and stay in the same row. |
| **←** and **→** | In an empty cell, go to the end of the preceding cell or the start of the next in reading order. In a cell with text, stop at its inner edges. At the start of the first cell or end of the last, leave the table. |
| **↑** and **↓** | Move through the cell's visual lines and paragraphs before entering the cell above or below. From the first or last row, move out to the adjacent content. |
| **Alt+Shift+Enter** | Create a paragraph immediately above the table and move the cursor there. |
| **Alt+Enter** | Create a paragraph immediately below the table and move the cursor there. |
| **Esc** | Close the open menu or dialog, or cancel a drag in progress. |

The **Alt** deletion shortcuts work from any cell. To delete several rows or columns, select them in full. They don't have to be adjacent. By default, ArvoTsuki asks before deleting content. **Esc** cancels and **Ctrl+Z** undoes the deletion in one step. At least one row and one column always remain.

For the **double-press shortcuts**, place the cursor in the leftmost cell of the row or the top cell of the column, with no text or cells selected. Press **Delete** twice for a row or **Ctrl+Delete** twice for a column. Even a single space, line break, or custom background color prevents deletion this way. Holding down a key doesn't count as a second press.

### Leave the table with the arrow keys

In any cell of the first row, press **↑** from the first visual line of text to leave the table. **↓** works the same way on the last line of the last row. The editor finds the closest horizontal position on the line above or below, even when the text wraps.

**←** at the start of the first cell moves to the end of the text immediately above. **→** at the end of the last cell moves to the start of the text below. Horizontal navigation counts a merged cell just once.

The arrows use an existing blank line if there is one. If another table is directly above, you enter the end of its last cell. If it's below, you enter the start of its first cell. At an image or media card, the cursor sits to the left of the object without selecting it.

If the note starts or ends with the table, leaving through that edge shows a **temporary cursor**. For example, to title a table at the top of a note, press **↑** in any column of the first row and type a title. The note changes only when you edit it.

- Type or paste text to create the paragraph. **Enter** leaves a blank line.
- **Ctrl+.** starts a bulleted list and **Ctrl+;** starts a numbered list. A single **Ctrl+Z** undoes the new list.
- To cancel, press **Esc** or the arrow back toward the table. The cursor returns to its original position in the cell. You can also click elsewhere in the note.

The first commands in a cell's menu and under **Table options** are **Insert paragraph above table** and **Insert paragraph below table**. Like **Alt+Shift+Enter** and **Alt+Enter**, these always create a blank line outside the grid, even beside an empty paragraph. Use the arrow keys to reach existing text.

Repeated **↑** or **↓** presses try to keep your horizontal position. On a short line, the cursor goes as far as the text allows, then returns to the desired position on the next line with enough room. Arrow keys alone never enlarge the grid. **Shift+arrow keys** still select text.

To jump to the end of the note from inside a table, hold **Ctrl** and tap **End** twice. You can pause between taps. Holding down **End** stops at the end of the table. **Ctrl+Home** works the same way in reverse.

**Enter** and **Tab** place the cursor before existing content so you can type without replacing it. The same rules apply to single rows, single columns, and **1 × 1** tables. In a list inside a cell, table navigation takes priority over continuing the list. Normal list and indent commands still apply outside tables. Input methods (IMEs), form fields, and open link suggestions keep their own keyboard behavior.

### Lists in a cell

At the end of an item with text, press **Shift+Enter** to suggest the next bullet, number, or task box. The lighter marker follows the list style in that cell. Numbering in other cells is independent.

- **Type, paste text, or click the marker** to accept it. A new task starts unchecked.
- Use **Alt+→** to suggest a subitem or **Alt+←** to go back one level. The preview follows the change.
- Press **Esc**, **Backspace** at the start of the line, or **Shift+Enter** again on an empty suggestion to dismiss the marker and keep the indent.
- To continue the same item, press **Ctrl+Shift+Enter** at the end of the text. In the middle, **Shift+Enter** already makes a simple line break.

**Tab** and **Enter** still move between cells. Leaving a cell with an empty suggestion keeps the break and drops the suggested marker. **Ctrl+Enter** still inserts a table row.

### Indentation in a cell

To build an outline in one cell, use **Shift+Enter** for each new line. **Alt+→** increases the indent and **Alt+←** decreases it. **Increase indent** and **Decrease indent** are also in the right-click menu and **Table options**. The formatting toolbar shows the cell shortcuts while the cursor is inside.

1. Type **Constitutional law**.
2. Press **Shift+Enter**, then **Alt+→**. Type **Fundamental rights**.
3. Repeat both shortcuts and type **Individual rights**.
4. Press just **Shift+Enter** and type **Collective rights** at the same level.
5. Press **Shift+Enter**, then **Alt+←**. Type **Organization of the state** at the same level as **Fundamental rights**.

You can also change indentation after typing. Indenting a line gives it its own paragraph. In a list, indenting a continuation creates a subitem. **Ctrl+Z** reverses the change and restores the line break in one step. **Tab** and **Shift+Tab** still take you to the next and previous cells.

Automatically sized columns can grow with content and indentation up to the width limit. Manually set widths stay fixed. In narrow cells, the editor reduces the visible space between levels. Widen the column and the spacing grows again. The indent levels saved in the note stay the same.

### Cell alignment

To center just the headings, select the first row with the arrow on the left edge and press **Ctrl+Shift+E**. To align values on the right, select a column from its top edge and press **Ctrl+Shift+R**. That selection includes the column heading, so apply the heading alignment last if you want it centered.

The formatting toolbar, **Table options**, and the right-click menu offer **Align left** (**Ctrl+Shift+L**), **Center** (**Ctrl+Shift+E**), **Align right** (**Ctrl+Shift+R**), and **Default**. The control's label tells you what will move.

| Control | What changes |
| --- | --- |
| **Cell** | With just the cursor in a cell, all its paragraphs and lists follow the same alignment. This works for an empty cell too. |
| **Cells** | Only the selected cells, including rows and columns combined with **Ctrl**. The upper-left corner selects the whole table. |
| **List** | Select part of one item to move just that list and its subitems. Other blocks in the cell stay in place. |
| **Text** | Paragraphs containing selected text and entire lists touched by the selection. Lines separated by a simple line break still belong to one paragraph. |

When you center or right-align a list, markers and task boxes move with the text. Items at each level share a left margin. The widest line determines the list's width up to the cell boundary. Text wraps in narrow columns.

For example, to keep a heading on the left and center the list below it, select a word in any item and press **Ctrl+Shift+E**. If you leave the cursor in the item without selecting text, the heading will be centered too.

**Default** removes a cell's manual alignment. With text selected, it makes the affected paragraphs and lists follow the cell again. No button appears selected when alignments differ. **Justify paragraph** remains available for text. **Ctrl+Z** undoes formatting across all affected cells in one step.

When you insert a data row beside a header, each new cell takes its alignment from the nearest data cell in the same column. With only a header, the new row uses the default.

**Align top**, **Center vertically**, and **Align bottom** position all blocks in the cell together. Vertical and horizontal alignment are independent. For example, to place values in the bottom-right corner, select a column and choose **Align right** and **Align bottom**. Try a row taller than its contents to see the difference. Vertical alignment always affects the whole cell, even with only some text selected.

### Group cells visually

To span several columns with a heading, type it in one cell and leave the adjacent cells empty. Select the consecutive cells, right-click, and choose **Group visually**. You can also group cells vertically in a column or start with all cells empty.

The heading centers across the full group, even with unequal column widths. Each cell keeps its position, color, and size. While editing, you see dotted dividers and the text returns to its original cell. It centers again when you leave. To remove the group, choose **Ungroup visually** in any member cell.

Filling a second cell or pasting a nested table automatically ungroups the cells and keeps the data. **Ctrl+Z** undoes the edit and restores the group. Nested tables, media, and existing merged cells can't form a grouped heading.

### Borders, orientation, and colors

Choose **Borders and orientation…** from the cell menu to rotate text **90°** or **270°**. Choose **Horizontal** to reset it. To make a heading along one side, rotate the text and use **Group visually** down the column.

Under **Borders**, show all borders, only outside, inside, horizontal, or vertical borders, or hide them all. Under **Customize**, check individual borders to show them. Adjacent cells share the line between them. **Keep current** preserves borders when you rotate text.

Under **Table background…**, choose a scope in **Apply to** and click a preset color to fill the selection, row, or column immediately. For another color, adjust **Primary color** and click **Apply**. **Remove color** clears the background for the same scope.

### Links and nested tables

To link to another table, choose **Copy table link** in that table's menu. Paste into a cell or anywhere in a note in the same library. The link shows the table number and note name. Edit its text to change the label. **Ctrl+click** or choose **Go to linked table** to reach it, even inside a collapsed section. The link doesn't embed or expand the table. The label keeps the number from the time of copying. The destination has its own ID.

Pasting content from another app preserves existing nested tables. To put a copied spreadsheet inside a cell, position the cursor there and choose **Paste table → Paste as nested table**. This adds the table after the current contents. **Ctrl+V** distributes the spreadsheet data across the destination grid instead.

### Select text in a cell

**Ctrl+T** treats each paragraph or segment separated by **Shift+Enter** as one line. Wrapping caused by column width doesn't start a new line for this shortcut. From the middle of a list, the first press selects the current line. The second selects every line above and below it in the cell, regardless of indent.

The next press selects the cell in the grid. In a single-line cell, the second press already selects the cell. An empty cell takes just one press. **Ctrl+Z** goes back one step at a time. To start with the cell and then select the column, press **Ctrl+Shift+T**. With cells selected, **Ctrl+C** copies their contents and **Copy selection as table** includes the grid.

## Insert rows and columns with the mouse

Hover over a table or place the cursor in a cell to reveal two **+** buttons. The vertical one on the right adds columns and the horizontal one below adds rows. In a wide table, scroll all the way to the right to reach the column button. Right-click either **+** to see its three actions and their shortcuts.

| Gesture | **+** on the right | **+** below |
| --- | --- | --- |
| Click | Add a column at the end | Add a row at the end |
| **Shift+click** | Insert to the right of the active cell | Insert below the active cell |
| **Alt+click** | Insert to the left of the active cell | Insert above the active cell |

The cell containing the cursor is the reference, wherever you click along the button. A text selection within one cell also works. If it's a merged cell, insertion respects its full span. The cursor moves to the new cell in the same row or column.

Without a reference cell in this table, the buttons appear only when you hover over the grid. The relative positions stay visible in the menu but are disabled. A click adds to the end, even with **Shift** or **Alt**. If the cursor was outside the table, the first new cell gets focus.

The buttons fade in and out unless you've enabled reduced motion on your system. To hide them, clear **Show buttons for adding rows and columns** under **Tools → Preferences**. Keyboard shortcuts and cell menus remain available.

Right-click the reference cell or press **Shift+F10**. The menu groups actions for rows, columns, duplication, deletion, and leaving the table. Shortcuts appear beside the actions. If the system reserves a shortcut, use the menu or **Table options** on the toolbar.

To add several at once, choose **Insert rows…** or **Insert columns…**. Enter a positive whole number and choose a position relative to the cell or at the end of the table. The dialog starts with one row below or one column to the right, with **Keep reference row height** or **Keep reference column width** checked. The button shows the quantity. **Ctrl+Z** undoes the batch and **Ctrl+Shift+Z** redoes it. Canceling leaves the grid unchanged.

### How new rows and columns get their size

- Inserting near a cell uses that cell's row or column as the reference. Appending uses the last row or column. The entire batch uses the same original reference. Shortcuts, **+** buttons, and menus use the [same insertion command](../src/editor/table-structure.ts).
- An explicit 64 px minimum height produces rows with that minimum. A row that's tall only because it holds six lines of text produces empty, automatically sized rows. The same distinction applies to widths. Clear the option to keep the reference size if you want the editor default.
- **Duplicate row** and **Duplicate column** also copy content and formatting. Ordinary insertions create empty cells. A row added below a header is a data row.
- Existing cells keep their saved dimensions. Automatic widths follow the content. An indented table can still shrink to fit the note or scroll horizontally. Neither this temporary adjustment nor zoom changes the saved reference size.
- Tables can have up to [200 rows, 50 columns, and 4,000 grid positions](../src/shared/table.ts). All three limits apply at once. Even at a limit, **Alt+Enter** lets you leave the table.

## Select and resize

**Select rows or columns from the edges.** Move the pointer just above a column for a **↓** arrow or just left of a row for a **→** arrow. The arrow follows the pointer along the outside of the table, even for wide columns and tall rows. Click when the arrow appears to select the whole column or row. Drag along the edge to include neighbors.

Click the arrow again to deselect a single row or column. If you've selected several, one click keeps only the row or column you clicked. **Ctrl+click** adds or removes one while keeping the rest.

**Select alternating rows or columns.** Double-click an arrow to select every other row or column in both directions. In a five-column table, double-clicking **C** selects **A, C, and E**. Double-click **C** again to keep only that column. Starting on a data row leaves the header out. **Ctrl+click** its arrow to include it.

To combine two groups, double-click a row arrow and then **Ctrl+double-click** a column arrow. This keeps the rows and adds alternating columns. If you've selected only some of those columns, it completes the set. Once the set is complete, repeat **Ctrl+double-click** to remove those columns. The other rows and columns remain selected, including their intersections.

**Drag across cells.** Dragging within a cell selects text. As you enter another cell, the first divider you cross determines what you'll select until you release the mouse. Drag up or down for whole rows and left or right for whole columns. The starting cell stays in the selection. For example, dragging from **B3** to **B5** selects rows 3 through 5. Moving back to **B4** drops row 5.

**Select a range or pattern.** Use **Shift+click** for a rectangle. For a series, open **Select rows or columns…** and choose which to select. **All** includes the header. Alternating from the first or second row starts counting at the first data row, with the option to include the header. You can also choose **Every N** starting at a given position or enter a range like `1, 4–6, 9`. Check the count before applying.

**Combine selections.** Use **Ctrl+click** on arrows to combine rows and columns from the same table. Repeat to remove one. An intersection stays selected as long as its row or column is selected. For example, select rows 1 and 3 and column B. Removing row 1 leaves B1 selected. If you then remove column B, all of row 3 remains selected, including B3.

You can also start with **Ctrl+T**, **Ctrl+Shift+T**, or a rectangle selected with **Shift+click**. Once cells, rows, or columns are highlighted in the grid, hold **Ctrl** and click, drag, or double-click the arrows to add more rows and columns.

For example, select B2 with **Ctrl+Shift+T**, then **Ctrl+click** the arrow for row 4. You now have B2 and all of row 4. If you add column B and then remove it, B2 stays selected because you chose it separately. Removing the last full row or column brings back the original cell selection.

- **Ctrl+drag** from an arrow adds a range. **Shift+click** on an arrow extends the selection from the first row or column chosen on that axis.
- **Ctrl+click** inside a cell adjusts the selection along the last axis used. **Esc** returns to a single cell.
- Right-click inside the selection to act on the whole group. Insertion and duplication always use the cell you clicked as the reference.

**Invert a selection.** Right-click a selected cell and choose **Invert selection**, or press **Ctrl+I**. Every cell in the table, including the header, switches between selected and unselected. A merged cell switches as a unit. Content and structure stay intact.

For example, select row 2 and column B in a 3 × 3 table. After inversion, only **A1, C1, A3, and C3** are selected. Invert again to recover the row and column. If all cells were selected, inversion clears the selection. Use **Ctrl+Z** to bring it back.

To change this shortcut, open **Tools → Keyboard shortcuts** and look for **Invert selection**. When editing text inside or outside a table, **Ctrl+I** remains the default shortcut for **Italic**.

**Undo selection changes.** **Ctrl+Z** undoes the last selection or deselection. A double-click or an entire drag counts as one step. **Ctrl+Y** and **Ctrl+Shift+Z** redo steps. This also works for keyboard selection and the order in which you pick multiple tables. The editor remembers up to 100 selection steps while the note's contents stay the same. Once you edit the note, **Ctrl+Z** undoes the edit.

**Resize rows and columns.** Automatic columns start at 128 px when space allows. They grow only when text reaches the inner margin, up to 384 px or the space available in the note. Text wraps, even within long words. Widening the column lets text fit on one line again. Only **Shift+Enter** inserts an actual line break as you type.

Deleting letters while editing leaves the column at its current width. The editor measures the contents again when you reopen the note or the available space changes. A pasted table with a specified overall width keeps that reference.

Drag a cell's right edge to adjust column width or the bottom edge to adjust minimum row height. If the divider belongs to a selected group, each size changes by the same amount. Outside the group, the drag affects only that divider.

For example, with columns 80, 120, and 200 px wide, select the first and third and drag 20 px to the right. The widths become 100, 120, and 220 px. The group stops when any size reaches its limit. For a uniform size or automatic sizing, choose **More table actions → Resize…**. Manual sizes start at 36 px per column and 20 px per row, up to 4,096 px. Content can require more height.

**Move the whole table.** Click the top-left corner, bottom edge, or right edge, or choose **Select table** to select the table as an object. **Tab** and **Shift+Tab** now change its indent. **Alt+↑/↓** moves the table in the note. Click a cell to resume editing.

To [move the table with the mouse](lists.md#move-blocks-with-the-mouse), hover over the grid and drag the four-arrow handle beside **Copy entire table**. Even with a tall table, a short drag can move it down one line. The indent leaves room for the columns. When you release the mouse, the selection outline follows the grid. A partial cell selection hides the handle.

### Match sizes and restore automatic sizing

Right-click the reference cell or place the cursor there and press **Shift+F10**. The menu shows the size in pixels before note zoom. Click a command to apply it immediately.

- **Use this width for all columns** copies the reference column's width. If an indented table has shrunk to fit the note, a manually sized column keeps its saved width.
- **Use this height for all rows** applies the current height as a minimum. Rows can grow taller to fit text, lists, or images.
- **Restore automatic table size** clears column widths, imported overall width, and manually set heights throughout the table, even with a partial selection. The editor measures the contents again and releases space left after deleting text. Indentation, formatting, and merged cells stay intact.

To match only some columns, select at least two and right-click the one to use as the reference. Choose **Use this width for selected columns**. For rows, choose **Use this height for selected rows**. For example, with widths of 80, 120, and 200 px, select the first and third columns and use the third as the reference. The widths become 200, 120, and 200 px. Each column has the same width across all rows.

In a merged cell, the pointer indicates which column or row to use. With the keyboard, the first column or row in the merge is the reference. **Ctrl+Z** undoes each size change in one step.

## Merge tables

**Ctrl+click** the top-left corner of each table in the order you want. The bottom and right edges work too. A plain click is enough for the first table. Once you select a second table, numbers below the grids show the order. **Ctrl+click** again to remove a table. Adding it back puts it last.

Right-click any selected table or the selection indicator at the top of the note. **Shift+F10** opens the menu from the keyboard. Each action shows the resulting size in rows × columns.

- **Merge vertically** stacks the tables in selection order, aligned on the left. The table with the most columns sets the grid width. The others get empty cells on the right.
- **Merge side by side** places the tables from left to right, aligned at the top. The table with the most rows sets the grid height. The others get empty cells at the bottom.

If you select **C**, then **A**, then **B**, the result replaces **C** in the order **C, A, B**. Text between the tables and any tables you didn't choose stay in the note. You can also select a passage containing two or more complete tables. The merge then follows the direction of the selection and preserves the rest of the passage.

Cells keep their contents, formatting, and internal merges. All headers stay, even repeated ones. If two manual sizes apply to the same column or row, the larger wins. If one direction would exceed 200 rows, 50 columns, or 4,000 positions, the menu disables that direction.

**Esc** clears the selection. **Ctrl+Z** undoes the merge in one step and restores the original selection.

## Copy, edit, and delete

### Find cells by text

Choose **Edit → Find cells…** to search all tables in the note, including those in collapsed sections. This command is disabled when there are no tables. To start with one table, right-click a cell and choose **Find cells…**. Check the scope under **Search in**.

Fill in **Search text** and choose a **Match** option. With `Blue` as the query, **Contains text** finds `Blue`, `Light blue`, and `BLUE`. **Exact cell contents** finds `Blue` and `BLUE`. With **Match case** checked, the exact search finds only `Blue`.

Search is literal and accent-sensitive. It ignores leading and trailing spaces and treats consecutive spaces or line breaks as a single space. Each cell counts once even if merged or containing multiple matches. Text inside a nested table counts only toward that table's cells.

Check the count and preview of the first 30 cells. **Table 2 · R3 C1** means the first column of the third row in the second table. The action affects every match in the chosen scope, including those beyond the preview.

Choose an **Action** for the results.

- **Copy** puts each cell's full contents on the clipboard in reading order. Under **Copy as**, choose a table, column, row, or separate lines of text. Table format packs matches from the same source row together on the left, skips rows without matches, and pads shorter rows with empty cells on the right. **Ctrl+V** pastes the chosen format.
- **Clear contents** empties matching cells, including any images and nested tables. The grid and merged cells stay intact.
- **Delete rows** and **Delete columns** also remove data in the other cells of those rows or columns, even off screen. A merged cell affects every row or column it spans. Deleting all rows or all columns removes the whole table.

To clear or delete, click **Review changes**. **Confirm changes** always opens for these operations, even with deletion confirmation turned off in preferences. Before deleting rows or columns, check their numbers for each table and the count of other cells with data you'll lose. The dialog shows sample values and warns you if an entire table will be removed.

**Cancel** takes you back to the search with the query filled in. After confirmation, **Ctrl+Z** undoes the change across all tables at once.

### Copy cell contents

With the cursor in a cell, **Ctrl+C** or **Copy cell contents** copies all its paragraphs. If you select text, **Ctrl+C** or **Copy selection** copies only the selection.

With one or more cells selected, **Ctrl+C** or **Copy contents of cells** reads each row from left to right, top to bottom. It skips empty cells and copies each merged cell once. If all cells are empty, **Ctrl+C** leaves the clipboard untouched.

When you paste with **Ctrl+V** in a note, each cell's blocks follow those of the previous cell, without the grid. Lists keep their hierarchy, indents, markers, and task boxes. Line breaks and formatting carry over too. To keep the indents but remove bullets, numbers, and task boxes, right-click and choose **Copy contents without markers**.

### Copy and paste the grid

**Copy selection as table** puts both an HTML grid and tab-separated text on the clipboard. Nonadjacent rows stack together and nonadjacent columns sit side by side in their original order. When combining rows and columns, positions outside the selection stay empty. **Ctrl+X** cuts the selected cells with their grid and empties those cells in the original.

**Copy entire table** appears alongside the other copy and paste commands in the right-click menu. You can also hover over the table for half a second and click the two-page icon above the upper-right corner. It follows the visible part of the table as you scroll horizontally and briefly displays a ✓ after copying.

Click the upper-left corner or choose **Select table** to select the table as an object. **Ctrl+C** then copies the entire grid. With several numbered tables, the copy follows selection order and keeps the grids separate.

At the destination, **Ctrl+V** keeps the grid. Right-click or press **Shift+F10** and open **Paste table** for more options. The first option, **Paste as table**, is always the default. For text aligned with spaces, as in some PDFs, review the contents and dimensions before inserting. **Convert text to table…** lets you enter the text by hand.

To gather the cells into a single column or row, choose **Paste as column** or **Paste as row**. ArvoTsuki follows reading order, skips empty cells, and preserves content formatting. A column holds up to 200 cells and a row up to 50. You can reorient results from **Find cells…** this way without repeating the search.

To keep only the text, place the cursor in the note or inside one cell. The conversions are unavailable while a group of cells is selected.

| Option | Result |
| --- | --- |
| **Separate with tabs** or **Separate with em dashes** | One paragraph per table row, with a tab or a spaced em dash between fields. |
| **One cell per line** | One paragraph per cell, with a blank line between table rows. Results copied as a grid through **Find cells…** retain their formatting and appear one below the other without blank lines. |
| **Hierarchical list** | The first column of each data row becomes a list item and the rest become subitems. |
| **Use header as label** | Each field gets its heading in bold, as in **Name:** Ana. Missing headings become **Column 1**, **Column 2**, and so on. |
| **Customize…** | Preview different separators and read the table by row or column. You can include the header, skip empty cells, and keep text formatting. |

ArvoTsuki remembers the settings under **Customize…** when you confirm the paste. Canceling keeps your previous choices. Conversions leave the clipboard unchanged. **Ctrl+Z** undoes the paste in one step.

### Create a copy below the table

Select the cells to copy. To copy the ones you left out, choose **Invert selection** or press **Ctrl+I**. Right-click a highlighted cell and choose **Create table from selection…**.

Under **Grid size**, choose how the cells should be arranged.

| Option | Result |
| --- | --- |
| **Fit copied cells** | Include only rows and columns in the selection. Keep cells aligned and leave gaps empty. |
| **Pack left** | Place selected cells together on the left of each row in their original order. Omit rows without selections and pad shorter rows with empty cells on the right. |
| **Keep all rows and columns** | Keep each selected cell in its original position and leave the rest empty. |

For example, start with four rows, `A B C`, `D E F`, `G H I`, and `J K L`. Select **E** and the entire last row. Press **Ctrl+I** to select the remaining cells and open **Create table from selection…**. In this preview, each dot represents an empty cell.

| Fit copied cells | Pack left | Keep all rows and columns |
| --- | --- | --- |
| `A B C` | `A B C` | `A B C` |
| `D · F` | `D F ·` | `D · F` |
| `G H I` | `G H I` | `G H I` |
| | | `· · ·` |

With **Fit copied cells** or **Pack left**, increase **Rows** or **Columns** to leave room below or to the right. Only **Fit copied cells** offers **Repeat header** when the selection excludes the header. **Keep widths and heights** starts checked. Where several widths would apply to a single column, ArvoTsuki uses the largest. Clear the checkbox to fit sizes to content.

A merged cell contributes its contents only once. When packing left, a vertical merge continues only through rows where it stays in the same column. Check the preview and dimensions, then click **Create table**. The copy is independent and the original stays intact. **Ctrl+Z** undoes creation in one step.

### Convert to a regular grid and subdivide cells

Older tables and tables pasted from other apps keep their merged cells when you open the note. To undo one merge, right-click the cell and choose **More table actions → Unmerge cell**.

To undo all merges in that table, choose **More table actions → Convert to regular grid…**. Check the dimensions, merged cell count, and preview. Click **Convert** to give each grid position its own cell. The contents of a merge stay in its top-left cell and the other positions become empty. Colors, dimensions, formatting, and nested tables stay intact.

Under **More table actions → Subdivide…**, choose how many parts to make per cell in a rectangular selection or check **Apply to entire table**. The new rows and columns span the full grid. For example, subdividing one cell into 2 × 2 parts in a 3 × 3 grid produces a 4 × 4 grid. Contents stay at the top left of each original cell, with the extra positions empty. Subdividing also undoes any remaining merges.

**Ctrl+Z** undoes the conversion or subdivision in one step.

### Edit and delete

Under **More table actions**, you can edit cells together, sort, or split the table.

- **Edit cells…** shows the cell count and lets you fill the cells with the same text, format them, or clear their contents. For alternating colors and checkerboard patterns, use **Table background…** in the main menu.
- **Sort table…** sorts whole rows by text, number, or date. Use **+ Add criterion** to sort by document first and then by page number. Page 2 comes before page 10. You can keep the first row at the top. Tied rows retain their order.
- **Split table here…** starts a second table at the specified row. The widths stay the same and you can repeat the header.

**Delete row**, **Delete column**, and **Delete table** ask for confirmation when there's content, including images, tasks without text, and headers. Spaces or empty line breaks alone don't trigger a prompt. Adjust this under **Tools → Preferences → Deletion confirmation**. **Ctrl+Z** restores the structure and contents in one step. After a deletion without a prompt, the footer also offers **Undo** for a few seconds.

With cells selected, **Delete** or **Clear cell contents** empties them without making a copy or changing the clipboard. Rows, columns, and merges stay in place. Use **Ctrl+Z** to restore the contents in one step.

With the table selected as an object, **Delete** and **Backspace** request removal of the table. To empty it and keep the structure, choose **Clear cell contents** from the menu. To remove the last row or column, use **Delete table**.

If you delete a passage containing complete tables and media, each table and all its cell contents count as one item. If any protection applies, you get one prompt for the entire selection. When removing only an image from a cell, the media and document preference applies.

## Behavior and limits

- **Alt+Enter** adds a paragraph outside the grid and **Ctrl+Enter** adds a row inside it. **Tab** follows reading order even on the first row. Use the column insertion commands to add columns.
- Start a drag on an internal divider to resize, or inside a cell to select. The two **+** buttons outside the grid are still available for adding rows and columns.
- **Tab** visits each merged cell once. Insertion respects the full span of a merged cell. If a merge covers the destination, the editor looks for an editable position in the new row or column. Incompatible operations are disabled or leave the grid unchanged and display a warning. For example, sorting requires you to undo vertical merges, and splitting a table can't cut across a cell.
- You can combine rows and columns from the same grid. To copy or merge several tables, hold **Ctrl** and click the upper-left corner of each one.
