use std::borrow::Cow;
use std::fmt;
use std::io::Write;

use flate2::write::GzEncoder;
use flate2::Compression;
use serde::de::{self, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer};
use serde_json::{Map, Value};

use crate::redact::{has_secret_hint_bytes, redact_in_place};

const FIELDS: [&str; 10] = [
    "record_type",
    "ugv_boot_id",
    "node_id",
    "boot_id",
    "rx_uptime_ms",
    "logger_timestamp_local",
    "status",
    "seq",
    "pdr_est_pct",
    "raw_json",
];

enum CsvScalar<'a> {
    Null,
    Bool(bool),
    I64(i64),
    U64(u64),
    F64(f64),
    Str(Cow<'a, str>),
    Other(Value),
}

impl<'de: 'a, 'a> Deserialize<'de> for CsvScalar<'a> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ScalarVisitor;
        impl<'de> Visitor<'de> for ScalarVisitor {
            type Value = CsvScalar<'de>;

            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("a JSON scalar or value")
            }
            fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(CsvScalar::Null)
            }
            fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(CsvScalar::Null)
            }
            fn visit_bool<E: de::Error>(self, v: bool) -> Result<Self::Value, E> {
                Ok(CsvScalar::Bool(v))
            }
            fn visit_i64<E: de::Error>(self, v: i64) -> Result<Self::Value, E> {
                Ok(CsvScalar::I64(v))
            }
            fn visit_u64<E: de::Error>(self, v: u64) -> Result<Self::Value, E> {
                Ok(CsvScalar::U64(v))
            }
            fn visit_f64<E: de::Error>(self, v: f64) -> Result<Self::Value, E> {
                Ok(CsvScalar::F64(v))
            }
            fn visit_borrowed_str<E: de::Error>(self, v: &'de str) -> Result<Self::Value, E> {
                Ok(CsvScalar::Str(Cow::Borrowed(v)))
            }
            fn visit_str<E: de::Error>(self, v: &str) -> Result<Self::Value, E> {
                Ok(CsvScalar::Str(Cow::Owned(v.to_owned())))
            }
            fn visit_string<E: de::Error>(self, v: String) -> Result<Self::Value, E> {
                Ok(CsvScalar::Str(Cow::Owned(v)))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                let mut vec = Vec::new();
                while let Some(el) = seq.next_element::<Value>()? {
                    vec.push(el);
                }
                Ok(CsvScalar::Other(Value::Array(vec)))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut m = Map::new();
                while let Some((k, v)) = map.next_entry::<String, Value>()? {
                    m.insert(k, v);
                }
                Ok(CsvScalar::Other(Value::Object(m)))
            }
        }
        deserializer.deserialize_any(ScalarVisitor)
    }
}

impl<'a> CsvScalar<'a> {
    fn to_csv_cow(&self) -> Cow<'_, str> {
        match self {
            CsvScalar::Null => Cow::Borrowed(""),
            CsvScalar::Bool(b) => Cow::Borrowed(if *b { "True" } else { "False" }),
            CsvScalar::I64(n) => Cow::Owned(n.to_string()),
            CsvScalar::U64(n) => Cow::Owned(n.to_string()),
            CsvScalar::F64(n) => Cow::Owned(serde_json::json!(n).to_string()),
            CsvScalar::Str(s) => Cow::Borrowed(s.as_ref()),
            CsvScalar::Other(v) => Cow::Owned(serde_json::to_string(v).unwrap_or_default()),
        }
    }
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct CsvRowBorrowed<'a> {
    #[serde(borrow)]
    record_type: Option<CsvScalar<'a>>,
    #[serde(borrow)]
    ugv_boot_id: Option<CsvScalar<'a>>,
    #[serde(borrow)]
    node_id: Option<CsvScalar<'a>>,
    #[serde(borrow)]
    boot_id: Option<CsvScalar<'a>>,
    #[serde(borrow)]
    rx_uptime_ms: Option<CsvScalar<'a>>,
    #[serde(borrow)]
    logger_timestamp_local: Option<CsvScalar<'a>>,
    #[serde(borrow)]
    status: Option<CsvScalar<'a>>,
    #[serde(borrow)]
    seq: Option<CsvScalar<'a>>,
    #[serde(borrow)]
    pdr_est_pct: Option<CsvScalar<'a>>,
}

fn write_csv_safe_cell(out: &mut Vec<u8>, text: &str) {
    let trimmed = text.trim_start();
    let needs_prefix = trimmed.starts_with(['=', '+', '-', '@', '\t', '\r']);
    let needs_quote = text.bytes().any(|b| matches!(b, b',' | b'"' | b'\n' | b'\r'));
    if !needs_quote {
        if needs_prefix {
            out.push(b'\'');
        }
        out.extend_from_slice(text.as_bytes());
        return;
    }
    out.push(b'"');
    if needs_prefix {
        out.push(b'\'');
    }
    for &b in text.as_bytes() {
        if b == b'"' {
            out.extend_from_slice(b"\"\"");
        } else {
            out.push(b);
        }
    }
    out.push(b'"');
}

