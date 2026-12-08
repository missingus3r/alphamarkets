//! Request/answer sources: snapshots, history, symbol search and the UYU exchange rates.
//!   Yahoo chart   query1.finance.yahoo.com/v8/finance/chart/<sym>   snapshot + candles (no key)
//!   Yahoo search  query2.finance.yahoo.com/v1/finance/search         symbol search (no key)
//!   Binance       api.binance.com/api/v3/{ticker/24hr,klines,ticker/price}
//!   DolarAPI      uy.dolarapi.com/v1/cotizaciones                    compra/venta in UYU
//!   ER-API        open.er-api.com/v6/latest/USD                      mid-market, turned into UYU
use crate::quote::{Hub, Update};
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        // Yahoo answers 429 to clients without a browser-like agent.
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36")
        .timeout(Duration::from_secs(12))
        .build()
        .expect("http client")
}

async fn get_json(c: &reqwest::Client, url: &str) -> Result<Value, String> {
    let r = c.get(url).send().await.map_err(|e| e.to_string())?;
    let status = r.status();
    if !status.is_success() {
        return Err(format!("HTTP {}", status.as_u16()));
    }
    r.json::<Value>().await.map_err(|e| e.to_string())
}

fn f(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.parse().ok(),
        _ => None,
    }
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// "yf:AAPL" → ("yf", "AAPL").
pub fn split_id(id: &str) -> Option<(&str, &str)> {
    let (p, s) = id.split_once(':')?;
    (!s.is_empty()).then_some((p, s))
}

pub(crate) fn enc(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Candle {
    /// Seconds.
    pub t: i64,
    pub o: f64,
    pub h: f64,
    pub l: f64,
    pub c: f64,
    pub v: f64,
}

/// New York's offset from UTC (seconds) at `utc_s`: EDT from the second Sunday of March to the first Sunday of
/// November, both at 2:00 local.
pub fn ny_offset(utc_s: i64) -> i64 {
    // Days since 1970-01-01 → civil date (Howard Hinnant's algorithm).
    fn civil(days: i64) -> (i64, i64, i64) {
        let z = days + 719_468;
        let era = z.div_euclid(146_097);
        let doe = z - era * 146_097;
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let d = doy - (153 * mp + 2) / 5 + 1;
        let m = if mp < 10 { mp + 3 } else { mp - 9 };
        (yoe + era * 400 + i64::from(m <= 2), m, d)
    }
    fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
        let y = if m <= 2 { y - 1 } else { y };
        let era = y.div_euclid(400);
        let yoe = y - era * 400;
        let mp = if m > 2 { m - 3 } else { m + 9 };
        let doy = (153 * mp + 2) / 5 + d - 1;
        era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
    }
    // The n-th Sunday of a month, as days since the epoch (1970-01-01 was a Thursday).
    let nth_sunday = |y: i64, m: i64, n: i64| {
        let first = days_from_civil(y, m, 1);
        let to_sunday = (7 - (first + 4).rem_euclid(7)) % 7;
        first + to_sunday + 7 * (n - 1)
    };
    let (y, _, _) = civil(utc_s.div_euclid(86_400));
    let start = nth_sunday(y, 3, 2) * 86_400 + 7 * 3600; // 2:00 EST
    let end = nth_sunday(y, 11, 1) * 86_400 + 6 * 3600; // 2:00 EDT
    if utc_s >= start && utc_s < end { -4 * 3600 } else { -5 * 3600 }
}

/// The US overnight session (Nasdaq and NYSE Arca, 23 h a day since 2026-12-06): 21:00 to 4:00 New York time,
/// from Sunday night to Friday morning. 20:00–21:00 is the daily pause.
pub fn us_overnight(utc_s: i64) -> bool {
    let local = utc_s + ny_offset(utc_s);
    let weekday = (local.div_euclid(86_400) + 4).rem_euclid(7); // 0 = Sunday
    let hour = local.rem_euclid(86_400) / 3600;
    (weekday <= 4 && hour >= 21) || ((1..=5).contains(&weekday) && hour < 4)
}

