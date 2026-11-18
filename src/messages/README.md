# Language resources

`catalog.ts` combines the [approved bilingual copy](../../docs/pre-development/bilingual-content.json) with [shell messages](shell.json). Use stable typed keys with `formatMessage` on the server or `useLanguage` in client components. The root layout supplies the active catalog and document language. The runtime unit suite checks key and placeholder parity, nonempty messages, and API error coverage.

Before sign-in, the language switch writes the allowlisted `task_locale` cookie for one year. Vietnamese is the default, matching the database user default. M04 can pass a verified account locale to `getRequestLocale` and persist authenticated changes in account settings.

Use `formatCalendarDate` for a date-only value and `formatDateTime` for an instant with an explicit IANA zone. These functions format values for display. Calendar resolution and profile timezone behavior belong to M07.
