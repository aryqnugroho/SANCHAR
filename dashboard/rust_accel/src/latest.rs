use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::HashMap;

use serde_json::{json, Map, Value};

pub const NODE_NAMES: [(i64, &str); 3] = [(1, "SHM"), (2, "STABILITY"), (3, "VICTIM")];

pub fn as_number(v: Option<&Value>) -> Option<f64> {
    match v? {
        Value::Number(n) => n.as_f64().filter(|x| x.is_finite()),
        Value::String(s) if !s.is_empty() => s.parse::<f64>().ok().filter(|x| x.is_finite()),
        _ => None,
    }
}

pub fn as_node_id(v: Option<&Value>) -> Option<i64> {
    match v? {
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                if (1..=3).contains(&i) {
                    return Some(i);
                }
            } else if let Some(f) = n.as_f64() {
                if f.is_finite() && f.fract() == 0.0 {
                    let i = f as i64;
                    if (1..=3).contains(&i) {
                        return Some(i);
                    }
                }
            }
            None
        }
        _ => None,
    }
}

pub fn object_json(v: Option<&Value>) -> Map<String, Value> {
    match v {
        Some(Value::Object(m)) => m.clone(),
        Some(Value::String(s)) if !s.is_empty() => {
            if let Ok(Value::Object(m)) = serde_json::from_str::<Value>(s) {
                m
            } else {
                Map::new()
            }
        }
        _ => Map::new(),
    }
}

fn truthy_str(v: Option<&Value>) -> Option<String> {
    match v {
        Some(Value::String(s)) if !s.is_empty() => Some(s.clone()),
        _ => None,
    }
}

fn lazy_boot(rec: &Map<String, Value>) -> Value {
    if let Some(b) = rec.get("boot_id") {
        if !b.is_null() && b.as_str() != Some("") {
            return b.clone();
        }
    }
    if let Some(pj) = rec.get("payload_json") {
        if !pj.is_null() && pj.as_str() != Some("") {
            let obj = object_json(Some(pj));
            if let Some(b) = obj.get("boot_id") {
                return b.clone();
            }
        }
    }
    Value::Null
}

