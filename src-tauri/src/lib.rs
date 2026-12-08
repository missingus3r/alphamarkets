pub mod caps;
pub mod commands;
pub mod feeds;
pub mod proto;
pub mod quote;
pub mod rest;

use std::sync::Arc;
use std::time::Duration;
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// How often the changed quotes go to the window (one event per pass, however many ticks arrived).
const EMIT_EVERY: Duration = Duration::from_millis(200);

pub fn run() {
    let hub = Arc::new(quote::Hub::default());
    let feeds = feeds::Feeds::new(hub.clone());
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(feeds.clone())
        .manage(commands::Pairs::default())
        .invoke_handler(tauri::generate_handler![
            commands::load_state,
            commands::save_state,
            commands::configure,
            commands::quotes,
            commands::feed_status,
            commands::history,
            commands::search,
            commands::fx,
            commands::snapshot,
            commands::test_finnhub,
            commands::dashboard_finnhub_key,
            commands::market_caps
        ])
        .setup(move |app| {
            let args: Vec<String> = std::env::args().collect();
            let mut win = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("AlphaMarkets")
                .inner_size(1440.0, 900.0)
                .min_inner_size(760.0, 520.0)
                .decorations(false)
                .background_color(tauri::window::Color(0x10, 0x13, 0x18, 0xFF));
            // `--cdp-port N`: WebView2 remote debugging, for screenshots and tests.
            if let Some(port) = args.iter().position(|a| a == "--cdp-port").and_then(|i| args.get(i + 1)).and_then(|v| v.parse::<u16>().ok()) {
                win = win.additional_browser_args(&format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"));
            }
            win.build()?;
            let handle = app.handle().clone();
            let feeds = feeds.clone();
            tauri::async_runtime::spawn(async move {
                let mut last_status = Vec::new();
                let mut ticks = 0u32;
                loop {
                    tokio::time::sleep(EMIT_EVERY).await;
                    let changed = feeds.hub.take_dirty();
                    if !changed.is_empty() {
                        let _ = handle.emit("quotes", &changed);
                    }
                    ticks += 1;
                    if ticks % 5 == 0 {
                        let st = feeds.statuses();
                        if st != last_status {
                            let _ = handle.emit("feed-status", &st);
                            last_status = st;
                        }
                    }
                }
            });
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_focus();
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running AlphaMarkets");
}
