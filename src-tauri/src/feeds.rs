//! Live feeds. Each one is a task that keeps one websocket open for its set of symbols and reconnects with a
//! growing pause when it drops. `Feeds::configure` gets the whole list of ids the window shows and restarts only
//! the feeds whose set changed.
//!
//!   binance  wss://stream.binance.com:9443/stream?streams=<pair>@miniTicker/…   every crypto pair, ~1 s
//!   yahoo    wss://streamer.finance.yahoo.com/?version=2                         stocks, ETFs, futures, FX (protobuf)
//!   finnhub  wss://ws.finnhub.io?token=…                                         US stocks/ETFs trades (optional)
//!   poll     Yahoo chart every N s                                               snapshot and safety net for yf ids
use crate::proto;
use crate::quote::{Hub, Update};
use crate::rest::{self, now_ms, split_id};
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tokio_tungstenite::tungstenite::Message;

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct FeedConfig {
    pub ids: Vec<String>,
    pub finnhub_key: String,
    /// "yahoo" | "finnhub": who streams plain US tickers.
    pub stock_stream: String,
    pub poll_secs: u64,
    pub binance: bool,
    pub yahoo: bool,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FeedStatus {
    pub name: String,
    /// "off" | "connecting" | "live" | "error"
    pub state: String,
    pub symbols: usize,
    pub msgs: u64,
    pub last_msg: i64,
    pub error: Option<String>,
}

pub struct Feeds {
    pub hub: Arc<Hub>,
    pub status: Arc<Mutex<HashMap<String, FeedStatus>>>,
    running: Mutex<HashMap<String, (Vec<String>, JoinHandle<()>)>>,
    pub http: reqwest::Client,
}

const NAMES: [&str; 4] = ["binance", "yahoo", "finnhub", "poll"];

/// A plain US ticker (AAPL, BRK.B, SPY): what Finnhub's free stream carries.
pub fn is_plain_ticker(sym: &str) -> bool {
    !sym.is_empty() && sym.len() <= 6 && sym.chars().all(|c| c.is_ascii_uppercase() || c == '.')
}

/// Which feed streams each id, by feed name.
pub fn route(cfg: &FeedConfig) -> HashMap<&'static str, Vec<String>> {
    let mut sets: HashMap<&'static str, BTreeSet<String>> = HashMap::new();
    let use_finnhub = cfg.stock_stream == "finnhub" && !cfg.finnhub_key.trim().is_empty();
    for id in &cfg.ids {
        let Some((p, sym)) = split_id(id) else { continue };
        match p {
            "bn" if cfg.binance => {
                sets.entry("binance").or_default().insert(sym.to_string());
            }
            "yf" => {
                sets.entry("poll").or_default().insert(sym.to_string());
                if use_finnhub && is_plain_ticker(sym) {
                    sets.entry("finnhub").or_default().insert(sym.to_string());
                } else if cfg.yahoo {
                    sets.entry("yahoo").or_default().insert(sym.to_string());
                }
            }
            _ => {}
        }
    }
    sets.into_iter().map(|(k, v)| (k, v.into_iter().collect())).collect()
}

impl Feeds {
    pub fn new(hub: Arc<Hub>) -> Arc<Feeds> {
        let status = NAMES.iter().map(|n| (n.to_string(), FeedStatus { name: n.to_string(), state: "off".into(), ..Default::default() })).collect();
        Arc::new(Feeds { hub, status: Arc::new(Mutex::new(status)), running: Mutex::default(), http: rest::client() })
    }

    pub fn statuses(&self) -> Vec<FeedStatus> {
        let g = self.status.lock().unwrap_or_else(|e| e.into_inner());
        NAMES.iter().filter_map(|n| g.get(*n).cloned()).collect()
    }

