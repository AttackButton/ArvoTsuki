# ArvoTsuki plugins

[Português (Brasil)](plugins.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

This guide covers the current plugin API. See the [roadmap](../ROADMAP.md) for upcoming work.

With a note open, press **Ctrl+P** to open the [command palette](manual.md#command-palette). Choose **Plugins** to see commands from active plugins. At the confirmation step, **Back** keeps your filter and search.

Try selecting a sentence, pressing **Ctrl+Shift+P**, and searching for **Count words and characters**. Press **Enter**. Without a selection, **Reading statistics** counts the whole note. It also displays the count in the status bar. In **Tools → Preferences → Plugins**, open **Commands and settings** on its card to add reading time and set your speed in words per minute.

**Quick templates** inserts the date and time or a meeting agenda with your team’s name. Place the cursor in a note, open **Tools → Plugin commands…**, and search for “agenda”. Use **↑** and **↓** to choose, **Enter** to run, and **Esc** to leave. Change the shortcut in **Tools → Keyboard shortcuts**.

## Properties

The built-in **Properties** plugin is on by default. Open **Header** on the formatting toolbar or click **+ Add property** in the note. You can [edit fields and templates as plain text](page-date.md#properties-and-templates), search fields, and [insert links by property](tag-links.md#find-notes-by-header-field).

Click a [property glyph](page-date.md#choose-a-glyph-or-search-from-a-property) or right-click the row to change the symbol or find every note with that field or value.

Under **Tools → Preferences → Plugins → Properties**, you can hide custom fields, the [thumbnail and link selectors](header-media.md), or the bar for adding properties. Turning off the plugin closes the side reader, restores the basic header, and removes property filters. Turn it back on to recover fields, row order, and templates. Existing links continue to work. Only built-in plugins can add to the header.

## Calendar

The built-in **Calendar** plugin starts enabled with its panel collapsed. Click the icon beside the **Trash** to show or hide the month below your notebooks. Select a day to browse its notes, create a note for that date, or link the current note. Each note can have [one linked date](storage.md#calendar-dates). Turning off the plugin in **Tools → Preferences → Plugins** preserves these links.

Click the gear to start the week on Monday or Sunday, highlight weekends, and change how days with notes are marked. Turn off **Include notes by creation date** to see only explicit links.

Click the note count or the selected day to open **Notes for the day**. The list includes every notebook and distinguishes notes created that day from notes linked to it. Click a title to open the note, or **Ctrl+click** to open a new tab. **Link current note** replaces the previous date. To see it first, click **Go to linked date**. **Unlink current note** falls back to the creation date if that option is on.

With focus on a day, use the arrow keys to navigate, **Home** or **End** for the first or last day of the week, and **Page Up** or **Page Down** to change months. Hold **Shift** with the page keys to change years. **Enter** or **Space** opens the day’s notes. **Esc** closes an open menu or collapses the calendar.

## Install and test a local project

1. Open **Tools → Preferences → Plugins** and click **Install plugin…**.
2. Choose `manifest.json` from one of the examples below. For **Revisão de espaços**, keep `main.js` in the same folder.
3. Review the description and permissions. Enable the plugin, adjust the fields in **Commands and settings**, and click **Save**.
4. Open a note and press **Ctrl+Shift+P**. For edits, review the preview and confirm the change. Use **Ctrl+Z** to undo.

The sample projects supply their own command names in Portuguese.

| Project | Try it |
| --- | --- |
| [Fichamento de leitura](../exemplos/plugins/fichamento/manifest.json) | Set **Projeto padrão** (default project) in Preferences. Place the cursor in a note and choose **Inserir ficha de leitura** to insert a reading log. |
| [Revisão de espaços](../exemplos/plugins/revisao/manifest.json) and [its script](../exemplos/plugins/revisao/main.js) | Select a sentence with repeated spaces. Run **Contar espaços extras** to count them and **Ajustar espaços da seleção** to preview the replacement. |

**Installing, replacing, and removing plugins takes effect immediately**, even if you cancel Preferences. Enabling plugins and changing settings take effect when you click **Save**.

ArvoTsuki stores a copy in `plugins/` inside the current library. **Reload list** reads these copies again. To update a project, edit the originals, keep the `id`, increase the version, and install the manifest again. Review permissions and confirm the replacement. Each local installation starts disabled with default settings.

To stop using a plugin, disable it and save. To uninstall a local plugin, click **Remove** and confirm. Notes and original project files stay intact. Back up your projects separately. Automatic library backups exclude plugin packages.

## Build a plugin for API version 1

Copy one of the projects above, choose a different `id`, and give the commands descriptive names. The [TypeScript contract](../src/shared/plugins.ts) defines the manifest fields.

| Field | Rules |
| --- | --- |
| `apiVersion` and `version` | Use the number `1` and a project version such as `"1.0.0"`. |
| `id` | Use 2–64 characters starting with a letter. Allowed characters are `a-z`, `0-9`, and hyphens. The name `constructor` and the prefixes `arvotsuki-` and `notarium-` are reserved. Built-in plugins keep their previous IDs to preserve preferences. |
| `name`, `description`, and `author` | Name and author can each be up to 80 characters, description up to 300. Author is optional. |
| `permissions` | Request only what you need. Use `[]` for a command that just shows a message without reading the note. |
| `commands` | Include 1–16 entries with a unique `id`, a `name`, and, for templates, a `template`. |
| `settings` | Up to 16 optional settings with a unique `id`, a `label`, and a `default`. Use a boolean, a single line of text up to 256 characters, or an integer with inclusive `min` and `max`. |
| `main` | Set to `"main.js"` if any command needs JavaScript. |

**Templates** use `editor.write`. The `template` field accepts text, line breaks (`\n`), `{{date}}`, `{{time}}`, and values such as `{{settings.projeto}}`. Using `{{title}}` requires `note.read`, which also grants access to the open note’s text.

**Scripts** define a synchronous `run(input)` function in `main.js`. Each command without a `template` calls this function in a fresh QuickJS environment without access to files, the network, Node.js, or the app interface. If you use another language that compiles to JavaScript, bundle the code and dependencies into one script without `import`, `export`, or `require`.

The `input` object contains `command` (command ID), `now` (ISO 8601 date and time in UTC), and `settings` (values by ID). With `selection.read`, it also gets `selection`, an empty string when no selected text is available. With `note.read`, it receives `title` and `text`.

Return an object `{ type, text }` with nonempty plain text. The editor treats HTML and Markdown punctuation literally.

| `type` | Effect | Required permissions |
| --- | --- | --- |
| `message` | Shows the result. | None |
| `insertText` | Proposes inserting at the cursor with no selection. | `editor.write` |
| `replaceSelection` | Proposes replacing a continuous, uniformly formatted selection in one paragraph. | `selection.read` and `editor.write` |

## Limits

- Each library can hold up to 64 local plugins. Use regular UTF-8 files up to 64 KiB for the manifest and 256 KiB for `main.js`. An installed package can take up to 768 KiB.
- The script has 16 MiB of memory, a 512 KiB stack, and 500 ms of execution time. The entire call, including startup, has a three-second limit.
- JSON input can contain up to 1,048,576 UTF-16 code units and JSON output up to 262,144. The final text can contain up to 32,768 UTF-16 code units and 500 line breaks.

## TypeScript projects

Keep your existing multi-file project structure. Export a `run` function from the main module to generate the entry script. This example lives under `exemplos/plugins/` and uses ArvoTsuki’s types and the `selection.read` permission.

```ts
import type { PluginInput, PluginResult } from '../../../src/shared/plugins'

export function run({ selection }: PluginInput): PluginResult {
  const lines = selection?.split('\n').length || 0
  return { type: 'message', text: 'Selected lines: ' + lines }
}
```

For a file at `exemplos/plugins/lines/index.ts`, bundle it with the copy of esbuild installed in the repository. Run this from the ArvoTsuki root.

```sh
npx --no-install esbuild exemplos/plugins/lines/index.ts --bundle --platform=neutral --target=es2020 --format=iife --global-name=Project --footer:js="function run(input) { return Project.run(input) }" --outfile=exemplos/plugins/lines/main.js
```

Put a manifest like the [spacing example](../exemplos/plugins/revisao/manifest.json) beside `main.js`. Give it a new ID, one line-counting command, and only the selection read permission. Choose dependencies that work in plain JavaScript.

## Built-in extensions

The [registry](../src/plugins/registry.ts) brings together commands and settings for both kinds of plugin. Only built-in plugins can contribute React components to the status bar, [sidebar](../src/plugins/sidebar.tsx), and header. See `Status` in [Reading statistics](../src/plugins/bundled.tsx), `sidebar` in [Calendar](../src/plugins/calendar/plugin.ts), and `header` in [Properties](../src/plugins/properties/plugin.ts). The status bar component subscribes to editor events when mounted and unsubscribes when you change notes or disable the plugin.

Local plugins have no access to the sidebar or Calendar operations. They run only when you invoke them. Every script command receives the data allowed by the plugin’s manifest.