fn payload_values(rec: &Map<String, Value>, state: &mut Map<String, Value>) {
    let pj = rec.get("payload_json").cloned().unwrap_or(Value::Null);
    let payload = object_json(rec.get("payload_json"));
    let data = payload
        .get("data")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();
    let decision = if let Some(d) = data.get("decision").and_then(|v| v.as_object()) {
        d.clone()
    } else {
        object_json(rec.get("decision"))
    };

    let boot_id = if let Some(b) = rec.get("boot_id").filter(|v| !v.is_null() && v.as_str() != Some("")) {
        b.clone()
    } else {
        payload.get("boot_id").cloned().unwrap_or(Value::Null)
    };
    let dec_class = decision
        .get("class")
        .filter(|v| !v.is_null() && v.as_str() != Some(""))
        .or_else(|| decision.get("event_class").filter(|v| !v.is_null() && v.as_str() != Some("")))
        .or_else(|| rec.get("decision_class"))
        .cloned()
        .unwrap_or(Value::Null);
    let dec_score = decision
        .get("score")
        .or_else(|| rec.get("decision_score"))
        .cloned()
        .unwrap_or(Value::Null);

    state.insert("payload_json".into(), pj);
    state.insert("boot_id".into(), boot_id);
    state.insert("decision_class".into(), dec_class);
    state.insert("decision_score".into(), dec_score);
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
struct SeqKey(i64, u64);

fn seq_key(nid: i64, seq: f64) -> SeqKey {
    let norm = if seq == 0.0 { 0.0 } else { seq };
    SeqKey(nid, norm.to_bits())
}

#[derive(Clone, PartialEq, Eq, Hash)]
enum BootKey {
    None,
    Str(String),
}

fn boot_key_opt(v: Option<&str>) -> BootKey {
    match v {
        None => BootKey::None,
        Some(s) => BootKey::Str(s.to_owned()),
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum LatestKind {
    UdpRx,
    WifiStatus,
    ClusterSnapshot,
    NodeStateTransition,
}

pub struct LatestHint<'a> {
    pub idx: usize,
    pub kind: LatestKind,
    pub ugv_boot_id: Option<Cow<'a, str>>,
    pub wall_time: Option<f64>,
    pub rx_uptime_ms: Option<f64>,
    pub node_id: Option<i64>,
    pub accepted: bool,
    pub seq: Option<f64>,
    pub boot_id: Option<Cow<'a, str>>,
    pub has_payload_json: bool,
    pub rssi_valid: bool,
    pub rssi_dbm: Option<Value>,
}

/// Zero-copy / lazy latest-state reconstruction over raw NDJSON line slices.
/// Only parses full `Map<String, Value>` for non-udp_rx events in the winning run
/// and at most the <=3 final winning `pending_source` records.
pub fn reconstruct_latest_hints(
    lines: &[&[u8]],
    hints: &[LatestHint<'_>],
) -> Result<(Vec<Value>, Value), String> {
    if hints.is_empty() {
        let empty = NODE_NAMES
            .iter()
            .map(|(n, name)| {
                json!({
                    "node_id": n,
                    "node_name": name,
                    "has_data": Value::Null,
                    "link_state": "UNKNOWN",
                    "data_state": "UNKNOWN",
                    "payload_json": Value::Null,
                    "derived": false
                })
            })
            .collect();
        return Ok((empty, Value::Null));
    }

    let last = hints
        .iter()
        .max_by(|a, b| {
            let ka = (a.wall_time.is_some(), a.wall_time.unwrap_or(a.idx as f64), a.idx);
            let kb = (b.wall_time.is_some(), b.wall_time.unwrap_or(b.idx as f64), b.idx);
            ka.0
                .cmp(&kb.0)
                .then_with(|| ka.1.partial_cmp(&kb.1).unwrap_or(Ordering::Equal))
                .then_with(|| ka.2.cmp(&kb.2))
        })
        .unwrap();

    let run_opt = last.ugv_boot_id.as_deref();
    let run_val = match run_opt {
        Some(s) => Value::String(s.to_owned()),
        None => Value::Null,
    };

    let mut events: Vec<&LatestHint<'_>> = hints
        .iter()
        .filter(|h| h.ugv_boot_id.as_deref() == run_opt)
        .collect();

    let host_order = events.iter().all(|h| h.wall_time.is_some());
    if host_order {
        events.sort_by(|a, b| {
            a.wall_time
                .unwrap()
                .partial_cmp(&b.wall_time.unwrap())
                .unwrap_or(Ordering::Equal)
                .then_with(|| a.idx.cmp(&b.idx))
        });
    } else {
        events.sort_by(|a, b| {
            let ka = a.rx_uptime_ms.unwrap_or(a.idx as f64);
            let kb = b.rx_uptime_ms.unwrap_or(b.idx as f64);
            ka.partial_cmp(&kb)
                .unwrap_or(Ordering::Equal)
                .then_with(|| a.idx.cmp(&b.idx))
        });
    }

    let mut states: [Map<String, Value>; 3] = std::array::from_fn(|idx| {
        let (n, name) = NODE_NAMES[idx];
        let mut m = Map::new();
        m.insert("node_id".into(), Value::Number(n.into()));
        m.insert("node_name".into(), Value::String(name.into()));
        m.insert("ugv_boot_id".into(), run_val.clone());
        m.insert("has_data".into(), Value::Null);
        m.insert("link_state".into(), Value::String("UNKNOWN".into()));
        m.insert("data_state".into(), Value::String("UNKNOWN".into()));
        m.insert("payload_json".into(), Value::Null);
        m.insert("boot_id".into(), Value::Null);
        m.insert("derived".into(), Value::Bool(false));
        m
    });

    // Store line index in `accepted_by_sequence` — zero heap Map allocations for 3500+ udp_rx!
    let mut accepted_by_sequence: HashMap<SeqKey, HashMap<BootKey, usize>> = HashMap::new();
    let mut pending_source: [Option<usize>; 3] = [None, None, None];

    fn parse_line_obj(line: &[u8]) -> Result<Map<String, Value>, String> {
        let v: Value = serde_json::from_slice(line).map_err(|e| format!("Invalid JSON: {e}"))?;
        match v {
            Value::Object(m) => Ok(m),
            _ => Err("Expected JSON object".into()),
        }
    }

    fn lazy_boot_from_line(hint: &LatestHint<'_>, lines: &[&[u8]]) -> Result<Value, String> {
        if let Some(b) = hint.boot_id.as_deref().filter(|s| !s.is_empty()) {
            return Ok(Value::String(b.to_owned()));
        }
        if hint.has_payload_json {
            let rec = parse_line_obj(lines[hint.idx])?;
            return Ok(lazy_boot(&rec));
        }
        Ok(Value::Null)
    }

    fn observed_node(
        node: &Map<String, Value>,
        record: &Map<String, Value>,
        run_val: &Value,
        lines: &[&[u8]],
        states: &mut [Map<String, Value>; 3],
        accepted_by_sequence: &HashMap<SeqKey, HashMap<BootKey, usize>>,
        pending_source: &mut [Option<usize>; 3],
    ) -> Result<(), String> {
        let Some(nid) = as_node_id(node.get("node_id")) else {
            return Ok(());
        };
        let slot = (nid - 1) as usize;
        let state = &mut states[slot];
        let prev_boot = truthy_str(state.get("boot_id"));

        for (k, v) in node {
            state.insert(k.clone(), v.clone());
        }
        state.insert("ugv_boot_id".into(), run_val.clone());
        state.insert(
            "observed_uptime_ms".into(),
            record.get("rx_uptime_ms").cloned().unwrap_or(Value::Null),
        );
        state.insert(
            "observed_at".into(),
            record
                .get("logger_timestamp_local")
                .cloned()
                .unwrap_or(Value::Null),
        );
        state.insert("derived".into(), Value::Bool(false));
        let rtype_upper = record
            .get("record_type")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_ascii_uppercase();
        state.insert("state_basis".into(), Value::String(rtype_upper));

        state.insert("payload_json".into(), Value::Null);
        state.insert(
            "boot_id".into(),
            node.get("boot_id").cloned().unwrap_or(Value::Null),
        );
        state.insert("decision_class".into(), Value::Null);
        state.insert("decision_score".into(), Value::Null);
        state.insert("payload_source".into(), Value::Null);
        state.insert("age_is_estimate".into(), Value::Bool(false));
        state.insert(
            "age_ms".into(),
            node.get("age_ms").cloned().unwrap_or(Value::Null),
        );
        state.insert(
            "state_version".into(),
            node.get("state_version").cloned().unwrap_or(Value::Null),
        );

        if node.get("has_data") == Some(&Value::Bool(false)) {
            state.insert("payload_status".into(), Value::String("NO DATA".into()));
            state.insert(
                "latest_seq".into(),
                node.get("latest_seq").cloned().unwrap_or(Value::Null),
            );
            pending_source[slot] = None;
        } else {
            let target = as_number(node.get("latest_seq"));
            let raw_own = node.get("payload_json");
            let own_payload = match raw_own {
                Some(v) if !v.is_null() && v.as_str() != Some("") => object_json(Some(v)),
                _ => Map::new(),
            };
            let inline_ok = if let Some(tgt) = target {
                tgt > 0.0
                    && !own_payload.is_empty()
                    && as_node_id(own_payload.get("node_id")) == Some(nid)
                    && as_number(own_payload.get("seq")) == Some(tgt)
                    && (truthy_str(node.get("boot_id")).is_none()
                        || own_payload.get("boot_id") == node.get("boot_id"))
            } else {
                false
            };
            if inline_ok {
                payload_values(node, state);
                state.insert(
                    "payload_source".into(),
                    Value::String("CLUSTER_SNAPSHOT".into()),
                );
                state.insert("payload_status".into(), Value::String("AVAILABLE".into()));
                pending_source[slot] = None;
            } else {
                let boot = truthy_str(node.get("boot_id")).or(prev_boot);
                let matched_idx = target.and_then(|tgt| {
                    let candidates = accepted_by_sequence.get(&seq_key(nid, tgt))?;
                    if let Some(ref b) = boot {
                        candidates.get(&BootKey::Str(b.clone())).copied()
                    } else if candidates.len() == 1 {
                        candidates.values().next().copied()
                    } else {
                        None
                    }
                });
                if let Some(m_idx) = matched_idx {
                    let m_rec = parse_line_obj(lines[m_idx])?;
                    let pj = m_rec.get("payload_json").cloned().unwrap_or(Value::Null);
                    let has_pj = !pj.is_null() && pj.as_str() != Some("");
                    state.insert("payload_json".into(), pj);
                    state.insert("boot_id".into(), lazy_boot(&m_rec));
                    state.insert(
                        "payload_source".into(),
                        Value::String("MATCHED_TELEMETRY".into()),
                    );
                    state.insert(
                        "payload_status".into(),
                        Value::String(
                            if has_pj {
                                "AVAILABLE"
                            } else {
                                "NOT AVAILABLE IN SOURCE"
                            }
                            .into(),
                        ),
                    );
                    pending_source[slot] = Some(m_idx);
                } else {
                    state.insert(
                        "payload_status".into(),
                        Value::String("NOT AVAILABLE IN SOURCE".into()),
                    );
                    pending_source[slot] = None;
                }
            }
        }
        if record.get("record_type").and_then(|v| v.as_str()) == Some("cluster_snapshot") {
            state.insert(
                "snapshot_uptime_ms".into(),
                record.get("rx_uptime_ms").cloned().unwrap_or(Value::Null),
            );
        }
        Ok(())
    }

    for hint in events {
        match hint.kind {
            LatestKind::UdpRx => {
                if !hint.accepted {
                    continue;
                }
                let Some(nid) = hint.node_id else {
                    continue;
                };
                let Some(seq) = hint.seq else {
                    continue;
                };
                if seq <= 0.0 {
                    continue;
                }
                accepted_by_sequence
                    .entry(seq_key(nid, seq))
                    .or_default()
                    .insert(boot_key_opt(hint.boot_id.as_deref()), hint.idx);
                let slot = (nid - 1) as usize;
                let state = &mut states[slot];
                let last_seq = as_number(state.get("latest_seq"));
                let boot_matches = match (state.get("boot_id"), hint.boot_id.as_deref()) {
                    (None | Some(Value::Null), None) => true,
                    (Some(Value::String(sb)), Some(hb)) => sb == hb,
                    _ => false,
                };
                if boot_matches && last_seq.is_some_and(|ls| seq <= ls) {
                    continue;
                }
                let previous_version = state.get("state_version").cloned().unwrap_or(Value::Null);
                let boot_val = lazy_boot_from_line(hint, lines)?;
                state.insert(
                    "payload_json".into(),
                    if hint.has_payload_json {
                        Value::Bool(true)
                    } else {
                        Value::Null
                    },
                );
                state.insert("boot_id".into(), boot_val);
                state.insert("decision_class".into(), Value::Null);
                state.insert("decision_score".into(), Value::Null);
                let seq_val = if seq.fract() == 0.0 && seq >= i64::MIN as f64 && seq <= i64::MAX as f64 {
                    Value::Number((seq as i64).into())
                } else {
                    json!(seq)
                };
                state.insert("latest_seq".into(), seq_val);
                state.insert("has_data".into(), Value::Bool(true));
                state.insert("data_state".into(), Value::String("AVAILABLE".into()));
                state.insert("age_ms".into(), Value::Number(0.into()));
                state.insert("age_is_estimate".into(), Value::Bool(true));
                state.insert("state_version".into(), Value::Null);
                state.insert("last_reported_state_version".into(), previous_version);
                state.insert("derived".into(), Value::Bool(true));
                state.insert(
                    "state_basis".into(),
                    Value::String("DERIVED_ACCEPTED_TELEMETRY".into()),
                );
                state.insert("payload_source".into(), Value::String("TELEMETRY".into()));
                state.insert(
                    "payload_status".into(),
                    Value::String(
                        if hint.has_payload_json {
                            "AVAILABLE"
                        } else {
                            "NOT AVAILABLE IN SOURCE"
                        }
                        .into(),
                    ),
                );
                state.remove("snapshot_uptime_ms");
                if hint.rssi_valid {
                    state.insert("rssi_valid".into(), Value::Bool(true));
                    if let Some(ref rv) = hint.rssi_dbm {
                        state.insert("rssi_dbm".into(), rv.clone());
                    }
                }
                pending_source[slot] = Some(hint.idx);
            }
            LatestKind::WifiStatus | LatestKind::ClusterSnapshot => {
                let record = parse_line_obj(lines[hint.idx])?;
                if let Some(nodes) = record.get("nodes").and_then(|v| v.as_array()) {
                    for node_val in nodes {
                        if let Some(node_obj) = node_val.as_object() {
                            observed_node(
                                node_obj,
                                &record,
                                &run_val,
                                lines,
                                &mut states,
                                &accepted_by_sequence,
                                &mut pending_source,
                            )?;
                        }
                    }
                }
            }
            LatestKind::NodeStateTransition => {
                let record = parse_line_obj(lines[hint.idx])?;
                let mut merged = record.clone();
                let ds = record
                    .get("new_data_state")
                    .filter(|v| !v.is_null() && v.as_str() != Some(""))
                    .or_else(|| record.get("data_state"))
                    .cloned()
                    .unwrap_or(Value::Null);
                merged.insert("data_state".into(), ds);
                observed_node(
                    &merged,
                    &record,
                    &run_val,
                    lines,
                    &mut states,
                    &accepted_by_sequence,
                    &mut pending_source,
                )?;
            }
        }
    }

    for (slot, src_idx) in pending_source.into_iter().enumerate() {
        if let Some(idx) = src_idx {
            let rec = parse_line_obj(lines[idx])?;
            payload_values(&rec, &mut states[slot]);
            if states[slot].get("payload_source").and_then(|v| v.as_str()) == Some("TELEMETRY") {
                states[slot].insert(
                    "latest_seq".into(),
                    rec.get("seq").cloned().unwrap_or(Value::Null),
                );
                states[slot].insert(
                    "observed_uptime_ms".into(),
                    rec.get("rx_uptime_ms").cloned().unwrap_or(Value::Null),
                );
                states[slot].insert(
                    "observed_at".into(),
                    rec.get("logger_timestamp_local").cloned().unwrap_or(Value::Null),
                );
            }
        }
    }

    Ok((states.into_iter().map(Value::Object).collect(), run_val))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::time::parse_wall_time;

    #[test]
    fn test_ambiguous_boot_and_latest_match() {
        let raw_lines: Vec<&[u8]> = vec![
            br#"{"record_type":"udp_rx","node_id":1,"boot_id":"NODE-A","seq":8,"ugv_boot_id":"RUN-A","status":"ACCEPTED","rx_uptime_ms":8000,"payload_json":"{\"node_id\":1,\"seq\":8,\"variant\":1}"}"#,
            br#"{"record_type":"udp_rx","node_id":1,"boot_id":"NODE-B","seq":8,"ugv_boot_id":"RUN-A","status":"ACCEPTED","rx_uptime_ms":8200,"payload_json":"{\"node_id\":1,\"seq\":8,\"variant\":2}"}"#,
            br#"{"record_type":"wifi_status","ugv_boot_id":"RUN-A","rx_uptime_ms":8300,"nodes":[{"node_id":1,"latest_seq":8,"has_data":false}]}"#,
            br#"{"record_type":"wifi_status","ugv_boot_id":"RUN-A","rx_uptime_ms":8400,"nodes":[{"node_id":1,"latest_seq":8,"has_data":true}]}"#,
        ];
        let hints: Vec<LatestHint<'_>> = raw_lines
            .iter()
            .enumerate()
            .map(|(i, b)| {
                let v: Value = serde_json::from_slice(b).unwrap();
                let m = v.as_object().unwrap();
                let rt = m.get("record_type").and_then(|x| x.as_str()).unwrap();
                LatestHint {
                    idx: i,
                    kind: if rt == "udp_rx" { LatestKind::UdpRx } else { LatestKind::WifiStatus },
                    ugv_boot_id: Some(Cow::Borrowed("RUN-A")),
                    wall_time: m.get("logger_timestamp_local").and_then(|x| x.as_str()).and_then(parse_wall_time),
                    rx_uptime_ms: as_number(m.get("rx_uptime_ms")),
                    node_id: as_node_id(m.get("node_id")),
                    accepted: m.get("status").and_then(|x| x.as_str()) == Some("ACCEPTED"),
                    seq: as_number(m.get("seq")),
                    boot_id: match i {
                        0 => Some(Cow::Borrowed("NODE-A")),
                        1 => Some(Cow::Borrowed("NODE-B")),
                        _ => None,
                    },
                    has_payload_json: m.get("payload_json").is_some(),
                    rssi_valid: false,
                    rssi_dbm: None,
                }
            })
            .collect();
        let (states, run) = reconstruct_latest_hints(&raw_lines, &hints).unwrap();
        assert_eq!(run, Value::String("RUN-A".into()));
        assert_eq!(states[0]["payload_json"], Value::Null);
        assert_eq!(states[0]["payload_status"], "NOT AVAILABLE IN SOURCE");
    }
}
