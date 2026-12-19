# Your files, backups, and recovery

[Português (Brasil)](your-files.pt-BR.md) · [Your first note](getting-started.md) · [ArvoTsuki](../README.md)

**To read your notes in another app**, use **File → Export notes…**. Keep the Markdown files and the `_resources` folder together so the attachment links work. If a note includes a PDF, the export contains the original file. Your highlights and comments stay in ArvoTsuki.

**To keep your library intact**, make a backup. It includes your notebook tree, local attachments, PDF annotations, version history, preferences, and Trash.

## Back up your library

Open **File → Library backup…** after your note shows **Saved**. You can also search for **backup** in **Tools → Preferences**. Click **Library backup…** above the reminders to open the same panel.

- **First backup?** Click **Choose folder…** and pick a private folder outside your library, preferably on another drive. The first backup starts as soon as you confirm the folder. Anyone with access to it can read your notes.
- **Automatic backups on?** Click **Back up now**. If you set up backups when you first opened ArvoTsuki, the first copy may predate your [Book club note](getting-started.md).
- **Turned backups off?** Under **Recent folders**, the last folder you used is already selected. Pick a folder and click **Turn on backups** to start a new copy, or use **Choose another folder…**.

Leave ArvoTsuki open until **Last full backup** shows the new date, time and folder. Use that folder to [check the backup](#check-a-full-backup).

Wait for the copy to finish before moving the folder or unplugging the drive. If the backup fails, check the drive and click **Try again**. To switch destinations, click **Choose another folder…**. A new backup starts as soon as you confirm the folder.

Click **Later** to dismiss the notice. If you leave ArvoTsuki open, it will try again one hour after the backup failed.

If the backup folder is unavailable when you open ArvoTsuki, check the path in the notice. If you moved the folder, click **Choose another folder…** and select its new location. If you unplugged the drive, reconnect it and click **Check again**. **Later** hides this notice until you reopen ArvoTsuki. The app keeps checking the folder in the background.

ArvoTsuki checks for changes every 24 hours while open. Use **Back up now** before a big edit or an upgrade.

In **Recent folders**, click **×** to remove one path or **Clear history** to remove all suggestions. Your backup files stay on disk. The active backup folder stays in use until you change it or turn off backups.

**Linked files need their own backup.** An amber chain means you’re using the original file. The backup saves its path. When prompted, choose **Copy to ArvoTsuki** to keep a copy in the library.

## Restore a deleted note

To practice, use **Book club** from the [first note guide](getting-started.md) or another note you can afford to lose. If the note is already in Trash, start at step 2.

1. Right-click the note in the sidebar. If you see **Delete permanently…**, stop here. Trash is turned off. Otherwise, choose **Move to trash…** and confirm if asked.
2. Open **Trash** at the bottom of the sidebar and click **Restore** next to the note.
3. Keep **Original location** for this exercise. If the original notebook is gone, choose another one. Click **Confirm restore**.

![Restoring the Book club note to its original notebook.](media/restore-modal.png)

Close Trash and open the restored note. In **Reading → Book club**, check that the question and image are both there.

If you permanently deleted a note, look for a [backup made before the deletion](#check-a-full-backup).

## Recover an edit

| What happened? | What to try |
| --- | --- |
| You saved over a passage. | Open **File → Version history…**, preview an earlier version and choose **Restore in new note**. |
| The app closed unexpectedly. | Check **File → Recover notes…** for a pending draft. Preview it and choose **Recover as new note**. |
| A save failed and your text is still visible. | Open **File → Emergency copy…**. Choose **Copy Markdown** or, if conversion failed, **Copy JSON**. Paste the contents into a text editor and save the file before closing ArvoTsuki. |

These copies reference existing attachments. They can’t bring back a missing file.

## Where your notes live

| System | Default folder for a new library |
| --- | --- |
| Linux | `~/.config/folio-local` or `$XDG_CONFIG_HOME/folio-local` if set |
| Windows | `%APPDATA%\folio-local` |

Older installations may still use a folder named `ArvoTsuki` or `Notarium`. Leave it in place when upgrading. If your previous build used another folder or link format, test a [copy of your backup](#check-a-full-backup) first. Check a few internal links before editing your main library. Each note has a Markdown file in `pages/`. Local attachments live in `assets/`. The `library.sqlite` catalog keeps track of names and notebook structure.

You can write, search and recognize text in local images offline. English and Portuguese OCR are built in. Downloading other languages, loading websites, playing online media and fetching YouTube thumbnails contact external services.

## Check a full backup

1. Choose a completed backup from the date you need. **Last full backup** shows the most recent folder. For **Book club**, use a copy made after you saved the note and its image. Skip any unfinished `.folio-local-partial-…` folders.
2. Close ArvoTsuki. **Duplicate that dated folder** in a separate location, including hidden files. Keep the backup and your current library untouched.
3. Open the duplicate in your file manager. You should see `library.sqlite` alongside `pages/` and `assets/`. If you see a list of dated folders, go one level deeper.

Replace the example path with the full path to the folder containing the duplicate’s `library.sqlite`.

After [building from source](../README.md#build-and-run), open a new terminal in the project folder.

**Linux**

```sh
FOLIO_LOCAL_DATA_DIR="/path/to/duplicate" npm start
```

**Windows (PowerShell)**

```powershell
$env:FOLIO_LOCAL_DATA_DIR = 'C:\path\to\duplicate'
npm start
```

Check that the notes match the backup date before making edits. Open a few attachments. If you see only the examples, close the app and double-check the path. An empty folder opens a new library.

Edits in this session go to the duplicate. Close the app and that terminal, then launch normally or [reopen your test library](getting-started.md#use-a-test-library).
