//! One quote per symbol id ("bn:BTCUSDT", "yf:AAPL") and the hub that merges updates from every feed.
//!
//! Feeds never talk to the window: they `apply` partial updates here, and the emitter task sends the quotes
//! that changed since its last pass (`take_dirty`) as one `quotes` event. That caps the event rate however
//! fast a feed ticks.
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    pub id: String,
    pub price: Option<f64>,
    pub prev_close: Option<f64>,
    pub change: Option<f64>,
    pub change_pct: Option<f64>,
    pub day_high: Option<f64>,
    pub day_low: Option<f64>,
    pub volume: Option<f64>,
    pub currency: Option<String>,
    pub name: Option<String>,
    /// "open" | "pre" | "post" | "night" | "closed" | "24h"
    pub market: Option<String>,
    /// Milliseconds of the last price.
    pub ts: i64,
    /// Which feed gave the last price: "binance" | "yahoo" | "finnhub" | "rest".
    pub src: String,
}

/// A partial update: `None` keeps what the hub already has.
#[derive(Clone, Debug, Default)]
pub struct Update {
    pub price: Option<f64>,
    pub prev_close: Option<f64>,
    pub change: Option<f64>,
    pub change_pct: Option<f64>,
    pub day_high: Option<f64>,
    pub day_low: Option<f64>,
    pub volume: Option<f64>,
    pub currency: Option<String>,
    pub name: Option<String>,
    pub market: Option<String>,
    pub ts: i64,
    pub src: &'static str,
}

#[derive(Default)]
pub struct Hub {
    inner: Mutex<HubInner>,
}

#[derive(Default)]
struct HubInner {
    quotes: HashMap<String, Quote>,
    dirty: HashSet<String>,
}

impl Hub {
    /// Merges `u` into the quote of `id`. A price older than the one held (a slow REST answer after a live
    /// tick) only fills fields that are still empty.
    pub fn apply(&self, id: &str, u: Update) {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let q = g.quotes.entry(id.to_string()).or_insert_with(|| Quote { id: id.to_string(), ..Default::default() });
        let stale = u.ts < q.ts;
        let before = q.clone();
        fn set<T: Clone>(dst: &mut Option<T>, v: Option<T>, stale: bool) {
            if let Some(v) = v {
                if !stale || dst.is_none() {
                    *dst = Some(v);
                }
            }
        }
        set(&mut q.prev_close, u.prev_close, false);
        set(&mut q.currency, u.currency, false);
        set(&mut q.name, u.name, false);
        set(&mut q.price, u.price, stale);
        set(&mut q.day_high, u.day_high, stale);
        set(&mut q.day_low, u.day_low, stale);
        set(&mut q.volume, u.volume, stale);
        set(&mut q.market, u.market, stale);
        if !stale {
            if u.price.is_some() {
                q.ts = u.ts;
                q.src = u.src.to_string();
            }
            // A feed that knows the change (Yahoo's stream) wins; otherwise it comes from the previous close.
            match (u.change, u.change_pct) {
                (Some(c), Some(p)) => {
                    q.change = Some(c);
                    q.change_pct = Some(p);
                }
                _ => {
                    if let (Some(p), Some(pc)) = (q.price, q.prev_close) {
                        if pc != 0.0 {
                            q.change = Some(p - pc);
                            q.change_pct = Some((p - pc) / pc * 100.0);
                        }
                    }
                }
            }
            // The day's range always contains the last price.
            if let Some(p) = q.price {
                if q.day_high.is_some_and(|h| p > h) {
                    q.day_high = Some(p);
                }
                if q.day_low.is_some_and(|l| p < l) {
                    q.day_low = Some(p);
                }
            }
        }
        if *q != before {
            g.dirty.insert(id.to_string());
        }
    }

    pub fn take_dirty(&self) -> Vec<Quote> {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let ids: Vec<String> = g.dirty.drain().collect();
        ids.iter().filter_map(|id| g.quotes.get(id).cloned()).collect()
    }

    pub fn all(&self) -> Vec<Quote> {
        let g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.quotes.values().cloned().collect()
    }

    pub fn get(&self, id: &str) -> Option<Quote> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner()).quotes.get(id).cloned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn up(price: f64, ts: i64) -> Update {
        Update { price: Some(price), ts, src: "binance", ..Default::default() }
    }

    #[test]
    fn change_comes_from_the_previous_close() {
        let h = Hub::default();
        h.apply("x", Update { prev_close: Some(100.0), ts: 1, ..Default::default() });
        h.apply("x", up(110.0, 2));
        let q = h.get("x").unwrap();
        assert_eq!(q.change, Some(10.0));
        assert!((q.change_pct.unwrap() - 10.0).abs() < 1e-9);
        assert_eq!(q.src, "binance");
    }

    #[test]
    fn an_older_price_does_not_replace_a_newer_one() {
        let h = Hub::default();
        h.apply("x", up(110.0, 10));
        h.apply("x", Update { price: Some(90.0), day_high: Some(120.0), ts: 5, src: "rest", ..Default::default() });
        let q = h.get("x").unwrap();
        assert_eq!(q.price, Some(110.0));
        assert_eq!(q.day_high, Some(120.0), "empty fields are still filled");
        assert_eq!(q.src, "binance");
    }

    #[test]
    fn the_day_range_stretches_to_the_last_price() {
        let h = Hub::default();
        h.apply("x", Update { price: Some(100.0), day_high: Some(105.0), day_low: Some(95.0), ts: 1, src: "rest", ..Default::default() });
        h.apply("x", up(107.0, 2));
        assert_eq!(h.get("x").unwrap().day_high, Some(107.0));
    }

    #[test]
    fn only_real_changes_are_dirty() {
        let h = Hub::default();
        h.apply("x", up(1.0, 1));
        assert_eq!(h.take_dirty().len(), 1);
        h.apply("x", up(1.0, 1));
        assert!(h.take_dirty().is_empty());
    }
}
