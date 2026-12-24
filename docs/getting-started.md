# Your first note

[Português (Brasil)](getting-started.pt-BR.md) · [Build and run](../README.md#build-and-run) · [Use a test library](#use-a-test-library) · [User manual](manual.md)

Let’s save a question for your book club and find it again after you close the app.

**Already using RC2?** RC3 leaves older profiles in place without searching for them or migrating them. Links starting with `folio-local://` won’t open. [Keep the originals and make a backup](your-files.md#before-you-open-rc3). Start with a [separate test profile](#use-a-test-library).

When you first open ArvoTsuki with a new profile, it uses your system language if available. To change it, go to **Tools → Preferences → Interface language**, save and reopen the app.

On that first launch, ArvoTsuki asks where to [save backups](your-files.md#back-up-your-library). Click **Choose folder…**, pick a folder on another drive and click **Done**. To go straight to the editor, choose **Set up later**.

Your original library includes **ArvoTsuki examples → Start here**. Hold **Ctrl** and click **Sample list**. You can check off a task or change a question in the reading guide.

## Make a reading notebook

1. Click an empty spot in the **Notebooks** sidebar to create your notebook at the top level.
2. Click **New notebook** (the folder with a plus sign). Enter `Reading` and click **Create**.
3. Select **Reading** and click **New note** (the page with a plus sign). Type `Book club` and press **Enter**.
4. Click in the note and type *Why does the narrator go back to the train station?*
5. Press **Enter** and drag a PNG or JPEG into the note. Try a photo of the book cover or `build/icon.png` from the project folder.

ArvoTsuki saves as you write. Wait for **Saved** in the bottom bar, then close the app.

## Find it again

1. Reopen ArvoTsuki with the same [test profile](#use-a-test-library) if you created one. Otherwise, launch it as usual. Check the library name at the bottom of **Notebooks**.
2. Press **Ctrl+F**. In the menu next to the search box, choose **Entire library** and type `train station`.
3. Click **Book club** under **Reading** in the results. Press **Esc** to close the search and check that your question and image are still there.

ArvoTsuki remembers whether you last chose **Current note** or **Entire library**. If you remember the title or notebook, you can also press **Ctrl+P** and type `Book club` or `Reading`.

[![The library search finds “train station” in Reading / Book club and shows the question in context.](media/result.png)](media/result.png)

[View the search result at full size](media/result.png)

Next, try [restoring the note from Trash](your-files.md#restore-a-deleted-note) or [making a full backup](your-files.md#back-up-your-library). You can also open **Tools → Quick guide** offline.

## Use a test library

Close ArvoTsuki. By default, `npm run dev` and `npm start` use the same profile as the installed app. To try the app without opening your own notes, set `ARVOTSUKI_DATA_DIR` to a separate folder. On the first run, choose an empty folder or one that doesn’t exist yet. If you’ve used `ArvoTsuki-rc3-test` before, change the name in the commands.

### Linux and Windows downloads

[Check the download](../README.md#install-and-update). To use a separate profile, launch the app from a terminal with the command for your system.

**Linux.** Allow the AppImage to run as a program and open a terminal in its folder.

```sh
ARVOTSUKI_DATA_DIR="$HOME/ArvoTsuki-rc3-test" ./ArvoTsuki-0.22.0-rc.3.AppImage
```

**Windows.** Extract the whole ZIP and open PowerShell in the folder containing `ArvoTsuki.exe`.

```powershell
$env:ARVOTSUKI_DATA_DIR = Join-Path $HOME 'ArvoTsuki-rc3-test'
.\ArvoTsuki.exe
```

Repeat these commands to reopen your test profile. On Linux the setting applies to this launch only. On Windows close PowerShell when you’re done.

Your test profile keeps its own [list of libraries](your-files.md#manage-libraries). To start without the sample notes, click the library name at the bottom of **Notebooks** and choose **New library…**. Each library has its own [backup settings](your-files.md#back-up-your-library).

### Running from source

Follow the [build requirements](../README.md#build-and-run). In the project folder, run `npm ci` and then `npm run build` once. Each time you open the test profile, run the full command for your system in that folder.

**Linux**

```sh
ARVOTSUKI_DATA_DIR="$HOME/ArvoTsuki-rc3-test" npm start
```

On Linux the folder setting applies to this launch only. Repeat the whole command to reopen the test profile. Running `npm start` by itself normally opens the last library in your usual profile.

**Windows (PowerShell)**

```powershell
$env:ARVOTSUKI_DATA_DIR = Join-Path $HOME 'ArvoTsuki-rc3-test'
npm start
```

In PowerShell, repeat both lines in a new terminal. To go back to your usual profile, close the app and that terminal, then launch ArvoTsuki as usual.

[Back to your first note](#your-first-note)
