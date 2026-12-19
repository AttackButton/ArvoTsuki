# Languages in ArvoTsuki

[Português (Brasil)](languages.pt-BR.md) · [User manual](manual.md) · [All guides](README.md)

## Change the interface language

Open **Tools → Preferences** and choose **Interface language** near the top. Each language is listed in its own language. Click **Save**, finish any edits, and reopen ArvoTsuki for the change to take effect. In any language, you can find this setting in the command palette by typing `idioma`, `language`, `语言`, `भाषा`, `言語`, or `日本語`.

| Language | Where to find the setting | Offline help |
| --- | --- | --- |
| English | Tools → Preferences → Interface language | Quick guide |
| Português (Brasil) | Ferramentas → Preferências → Idioma da interface | Guia rápido |
| 简体中文 | 工具 → 偏好设置 → 界面语言 | 快速指南 |
| हिन्दी | उपकरण → प्राथमिकताएँ → इंटरफ़ेस की भाषा | त्वरित गाइड |
| Español | Herramientas → Preferencias → Idioma de la interfaz | Guía rápida |
| 日本語 | ツール → 設定 → 表示言語 | クイックガイド |

**Tools → Quick guide** covers the first steps and includes a shortcut to the language setting. The [About dialog](manual.md#check-your-version) shows the version and credits in the interface language. The full license texts are in English. Both help and licenses work offline.

## Libraries and content

A new profile uses the system language when there’s a matching translation. Libraries created with the [library switcher](manual.md#switch-libraries) start in the current interface language and remember their own selection. The app’s source language is Brazilian Portuguese. Older libraries without a saved preference use it too. Simplified Chinese is available as `zh-Hans`. If your system uses Traditional Chinese, you can select Simplified Chinese manually.

For Chinese and Japanese, the word counter detects boundaries even in sentences without spaces. Counts are estimates and can vary with segmentation.

Only the original library in a profile gets sample notes. Libraries created through the switcher start empty. Changing languages preserves text, edits, names, links, and deletions. Built-in templates follow the current language. Personal templates and content already inserted into notes stay as saved.

New libraries start with a matching region for [date formatting](page-date.md). You can then choose a different region independently of the interface language. The language setting leaves Tesseract models, shortcuts, formulas, Markdown syntax, custom field names, and template directives unchanged. External plugins can supply their own strings.

## Add a language

Use a BCP 47 tag for the language code. Translation runs in the application core, so startup, recovery, and storage messages work even with all plugins off.

1. Register the code and native name in [languages.ts](../src/i18n/languages.ts). For languages with regional or script variants, specify which locales should select the translation in a new library.
2. Add a UTF-8 JSON file named for the language code in each folder under [src/i18n](../src/i18n). Use the English catalogs as a checklist. Keep the original message keys in Portuguese, including punctuation, and translate the values. The `examples` catalog uses its own keys, such as `start`. Keep those intact too.
3. Import and register the catalogs in [index.ts](../src/i18n/index.ts). Each message belongs to one folder. Use `app` for navigation and preferences, `tools` for tools and dialogs, `editor` for editing and plugins, and `system` for library operations and Electron messages. Shared messages can be used throughout the app.
4. Translate the notebook in `examples` and register it in [example.ts](../electron/example.ts). Keep `{app}`, `{listLink}`, the Markdown structure, and the note IDs. Set the initial date region in [storage.ts](../electron/storage.ts) and check supported formats in [page-date.ts](../src/shared/page-date.ts).
5. Add cases to [language.test.ts](../tests/language.test.ts) and [language.spec.ts](../tests/e2e/language.spec.ts). Run `npm test` and `npm run test:e2e`. On Linux and Windows, check offline installation, keyboard input, screen readers, fonts, long labels, search, and text composition.

### Write a message

- Use `{app}` for the [public name](branding.md), as in `t('Continuar no {app}')`. Keep the placeholder in translations. ArvoTsuki expands it in the interface and initial examples. User content stays literal.
- For fixed text, use `t('Nova nota')`. If word order varies by language, translate a complete sentence with numbered placeholders, such as `t('Abrir {0} novas abas?', count)`. Values are inserted once as text.
- To distinguish meanings, use a context key such as `pdf::Remover marcador`. Missing translations fall back to the Portuguese text without the prefix.
- For counts, `plural(n, '{0} minuto', '{0} minutos')` selects a form with `Intl.PluralRules`. The implementation currently uses two forms. Before adding a language that needs more, check its plural categories and extend the function and tests.
- Keep command IDs and settings values stable. Never use note content, filenames, URLs, or names chosen by users as translation keys.
- [translation-catalogs.test.ts](../tests/translation-catalogs.test.ts) compares translations and placeholders and checks literal calls. Review labels assembled at runtime and messages with variable values separately.

To test a first launch, point `FOLIO_LOCAL_DATA_DIR` to an empty temporary folder and set `FOLIO_LOCAL_LANGUAGE` to a code such as `es`. This sets the initial language and takes precedence over the older `ARVOTSUKI_LANGUAGE` and `NOTARIUM_LANGUAGE` variables, in that order. A library with a saved language keeps its preference.