/// Market state from Yahoo's trading periods (seconds), plus the overnight session of US stocks and ETFs, which
/// Yahoo's periods do not list.
fn market_from_meta(meta: &Value, now_s: i64) -> Option<String> {
    let kind = meta["instrumentType"].as_str().unwrap_or("");
    if kind == "CRYPTOCURRENCY" {
        return Some("24h".into());
    }
    let us_stock = matches!(kind, "EQUITY" | "ETF") && meta["exchangeTimezoneName"].as_str() == Some("America/New_York");
    let p = &meta["currentTradingPeriod"];
    let inside = |k: &str| {
        let (s, e) = (p[k]["start"].as_i64(), p[k]["end"].as_i64());
        matches!((s, e), (Some(s), Some(e)) if now_s >= s && now_s < e)
    };
    Some(
        if inside("regular") {
            "open"
        } else if inside("pre") {
            "pre"
        } else if inside("post") {
            "post"
        } else if us_stock && us_overnight(now_s) {
            "night"
        } else {
            "closed"
        }
        .into(),
    )
}

fn yahoo_ranges(range: &str) -> (&'static str, &'static str) {
    match range {
        "1d" => ("1d", "5m"),
        "5d" => ("5d", "15m"),
        "1mo" => ("1mo", "60m"),
        "6mo" => ("6mo", "1d"),
        "1y" => ("1y", "1d"),
        "5y" => ("5y", "1wk"),
        "max" => ("max", "1mo"),
        _ => ("1d", "5m"),
    }
}

async fn yahoo_chart(c: &reqwest::Client, sym: &str, range: &str) -> Result<Value, String> {
    let (r, i) = yahoo_ranges(range);
    // Intraday ranges carry the pre- and post-market candles too (the price moves there, and live candles built
    // after the close would vanish at the next reload otherwise).
    let pre_post = matches!(range, "1d" | "5d" | "1mo");
    let url = format!("https://query1.finance.yahoo.com/v8/finance/chart/{}?range={r}&interval={i}&includePrePost={pre_post}", enc(sym));
    let v = get_json(c, &url).await?;
    let res = &v["chart"]["result"][0];
    if res.is_null() {
        let msg = v["chart"]["error"]["description"].as_str().unwrap_or("sin datos");
        return Err(msg.to_string());
    }
    Ok(res.clone())
}

fn yahoo_candles(res: &Value) -> Vec<Candle> {
    let ts = res["timestamp"].as_array().cloned().unwrap_or_default();
    let q = &res["indicators"]["quote"][0];
    let col = |k: &str, i: usize| f(&q[k][i]);
    ts.iter()
        .enumerate()
        .filter_map(|(i, t)| {
            let c = col("close", i)?;
            Some(Candle {
                t: t.as_i64()?,
                o: col("open", i).unwrap_or(c),
                h: col("high", i).unwrap_or(c),
                l: col("low", i).unwrap_or(c),
                c,
                v: col("volume", i).unwrap_or(0.0),
            })
        })
        .collect()
}

/// One Yahoo symbol: quote into the hub, intraday candles back (the sparkline).
pub async fn yahoo_snapshot(c: &reqwest::Client, hub: &Hub, sym: &str) -> Result<Vec<Candle>, String> {
    let res = yahoo_chart(c, sym, "1d").await?;
    let m = &res["meta"];
    let ts = m["regularMarketTime"].as_i64().map(|s| s * 1000).unwrap_or_else(now_ms);
    let market = market_from_meta(m, ts.max(now_ms()) / 1000);
    // Before the regular session (pre-market, overnight) the day's change counts from the last regular close.
    let prev = if matches!(market.as_deref(), Some("pre" | "night")) {
        f(&m["regularMarketPrice"])
    } else {
        f(&m["previousClose"]).or_else(|| f(&m["chartPreviousClose"]))
    };
    let candles = yahoo_candles(&res);
    hub.apply(
        &format!("yf:{sym}"),
        Update {
            price: f(&m["regularMarketPrice"]),
            prev_close: prev,
            day_high: f(&m["regularMarketDayHigh"]),
            day_low: f(&m["regularMarketDayLow"]),
            volume: f(&m["regularMarketVolume"]),
            currency: m["currency"].as_str().map(str::to_string),
            name: m["shortName"].as_str().or(m["longName"].as_str()).map(str::to_string),
            market: market.clone(),
            ts,
            src: "rest",
            ..Default::default()
        },
    );
    // Outside the regular session the last extended-hours candle is newer than the regular price.
    if let Some(last) = candles.last().filter(|c| c.t * 1000 > ts && market.as_deref() != Some("open")) {
        hub.apply(&format!("yf:{sym}"), Update { price: Some(last.c), market, ts: last.t * 1000, src: "rest", ..Default::default() });
    }
    Ok(candles)
}