fn value_to_csv_str(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Bool(b)) => if *b { "True".to_string() } else { "False".to_string() },
        Some(Value::Number(n)) => n.to_string(),
        Some(other) => serde_json::to_string(other).unwrap_or_default(),
    }
}

pub fn export_csv_ndjson(ndjson: &[u8], compress_gzip: bool) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(ndjson.len().saturating_add(1024));
    out.extend_from_slice("\u{FEFF}".as_bytes());
    out.extend_from_slice(FIELDS.join(",").as_bytes());
    out.extend_from_slice(b"\r\n");

    for line in ndjson.split(|&b| b == b'\n') {
        let line = if line.ends_with(b"\r") {
            &line[..line.len() - 1]
        } else {
            line
        };
        if line.iter().all(|b| b.is_ascii_whitespace()) {
            continue;
        }
        if !has_secret_hint_bytes(line) {
            let row: CsvRowBorrowed = serde_json::from_slice(line)
                .map_err(|e| format!("Invalid record JSON during CSV export: {e}"))?;
            let line_str = std::str::from_utf8(line)
                .map_err(|e| format!("Invalid UTF-8 record during CSV export: {e}"))?
                .trim();
            let cells = [
                row.record_type.as_ref().map_or(Cow::Borrowed(""), CsvScalar::to_csv_cow),
                row.ugv_boot_id.as_ref().map_or(Cow::Borrowed(""), CsvScalar::to_csv_cow),
                row.node_id.as_ref().map_or(Cow::Borrowed(""), CsvScalar::to_csv_cow),
                row.boot_id.as_ref().map_or(Cow::Borrowed(""), CsvScalar::to_csv_cow),
                row.rx_uptime_ms.as_ref().map_or(Cow::Borrowed(""), CsvScalar::to_csv_cow),
                row.logger_timestamp_local.as_ref().map_or(Cow::Borrowed(""), CsvScalar::to_csv_cow),
                row.status.as_ref().map_or(Cow::Borrowed(""), CsvScalar::to_csv_cow),
                row.seq.as_ref().map_or(Cow::Borrowed(""), CsvScalar::to_csv_cow),
                row.pdr_est_pct.as_ref().map_or(Cow::Borrowed(""), CsvScalar::to_csv_cow),
            ];
            for (idx, cell) in cells.iter().enumerate() {
                if idx > 0 {
                    out.push(b',');
                }
                write_csv_safe_cell(&mut out, cell.as_ref());
            }
            out.push(b',');
            write_csv_safe_cell(&mut out, line_str);
            out.extend_from_slice(b"\r\n");
            continue;
        }

        let mut val: Value = serde_json::from_slice(line)
            .map_err(|e| format!("Invalid record JSON during CSV export: {e}"))?;
        redact_in_place(&mut val);
        let obj: &Map<String, Value> = val
            .as_object()
            .ok_or_else(|| "CSV export record must be a JSON object".to_string())?;
        let raw_json_str = serde_json::to_string(&val)
            .map_err(|e| format!("Failed to serialize raw_json: {e}"))?;
        for (idx, field) in FIELDS.iter().enumerate() {
            if idx > 0 {
                out.push(b',');
            }
            if *field == "raw_json" {
                write_csv_safe_cell(&mut out, &raw_json_str);
            } else {
                let raw_cell = value_to_csv_str(obj.get(*field));
                write_csv_safe_cell(&mut out, &raw_cell);
            }
        }
        out.extend_from_slice(b"\r\n");
    }

    if compress_gzip {
        let mut enc = GzEncoder::new(Vec::new(), Compression::new(5));
        enc.write_all(&out).map_err(|e| format!("gzip write failed: {e}"))?;
        enc.finish().map_err(|e| format!("gzip finish failed: {e}"))
    } else {
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_csv_export_formula_and_redaction() {
        let line1 = br#"{"record_type":"udp_rx","ugv_boot_id":"=SUM(A1)","node_id":1,"boot_id":"B1","rx_uptime_ms":1000,"logger_timestamp_local":"2026-11-11T10:00:00+07:00","status":"ACCEPTED","seq":1,"pdr_est_pct":100,"password":"secret"}"#;
        let csv_bytes = export_csv_ndjson(line1, false).unwrap();
        let text = String::from_utf8(csv_bytes).unwrap();
        assert!(text.starts_with('\u{FEFF}'));
        assert!(text.contains("'=SUM(A1)"));
        assert!(text.contains("[REDACTED]"));
        assert!(!text.contains("\"secret\""));

        let line2 = br#"{"record_type":"udp_rx","ugv_boot_id":"U1","node_id":2,"boot_id":"B2","rx_uptime_ms":2000,"logger_timestamp_local":"2026-11-11T10:00:01+07:00","status":"ACCEPTED","seq":2,"pdr_est_pct":100.0,"extra":42}"#;
        let csv_bytes2 = export_csv_ndjson(line2, false).unwrap();
        let text2 = String::from_utf8(csv_bytes2).unwrap();
        assert!(text2.contains("udp_rx,U1,2,B2,2000"));
        assert!(text2.contains("\"\"extra\"\":42"));
    }
}
