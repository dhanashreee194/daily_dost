# Desktop shell (Windows + macOS)

Tauri 2 wraps the **same web build** (`apps/web`). Offline data lives in the WebView's IndexedDB
(same `DexieAdapter` as web) — switch to SQLite via `tauri-plugin-sql` later by implementing `StorageAdapter`.

Prereqs: Rust (https://rustup.rs), Windows: WebView2 (bundled bootstrapper), macOS: Xcode CLT.

```bash
npm run tauri icon path/to/1024.png -w @simplecrm/desktop   # once: generates src-tauri/icons
npm run desktop:dev      # hot-reload window
npm run desktop:build    # .msi/.exe on Windows, .dmg/.app on macOS
```
Release: GitHub Actions matrix (`windows-latest`, `macos-latest`) with `tauri-apps/tauri-action`; sign with
Azure Trusted Signing / EV cert (Windows) and Developer ID + notarisation (macOS). See docs/05 → M7.