/// All Binance pairs at once (one request): last price and 24 h stats.
pub async fn binance_snapshot(c: &reqwest::Client, hub: &Hub, syms: &[String]) -> Result<(), String> {
    if syms.is_empty() {
        return Ok(());
    }
    let list = format!("[{}]", syms.iter().map(|s| format!("\"{s}\"")).collect::<Vec<_>>().join(","));
    let v = get_json(c, &format!("https://api.binance.com/api/v3/ticker/24hr?symbols={}", enc(&list))).await?;
    for t in v.as_array().into_iter().flatten() {
        let Some(sym) = t["symbol"].as_str() else { continue };
        hub.apply(
            &format!("bn:{sym}"),
            Update {
                price: f(&t["lastPrice"]),
                prev_close: f(&t["openPrice"]),
                day_high: f(&t["highPrice"]),
                day_low: f(&t["lowPrice"]),
                volume: f(&t["quoteVolume"]),
                currency: Some(quote_currency(sym).into()),
                market: Some("24h".into()),
                ts: t["closeTime"].as_i64().unwrap_or_else(now_ms),
                src: "rest",
                ..Default::default()
            },
        );
    }
    Ok(())
}

/// The quote asset of a Binance pair, as a currency label.
pub fn quote_currency(sym: &str) -> &'static str {
    for (suffix, cur) in [("USDT", "USD"), ("USDC", "USD"), ("FDUSD", "USD"), ("BTC", "BTC"), ("EUR", "EUR"), ("BRL", "BRL")] {
        if sym.ends_with(suffix) {
            return cur;
        }
    }
    "USD"
}

fn binance_ranges(range: &str) -> (&'static str, u32) {
    match range {
        "1d" => ("5m", 288),
        "5d" => ("15m", 480),
        "1mo" => ("1h", 720),
        "6mo" => ("1d", 183),
        "1y" => ("1d", 365),
        "5y" => ("1w", 261),
        "max" => ("1M", 1000),
        _ => ("5m", 288),
    }
}

