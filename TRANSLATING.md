# Translating the UI

The UI uses [Vue I18n](https://vue-i18n.intlify.dev/) with JSON language files in
`src/locales/`. English (`en.json`) is the reference and fallback language;
German (`de.json`) is the first additional language.

Coverage includes login, the navigation tree and search, sidebar controls,
the header/user menu, theme controls, copy confirmation, the shared unsaved-changes
dialog, dashboard summary cards and charts, the plugin-manager dashboard warning,
Logs (including stream controls, filters and entry details), and Help.
The recent-packet table, Packet Archive and packet-detail dialog are also covered,
including duplicate summaries, decoder explanations and LBT labels. Other pages
and configuration panels remain for later batches. Neighbors now covers its list,
filters, actions and details/scopes/delete/contact-QR dialogs. Discovery and
ping-result dialogs, map guidance/legends/popups and the details
mini-map popups are also covered. Open popups update in place when language
changes. Node names, coordinates, request values and packet paths remain data,
with popup HTML escaped before rendering. Backend diagnostics, log
messages, logger identifiers, log levels and protocol packet type names retain their original text.

RF Health Correlation now covers summary cards, charts, time controls, LBT
diagnostics, the packet-type heatmap and its details dialog, incident summaries
and data quality. Chart labels update in place without fetching the data again.
The separate incident-details modal remains for a later pass.

Language can be changed before login or in the authenticated user menu. A saved
browser preference takes priority over supported browser languages. If neither
matches, the UI uses English. The choice belongs to this browser, not to the
repeater's radio configuration or other users. If browser storage is blocked,
switching still works for the current session.

## Updating a translation

1. Find the message in `src/locales/en.json` and use the same key in the language
   you are translating. Translate the complete sentence, not fragments that have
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

Create `src/locales/<language>.json`, starting from the English file. In
`src/i18n/index.ts`, import the file, add it to `messages`, and register its code
and native name in `supportedLocales`. Only registered languages appear in the
selector. Use a language name rather than a country flag.

Translations are compiled by the Intlify Vite plugin and shipped with the UI.
Switching languages needs no translation server or internet connection. The
language preference is stored under `openhop.locale`; `<html lang>` follows the
selected language for assistive technology.

## Optional Weblate workflow

Weblate supports the JSON files directly. A component can use:

- File mask: `src/locales/*.json`
- Base language file: `src/locales/en.json`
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

The normal build writes the bundled frontend into the adjacent Repeater checkout.
For an isolated review build, use `npm run build-only -- --outDir /tmp/openhop-ui-review`.
