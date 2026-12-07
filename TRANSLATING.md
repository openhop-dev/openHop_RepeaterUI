# Translating the UI

The UI uses [Vue I18n](https://vue-i18n.intlify.dev/) with JSON language files in
`src/locales/`. English (`en.json`) is the reference and fallback language;
German (`de.json`) is the first additional language.

English and German cover the built-in screens, configuration panels, dialogs,
charts and shared controls, including setup, RF correlation and incident details.
Labels and chart legends update when the language changes, while form drafts,
filters and selected identifiers are preserved. Phone layouts use wrapping
controls, touch targets and bounded dialogs with scrollable content.

Node names, coordinates, radio IDs, configuration values, packet paths, backend
diagnostics and logs remain data. Custom plugin and sensor-schema text is also
left as supplied. Built-in sensor fields use stable type/field identifiers to
select translated presentation text; custom metadata is never guessed from its
wording. Protocol names and product names retain their original spelling.

Language can be changed before login or in the authenticated user menu. A saved
browser preference takes priority over supported browser languages. If neither
matches, the UI uses English. The choice belongs to this browser, not to the
repeater's radio configuration or other users. If browser storage is blocked,
switching still works for the current session.

## Updating a translation

1. Find the message in the English base file or domain file and use the same
   key in the corresponding language file. Translate the complete sentence, not fragments that have
   to be joined in English word order.
2. Keep named placeholders such as `{seconds}`, `{count}` and `{username}`.
   Translators can move them within the sentence. Do not add HTML to messages.
3. For messages with plural choices, keep the `|` separator and the appropriate
   forms for the language. Components pass the count to `t(key, count)`.
4. Preserve product names, public keys, callsigns, routes, configuration keys and
   protocol values such as `no_tx`. Translate their explanatory labels instead.
5. Review the UI in that language, including narrow screens and longer labels.

Missing entries use the English message. In development, Vue I18n also warns
about missing entries. When adding new UI messages, add the English entry first
and use `useI18n()` in the component. Keep backend/user-provided text separate
from translation keys. Prefer a computed translated label when text is rendered
from a configuration object, so it follows language changes.

Builtin navigation entries keep their stable `id`, `route`, `params` and `action`.
Their optional `labelKey` selects a translated label; their literal English
`label` remains available to existing/custom consumers.

## Adding a language

Create `src/locales/<language>.json` and the matching domain files under
`src/locales/<language>/`, starting from English. Domain files are `settings.json`,
`screens.json`, `dialogs.json` and `interface.json`. In `src/i18n/index.ts`, import
these files, compose their namespaces into `messages` using the existing English
and German entries as a reference, and register the code and native name in
`supportedLocales`. Only registered languages appear in the
selector. Use a language name rather than a country flag.

Translations are compiled by the Intlify Vite plugin and shipped with the UI.
Switching languages needs no translation server or internet connection. The
language preference is stored under `openhop.locale`; `<html lang>` follows the
selected language for assistive technology.

## Optional Weblate workflow

Weblate supports the JSON files directly. Configure a component for the base
catalogue and one for each domain:

- File mask: `src/locales/*.json`
- Base language file: `src/locales/en.json`
- Domain file masks: `src/locales/*/settings.json`, `src/locales/*/screens.json`,
  `src/locales/*/dialogs.json`, `src/locales/*/interface.json`
- Domain base files: the corresponding files under `src/locales/en/`
- Format: JSON nested structure
- Vue I18n formatting checks for placeholders/message syntax

Use reviewed translation changes or export the files and create a PR manually,
according to the project's contribution process. No Weblate project, repository
integration, automatic push or runtime service is configured by this feature.

## Validation

Build tools require Node.js 22.13 or newer.

```sh
npm ci
npm run test:unit -- --run
npm run type-check
npm run build
```

The catalogue tests check key/placeholder parity and compile every message in both
languages. Focused component tests check reactive labels, preserved drafts and
literal backend errors.

The normal build writes the bundled frontend into the adjacent Repeater checkout.
For an isolated review build, use `npm run build-only -- --outDir /tmp/openhop-ui-review`.
