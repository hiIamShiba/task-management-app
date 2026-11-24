# Language resources

`catalog.ts` combines the [approved bilingual copy](../../docs/pre-development/bilingual-content.json) with [shell](shell.json) and [account](auth.json) messages. Use stable typed keys with `formatMessage` on the server or `useLanguage` in client components. The root layout supplies the active catalog and document language. The runtime unit suite checks key and placeholder parity, nonempty messages, and API error coverage.

Before sign-in, the language switch writes the allowlisted `task_locale` cookie for one year. Vietnamese is the default, matching the database user default. After sign-in, the verified account locale determines the language. Profile settings persist changes across sessions and devices.

Use `formatCalendarDate` for a date-only value and `formatDateTime` for an instant with an explicit IANA zone. These functions format values for display. Task rows format timed deadlines in their recorded zones and standalone date-only deadlines as calendar dates.