    pub fn configure(self: &Arc<Self>, cfg: FeedConfig) {
        let routes = route(&cfg);
        let mut running = self.running.lock().unwrap_or_else(|e| e.into_inner());
        for name in NAMES {
            let want = routes.get(name).cloned().unwrap_or_default();
            // The poll restarts when its interval changes too; Finnhub when the key does.
            let tag = match name {
                "poll" => format!("{}", cfg.poll_secs),
                "finnhub" => cfg.finnhub_key.clone(),
                _ => String::new(),
            };
            let mut key = want.clone();
            key.push(format!("\u{0}{tag}"));
            if running.get(name).is_some_and(|(k, _)| *k == key) {
                continue;
            }
            if let Some((_, h)) = running.remove(name) {
                h.abort();
            }
            self.set_status(name, |s| {
                s.symbols = want.len();
                s.state = if want.is_empty() { "off" } else { "connecting" }.into();
                s.error = None;
            });
            if want.is_empty() {
                continue;
            }
            let me = self.clone();
            let task = match name {
                "binance" => tauri::async_runtime::spawn(async move { me.run_ws(name, want, String::new()).await }),
                "yahoo" => tauri::async_runtime::spawn(async move { me.run_ws(name, want, String::new()).await }),
                "finnhub" => {
                    let k = cfg.finnhub_key.trim().to_string();
                    tauri::async_runtime::spawn(async move { me.run_ws(name, want, k).await })
                }
                _ => {
                    let secs = cfg.poll_secs.clamp(15, 3600);
                    tauri::async_runtime::spawn(async move { me.run_poll(want, secs).await })
                }
            };
            running.insert(name.to_string(), (key, task));
        }
    }

    fn set_status(&self, name: &str, f: impl FnOnce(&mut FeedStatus)) {
        let mut g = self.status.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(s) = g.get_mut(name) {
            f(s);
        }
    }

    fn got_message(&self, name: &str) {
        self.set_status(name, |s| {
            s.msgs += 1;
            s.last_msg = now_ms();
            s.state = "live".into();
            s.error = None;
        });
    }

    async fn run_ws(self: Arc<Self>, name: &'static str, syms: Vec<String>, key: String) {
        let mut pause = 2u64;
        loop {
            self.set_status(name, |s| s.state = "connecting".into());
            let started = std::time::Instant::now();
            let err = match self.ws_session(name, &syms, &key).await {
                Ok(()) => "la conexión se cerró".to_string(),
                Err(e) => e,
            };
            self.set_status(name, |s| {
                s.state = "error".into();
                s.error = Some(err);
            });
            // A session that lived a while resets the pause.
            if started.elapsed() > Duration::from_secs(60) {
                pause = 2;
            }
            tokio::time::sleep(Duration::from_secs(pause)).await;
            pause = (pause * 2).min(60);
        }
    }

    async fn ws_session(&self, name: &str, syms: &[String], key: &str) -> Result<(), String> {
        let url = match name {
            "binance" => {
                let streams: Vec<String> = syms.iter().map(|s| format!("{}@miniTicker", s.to_lowercase())).collect();
                format!("wss://stream.binance.com:9443/stream?streams={}", streams.join("/"))
            }
            "yahoo" => "wss://streamer.finance.yahoo.com/?version=2".to_string(),
            _ => format!("wss://ws.finnhub.io?token={key}"),
        };
        let (mut ws, _) = tokio::time::timeout(Duration::from_secs(15), tokio_tungstenite::connect_async(url.as_str()))
            .await
            .map_err(|_| "no conecta (tiempo agotado)".to_string())?
            .map_err(|e| describe_ws_error(&e.to_string()))?;
        match name {
            "yahoo" => {
                let msg = serde_json::json!({ "subscribe": syms }).to_string();
                ws.send(Message::text(msg)).await.map_err(|e| e.to_string())?;
            }
            "finnhub" => {
                for s in syms {
                    let msg = serde_json::json!({ "type": "subscribe", "symbol": s }).to_string();
                    ws.send(Message::text(msg)).await.map_err(|e| e.to_string())?;
                }
            }
            _ => {}
        }
        self.set_status(name, |s| s.state = "live".into());
        // Yahoo goes quiet when every market is closed: no data for a long while is normal there, so the idle
        // limit only applies to Binance (it ticks every second).
        let idle = if name == "binance" { Duration::from_secs(60) } else { Duration::from_secs(60 * 60 * 6) };
        loop {
            let next = tokio::time::timeout(idle, ws.next()).await.map_err(|_| "sin datos hace rato".to_string())?;
            let Some(msg) = next else { return Ok(()) };
            let msg = msg.map_err(|e| e.to_string())?;
            let text = match msg {
                Message::Text(t) => t.to_string(),
                Message::Ping(p) => {
                    let _ = ws.send(Message::Pong(p)).await;
                    continue;
                }
                Message::Close(_) => return Ok(()),
                _ => continue,
            };
            match name {
                "binance" => self.on_binance(&text),
                "yahoo" => self.on_yahoo(&text),
                _ => self.on_finnhub(&text)?,
            }
        }
    }

