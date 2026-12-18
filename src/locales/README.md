# Translating Deskforgeon / 翻译

Every piece of text in the app lives in one JSON file per language in this folder. A file placed here is picked up automatically.
We maintain **English (`en.json`)** and **Simplified Chinese (`zh-CN.json`)** ourselves; every other language is maintained by people who speak it.

## Add a language

1. Copy `en.json` to `<code>.json`. The code is a [BCP 47](https://www.rfc-editor.org/info/bcp47) language tag: `de`, `ja`, `fr`, `pt-BR`, `zh-TW`.
2. Fill in `_meta.name` (the language's name in that language, e.g. `Deutsch`) and `_meta.english` (`German`).
3. Translate the values in `strings` and `cities`. Do not change the keys.
4. Run `npm run locales` and fix every line marked ✗. Then open a pull request.

## Rules the check enforces

- Keep every `{placeholder}` exactly as in English. You may move it within the sentence. `{n}`, `{s}`, `{t}` are filled in by the app.
- No keys that English does not have; values must be non-empty strings.
- Missing keys are fine: the app shows the English text there, and `npm run locales` reports the coverage.
- `listSep` is how your language separates list items (`, ` in English, `，` in Chinese).

## Style

- Short and plain. Say what will happen, especially before deleting anything: "Deleted records cannot be restored."
- Keep the meaning of safety notes exact. If unsure, leave the key out and it will show in English.
- City names: use the name people in your language normally use.
