// Prevents an extra console window on Windows in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_window_state::StateFlags;

const KEYCHAIN_SERVICE: &str = "com.simplecrm.desktop";
const KEYCHAIN_ACCOUNT: &str = "refresh-token";
/// B25 · The PIN-wrapped app-lock record. It holds no PIN and no usable key on its own.
const APP_LOCK_ACCOUNT: &str = "app-lock-record";

fn window_state_flags() -> StateFlags {
    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED
}

fn updater_is_configured(config: &tauri::Config) -> bool {
    config
        .plugins
        .0
        .get("updater")
        .and_then(|plugin| plugin.get("pubkey"))
        .and_then(serde_json::Value::as_str)
        .is_some_and(|public_key| !public_key.trim().is_empty())
}

fn focus_main_window<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else {
        eprintln!("Could not focus the existing desktop window: main window was not found");
        return;
    };

    for (operation, result) in [
        ("unminimize", window.unminimize()),
        ("show", window.show()),
        ("focus", window.set_focus()),
    ] {
        if let Err(error) = result {
            eprintln!("Could not {operation} the existing desktop window: {error}");
        }
    }
}

#[tauri::command]
fn get_refresh_token() -> Result<Option<String>, String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
            .map_err(|error| error.to_string())?;
        match entry.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Err("Secure refresh-token storage is supported only on Windows and macOS.".to_owned())
    }
}

#[tauri::command]
fn set_refresh_token(token: String) -> Result<(), String> {
    if token.is_empty() {
        return Err("Refresh token must not be empty.".to_owned());
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
            .map_err(|error| error.to_string())?;
        entry
            .set_password(&token)
            .map_err(|error| error.to_string())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = token;
        Err("Secure refresh-token storage is supported only on Windows and macOS.".to_owned())
    }
}

#[tauri::command]
fn delete_refresh_token() -> Result<(), String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
            .map_err(|error| error.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Err("Secure refresh-token storage is supported only on Windows and macOS.".to_owned())
    }
}

#[tauri::command]
fn get_app_lock_record() -> Result<Option<String>, String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, APP_LOCK_ACCOUNT)
            .map_err(|error| error.to_string())?;
        match entry.get_password() {
            Ok(record) => Ok(Some(record)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Err("Secure app-lock storage is supported only on Windows and macOS.".to_owned())
    }
}

#[tauri::command]
fn set_app_lock_record(record: String) -> Result<(), String> {
    if record.is_empty() {
        return Err("App lock record must not be empty.".to_owned());
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, APP_LOCK_ACCOUNT)
            .map_err(|error| error.to_string())?;
        entry
            .set_password(&record)
            .map_err(|error| error.to_string())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = record;
        Err("Secure app-lock storage is supported only on Windows and macOS.".to_owned())
    }
}

#[tauri::command]
fn delete_app_lock_record() -> Result<(), String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, APP_LOCK_ACCOUNT)
            .map_err(|error| error.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Err("Secure app-lock storage is supported only on Windows and macOS.".to_owned())
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            // Development builds intentionally have no updater key. Release builds inject the
            // maintainer's public key through a generated Tauri config overlay. Never register
            // the updater without that key, which would make signature verification impossible.
            if updater_is_configured(app.config()) {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;
            }
            Ok(())
        })
        .plugin(
            tauri_plugin_single_instance::Builder::new()
                .callback(|app, _args, _cwd| focus_main_window(app))
                .build(),
        )
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(window_state_flags())
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            get_refresh_token,
            set_refresh_token,
            delete_refresh_token,
            get_app_lock_record,
            set_app_lock_record,
            delete_app_lock_record
        ])
        .run(tauri::generate_context!())
        .expect("error while running SimpleCRM");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_protocol_is_registered() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("valid Tauri config");
        assert_eq!(
            config["plugins"]["deep-link"]["desktop"]["schemes"],
            serde_json::json!(["simplecrm"])
        );
    }

    #[test]
    fn content_security_policy_disallows_inline_scripts() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("valid Tauri config");
        let csp = config["app"]["security"]["csp"]
            .as_str()
            .expect("desktop CSP must be configured");
        let script_source = csp
            .split(';')
            .map(str::trim)
            .find(|directive| directive.starts_with("script-src "))
            .expect("CSP must define script-src");

        assert_eq!(script_source, "script-src 'self'");
    }

    #[test]
    fn persisted_window_state_includes_size_position_and_maximized_state() {
        let flags = window_state_flags();
        assert!(flags.contains(StateFlags::SIZE));
        assert!(flags.contains(StateFlags::POSITION));
        assert!(flags.contains(StateFlags::MAXIMIZED));
    }

    #[test]
    fn empty_refresh_tokens_are_rejected() {
        assert!(set_refresh_token(String::new()).is_err());
    }

    #[test]
    fn empty_app_lock_records_are_rejected() {
        assert!(set_app_lock_record(String::new()).is_err());
    }

    #[test]
    fn updater_is_disabled_without_a_release_public_key() {
        let config: tauri::Config =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("valid Tauri config");
        assert!(!updater_is_configured(&config));
    }
}
