use serde_json::Value;

fn is_secret_key(key: &str) -> bool {
    let low = key.to_ascii_lowercase();
    matches!(low.as_str(), "password" | "secret" | "token" | "ssid")
        || low.ends_with("_password")
        || low.ends_with("_secret")
        || low.ends_with("_token")
        || low.ends_with("_ssid")
}

fn contains_ascii_ci(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() || haystack.len() < needle.len() {
        return false;
    }
    haystack
        .windows(needle.len())
        .any(|w| w.eq_ignore_ascii_case(needle))
}

pub fn has_secret_hint_bytes(b: &[u8]) -> bool {
    contains_ascii_ci(b, b"password")
        || contains_ascii_ci(b, b"secret")
        || contains_ascii_ci(b, b"token")
        || contains_ascii_ci(b, b"ssid")
        || contains_ascii_ci(b, b"\\u")
}

fn has_secret_hint(s: &str) -> bool {
    has_secret_hint_bytes(s.as_bytes())
}

pub fn redact_in_place(value: &mut Value) {
    match value {
        Value::Object(map) => {
            for (k, v) in map.iter_mut() {
                if is_secret_key(k) {
                    *v = Value::String("[REDACTED]".to_string());
                } else {
                    redact_in_place(v);
                }
            }
        }
        Value::Array(arr) => {
            for item in arr.iter_mut() {
                redact_in_place(item);
            }
        }
        Value::String(s) => {
            let trimmed = s.trim_start();
            if (trimmed.starts_with('{') || trimmed.starts_with('[')) && has_secret_hint(s) {
                if let Ok(mut parsed) = serde_json::from_str::<Value>(s) {
                    redact_in_place(&mut parsed);
                    if let Ok(serialized) = serde_json::to_string(&parsed) {
                        *s = serialized;
                    }
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn test_redact_nested_and_escaped() {
        let mut val = json!({
            "ugv_boot_id": "ABC",
            "payload_json": "{\"wifi_ssid\":\"private-net\",\"password\":\"secret123\",\"seq\":1}",
            "nested": {"api_token": "xyz", "ok": 42}
        });
        redact_in_place(&mut val);
        assert_eq!(val["nested"]["api_token"], "[REDACTED]");
        assert_eq!(val["nested"]["ok"], 42);
        let pj: Value = serde_json::from_str(val["payload_json"].as_str().unwrap()).unwrap();
        assert_eq!(pj["wifi_ssid"], "[REDACTED]");
        assert_eq!(pj["password"], "[REDACTED]");
        assert_eq!(pj["seq"], 1);
    }
}