pub async fn history(c: &reqwest::Client, id: &str, range: &str) -> Result<Vec<Candle>, String> {
    let (p, sym) = split_id(id).ok_or("símbolo inválido")?;
    match p {
        "bn" => {
            // All of a coin's history: Yahoo goes back further than Binance (BTC from 2014, Binance from 2017).
            if range == "max" {
                if let Some(base) = sym.strip_suffix("USDT").or_else(|| sym.strip_suffix("USDC")) {
                    if let Ok(res) = yahoo_chart(c, &format!("{base}-USD"), "max").await {
                        let cs = yahoo_candles(&res);
                        if cs.len() > 12 {
                            return Ok(cs);
                        }
                    }
                }
            }
            let (interval, limit) = binance_ranges(range);
            let url = format!("https://api.binance.com/api/v3/klines?symbol={}&interval={interval}&limit={limit}", enc(sym));
            let v = get_json(c, &url).await?;
            Ok(v.as_array()
                .into_iter()
                .flatten()
                .filter_map(|k| {
                    Some(Candle {
                        t: k[0].as_i64()? / 1000,
                        o: f(&k[1])?,
                        h: f(&k[2])?,
                        l: f(&k[3])?,
                        c: f(&k[4])?,
                        v: f(&k[7]).unwrap_or(0.0),
                    })
                })
                .collect())
        }
        "yf" => Ok(yahoo_candles(&yahoo_chart(c, sym, range).await?)),
        _ => Err("fuente desconocida".into()),
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub id: String,
    pub symbol: String,
    pub name: String,
    pub kind: String,
    pub exchange: String,
}

/// Yahoo's search plus the Binance USDT pairs whose base starts with the query.
pub async fn search(c: &reqwest::Client, pairs: &[String], q: &str) -> Result<Vec<SearchHit>, String> {
    let q = q.trim();
    if q.is_empty() {
        return Ok(vec![]);
    }
    let mut out = Vec::new();
    let up = q.to_uppercase();
    for p in pairs.iter().filter(|p| p.starts_with(&up) && (p.ends_with("USDT") || p.ends_with("USDC"))).take(6) {
        out.push(SearchHit { id: format!("bn:{p}"), symbol: p.clone(), name: format!("{} en Binance (en vivo)", &p[..p.len() - 4]), kind: "Cripto".into(), exchange: "Binance".into() });
    }
    let url = format!("https://query2.finance.yahoo.com/v1/finance/search?q={}&quotesCount=12&newsCount=0&listsCount=0", enc(q));
    if let Ok(v) = get_json(c, &url).await {
        for h in v["quotes"].as_array().into_iter().flatten() {
            let Some(sym) = h["symbol"].as_str() else { continue };
            let kind = match h["quoteType"].as_str().unwrap_or("") {
                "EQUITY" => "Acción",
                "ETF" => "ETF",
                "CRYPTOCURRENCY" => "Cripto",
                "FUTURE" => "Futuro",
                "CURRENCY" => "Moneda",
                "INDEX" => "Índice",
                "MUTUALFUND" => "Fondo",
                other => other,
            };
            out.push(SearchHit {
                id: format!("yf:{sym}"),
                symbol: sym.to_string(),
                name: h["shortname"].as_str().or(h["longname"].as_str()).unwrap_or(sym).to_string(),
                kind: kind.to_string(),
                exchange: h["exchDisp"].as_str().unwrap_or("").to_string(),
            });
        }
    }
    Ok(out)
}

/// Every Binance pair name (for search), from the price list: one light request.
pub async fn binance_pairs(c: &reqwest::Client) -> Result<Vec<String>, String> {
    let v = get_json(c, "https://api.binance.com/api/v3/ticker/price").await?;
    Ok(v.as_array().into_iter().flatten().filter_map(|t| t["symbol"].as_str().map(str::to_string)).collect())
}

pub const FX_CODES: [&str; 4] = ["USD", "EUR", "ARS", "BRL"];

/// UYU per unit of each currency, from the two sources side by side.
pub async fn fx(c: &reqwest::Client) -> Value {
    let (d, e) = tokio::join!(
        get_json(c, "https://uy.dolarapi.com/v1/cotizaciones"),
        get_json(c, "https://open.er-api.com/v6/latest/USD")
    );
    let mut dolar = serde_json::Map::new();
    if let Ok(arr) = &d {
        for it in arr.as_array().into_iter().flatten() {
            let code = it["moneda"].as_str().unwrap_or("").to_uppercase();
            dolar.insert(
                code,
                serde_json::json!({ "compra": f(&it["compra"]), "venta": f(&it["venta"]), "nombre": it["nombre"], "fecha": it["fechaActualizacion"] }),
            );
        }
    }
    let mut mid = serde_json::Map::new();
    if let Ok(v) = &e {
        let rates = &v["rates"];
        if let Some(uyu) = f(&rates["UYU"]) {
            for code in FX_CODES {
                if let Some(r) = f(&rates[code]).filter(|r| *r > 0.0) {
                    mid.insert(code.into(), Value::from(uyu / r));
                }
            }
        }
    }
    serde_json::json!({
        "dolarapi": if d.is_ok() { Value::Object(dolar) } else { Value::Null },
        "dolarapiError": d.err(),
        "erapi": if e.is_ok() { Value::Object(mid) } else { Value::Null },
        "erapiError": e.err(),
        "fetchedAt": now_ms(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_split_into_feed_and_symbol() {
        assert_eq!(split_id("yf:GC=F"), Some(("yf", "GC=F")));
        assert_eq!(split_id("bn:"), None);
        assert_eq!(split_id("AAPL"), None);
    }

    #[test]
    fn url_encoding_keeps_symbols_safe() {
        assert_eq!(enc("GC=F"), "GC%3DF");
        assert_eq!(enc("^GSPC"), "%5EGSPC");
        assert_eq!(enc("BTC-USD"), "BTC-USD");
    }

    #[test]
    fn market_state_follows_the_trading_periods() {
        let meta = serde_json::json!({ "instrumentType": "EQUITY", "currentTradingPeriod": {
            "pre": {"start": 100, "end": 200}, "regular": {"start": 200, "end": 300}, "post": {"start": 300, "end": 400} } });
        assert_eq!(market_from_meta(&meta, 150).as_deref(), Some("pre"));
        assert_eq!(market_from_meta(&meta, 250).as_deref(), Some("open"));
        assert_eq!(market_from_meta(&meta, 350).as_deref(), Some("post"));
        assert_eq!(market_from_meta(&meta, 500).as_deref(), Some("closed"));
        assert_eq!(market_from_meta(&serde_json::json!({"instrumentType": "CRYPTOCURRENCY"}), 0).as_deref(), Some("24h"));
    }

    #[test]
    fn new_york_offset_follows_daylight_saving() {
        // 2026: EDT from Sunday 8 March 07:00 UTC to Sunday 1 November 06:00 UTC.
        assert_eq!(ny_offset(1_772_953_199), -5 * 3600); // 2026-03-08 06:59:59 UTC
        assert_eq!(ny_offset(1_772_953_200), -4 * 3600); // 2026-03-08 07:00 UTC
        assert_eq!(ny_offset(1_793_512_799), -4 * 3600); // 2026-11-01 05:59:59 UTC
        assert_eq!(ny_offset(1_793_512_800), -5 * 3600); // 2026-11-01 06:00 UTC
    }

    #[test]
    fn overnight_session_runs_sunday_night_to_friday_morning() {
        let at = |s: &str| {
            // "2026-12-07 21:00" New York (EST) → UTC seconds.
            let (d, t) = s.split_once(' ').unwrap();
            let p: Vec<i64> = d.split('-').chain(t.split(':')).map(|x| x.parse().unwrap()).collect();
            let days = {
                let (y, m) = if p[1] <= 2 { (p[0] - 1, p[1] + 9) } else { (p[0], p[1] - 3) };
                let era = y.div_euclid(400);
                let yoe = y - era * 400;
                era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + (153 * m + 2) / 5 + p[2] - 1 - 719_468
            };
            days * 86_400 + p[3] * 3600 + p[4] * 60 + 5 * 3600
        };
        assert!(us_overnight(at("2026-12-06 21:00"))); // Sunday night: the first session
        assert!(!us_overnight(at("2026-12-06 20:59")));
        assert!(us_overnight(at("2026-12-07 03:59"))); // Monday before the pre-market
        assert!(!us_overnight(at("2026-12-07 04:00")));
        assert!(!us_overnight(at("2026-12-07 20:30"))); // the daily pause
        assert!(us_overnight(at("2026-12-07 23:00")));
        assert!(us_overnight(at("2026-12-11 02:00"))); // Friday early morning
        assert!(!us_overnight(at("2026-12-11 21:00"))); // Friday night: closed until Sunday
        assert!(!us_overnight(at("2026-12-12 23:00")));
        let stock = serde_json::json!({ "instrumentType": "EQUITY", "exchangeTimezoneName": "America/New_York", "currentTradingPeriod": {} });
        assert_eq!(market_from_meta(&stock, at("2026-12-07 23:00")).as_deref(), Some("night"));
        let index = serde_json::json!({ "instrumentType": "INDEX", "exchangeTimezoneName": "America/New_York", "currentTradingPeriod": {} });
        assert_eq!(market_from_meta(&index, at("2026-12-07 23:00")).as_deref(), Some("closed"));
    }

    #[test]
    fn candles_skip_empty_points() {
        let res = serde_json::json!({ "timestamp": [1, 2, 3], "indicators": { "quote": [{
            "open": [1.0, null, 3.0], "high": [1.5, null, 3.5], "low": [0.5, null, 2.5], "close": [1.2, null, 3.1], "volume": [10, null, null] }] } });
        let c = yahoo_candles(&res);
        assert_eq!(c.len(), 2);
        assert_eq!(c[1], Candle { t: 3, o: 3.0, h: 3.5, l: 2.5, c: 3.1, v: 0.0 });
    }
}
