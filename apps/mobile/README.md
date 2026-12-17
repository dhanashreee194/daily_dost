# SimpleCRM mobile (Expo)

The phone app. It is **outside** the npm workspace on purpose: Metro resolves
`@simplecrm/shared` and `@simplecrm/sync` from source through `metro.config.js`, and a hoisted
`node_modules` breaks React Native's resolver. So it has its own `package-lock.json`, and you
install it separately:

```bash
cd apps/mobile && npm install
```

C12 is the ticket for making one `npm install` at the root cover this too.

## Running it

```bash
npm start            # Metro, then press i / a
npm run ios          # iOS simulator
npm run android      # Android emulator (reaches the host API at http://10.0.2.2:3000)
npm run typecheck    # what CI runs
```

The API URL comes from `EXPO_PUBLIC_API_URL`; without it the app talks to
`http://localhost:3000`, which is right for the iOS simulator and wrong for an Android emulator.

## Localization (C30)

The native app uses the framework-independent `createTranslator` API and catalogs in
`packages/shared/src/i18n/`. The active locale is held in the mobile `LocaleProvider` and saved in
Expo SecureStore under `daily-dost.locale`; a missing or unsupported saved value falls back to
English. Select a language in
the **You** tab. The context updates subscribers immediately, so a restart is not needed.

Add user-facing messages under the corresponding `mobile` namespace in all three JSON catalogs.
Keep interpolation placeholders identical and use plural objects for counts. Then run:

```bash
npm run i18n:validate -w @simplecrm/shared
npm run mobile:typecheck
```

The shared translator provides fallback and `Intl.PluralRules` pluralization. Use the active locale
with `Intl.NumberFormat` and `Intl.DateTimeFormat` for displayed values. Mobile static-string audit:
`node apps/mobile/scripts/audit-i18n.mjs` (heuristic; dynamic API and server-provided text needs
manual review).

## Builds (C11)

`eas.json` defines three profiles:

| Profile | What it is | Where it goes |
| --- | --- | --- |
| `development` | dev client, debug, simulator-enabled | your own device/simulator |
| `preview` | release build, internal distribution | testers, against staging |
| `production` | store build, `autoIncrement` on | App Store / Play internal track |

```bash
npx eas build --profile preview --platform android
npx eas build --profile production --platform all
```

**What is not set up here, and cannot be from a repository:** an Expo account and project id
(`eas init` writes `extra.eas.projectId` into `app.json`), an Apple Developer team with a
distribution certificate and provisioning profile, and a Google Play service account JSON for
`eas submit`. Those are credentials, not configuration — whoever owns the developer accounts runs
`eas login` and `eas credentials` once, and the profiles above then work unchanged. Until then
`eas build` fails at the credential step, which is the expected state of this file in review.

`assets/` holds the icon, the Android adaptive foreground and the splash, drawn from the same
tokens as the rest of the app (`src/ui/theme.ts`). Replace them with real artwork when there is
some; the sizes (1024×1024 and 1242×2436) are what the stores expect.

The store-facing values — app name, icon, splash, version — live in `app.json`; `autoIncrement`
means the build number is tracked by EAS (`appVersionSource: remote`), not committed here.