    fn on_binance(&self, text: &str) {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else { return };
        let d = &v["data"];
        let Some(sym) = d["s"].as_str() else { return };
        let num = |k: &str| d[k].as_str().and_then(|s| s.parse::<f64>().ok());
        self.got_message("binance");
        self.hub.apply(
            &format!("bn:{sym}"),
            Update {
                price: num("c"),
                prev_close: num("o"),
                day_high: num("h"),
                day_low: num("l"),
                volume: num("q"),
                currency: Some(rest::quote_currency(sym).into()),
                market: Some("24h".into()),
                ts: d["E"].as_i64().unwrap_or_else(now_ms),
                src: "binance",
                ..Default::default()
            },
        );
    }

    fn on_yahoo(&self, text: &str) {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else { return };
        let Some(b64) = v["message"].as_str() else { return };
        let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) else { return };
        let Some(p) = proto::decode(&bytes) else { return };
        if p.id.is_empty() || p.price.is_none() {
            return;
        }
        self.got_message("yahoo");
        let crypto = p.quote_type == Some(41);
        let now_s = now_ms() / 1000;
        let market = if crypto {
            "24h"
        } else if is_plain_ticker(&p.id) && rest::us_overnight(now_s) {
            // Nasdaq / NYSE Arca overnight session (Yahoo's own field may still say pre, post or extended).
            "night"
        } else {
            match p.market_hours {
                Some(0) => "pre",
                Some(2) => "post",
                Some(3) => "closed",
                _ => "open",
            }
        };
        // Yahoo's change and previous close describe the regular session. Outside it the hub works the change out
        // from the price; before the open (pre-market, overnight) against the last regular close, which the
        // snapshot sets.
        let regular = matches!(market, "open" | "24h");
        let before_open = matches!(market, "pre" | "night");
        let f = |x: Option<f32>| x.map(f64::from).filter(|x| x.is_finite());
        self.hub.apply(
            &format!("yf:{}", p.id),
            Update {
                price: f(p.price),
                prev_close: f(p.previous_close).filter(|x| *x != 0.0 && !before_open),
                change: f(p.change).filter(|_| regular),
                change_pct: f(p.change_percent).filter(|_| regular),
                day_high: f(p.day_high).filter(|x| *x != 0.0),
                day_low: f(p.day_low).filter(|x| *x != 0.0),
                volume: p.day_volume.map(|v| v as f64).filter(|v| *v > 0.0),
                currency: p.currency.clone(),
                name: p.short_name.clone(),
                market: Some(market.to_string()),
                ts: p.time.filter(|t| *t > 0).unwrap_or_else(now_ms),
                src: "yahoo",
            },
        );
    }

    fn on_finnhub(&self, text: &str) -> Result<(), String> {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else { return Ok(()) };
        match v["type"].as_str() {
            Some("trade") => {
                self.got_message("finnhub");
                for t in v["data"].as_array().into_iter().flatten() {
                    let (Some(sym), Some(p)) = (t["s"].as_str(), t["p"].as_f64()) else { continue };
                    self.hub.apply(
                        &format!("yf:{sym}"),
                        Update { price: Some(p), ts: t["t"].as_i64().unwrap_or_else(now_ms), src: "finnhub", ..Default::default() },
                    );
                }
            }
            Some("ping") => self.got_message("finnhub"),
            Some("error") => return Err(v["msg"].as_str().unwrap_or("error de Finnhub").to_string()),
            _ => {}
        }
        Ok(())
    }

    /// Yahoo snapshots for every yf id, now and every `secs`: the first prices, and the safety net when the
    /// stream misses a symbol. Spaced a little so a long list never bursts.
    async fn run_poll(self: Arc<Self>, syms: Vec<String>, secs: u64) {
        loop {
            let mut errors = 0;
            let mut last_err = None;
            for s in &syms {
                match rest::yahoo_snapshot(&self.http, &self.hub, s).await {
                    Ok(_) => self.got_message("poll"),
                    Err(e) => {
                        errors += 1;
                        last_err = Some(format!("{s}: {e}"));
                    }
                }
                tokio::time::sleep(Duration::from_millis(150)).await;
            }
            if errors > 0 {
                self.set_status("poll", |st| {
                    st.state = if errors == syms.len() { "error" } else { "live" }.into();
                    st.error = last_err;
                });
            }
            tokio::time::sleep(Duration::from_secs(secs)).await;
        }
    }
}

