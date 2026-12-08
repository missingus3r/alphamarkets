//! Market value per symbol (Yahoo `/v7/finance/quote`): market cap for stocks and crypto, net assets for ETFs.
//! That endpoint wants a session cookie plus its "crumb"; both come from two plain requests and are reused until
//! Yahoo rejects them.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde_json::Value;
use tokio::sync::Mutex;

use crate::rest::{split_id, now_ms};

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

/// (cookie header, crumb, when fetched)
static SESSION: OnceLock<Mutex<Option<(String, String, i64)>>> = OnceLock::new();

/// App id → the Yahoo symbol that has its market value (Binance pairs go through `<BASE>-USD`).
pub fn yahoo_symbol(id: &str) -> Option<String> {
    let (p, s) = split_id(id)?;
    match p {
        "yf" => Some(s.to_string()),
        "bn" => {
            let base = s.strip_suffix("USDT").or_else(|| s.strip_suffix("USDC")).or_else(|| s.strip_suffix("FDUSD"))?;
            Some(format!("{base}-USD"))
        }
        _ => None,
    }
}

async fn session(c: &reqwest::Client, fresh: bool) -> Result<(String, String), String> {
    let lock = SESSION.get_or_init(|| Mutex::new(None));
    let mut g = lock.lock().await;
    if !fresh {
        if let Some((cookie, crumb, at)) = g.as_ref() {
            if now_ms() - *at < 12 * 3600 * 1000 {
                return Ok((cookie.clone(), crumb.clone()));
            }
        }
    }
    // fc.yahoo.com answers 404, but with the session cookie.
    let r = c.get("https://fc.yahoo.com").send().await.map_err(|e| e.to_string())?;
    let cookie = r
        .headers()
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .filter_map(|v| v.split(';').next())
        .collect::<Vec<_>>()
        .join("; ");
    if cookie.is_empty() {
        return Err("Yahoo no dio la cookie de sesión".into());
    }
    let crumb = c
        .get("https://query1.finance.yahoo.com/v1/test/getcrumb")
        .header(reqwest::header::COOKIE, &cookie)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    if crumb.is_empty() || crumb.contains('<') || crumb.len() > 40 {
        return Err("Yahoo no dio la miga de sesión".into());
    }
    *g = Some((cookie.clone(), crumb.clone(), now_ms()));
    Ok((cookie, crumb))
}

fn value_of(q: &Value) -> Option<f64> {
    ["marketCap", "netAssets", "totalAssets"]
        .iter()
        .find_map(|k| q.get(*k).and_then(Value::as_f64))
        .filter(|v| *v > 0.0)
}

pub async fn market_caps(ids: &[String]) -> Result<HashMap<String, f64>, String> {
    let c = reqwest::Client::builder()
        .user_agent(UA)
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;
    let mut by_sym: HashMap<String, Vec<String>> = HashMap::new();
    for id in ids {
        if let Some(s) = yahoo_symbol(id) {
            by_sym.entry(s).or_default().push(id.clone());
        }
    }
    let syms: Vec<String> = by_sym.keys().cloned().collect();
    let mut out = HashMap::new();
    for chunk in syms.chunks(40) {
        let list = chunk.iter().map(|s| crate::rest::enc(s)).collect::<Vec<_>>().join(",");
        let mut fresh = false;
        let body: Value = loop {
            let (cookie, crumb) = session(&c, fresh).await?;
            let url = format!(
                "https://query1.finance.yahoo.com/v7/finance/quote?symbols={list}&fields=marketCap,netAssets,totalAssets&crumb={}",
                crate::rest::enc(&crumb)
            );
            let r = c.get(&url).header(reqwest::header::COOKIE, cookie).send().await.map_err(|e| e.to_string())?;
            let status = r.status();
            if (status == 401 || status == 403) && !fresh {
                fresh = true;
                continue;
            }
            if !status.is_success() {
                return Err(format!("Yahoo respondió {status}"));
            }
            break r.json().await.map_err(|e| e.to_string())?;
        };
        for q in body.pointer("/quoteResponse/result").and_then(Value::as_array).into_iter().flatten() {
            let (Some(sym), Some(v)) = (q.get("symbol").and_then(Value::as_str), value_of(q)) else { continue };
            for id in by_sym.get(sym).into_iter().flatten() {
                out.insert(id.clone(), v);
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn symbols() {
        assert_eq!(yahoo_symbol("yf:AAPL").as_deref(), Some("AAPL"));
        assert_eq!(yahoo_symbol("bn:BTCUSDT").as_deref(), Some("BTC-USD"));
        assert_eq!(yahoo_symbol("bn:ETHBTC"), None);
        assert_eq!(yahoo_symbol("fh:AAPL"), None);
    }

    #[test]
    fn value_picks_what_exists() {
        assert_eq!(value_of(&serde_json::json!({"marketCap": 5.0})), Some(5.0));
        assert_eq!(value_of(&serde_json::json!({"netAssets": 7.0})), Some(7.0));
        assert_eq!(value_of(&serde_json::json!({"quoteType": "FUTURE"})), None);
    }
}
