# Your files, backups, and recovery

[Português (Brasil)](your-files.pt-BR.md) · [Your first note](getting-started.md) · [ArvoTsuki](../README.md) · [User manual](manual.md)

**To read your notes in another app**, use **File → Export notes…**. Keep the Markdown files and the `_resources` folder together so the attachment links work. If a note includes a PDF, the export contains the original file. Your highlights and comments stay in ArvoTsuki.

**To keep your library intact**, make a backup. It includes your notebook tree, local attachments, PDF annotations, version history, preferences, and Trash.

## Before you open RC3

**RC3 starts fresh.** It doesn’t search for or migrate older profiles. The default RC2 folders stay in place, usually `~/.config/folio-local/` on Linux or `%APPDATA%\folio-local\` on Windows. If you see the sample notes again, your old library may still be in that folder.

1. In RC2, [back up each library](#back-up-your-library). Keep the original folders and close the app.
2. [Start RC3 in a separate profile](getting-started.md#use-a-test-library). Choose an empty folder even if you’ve used a test profile before. The [new defaults](#where-your-notes-live) may already contain data, especially `%APPDATA%\ArvoTsuki\` on Windows.
3. To try your notes, [restore a full backup](#check-a-full-backup) as a new library. Check notes, attachments and PDF citations on the copy. **Links starting with `folio-local://` won’t open.** Restoring preserves the original addresses. In the copy, recreate the links you need. RC3 uses `arvotsuki://`.

## Manage libraries

Click the library name at the bottom of **Notebooks** or open **File → Libraries**. Select a name to switch. ArvoTsuki saves your edits first. Your local profile remembers the list and the last library you opened.

- **New library…** creates an empty library in a subfolder named after it. The default location is `libraries/` in your profile’s data directory. Use **Choose another folder** to pick a different parent folder.
- **Open library…** adds an existing ArvoTsuki library. Choose the folder containing `library.sqlite`. Only open libraries you trust. Linked media can access the internet and scheduled backups can resume.
- **Restore backup…** [opens a dated backup as a new library](#check-a-full-backup).
- **Manage libraries…** lets you open the folder in your file manager or rename a library in the list. **Remove from list** leaves the files on disk. The original and current libraries always stay on the list.

If the last library is unavailable at startup, ArvoTsuki opens the original and displays a warning. Reconnect the drive and select the library again.

The `--importar-arvore` command imports into the last library selected in the profile. Close ArvoTsuki first. If that library is unavailable, the import stops.

## Back up your library

Set up backups separately for each library. Only the open library runs scheduled backups. Wait for a backup to finish before switching.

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

**To reuse your settings in another library**, look for `arvotsuki-settings.json` next to `library.sqlite` in any new dated backup. You can also choose **Tools → Preferences → Export settings…** and save a copy outside your libraries and existing backups. The export includes changes you’ve made in the panel, even if you haven’t applied them yet.

1. Open the destination library and choose **Tools → Preferences → Import settings…**. Select the JSON file.
2. Check the groups you want to bring over. **External connections** and **Deletion and history** are unchecked by default.
3. Click **Review changes**. You can still edit the settings before clicking **Save**, or click **Cancel** to discard the draft. A change of interface language takes effect when you reopen ArvoTsuki.

The file contains personal preferences, including settings for built-in plugins. It leaves out notes, open tabs, note and notebook IDs, and backup paths. External plugins keep their settings. If an OCR language is missing, ArvoTsuki keeps your current OCR languages without downloading anything.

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

Each library keeps Markdown notes in `pages/`, local attachments in `assets/` and notebook structure in `library.sqlite`. Preferences stay with the library. You can choose a different folder for each [additional library](#manage-libraries).

| System | Default folder for the original library |
| --- | --- |
| Linux | `~/.local/share/arvotsuki/libraries/original/` |
| Windows | `%APPDATA%\ArvoTsuki\` |

On Linux, an absolute path in `XDG_DATA_HOME` replaces `~/.local/share`. Data, configuration, session state and cache live in separate directories. Copying only `~/.config` leaves your notes out.

The installed app and source build use the same paths. When you set [`ARVOTSUKI_DATA_DIR`](storage.md#profile-locations), the original library lives at the root of that folder. To use a library stored elsewhere, [open the folder containing `library.sqlite`](#manage-libraries).

## Privacy and network access

ArvoTsuki uses your operating system account. It doesn’t encrypt your notes or backups. Anyone with read access to the [library](#where-your-notes-live) or [backup folder](#back-up-your-library) can read your notes. If you choose a folder that another service syncs, that service can copy the files to other devices or the cloud.

Search and text recognition (OCR) run on your computer. ArvoTsuki doesn’t upload your images or PDFs for recognition. English and Portuguese are built in. When you add another OCR language, ArvoTsuki downloads the language files from jsDelivr.

Opening a note can load images from the web. For example, a YouTube card can fetch its thumbnail before you press Play. Embedded websites and online media also contact their providers when they load.

## Check a full backup

**Last full backup** shows the most recent completed copy. Skip unfinished folders with names that start with `.arvotsuki-partial-`.

1. Choose **File → Restore backup…**. Select the dated folder containing `library.sqlite`, `pages/`, `assets/`, and `trash/`. For **Book club**, choose a backup you made after saving the note and its image.
2. Check the date, folder, and counts. To leave the preview without creating a library or changing your notes, click **Cancel** or press **Esc**.
3. To restore a copy, leave **Entire library** selected. Give the new library a name and check the destination below it.
4. Only proceed if you know where the backup came from. Saved tabs may load content from the web. Check **I trust the source of this backup** and click **Restore and open**.
5. Open **Book club** and check the image. Try a link to another note, a PDF annotation, and an item in Trash. To return to your previous library, click the library name at the bottom of **Notebooks**.

Restoring creates an independent library under `libraries/` in your profile’s data directory. It keeps the note names, links, and Trash from that date. You can restore the same backup twice under different names. The original backup and your more recent work stay in place. Set up automatic backups separately for the restored library.

If you only want preferences, select **Settings only → Review settings**. Choose which groups to bring into your current library, click **Review changes**, then **Save**. Older backups may lack the separate settings file.

Use **Import notes…** for exported Markdown, HTML, or text files. If you select a dated backup folder or its `pages/` subfolder in **Import notes…** or **Libraries → Open library…**, the restore preview shows the dated folder and the totals for the entire backup. Selecting `trash/` during import also opens this preview. You can still import individual files from an ordinary folder named `pages` outside a library or backup.

See [automatic library backups](manual.md#automatic-library-backups) for scheduling and [how restoration works](storage.md#restoring-a-library) for details about the checks ArvoTsuki runs.
