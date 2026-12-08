//! What the window can ask for.
use crate::feeds::{FeedConfig, FeedStatus, Feeds};
use crate::quote::Quote;
use crate::rest::{self, Candle, SearchHit};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};

/// Binance pair names, fetched once for the search.
#[derive(Default)]
pub struct Pairs(pub Mutex<Vec<String>>);

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir().map_err(|e| e.to_string())
}

/// The whole window state (layout, widgets, theme, alerts, keys) is one JSON document the window owns; this side
/// only keeps it on disk.
#[tauri::command]
pub fn load_state(app: AppHandle) -> Result<Option<String>, String> {
    let p = data_dir(&app)?.join("state.json");
    match std::fs::read_to_string(&p) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn save_state(app: AppHandle, json: String) -> Result<(), String> {
    let dir = data_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let tmp = dir.join("state.json.tmp");
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, dir.join("state.json")).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn configure(feeds: State<'_, Arc<Feeds>>, cfg: FeedConfig) {
    feeds.configure(cfg);
}

#[tauri::command]
pub fn quotes(feeds: State<'_, Arc<Feeds>>) -> Vec<Quote> {
    feeds.hub.all()
}

#[tauri::command]
pub fn feed_status(feeds: State<'_, Arc<Feeds>>) -> Vec<FeedStatus> {
    feeds.statuses()
}

#[tauri::command]
pub async fn history(feeds: State<'_, Arc<Feeds>>, id: String, range: String) -> Result<Vec<Candle>, String> {
    rest::history(&feeds.http, &id, &range).await
}

#[tauri::command]
pub async fn search(feeds: State<'_, Arc<Feeds>>, pairs: State<'_, Pairs>, q: String) -> Result<Vec<SearchHit>, String> {
    let need = pairs.0.lock().unwrap_or_else(|e| e.into_inner()).is_empty();
    if need {
        if let Ok(list) = rest::binance_pairs(&feeds.http).await {
            *pairs.0.lock().unwrap_or_else(|e| e.into_inner()) = list;
        }
    }
    let list = pairs.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    rest::search(&feeds.http, &list, &q).await
}

#[tauri::command]
pub async fn fx(feeds: State<'_, Arc<Feeds>>) -> Result<serde_json::Value, String> {
    Ok(rest::fx(&feeds.http).await)
}

/// The Binance snapshot of a set of pairs (first prices before the stream ticks).
#[tauri::command]
pub async fn snapshot(feeds: State<'_, Arc<Feeds>>, ids: Vec<String>) -> Result<(), String> {
    let bn: Vec<String> = ids.iter().filter_map(|id| id.strip_prefix("bn:").map(str::to_string)).collect();
    rest::binance_snapshot(&feeds.http, &feeds.hub, &bn).await
}

/// Market value (cap, or net assets for ETFs) per id, for sizing the heatmap.
#[tauri::command]
pub async fn market_caps(ids: Vec<String>) -> Result<std::collections::HashMap<String, f64>, String> {
    crate::caps::market_caps(&ids).await
}

/// Tests a Finnhub key with one quote request.
#[tauri::command]
pub async fn test_finnhub(feeds: State<'_, Arc<Feeds>>, key: String) -> Result<String, String> {
    let url = format!("https://finnhub.io/api/v1/quote?symbol=AAPL&token={}", key.trim());
    let r = feeds.http.get(&url).send().await.map_err(|e| e.to_string())?;
    match r.status().as_u16() {
        200 => {
            let v: serde_json::Value = r.json().await.map_err(|e| e.to_string())?;
            Ok(format!("Anda: AAPL {}", v["c"]))
        }
        401 | 403 => Err("Finnhub rechazó la clave".into()),
        429 => Err("Finnhub dice que se pasó el límite de pedidos; probá en un minuto".into()),
        s => Err(format!("Finnhub respondió HTTP {s}")),
    }
}

/// The Finnhub key the System Dashboard already has (config.json, entry named "Finnhub"), if that app is on
/// this computer.
#[tauri::command]
pub fn dashboard_finnhub_key() -> Option<String> {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    let p = PathBuf::from(home).join("Desktop").join("system_dashboard_widget").join("config.json");
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(p).ok()?).ok()?;
    v["apiKeys"].as_array()?.iter().find(|k| k["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case("finnhub")))?["key"]
        .as_str()
        .map(str::to_string)
}
