# Web localization

The web app uses the framework independent API and locale catalogs from `@simplecrm/shared` (A31). Web strings live under the `web` namespace in `packages/shared/src/i18n/catalogs/{en,hi,mr}.json` and the corresponding `catalogs/web/{en,hi,mr}.json` files. Keep keys, plural forms, and interpolation placeholders in parity across all three locales.

Catalog validation checks structure and parity, not translation quality. Review Hindi and Marathi copy with fluent speakers before release. Import row reasons and other text returned directly by the API are currently displayed as returned; localizing those requires the API to return stable error codes or localized message keys.

`LocaleProvider` in `src/app/locale-context.tsx` resolves a valid saved locale from `localStorage` (`dailydost.locale`) before the browser language, then falls back to English. It persists changes as the user selects English, Hindi, or Marathi. Components use `useLocale()` for typed `t` and `tPlural` calls and locale aware `Intl` formatters. API values, route paths, enum values, and saved user content remain unchanged; translate their display labels only.

To add a web message, add the same nested key and placeholders to the English, Hindi, and Marathi web catalogs, then use the typed key from the component. Use plural objects and `tPlural` for count messages. Run the catalog validator and web checks:

```sh
npm run i18n:validate -w @simplecrm/shared
npm run typecheck -w @simplecrm/web
npm test -w @simplecrm/web
npm run build -w @simplecrm/web
```

Locale management, catalog behavior, formatting, and selector markup are covered in `src/app/locale-context.test.tsx`. The shared catalog validator checks key parity, catalog structure, plural forms, and interpolation placeholders.
