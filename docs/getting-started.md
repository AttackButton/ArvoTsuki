# Your first note

[Português (Brasil)](getting-started.pt-BR.md) · [Build and run](../README.md#build-and-run) · [Use a test library](#use-a-test-library)

Let’s save a question for your book club and find it again after you close the app.

A new library uses your system language if ArvoTsuki supports it. You can change it in **Tools → Preferences → Interface language**. Save and reopen the app to apply the change.

When you open a new library, ArvoTsuki asks where to [save backups](your-files.md#back-up-your-library). Click **Choose folder…**, pick a folder on another drive and click **Done**. To go straight to the editor, choose **Set up later**.

If you’d like to try the editor first, open **ArvoTsuki examples → Start here**. Hold **Ctrl** and click **Sample list**. You can check off a task or change a question in the reading guide.

## Make a reading notebook

1. Click an empty spot in the **Notebooks** sidebar. That way your new notebook sits alongside the examples.
2. Click **New notebook** (the folder with a plus sign). Enter `Reading` and click **Create**.
3. Select **Reading** and click **New note** (the page with a plus sign). Type `Book club` and press **Enter**.
4. Click in the note and type *Why does the narrator go back to the train station?*
5. Press **Enter** and drag a PNG or JPEG into the note. Try a photo of the book cover or `build/icon.png` from the project folder.

ArvoTsuki saves as you write. Wait for **Saved** in the bottom bar, then close the app.

## Find it again

1. Reopen [the same test library](#use-a-test-library) if you created one. Otherwise, launch ArvoTsuki as usual.
2. Press **Ctrl+F**. In the menu next to the search box, choose **Entire library** and type `train station`.
3. Click **Book club** under **Reading** in the results. Press **Esc** to close the search and check that your question and image are still there.

ArvoTsuki remembers whether you last chose **Current note** or **Entire library**. If you remember the title or notebook, you can also press **Ctrl+P** and type `Book club` or `Reading`.

[![The library search finds “train station” in Reading / Book club and shows the question in context.](media/result.png)](media/result.png)

[View the search result at full size](media/result.png)

Next, try [restoring the note from Trash](your-files.md#restore-a-deleted-note) or [making a full backup](your-files.md#back-up-your-library). You can also open **Tools → Quick guide** offline.

## Use a test library

Close ArvoTsuki first. The commands below create an `ArvoTsuki-test` folder in your home directory or reopen it if it already exists. The test library has its own language and backup settings.

### Running from source

Follow the [build requirements](../README.md#build-and-run). In the project folder, run `npm ci` and then `npm run build` once. Each time you open the test library, run the full command for your system in that folder.

**Linux**

```sh
FOLIO_LOCAL_DATA_DIR="$HOME/ArvoTsuki-test" npm start
```

On Linux the folder setting applies to this launch only. Repeat the whole command to reopen the test library. Running `npm start` by itself normally opens your usual library.

**Windows (PowerShell)**

```powershell
$env:FOLIO_LOCAL_DATA_DIR = Join-Path $HOME 'ArvoTsuki-test'
npm start
```

In PowerShell, repeat both lines in a new terminal. To go back to your usual library, close the app and that terminal, then launch ArvoTsuki as usual.

[Back to your first note](#your-first-note)
