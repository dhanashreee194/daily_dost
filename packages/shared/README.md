# Shared localization (A31)

This package provides framework-independent English (`en`), Hindi (`hi`) and Marathi (`mr`) message
catalogs. A31 supplies localization primitives only; web and mobile screens are migrated separately by
B19 and C30.

## Catalog organization

Catalogs live in `src/i18n/catalogs/{en,hi,mr}.json`. Keep namespaces and keys identical across all three
files. Current namespaces group common actions and counts, authentication, pipeline messages, tasks and
errors. A leaf is a message string. A plural leaf is an object with CLDR category names (`one`, `other`,
and optionally `zero`, `two`, `few`, or `many`); every plural entry must include `other`.

Use `{{name}}` placeholders for interpolated values. Keep the same placeholder names in every locale and
plural form. Catalog validation enforces this rule. Add messages to all locales in the same change.

## Translation API

The API is exported from `@simplecrm/shared` and has no React, React Native, or runtime package dependency:

```ts
import { createTranslator } from '@simplecrm/shared';

const { t, tPlural } = createTranslator(userLocale); // e.g. "mr-IN" resolves to "mr"
const title = t('pipeline.title');
const greeting = t('common.welcome', { name: displayName });
const remaining = tPlural('tasks.remaining', openTaskCount);
```

`TranslationKey` and `PluralTranslationKey` are inferred from the English catalog, so invalid keys fail
TypeScript checking and singular/plural calls use their respective key types. Unsupported locale tags
fall back to English. If a key is absent from a selected locale at runtime, the translator tries its
configured fallback locale (English by default), then returns the key if neither catalog has a message.
Missing interpolation values are left visible as `{{name}}` to make incomplete calls easy to find.

Plural selection uses the platform's `Intl.PluralRules` for the resolved locale (`en`, `hi-IN`, or
`mr-IN`). These locales use `one` for 1 and `other` for 0 and other counts. `tPlural` always supplies the
`count` interpolation value; an explicit `count` in the optional params cannot override it.

## Extraction and validation

Run from the repository root:

```sh
npm run i18n:validate -w @simplecrm/shared
npm run i18n:extract -w @simplecrm/shared
```

Validation checks catalog roots and structures, key parity, plural categories, non-empty messages, and
placeholder parity. It prints the locale and offending key and exits non-zero on failure. CI runs this
validator before the monorepo typecheck/build.

Extraction scans `apps/web/src` and `apps/mobile/src` for static first arguments to `t('namespace.key')`
and `tPlural('namespace.key', count)`. It reports referenced keys missing from catalogs and catalog keys
that appear unused. It is read-only. Optional positional arguments replace the default source roots, for
example `npm run i18n:extract -w @simplecrm/shared -- apps/web/src`.

The extractor intentionally uses a lightweight static pattern instead of parsing each framework. It
cannot reliably find dynamically assembled keys (`t('lead.' + state)`), aliases/wrappers whose call is not
named `t` or `tPlural`, messages constructed in variables, or strings rendered without these APIs. It
skips test/spec files, comments are not parsed as a language grammar, and a matching call in a comment
may be reported. Review the potential-unused list; it is advisory because some keys can be consumed by
external integrations or code paths outside the scanned roots.

## Integration notes for B19 (web) and C30 (mobile)

For each UI layer, select the active locale from its own existing user/device preference mechanism and
create a translator where screens can access it. Replace strings only within that task's scope; use `t`
for messages and `tPlural` for count-dependent messages. Keep keys static and namespaced so extraction can
see them. Localize dates, numbers and currency with `Intl.DateTimeFormat` and `Intl.NumberFormat` at the
application layer. Do not add a framework dependency to this shared package. Run the workspace typecheck,
unit tests, catalog validator and extractor after migrating strings; extraction is a report, not a source
rewrite.