fn describe_ws_error(e: &str) -> String {
    if e.contains("401") || e.contains("403") {
        "clave rechazada".into()
    } else if e.contains("429") {
        "demasiadas conexiones (límite de la fuente)".into()
    } else {
        e.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(ids: &[&str], stream: &str, key: &str) -> FeedConfig {
        FeedConfig {
            ids: ids.iter().map(|s| s.to_string()).collect(),
            finnhub_key: key.into(),
            stock_stream: stream.into(),
            poll_secs: 60,
            binance: true,
            yahoo: true,
        }
    }

    #[test]
    fn ids_go_to_their_feed() {
        let r = route(&cfg(&["bn:BTCUSDT", "yf:AAPL", "yf:GC=F", "bad"], "yahoo", ""));
        assert_eq!(r["binance"], vec!["BTCUSDT"]);
        assert_eq!(r["yahoo"], vec!["AAPL", "GC=F"]);
        assert_eq!(r["poll"], vec!["AAPL", "GC=F"]);
        assert!(!r.contains_key("finnhub"));
    }

    #[test]
    fn finnhub_takes_plain_tickers_only_with_a_key() {
        let r = route(&cfg(&["yf:AAPL", "yf:GC=F", "yf:BRK.B"], "finnhub", "k"));
        assert_eq!(r["finnhub"], vec!["AAPL", "BRK.B"]);
        assert_eq!(r["yahoo"], vec!["GC=F"]);
        let r = route(&cfg(&["yf:AAPL"], "finnhub", "  "));
        assert_eq!(r["yahoo"], vec!["AAPL"]);
    }

    #[test]
    fn a_disabled_feed_gets_nothing() {
        let mut c = cfg(&["bn:BTCUSDT", "yf:AAPL"], "yahoo", "");
        c.binance = false;
        c.yahoo = false;
        let r = route(&c);
        assert!(!r.contains_key("binance") && !r.contains_key("yahoo"));
        assert_eq!(r["poll"], vec!["AAPL"]);
    }

    #[test]
    fn plain_tickers() {
        assert!(is_plain_ticker("AAPL") && is_plain_ticker("BRK.B"));
        assert!(!is_plain_ticker("GC=F") && !is_plain_ticker("BTC-USD") && !is_plain_ticker("^GSPC") && !is_plain_ticker("EURUSD=X"));
    }
}
