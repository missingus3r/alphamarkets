//! The few bytes of protobuf Yahoo's price stream speaks (`PricingData`), decoded by hand: one message type is
//! not worth a protobuf toolchain. Field numbers follow the public `pricing.proto` that yfinance ships.

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Pricing {
    pub id: String,
    pub price: Option<f32>,
    /// Milliseconds.
    pub time: Option<i64>,
    pub currency: Option<String>,
    pub exchange: Option<String>,
    pub quote_type: Option<i64>,
    /// 0 pre-market, 1 regular, 2 post-market, 3 extended.
    pub market_hours: Option<i64>,
    pub change_percent: Option<f32>,
    pub day_volume: Option<i64>,
    pub day_high: Option<f32>,
    pub day_low: Option<f32>,
    pub change: Option<f32>,
    pub short_name: Option<String>,
    pub open_price: Option<f32>,
    pub previous_close: Option<f32>,
}

fn varint(b: &[u8], i: &mut usize) -> Option<u64> {
    let mut v: u64 = 0;
    for shift in (0..64).step_by(7) {
        let byte = *b.get(*i)?;
        *i += 1;
        v |= u64::from(byte & 0x7f) << shift;
        if byte & 0x80 == 0 {
            return Some(v);
        }
    }
    None
}

fn zigzag(v: u64) -> i64 {
    ((v >> 1) as i64) ^ -((v & 1) as i64)
}

/// `None` when the bytes are not a well formed message.
pub fn decode(b: &[u8]) -> Option<Pricing> {
    let mut p = Pricing::default();
    let mut i = 0;
    while i < b.len() {
        let key = varint(b, &mut i)?;
        let (field, wire) = (key >> 3, key & 7);
        match wire {
            0 => {
                let v = varint(b, &mut i)?;
                match field {
                    3 => p.time = Some(zigzag(v)),
                    6 => p.quote_type = Some(v as i64),
                    7 => p.market_hours = Some(v as i64),
                    9 => p.day_volume = Some(zigzag(v)),
                    _ => {}
                }
            }
            1 => i = i.checked_add(8).filter(|&n| n <= b.len())?,
            2 => {
                let len = varint(b, &mut i)? as usize;
                let end = i.checked_add(len).filter(|&n| n <= b.len())?;
                let s = || String::from_utf8_lossy(&b[i..end]).into_owned();
                match field {
                    1 => p.id = s(),
                    4 => p.currency = Some(s()),
                    5 => p.exchange = Some(s()),
                    13 => p.short_name = Some(s()),
                    _ => {}
                }
                i = end;
            }
            5 => {
                let end = i.checked_add(4).filter(|&n| n <= b.len())?;
                let f = f32::from_le_bytes(b[i..end].try_into().ok()?);
                match field {
                    2 => p.price = Some(f),
                    8 => p.change_percent = Some(f),
                    10 => p.day_high = Some(f),
                    11 => p.day_low = Some(f),
                    12 => p.change = Some(f),
                    15 => p.open_price = Some(f),
                    16 => p.previous_close = Some(f),
                    _ => {}
                }
                i = end;
            }
            _ => return None,
        }
    }
    Some(p)
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;

    #[test]
    fn decodes_a_real_bitcoin_message() {
        // Captured from wss://streamer.finance.yahoo.com/?version=2 on 2026-12-05.
        let raw = "CgdCVEMtVVNEFWmZJ0cYwIbI7MhoIgNVU0QqA0NDQzApOAFFdmp/wUiAgJC60wZVaWsxR11p4SBHZSiy/sV9aWsxR7ABgICQutMG2AEE4AGAgJC60wboAYCAkLrTBvIBA0JUQ4ECAAAAQBcwc0GJAgAAuJ1f4WhC9QIosv7F/QJ2an/B";
        let bytes = base64::engine::general_purpose::STANDARD.decode(raw).unwrap();
        let p = decode(&bytes).unwrap();
        assert_eq!(p.id, "BTC-USD");
        assert_eq!(p.currency.as_deref(), Some("USD"));
        let price = p.price.unwrap();
        assert!((40_000.0..50_000.0).contains(&price), "{price}");
        // December 2026, in milliseconds.
        let t = p.time.unwrap();
        assert!((1_790_000_000_000..1_800_000_000_000).contains(&t), "{t}");
        assert_eq!(p.market_hours, Some(1));
        assert!(p.change_percent.unwrap().abs() < 20.0);
        assert!(p.day_high.unwrap() >= p.day_low.unwrap());
    }

    #[test]
    fn rejects_truncated_bytes() {
        assert_eq!(decode(&[0x0a, 0x07, b'B']), None);
        assert_eq!(decode(&[0x15, 1, 2]), None);
    }
}
