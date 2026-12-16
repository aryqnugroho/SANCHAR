use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fmt;
use std::sync::{Arc, Mutex, OnceLock};

use serde::de::{self, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Map, Value};

use crate::latest::{reconstruct_latest_hints, LatestHint, LatestKind, NODE_NAMES};
use crate::time::parse_wall_time;

const PDR_TOLERANCE_PP: f64 = 0.5;

#[derive(Clone, Copy, Default)]
struct OptNum(Option<f64>);

impl<'de> Deserialize<'de> for OptNum {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = OptNum;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("optional number")
            }
            fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptNum(None))
            }
            fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptNum(None))
            }
            fn visit_bool<E: de::Error>(self, _: bool) -> Result<Self::Value, E> {
                Ok(OptNum(None))
            }
            fn visit_i64<E: de::Error>(self, v: i64) -> Result<Self::Value, E> {
                Ok(OptNum(Some(v as f64)))
            }
            fn visit_u64<E: de::Error>(self, v: u64) -> Result<Self::Value, E> {
                Ok(OptNum(Some(v as f64)))
            }
            fn visit_f64<E: de::Error>(self, v: f64) -> Result<Self::Value, E> {
                Ok(OptNum(if v.is_finite() { Some(v) } else { None }))
            }
            fn visit_str<E: de::Error>(self, s: &str) -> Result<Self::Value, E> {
                if s.is_empty() {
                    Ok(OptNum(None))
                } else {
                    Ok(OptNum(s.parse::<f64>().ok().filter(|x| x.is_finite())))
                }
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OptNum(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(OptNum(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

#[derive(Clone, Copy, Default)]
struct OptBool(Option<bool>);

impl<'de> Deserialize<'de> for OptBool {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = OptBool;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("optional bool")
            }
            fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptBool(None))
            }
            fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptBool(None))
            }
            fn visit_bool<E: de::Error>(self, v: bool) -> Result<Self::Value, E> {
                Ok(OptBool(Some(v)))
            }
            fn visit_i64<E: de::Error>(self, _: i64) -> Result<Self::Value, E> {
                Ok(OptBool(None))
            }
            fn visit_u64<E: de::Error>(self, _: u64) -> Result<Self::Value, E> {
                Ok(OptBool(None))
            }
            fn visit_f64<E: de::Error>(self, _: f64) -> Result<Self::Value, E> {
                Ok(OptBool(None))
            }
            fn visit_str<E: de::Error>(self, _: &str) -> Result<Self::Value, E> {
                Ok(OptBool(None))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OptBool(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(OptBool(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

#[derive(Clone, Copy, Default)]
enum OptScalarNum {
    #[default]
    None,
    Int(i64),
    Float(f64),
}

impl OptScalarNum {
    fn to_json(self) -> Value {
        match self {
            OptScalarNum::None => Value::Null,
            OptScalarNum::Int(i) => Value::Number(i.into()),
            OptScalarNum::Float(f) => json!(f),
        }
    }
    fn as_f64(self) -> Option<f64> {
        match self {
            OptScalarNum::None => None,
            OptScalarNum::Int(i) => Some(i as f64),
            OptScalarNum::Float(f) if f.is_finite() => Some(f),
            OptScalarNum::Float(_) => None,
        }
    }
    fn as_i64_exact(self) -> Option<i64> {
        match self {
            OptScalarNum::Int(i) => Some(i),
            OptScalarNum::Float(f) if f.is_finite() && f.fract() == 0.0 => Some(f as i64),
            _ => None,
        }
    }
}

impl<'de> Deserialize<'de> for OptScalarNum {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = OptScalarNum;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("optional scalar number")
            }
            fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptScalarNum::None)
            }
            fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptScalarNum::None)
            }
            fn visit_bool<E: de::Error>(self, _: bool) -> Result<Self::Value, E> {
                Ok(OptScalarNum::None)
            }
            fn visit_i64<E: de::Error>(self, v: i64) -> Result<Self::Value, E> {
                Ok(OptScalarNum::Int(v))
            }
            fn visit_u64<E: de::Error>(self, v: u64) -> Result<Self::Value, E> {
                if v <= i64::MAX as u64 {
                    Ok(OptScalarNum::Int(v as i64))
                } else {
                    Ok(OptScalarNum::Float(v as f64))
                }
            }
            fn visit_f64<E: de::Error>(self, v: f64) -> Result<Self::Value, E> {
                Ok(if v.is_finite() {
                    OptScalarNum::Float(v)
                } else {
                    OptScalarNum::None
                })
            }
            fn visit_str<E: de::Error>(self, s: &str) -> Result<Self::Value, E> {
                if s.is_empty() {
                    Ok(OptScalarNum::None)
                } else if let Ok(i) = s.parse::<i64>() {
                    Ok(OptScalarNum::Int(i))
                } else if let Ok(f) = s.parse::<f64>().map(|x| x) {
                    Ok(if f.is_finite() {
                        OptScalarNum::Float(f)
                    } else {
                        OptScalarNum::None
                    })
                } else {
                    Ok(OptScalarNum::None)
                }
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OptScalarNum::None)
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(OptScalarNum::None)
            }
        }
        deserializer.deserialize_any(V)
    }
}

#[derive(Default)]
struct OptStr<'a>(Option<Cow<'a, str>>);

impl<'de: 'a, 'a> Deserialize<'de> for OptStr<'a> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = OptStr<'de>;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("optional string")
            }
            fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptStr(None))
            }
            fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptStr(None))
            }
            fn visit_borrowed_str<E: de::Error>(self, v: &'de str) -> Result<Self::Value, E> {
                Ok(OptStr(Some(Cow::Borrowed(v))))
            }
            fn visit_str<E: de::Error>(self, v: &str) -> Result<Self::Value, E> {
                Ok(OptStr(Some(Cow::Owned(v.to_owned()))))
            }
            fn visit_string<E: de::Error>(self, v: String) -> Result<Self::Value, E> {
                Ok(OptStr(Some(Cow::Owned(v))))
            }
            fn visit_bool<E: de::Error>(self, _: bool) -> Result<Self::Value, E> {
                Ok(OptStr(None))
            }
            fn visit_i64<E: de::Error>(self, _: i64) -> Result<Self::Value, E> {
                Ok(OptStr(None))
            }
            fn visit_u64<E: de::Error>(self, _: u64) -> Result<Self::Value, E> {
                Ok(OptStr(None))
            }
            fn visit_f64<E: de::Error>(self, _: f64) -> Result<Self::Value, E> {
                Ok(OptStr(None))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OptStr(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(OptStr(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

#[derive(Default)]
struct OptId<'a>(Option<Cow<'a, str>>);

impl<'de: 'a, 'a> Deserialize<'de> for OptId<'a> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = OptId<'de>;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("optional id")
            }
            fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptId(None))
            }
            fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(OptId(None))
            }
            fn visit_borrowed_str<E: de::Error>(self, v: &'de str) -> Result<Self::Value, E> {
                Ok(OptId(if v.is_empty() { None } else { Some(Cow::Borrowed(v)) }))
            }
            fn visit_str<E: de::Error>(self, v: &str) -> Result<Self::Value, E> {
                Ok(OptId(if v.is_empty() { None } else { Some(Cow::Owned(v.to_owned())) }))
            }
            fn visit_string<E: de::Error>(self, v: String) -> Result<Self::Value, E> {
                Ok(OptId(if v.is_empty() { None } else { Some(Cow::Owned(v)) }))
            }
            fn visit_i64<E: de::Error>(self, v: i64) -> Result<Self::Value, E> {
                Ok(OptId(Some(Cow::Owned(v.to_string()))))
            }
            fn visit_u64<E: de::Error>(self, v: u64) -> Result<Self::Value, E> {
                Ok(OptId(Some(Cow::Owned(v.to_string()))))
            }
            fn visit_f64<E: de::Error>(self, v: f64) -> Result<Self::Value, E> {
                Ok(OptId(Some(Cow::Owned(v.to_string()))))
            }
            fn visit_bool<E: de::Error>(self, v: bool) -> Result<Self::Value, E> {
                Ok(OptId(Some(Cow::Borrowed(if v { "True" } else { "False" }))))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OptId(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(OptId(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

#[derive(Default, Clone, Copy)]
struct Presence(bool);

impl<'de> Deserialize<'de> for Presence {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = Presence;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("presence")
            }
            fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(Presence(false))
            }
            fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(Presence(false))
            }
            fn visit_str<E: de::Error>(self, s: &str) -> Result<Self::Value, E> {
                Ok(Presence(!s.is_empty()))
            }
            fn visit_bool<E: de::Error>(self, b: bool) -> Result<Self::Value, E> {
                Ok(Presence(b))
            }
            fn visit_i64<E: de::Error>(self, v: i64) -> Result<Self::Value, E> {
                Ok(Presence(v != 0))
            }
            fn visit_u64<E: de::Error>(self, v: u64) -> Result<Self::Value, E> {
                Ok(Presence(v != 0))
            }
            fn visit_f64<E: de::Error>(self, v: f64) -> Result<Self::Value, E> {
                Ok(Presence(v != 0.0))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                let mut any = false;
                while seq.next_element::<IgnoredAny>()?.is_some() {
                    any = true;
                }
                Ok(Presence(any))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut any = false;
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {
                    any = true;
                }
                Ok(Presence(any))
            }
        }
        deserializer.deserialize_any(V)
    }
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(default)]
struct FastFeatures {
    strain_ue: OptNum,
    pressure_kpa: OptNum,
    accel_rms_x_m_s2: OptNum,
    accel_rms_y_m_s2: OptNum,
    accel_rms_z_m_s2: OptNum,
    rainfall_mm_h: OptNum,
    slope_deg: OptNum,
    soil_moisture_pct: OptNum,
    acoustic_rms: OptNum,
    acoustic_centroid_hz: OptNum,
    vibration_rms: OptNum,
    vibration_dominant_hz: OptNum,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct FastWifiNode {
    node_id: OptNum,
    rssi_valid: OptBool,
    rssi_dbm: OptNum,
    rssi_ema_valid: OptBool,
    rssi_ema_dbm: OptNum,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct FastGnss<'a> {
    lat: OptScalarNum,
    lon: OptScalarNum,
    alt_m: OptScalarNum,
    relative_alt_m: OptScalarNum,
    fix_valid: OptBool,
    #[serde(borrow)]
    fix_type: OptStr<'a>,
    satellites_used: OptScalarNum,
    hdop: OptScalarNum,
    speed_m_s: OptScalarNum,
    course_deg: OptScalarNum,
    #[serde(borrow)]
    position_source: OptStr<'a>,
    #[serde(borrow)]
    position_timestamp: OptStr<'a>,
}

impl<'a> FastGnss<'a> {
    fn is_valid(&self) -> bool {
        self.fix_valid.0 == Some(true)
            && self.lat.as_f64().is_some()
            && self.lon.as_f64().is_some()
    }
}

fn extract_raw_gnss_pos(line: &[u8], field: &str, t: Option<f64>, run: &str) -> Option<Value> {
    let v: Value = serde_json::from_slice(line).ok()?;
    let g = v.as_object()?.get(field)?.as_object()?;
    let mut m = g.clone();
    m.insert("t".into(), t.map(|x| json!(x)).unwrap_or(Value::Null));
    m.insert("run".into(), Value::String(run.into()));
    Some(Value::Object(m))
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct FastRecord<'a> {
    #[serde(borrow)]
    record_type: OptStr<'a>,
    #[serde(borrow)]
    ugv_boot_id: OptStr<'a>,
    #[serde(borrow)]
    uav_boot_id: OptStr<'a>,
    #[serde(borrow)]
    boot_id: OptStr<'a>,
    #[serde(borrow)]
    ugv_id: OptId<'a>,
    #[serde(borrow)]
    cluster_id: OptId<'a>,
    #[serde(borrow)]
    uav_id: OptId<'a>,
    node_id: OptNum,
    #[serde(borrow)]
    status: OptStr<'a>,
    seq: OptNum,
    rx_uptime_ms: OptNum,
    logger_elapsed_s: OptNum,
    #[serde(borrow)]
    logger_timestamp_local: OptStr<'a>,
    #[serde(borrow)]
    session_index: OptId<'a>,
    packet_bytes: OptNum,
    rssi_valid: OptBool,
    rssi_dbm: OptScalarNum,
    pdr_est_pct: OptNum,
    plr_est_pct: OptNum,
    throughput_bps: OptNum,
    first_seq: OptScalarNum,
    highest_seq: OptScalarNum,
    expected_rx_window: OptScalarNum,
    unique_rx: OptScalarNum,
    logger_pdr_pct: OptNum,
    #[serde(borrow)]
    qos_validation_status: OptStr<'a>,
    tx_counter_consistent: OptBool,
    wifi_monitor_ok: OptBool,
    zone_id: OptScalarNum,
    connected_mask: OptScalarNum,
    usable_mask: OptScalarNum,
    station_count: OptScalarNum,
    sd_ready: OptBool,
    sd_queue_dropped: OptScalarNum,
    sd_write_errors: OptScalarNum,
    payload_json: Presence,
    features: Option<FastFeatures>,
    nodes: Option<Vec<FastWifiNode>>,
    #[serde(borrow)]
    gnss: Option<FastGnss<'a>>,
    #[serde(borrow)]
    ugv_gnss: Option<FastGnss<'a>>,
    sik_rssi_dbm: OptNum,
    sik_rem_rssi_dbm: OptNum,
    sik_snr_db: OptNum,
    gps_baud: OptNum,
    gps_rx_bytes: OptNum,
    gps_nmea_ok: OptNum,
    gps_ubx_ok: OptNum,
    gps_checksum_err: OptNum,
}

#[derive(Deserialize, Serialize, Default)]
#[serde(default)]
struct CompactSikTxStatus<'a> {
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    record_type: Option<&'a str>,
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    ugv_id: Option<Cow<'a, str>>,
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    ugv_boot_id: Option<Cow<'a, str>>,
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    uav_boot_id: Option<Cow<'a, str>>,
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    logger_timestamp_local: Option<Cow<'a, str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    logger_elapsed_s: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    rx_uptime_ms: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_seq: Option<Value>,
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    frame_type: Option<Cow<'a, str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    node_id: Option<Value>,
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    node_name: Option<Cow<'a, str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    node_seq: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    frame_bytes: Option<Value>,
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    crc32_hex: Option<Cow<'a, str>>,
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    decision_class: Option<Cow<'a, str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_tx_ok: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_tx_deferred: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_tx_errors: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    throughput_bps: Option<Value>,
    #[serde(borrow, skip_serializing_if = "Option::is_none")]
    sik_rf_state: Option<Cow<'a, str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_rssi_valid: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_rssi_dbm: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_rem_rssi_dbm: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_noise_dbm: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_snr_db: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_rf_pkts: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sik_rf_temp_c: Option<Value>,
}

fn opt_node_id_val(v: Option<f64>) -> Option<i64> {
    let f = v?;
    if f.is_finite() && f.fract() == 0.0 {
        let i = f as i64;
        if (1..=3).contains(&i) {
            return Some(i);
        }
    }
    None
}

fn opt_node_id(v: OptNum) -> Option<i64> {
    opt_node_id_val(v.0)
}

fn time_of_fast(r: &FastRecord<'_>) -> Option<f64> {
    if let Some(u) = r.rx_uptime_ms.0 {
        return Some(u / 1000.0);
    }
    r.logger_elapsed_s.0
}

fn opt_owned_str(v: &OptStr<'_>) -> Option<String> {
    v.0.as_deref().map(str::to_owned)
}

fn opt_str_or(v: Option<&str>, default: &str) -> String {
    match v {
        Some(s) if !s.is_empty() => s.to_owned(),
        _ => default.to_owned(),
    }
}

fn str_or<'a>(v: &'a OptStr<'a>, default: &'a str) -> String {
    opt_str_or(v.0.as_deref(), default)
}

fn value_matches_str(v: Option<f64>, target: &str) -> bool {
    let Some(f) = v else {
        return "None" == target;
    };
    if f.fract() == 0.0 && (f as i64).to_string() == target {
        return true;
    }
    f.to_string() == target
}

fn is_valid_status(s: &str) -> bool {
    matches!(
        s,
        "ACCEPTED" | "OUT_OF_ORDER" | "DUPLICATE" | "OUTSIDE_WINDOW"
    )
}

fn statistics_from_vals(vals: &[f64]) -> Value {
    if vals.is_empty() {
        return json!({"count": 0, "min": null, "max": null, "mean": null, "median": null, "std": null});
    }
    let n = vals.len();
    let mut min_v = vals[0];
    let mut max_v = vals[0];
    let mut sum = 0.0f64;
    for &x in vals {
        if x < min_v {
            min_v = x;
        }
        if x > max_v {
            max_v = x;
        }
        sum += x;
    }
    let mean_v = sum / n as f64;
    let mut sorted = vals.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(Ordering::Equal));
    let median_v = if n % 2 == 1 {
        sorted[n / 2]
    } else {
        (sorted[n / 2 - 1] + sorted[n / 2]) / 2.0
    };
    let var = vals
        .iter()
        .map(|&x| {
            let d = x - mean_v;
            d * d
        })
        .sum::<f64>()
        / n as f64;
    json!({
        "count": n,
        "min": min_v,
        "max": max_v,
        "mean": mean_v,
        "median": median_v,
        "std": var.sqrt(),
    })
}

fn metric(
    value: Option<f64>,
    unit: &str,
    reason: Option<&str>,
    numerator: Option<usize>,
    denominator: Option<i64>,
) -> Value {
    let mut m = Map::new();
    match value {
        Some(v) => {
            m.insert("value".into(), json!(v));
            m.insert("unit".into(), Value::String(unit.into()));
            m.insert("validity".into(), Value::String("VALID".into()));
            m.insert("reason".into(), Value::Null);
        }
        None => {
            m.insert("value".into(), Value::Null);
            m.insert("unit".into(), Value::String(unit.into()));
            m.insert("validity".into(), Value::String("NOT MEASURED".into()));
            m.insert(
                "reason".into(),
                reason
                    .map(|s| Value::String(s.into()))
                    .unwrap_or(Value::Null),
            );
        }
    }
    if let Some(num) = numerator {
        m.insert("numerator".into(), json!(num));
    }
    if let Some(den) = denominator {
        m.insert("denominator".into(), json!(den));
    }
    Value::Object(m)
}

struct CachedUdpRow {
    node_id_raw: Option<f64>,
    node_id: Option<i64>,
    boot_id: Option<String>,
    ugv_boot_id: Option<String>,
    session_index: Option<String>,
    status: Option<String>,
    seq: Option<f64>,
    rx_uptime_ms: Option<f64>,
    time_s: Option<f64>,
    packet_bytes: Option<f64>,
    rssi_valid: Option<bool>,
    rssi_dbm: OptScalarNum,
    pdr_est_pct: Option<f64>,
    plr_est_pct: Option<f64>,
    throughput_bps: Option<f64>,
    first_seq: OptScalarNum,
    highest_seq: OptScalarNum,
    expected_rx_window: OptScalarNum,
    unique_rx: OptScalarNum,
    logger_pdr_pct: Option<f64>,
    qos_validation_status: Option<String>,
    tx_counter_consistent: Option<bool>,
    features: Option<FastFeatures>,
    gnss_present: bool,
    gnss_pos: Option<Value>,
}

pub struct CachedSession {
    logical_records: usize,
    has_zones: bool,
    has_ugv: bool,
    total_duration: Option<f64>,
    zone_transitions: usize,
    connectivity: Value,
    nodes: Vec<Value>,
    nodes_run: Value,
    storage_summary: Value,
    gps_summary: Value,
    snapshots_tail: Vec<Value>,
    sik_records: Vec<Value>,
    ugv_list_out: Vec<Value>,
    uav_list_out: Vec<Value>,
    ugv_tl_json: Vec<Value>,
    sik_rf_json: Vec<Value>,
    ack_recs: Vec<Value>,
    uav_rx_recs: Vec<Value>,
    wifi_samples: [Vec<Value>; 3],
    zone_rssi: Option<Map<String, Value>>,
    udp_rows: Vec<CachedUdpRow>,
}

fn compare_window_cached(
    record: &CachedUdpRow,
    first: Option<f64>,
    last: Option<f64>,
    unique: usize,
    expected: i64,
) -> Value {
    let fw_first = record.first_seq.as_f64();
    let fw_last = record.highest_seq.as_f64();
    let fw_exp = record.expected_rx_window.as_f64();
    let fw_uniq = record.unique_rx.as_f64();

    let mut result = Map::new();
    result.insert("status".into(), Value::String("NOT COMPARABLE".into()));
    result.insert(
        "firmware_window".into(),
        json!({
            "first_seq": fw_first,
            "last_seq": fw_last,
            "expected": fw_exp,
            "unique": fw_uniq,
        }),
    );
    result.insert(
        "dashboard_window".into(),
        json!({
            "first_seq": first,
            "last_seq": last,
            "unique": unique,
            "expected": expected,
        }),
    );
    result.insert("tolerance_pp".into(), json!(PDR_TOLERANCE_PP));
    result.insert(
        "source_logger_status".into(),
        record
            .qos_validation_status
            .as_deref()
            .map(|s| Value::String(s.to_owned()))
            .unwrap_or(Value::Null),
    );

    if record.tx_counter_consistent == Some(false) {
        result.insert("status".into(), Value::String("TX_COUNTER_INCONSISTENT".into()));
        result.insert(
            "reason".into(),
            Value::String("Counter TX sumber tidak konsisten.".into()),
        );
    } else if first.is_none()
        || fw_first.is_none()
        || fw_last.is_none()
        || fw_exp.is_none()
        || fw_uniq.is_none()
    {
        result.insert(
            "reason".into(),
            Value::String("Metadata batas window/counter belum cukup untuk perbandingan.".into()),
        );
    } else if fw_first != first || fw_last != last || fw_exp != Some(expected as f64) {
        result.insert(
            "status".into(),
            Value::String("DIFFERENT_OBSERVATION_WINDOW".into()),
        );
        result.insert(
            "reason".into(),
            Value::String(
                "Awal/akhir window sumber dan impor berbeda; bukan otomatis error QoS.".into(),
            ),
        );
    } else if expected > 0 {
        let pdr = record.pdr_est_pct;
        let plr = record.plr_est_pct;
        if pdr.is_none() || plr.is_none() {
            result.insert(
                "reason".into(),
                Value::String("Nilai PDR/PLR firmware belum tersedia.".into()),
            );
        } else {
            let pdr = pdr.unwrap();
            let plr = plr.unwrap();
            let actual = (unique as f64) / (expected as f64) * 100.0;
            let matches = fw_uniq == Some(unique as f64)
                && (actual - pdr).abs() <= PDR_TOLERANCE_PP
                && (100.0 - actual - plr).abs() <= PDR_TOLERANCE_PP;
            result.insert(
                "status".into(),
                Value::String(if matches { "MATCH" } else { "REVIEW_DIFFERENCE" }.into()),
            );
            result.insert(
                "reason".into(),
                if matches {
                    Value::Null
                } else {
                    Value::String("Nilai/counter berbeda pada window yang sama.".into())
                },
            );
            result.insert("pdr_delta_pp".into(), json!((actual - pdr).abs()));
        }
    }
    Value::Object(result)
}

#[derive(Clone)]
struct SegPoint {
    t: f64,
    v: Option<f64>,
    c0: String,
    c1: Option<String>,
    seg: usize,
}

fn segment_series(
    raw_pts: &[(f64, Option<f64>, String, Option<String>)],
    gap_seconds: f64,
) -> Vec<SegPoint> {
    let mut seg = 0usize;
    let mut prev: Option<(f64, bool, &str, Option<&str>)> = None;
    let mut out = Vec::with_capacity(raw_pts.len());
    for (t, v, c0, c1) in raw_pts {
        let valid = t.is_finite() && v.is_some_and(|x| x.is_finite());
        let inc = match prev {
            None => true,
            Some((pt, pvalid, pc0, pc1)) => {
                valid != pvalid
                    || c0.as_str() != pc0
                    || c1.as_deref() != pc1
                    || (valid && pvalid && (*t < pt || (*t - pt) > gap_seconds))
            }
        };
        if inc {
            seg += 1;
        }
        out.push(SegPoint {
            t: *t,
            v: if valid { *v } else { None },
            c0: c0.clone(),
            c1: c1.clone(),
            seg,
        });
        prev = Some((*t, valid, c0.as_str(), c1.as_deref()));
    }
    out
}

fn thin_segmented(pts: Vec<SegPoint>, limit: usize) -> Vec<Value> {
    let n = pts.len();
    let emit = |p: &SegPoint| -> Value { json!([p.t, p.v, p.c0, p.c1, p.seg]) };
    if n <= limit {
        return pts.iter().map(emit).collect();
    }
    let step = (((n as f64) / (limit as f64 / 3.0)).ceil() as usize).max(1);
    let mut selected = vec![false; n];
    selected[0] = true;
    selected[n - 1] = true;
    let mut start = 0usize;
    while start < n {
        let end = (start + step).min(n);
        let mut min_i: Option<usize> = None;
        let mut max_i: Option<usize> = None;
        let mut min_v = 0.0f64;
        let mut max_v = 0.0f64;
        for i in start..end {
            if let Some(v) = pts[i].v {
                if min_i.is_none() || v < min_v {
                    min_i = Some(i);
                    min_v = v;
                }
                if max_i.is_none() || v > max_v {
                    max_i = Some(i);
                    max_v = v;
                }
            }
            if i > 0
                && (pts[i].v.is_none() != pts[i - 1].v.is_none()
                    || pts[i].c0 != pts[i - 1].c0
                    || pts[i].c1 != pts[i - 1].c1
                    || pts[i].seg != pts[i - 1].seg)
            {
                selected[i - 1] = true;
                selected[i] = true;
            }
        }
        if let Some(mi) = min_i {
            selected[mi] = true;
        }
        if let Some(ma) = max_i {
            selected[ma] = true;
        }
        start += step;
    }
    let mut out = Vec::with_capacity(limit);
    for (i, p) in pts.iter().enumerate() {
        if selected[i] {
            out.push(emit(p));
        }
    }
    out
}

fn thin_trajectory(pts: Vec<Value>, limit: usize) -> Vec<Value> {
    let n = pts.len();
    if n <= limit {
        return pts;
    }
    let step = (((n as f64) / (limit as f64)).ceil() as usize).max(1);
    let mut picked: Vec<Value> = (0..n).step_by(step).map(|i| pts[i].clone()).collect();
    if picked.last() != pts.last() {
        if let Some(last) = pts.last() {
            picked.push(last.clone());
        }
    }
    picked
}

fn vehicle_label(prefix: &str, raw_id: &str) -> String {
    let text = raw_id.trim();
    let text = if text.is_empty() { "1" } else { text };
    if text.to_ascii_uppercase().starts_with(prefix) {
        text.to_ascii_uppercase()
    } else {
        format!("{prefix} {text}")
    }
}

fn push_features_fast(
    nid: i64,
    f: &FastFeatures,
    t: f64,
    run: &str,
    part_tag: &str,
    feat_raw: &mut [Vec<(f64, Option<f64>, String, Option<String>)>],
) {
    let mut push = |slot: usize, opt: OptNum| {
        if opt.0.is_some() {
            feat_raw[slot].push((t, opt.0, run.to_owned(), Some(part_tag.to_owned())));
        }
    };
    match nid {
        1 => {
            push(0, f.strain_ue);
            push(1, f.pressure_kpa);
            push(2, f.accel_rms_x_m_s2);
            push(3, f.accel_rms_y_m_s2);
            push(4, f.accel_rms_z_m_s2);
        }
        2 => {
            push(0, f.rainfall_mm_h);
            push(1, f.slope_deg);
            push(2, f.soil_moisture_pct);
        }
        3 => {
            push(0, f.acoustic_rms);
            push(1, f.acoustic_centroid_hz);
            push(2, f.vibration_rms);
            push(3, f.vibration_dominant_hz);
        }
        _ => {}
    }
}

fn feature_names(nid: i64) -> &'static [&'static str] {
    match nid {
        1 => &[
            "strain_ue",
            "pressure_kpa",
            "accel_rms_x_m_s2",
            "accel_rms_y_m_s2",
            "accel_rms_z_m_s2",
        ],
        2 => &["rainfall_mm_h", "slope_deg", "soil_moisture_pct"],
        3 => &[
            "acoustic_rms",
            "acoustic_centroid_hz",
            "vibration_rms",
            "vibration_dominant_hz",
        ],
        _ => &[],
    }
}

pub fn parse_session(ndjson: &[u8]) -> Result<CachedSession, String> {
    let mut lines: Vec<&[u8]> = Vec::new();
    for line in ndjson.split(|&b| b == b'\n') {
        let line = if line.ends_with(b"\r") {
            &line[..line.len() - 1]
        } else {
            line
        };
        if !line.iter().all(|b| b.is_ascii_whitespace()) {
            lines.push(line);
        }
    }

    let mut udp_rows: Vec<CachedUdpRow> = Vec::new();
    let mut hints: Vec<LatestHint<'_>> = Vec::with_capacity(lines.len());

    let mut zone_recs: Vec<(Option<f64>, String, OptScalarNum, OptBool, OptScalarNum, OptScalarNum, OptScalarNum, Option<Vec<FastWifiNode>>, usize)> = Vec::new();
    let mut snapshot_indices: Vec<usize> = Vec::new();
    let mut storage_indices: Vec<usize> = Vec::new();
    let mut storage_samples: Vec<Value> = Vec::new();
    let mut queue_dropped_max: Option<f64> = None;
    let mut write_errors_max: Option<f64> = None;

    struct GpsEntry {
        idx: usize,
        ugv_boot: Option<String>,
        baud: Option<i64>,
        rx_bytes: Option<i64>,
        nmea_ok: Option<i64>,
        ubx_ok: Option<i64>,
        checksum_err: Option<i64>,
    }
    let mut gps_entries: Vec<GpsEntry> = Vec::new();
    let mut sik_entries: Vec<(usize, bool)> = Vec::new(); // (idx, is_tx_or_status)
    let mut has_ugv = false;

    let mut run_min: HashMap<String, f64> = HashMap::new();
    let mut run_max: HashMap<String, f64> = HashMap::new();

    struct UgvEntry {
        id: String,
        label: String,
        ugv_boot_id: Value,
        cluster_id: Value,
        gnss: Option<Value>,
        trajectory: Vec<Value>,
        seen_gnss: bool,
    }
    struct UavEntry {
        id: String,
        label: String,
        gnss: Option<Value>,
        trajectory: Vec<Value>,
        records: usize,
        seen_gnss: bool,
    }
    let mut ugv_order: Vec<String> = Vec::new();
    let mut ugv_map: HashMap<String, UgvEntry> = HashMap::new();
    let mut uav_order: Vec<String> = Vec::new();
    let mut uav_map: HashMap<String, UavEntry> = HashMap::new();

    let mut ugv_timeline: Vec<(f64, Value, Value, Option<f64>)> = Vec::new();
    let mut sik_rf_timeline: Vec<(f64, Option<f64>, Option<f64>, Option<f64>)> = Vec::new();
    let mut ack_recs: Vec<Value> = Vec::new();
    let mut uav_rx_recs: Vec<Value> = Vec::new();
    let mut wifi_samples: [Vec<Value>; 3] = [Vec::new(), Vec::new(), Vec::new()];

    for (idx, &line) in lines.iter().enumerate() {
        let r: FastRecord<'_> =
            serde_json::from_slice(line).map_err(|e| format!("Invalid record JSON: {e}"))?;
        let rt = r.record_type.0.as_deref().unwrap_or("");
        let t = time_of_fast(&r);
        let run = str_or(&r.ugv_boot_id, "UNKNOWN");

        if let Some(tv) = t {
            let rk = r
                .ugv_boot_id
                .0
                .as_deref()
                .filter(|s| !s.is_empty())
                .or_else(|| r.uav_boot_id.0.as_deref().filter(|s| !s.is_empty()))
                .unwrap_or("UNKNOWN");
            if let Some(m) = run_min.get_mut(rk) {
                if tv < *m {
                    *m = tv;
                }
            } else {
                run_min.insert(rk.to_owned(), tv);
            }
            if let Some(m) = run_max.get_mut(rk) {
                if tv > *m {
                    *m = tv;
                }
            } else {
                run_max.insert(rk.to_owned(), tv);
            }
        }

        let latest_kind = match rt {
            "udp_rx" => Some(LatestKind::UdpRx),
            "wifi_status" => Some(LatestKind::WifiStatus),
            "cluster_snapshot" => Some(LatestKind::ClusterSnapshot),
            "node_state_transition" => Some(LatestKind::NodeStateTransition),
            _ => None,
        };
        if let Some(kind) = latest_kind {
            let wt = r
                .logger_timestamp_local
                .0
                .as_deref()
                .and_then(parse_wall_time);
            hints.push(LatestHint {
                idx,
                kind,
                ugv_boot_id: r.ugv_boot_id.0.clone(),
                wall_time: wt,
                rx_uptime_ms: r.rx_uptime_ms.0,
                node_id: opt_node_id(r.node_id),
                accepted: r.status.0.as_deref() == Some("ACCEPTED"),
                seq: r.seq.0,
                boot_id: r.boot_id.0.clone(),
                has_payload_json: r.payload_json.0,
                rssi_valid: r.rssi_valid.0 == Some(true),
                rssi_dbm: if r.rssi_valid.0 == Some(true) {
                    Some(r.rssi_dbm.to_json())
                } else {
                    None
                },
            });
        }

        if rt == "udp_rx" {
            let nid = opt_node_id(r.node_id);
            let (gnss_present, gnss_pos) = if nid.is_some() {
                if let Some(ref g) = r.gnss {
                    let pos = if g.is_valid() {
                        extract_raw_gnss_pos(line, "gnss", t, &run)
                    } else {
                        None
                    };
                    (true, pos)
                } else {
                    (false, None)
                }
            } else {
                (false, None)
            };
            udp_rows.push(CachedUdpRow {
                node_id_raw: r.node_id.0,
                node_id: nid,
                boot_id: opt_owned_str(&r.boot_id),
                ugv_boot_id: opt_owned_str(&r.ugv_boot_id),
                session_index: r.session_index.0.as_deref().map(str::to_owned),
                status: opt_owned_str(&r.status),
                seq: r.seq.0,
                rx_uptime_ms: r.rx_uptime_ms.0,
                time_s: t,
                packet_bytes: r.packet_bytes.0,
                rssi_valid: r.rssi_valid.0,
                rssi_dbm: r.rssi_dbm,
                pdr_est_pct: r.pdr_est_pct.0,
                plr_est_pct: r.plr_est_pct.0,
                throughput_bps: r.throughput_bps.0,
                first_seq: r.first_seq,
                highest_seq: r.highest_seq,
                expected_rx_window: r.expected_rx_window,
                unique_rx: r.unique_rx,
                logger_pdr_pct: r.logger_pdr_pct.0,
                qos_validation_status: opt_owned_str(&r.qos_validation_status),
                tx_counter_consistent: r.tx_counter_consistent.0,
                features: r.features,
                gnss_present,
                gnss_pos,
            });
        } else if rt == "wifi_status" {
            if let Some(tv) = t {
                if r.wifi_monitor_ok.0 == Some(true) {
                    if let Some(ref nodes) = r.nodes {
                        for nobj in nodes {
                            if let Some(nid) = opt_node_id(nobj.node_id) {
                                if nobj.rssi_valid.0 == Some(true) {
                                    if let Some(rv) = nobj.rssi_dbm.0 {
                                        wifi_samples[(nid - 1) as usize].push(json!([tv, rv]));
                                    }
                                }
                            }
                        }
                    }
                }
            }
            zone_recs.push((
                t,
                run.clone(),
                r.zone_id,
                r.wifi_monitor_ok,
                r.connected_mask,
                r.usable_mask,
                r.station_count,
                r.nodes,
                idx,
            ));
        } else if rt == "cluster_snapshot" {
            snapshot_indices.push(idx);
        }

        if matches!(rt, "sd_status" | "system_status") && r.sd_ready.0.is_some() {
            storage_indices.push(idx);
            if let Some(qd) = r.sd_queue_dropped.as_f64() {
                queue_dropped_max = Some(queue_dropped_max.map_or(qd, |m| m.max(qd)));
            }
            if let Some(we) = r.sd_write_errors.as_f64() {
                write_errors_max = Some(write_errors_max.map_or(we, |m| m.max(we)));
            }
            storage_samples.push(json!([
                t,
                r.sd_queue_dropped.to_json(),
                r.sd_write_errors.to_json(),
                r.ugv_boot_id.0.as_deref().map(|s| Value::String(s.to_owned())).unwrap_or(Value::Null),
            ]));
        }
        if !has_ugv && matches!(rt, "sd_status" | "system_status" | "sik_tx" | "sik_status") {
            has_ugv = true;
        }
        if matches!(rt, "sik_tx" | "sik_status") {
            sik_entries.push((idx, true));
        } else if matches!(rt, "sik_rx" | "uav_status" | "uav_ready" | "uav_ack") {
            sik_entries.push((idx, false));
        }
        if rt == "ugv_gps" {
            gps_entries.push(GpsEntry {
                idx,
                ugv_boot: r.ugv_boot_id.0.as_deref().filter(|s| !s.is_empty()).map(str::to_owned),
                baud: r.gps_baud.0.map(|v| v as i64),
                rx_bytes: r.gps_rx_bytes.0.map(|v| v as i64),
                nmea_ok: r.gps_nmea_ok.0.map(|v| v as i64),
                ubx_ok: r.gps_ubx_ok.0.map(|v| v as i64),
                checksum_err: r.gps_checksum_err.0.map(|v| v as i64),
            });
        }

        let raw_ugv_id = r.ugv_id.0.as_deref().or(r.cluster_id.0.as_deref());
        let ugv_key = raw_ugv_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("1")
            .to_owned();
        let is_ugv_meta = raw_ugv_id.is_some()
            || matches!(
                rt,
                "ugv_status"
                    | "ugv_telemetry"
                    | "ugv_gps"
                    | "wifi_status"
                    | "system_status"
                    | "sd_status"
            );
        if is_ugv_meta {
            let entry = ugv_map.entry(ugv_key.clone()).or_insert_with(|| {
                ugv_order.push(ugv_key.clone());
                UgvEntry {
                    id: ugv_key.clone(),
                    label: vehicle_label("UGV", &ugv_key),
                    ugv_boot_id: Value::Null,
                    cluster_id: Value::Null,
                    gnss: None,
                    trajectory: Vec::new(),
                    seen_gnss: false,
                }
            });
            if let Some(ub) = r.ugv_boot_id.0.as_deref().filter(|s| !s.is_empty()) {
                entry.ugv_boot_id = Value::String(ub.to_owned());
            }
            if let Some(cid) = r.cluster_id.0.as_deref().filter(|s| !s.is_empty()) {
                entry.cluster_id = Value::String(cid.to_owned());
            }
        }

        let ugv_gnss_field = if r.ugv_gnss.is_some() {
            Some((r.ugv_gnss.as_ref().unwrap(), "ugv_gnss"))
        } else if matches!(
            rt,
            "ugv_status"
                | "ugv_telemetry"
                | "ugv_gps"
                | "wifi_status"
                | "system_status"
                | "sd_status"
        ) || (r.node_id.0.is_none() && r.uav_id.0.is_none() && rt != "udp_rx")
        {
            r.gnss.as_ref().map(|g| (g, "gnss"))
        } else {
            None
        };
        if let Some((ug, gnss_field)) = ugv_gnss_field {
            let entry = ugv_map.entry(ugv_key.clone()).or_insert_with(|| {
                ugv_order.push(ugv_key.clone());
                UgvEntry {
                    id: ugv_key.clone(),
                    label: vehicle_label("UGV", &ugv_key),
                    ugv_boot_id: r
                        .ugv_boot_id
                        .0
                        .as_deref()
                        .filter(|s| !s.is_empty())
                        .map(|s| Value::String(s.to_owned()))
                        .unwrap_or(Value::Null),
                    cluster_id: r
                        .cluster_id
                        .0
                        .as_deref()
                        .filter(|s| !s.is_empty())
                        .map(|s| Value::String(s.to_owned()))
                        .unwrap_or(Value::Null),
                    gnss: None,
                    trajectory: Vec::new(),
                    seen_gnss: false,
                }
            });
            entry.seen_gnss = true;
            if ug.is_valid() {
                if let Some(pos) = extract_raw_gnss_pos(line, gnss_field, t, &run) {
                    if let Some(ub) = r.ugv_boot_id.0.as_deref().filter(|s| !s.is_empty()) {
                        entry.ugv_boot_id = Value::String(ub.to_owned());
                    }
                    entry.trajectory.push(json!([
                        t,
                        pos.get("lat"),
                        pos.get("lon"),
                        pos.get("alt_m"),
                        pos.get("speed_m_s"),
                        pos.get("course_deg"),
                        run,
                    ]));
                    entry.gnss = Some(pos);
                }
            }
        }

        if matches!(rt, "uav_status" | "uav_telemetry" | "uav_gps" | "uav_ack")
            || r.uav_id.0.is_some()
        {
            let uav_key = r
                .uav_id
                .0
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("1")
                .to_owned();
            let uentry = uav_map.entry(uav_key.clone()).or_insert_with(|| {
                uav_order.push(uav_key.clone());
                UavEntry {
                    id: uav_key.clone(),
                    label: vehicle_label("UAV", &uav_key),
                    gnss: None,
                    trajectory: Vec::new(),
                    records: 0,
                    seen_gnss: false,
                }
            });
            uentry.records += 1;
            if let Some(ref g) = r.gnss {
                uentry.seen_gnss = true;
                if g.is_valid() {
                    if let Some(pos) = extract_raw_gnss_pos(line, "gnss", t, &run) {
                        uentry.trajectory.push(json!([
                            t,
                            pos.get("lat"),
                            pos.get("lon"),
                            pos.get("alt_m"),
                            pos.get("speed_m_s"),
                            pos.get("course_deg"),
                            run,
                        ]));
                        uentry.gnss = Some(pos);
                    }
                }
            }
        }

        if let Some(tv) = t {
            let ug_dist = if r.ugv_gnss.is_some() {
                r.ugv_gnss.as_ref()
            } else if matches!(rt, "ugv_gps" | "ugv_status" | "ugv_telemetry") {
                r.gnss.as_ref()
            } else {
                None
            };
            if let Some(ug) = ug_dist.filter(|x| x.is_valid()) {
                ugv_timeline.push((tv, ug.lat.to_json(), ug.lon.to_json(), ug.alt_m.as_f64()));
            }
            if matches!(rt, "sik_status" | "sik_tx") {
                let ugv_r = r.sik_rssi_dbm.0;
                let uav_r = r.sik_rem_rssi_dbm.0;
                let snr_v = r.sik_snr_db.0;
                if ugv_r.is_some() || uav_r.is_some() || snr_v.is_some() {
                    sik_rf_timeline.push((tv, ugv_r, uav_r, snr_v));
                }
            }
        }
        if rt == "uav_ack" {
            let v: Value = serde_json::from_slice(line)
                .map_err(|e| format!("Invalid uav_ack JSON: {e}"))?;
            ack_recs.push(v);
        } else if (rt == "sik_rx" && is_valid_status(r.status.0.as_deref().unwrap_or("")))
            || rt == "uav_status"
        {
            let v: Value = serde_json::from_slice(line)
                .map_err(|e| format!("Invalid uav_rx JSON: {e}"))?;
            uav_rx_recs.push(v);
        }
    }

    let (states, states_run) = reconstruct_latest_hints(&lines, &hints)?;

    if ugv_map.is_empty() {
        ugv_order.push("1".into());
        ugv_map.insert(
            "1".into(),
            UgvEntry {
                id: "1".into(),
                label: "UGV 1".into(),
                ugv_boot_id: Value::Null,
                cluster_id: Value::Null,
                gnss: None,
                trajectory: Vec::new(),
                seen_gnss: false,
            },
        );
    }
    if uav_map.is_empty() {
        uav_order.push("1".into());
        uav_map.insert(
            "1".into(),
            UavEntry {
                id: "1".into(),
                label: "UAV 1".into(),
                gnss: None,
                trajectory: Vec::new(),
                records: 0,
                seen_gnss: false,
            },
        );
    }

    let has_zones = !zone_recs.is_empty();
    let mut zone_series: Vec<Value> = Vec::with_capacity(zone_recs.len());
    let mut transitions: Vec<Value> = Vec::new();
    let mut occupancy: BTreeMap<String, f64> = BTreeMap::new();
    let mut unknown_duration = 0.0f64;
    let mut last_zone: Option<(Option<f64>, Option<i64>, String)> = None;
    let mut zone_rssi_raw: [Vec<(f64, Option<f64>, String, Option<String>)>; 3] =
        [Vec::new(), Vec::new(), Vec::new()];
    let mut zone_rssi_ema: [Vec<(f64, Option<f64>, String, Option<String>)>; 3] =
        [Vec::new(), Vec::new(), Vec::new()];
    let mut zone_rssi_vals: [Vec<f64>; 3] = [Vec::new(), Vec::new(), Vec::new()];
    let mut last_zone_idx: Option<usize> = None;

    for (tv, run, zone_id, wifi_monitor_ok, connected_mask, usable_mask, station_count, nodes_opt, idx) in zone_recs {
        last_zone_idx = Some(idx);
        let zid_num = zone_id.as_i64_exact().filter(|z| (0..=7).contains(z));
        let valid = wifi_monitor_ok.0 == Some(true) && zid_num.is_some();
        let zone = if valid { zid_num } else { None };
        let zone_val = if valid { zone_id.to_json() } else { Value::Null };
        zone_series.push(json!([
            tv,
            zone_val,
            run,
            connected_mask.to_json(),
            usable_mask.to_json(),
            station_count.to_json(),
        ]));
        if let Some((Some(lz_t), lz_z, ref lz_run)) = last_zone {
            if lz_run == &run {
                if let Some(cur_t) = tv {
                    let delta = cur_t - lz_t;
                    if delta > 0.0 && delta <= 3.0 && lz_z.is_some() && valid {
                        let key = lz_z.unwrap().to_string();
                        *occupancy.entry(key).or_insert(0.0) += delta;
                    } else if delta > 0.0 {
                        unknown_duration += delta;
                    }
                    if valid && lz_z.is_some() && lz_z != zone {
                        transitions.push(json!({
                            "time": cur_t,
                            "old": lz_z,
                            "new": zone_id.to_json(),
                            "run": run,
                            "derived": true,
                        }));
                    }
                }
            }
        }
        last_zone = Some((tv, zone, run.clone()));

        let wifi_ok = wifi_monitor_ok.0 == Some(true);
        if let Some(ref nodes) = nodes_opt {
            for n in nodes {
                let Some(nid) = opt_node_id(n.node_id) else {
                    continue;
                };
                let Some(cur_t) = tv else {
                    continue;
                };
                let raw = if wifi_ok && n.rssi_valid.0 == Some(true) {
                    n.rssi_dbm.0
                } else {
                    None
                };
                let ema = if wifi_ok && n.rssi_ema_valid.0 == Some(true) {
                    n.rssi_ema_dbm.0
                } else {
                    None
                };
                let slot = (nid - 1) as usize;
                zone_rssi_raw[slot].push((cur_t, raw, run.clone(), None));
                zone_rssi_ema[slot].push((cur_t, ema, run.clone(), None));
                if let Some(rv) = raw {
                    zone_rssi_vals[slot].push(rv);
                }
            }
        }
    }

    let zone_rssi = if has_zones {
        let mut rssi_out = Map::new();
        for (slot, (nid, _)) in NODE_NAMES.iter().enumerate() {
            rssi_out.insert(
                nid.to_string(),
                json!({
                    "raw": thin_segmented(segment_series(&zone_rssi_raw[slot], 5.0), 600),
                    "ema": thin_segmented(segment_series(&zone_rssi_ema[slot], 5.0), 600),
                    "statistics": statistics_from_vals(&zone_rssi_vals[slot]),
                }),
            );
        }
        Some(rssi_out)
    } else {
        None
    };

    let total_duration = if run_min.is_empty() {
        None
    } else {
        Some(
            run_min
                .iter()
                .map(|(rk, mn)| run_max[rk] - *mn)
                .sum::<f64>(),
        )
    };

    let current_zone = match last_zone_idx {
        Some(idx) => serde_json::from_slice(lines[idx])
            .map_err(|e| format!("Invalid zone JSON: {e}"))?,
        None => Value::Null,
    };

    let transitions_count = transitions.len();
    let transitions_tail = if transitions.len() > 1000 {
        transitions[transitions.len() - 1000..].to_vec()
    } else {
        transitions
    };

    let snap_start = snapshot_indices.len().saturating_sub(100);
    let mut snapshots_tail = Vec::with_capacity(snapshot_indices.len() - snap_start);
    for &idx in &snapshot_indices[snap_start..] {
        let v: Value = serde_json::from_slice(lines[idx])
            .map_err(|e| format!("Invalid snapshot JSON: {e}"))?;
        snapshots_tail.push(v);
    }

    let storage_latest = match storage_indices.last() {
        Some(&idx) => serde_json::from_slice(lines[idx])
            .map_err(|e| format!("Invalid storage JSON: {e}"))?,
        None => Value::Null,
    };
    let storage_summary = json!({
        "count": storage_indices.len(),
        "latest": storage_latest,
        "queue_dropped_max": queue_dropped_max,
        "write_errors_max": write_errors_max,
        "samples": storage_samples,
    });

    let gps_summary = if let Some(last_entry) = gps_entries.last() {
        let latest_boot = last_entry.ugv_boot.as_deref();
        let boot_recs: Vec<&GpsEntry> = if let Some(lb) = latest_boot {
            gps_entries
                .iter()
                .filter(|e| e.ugv_boot.as_deref() == Some(lb))
                .collect()
        } else {
            gps_entries.iter().collect()
        };
        let last_boot_entry = *boot_recs.last().unwrap();
        let latest_baud = last_boot_entry.baud;
        let mut rx_max: Option<i64> = None;
        let mut nmea_max: Option<i64> = None;
        let mut ubx_max: Option<i64> = None;
        let mut err_max: Option<i64> = None;
        for e in boot_recs.iter().rev() {
            if latest_baud.is_some() && e.baud != latest_baud {
                break;
            }
            if let Some(v) = e.rx_bytes {
                rx_max = Some(rx_max.map_or(v, |m| m.max(v)));
            }
            if let Some(v) = e.nmea_ok {
                nmea_max = Some(nmea_max.map_or(v, |m| m.max(v)));
            }
            if let Some(v) = e.ubx_ok {
                ubx_max = Some(ubx_max.map_or(v, |m| m.max(v)));
            }
            if let Some(v) = e.checksum_err {
                err_max = Some(err_max.map_or(v, |m| m.max(v)));
            }
        }
        let latest_gps: Value = serde_json::from_slice(lines[last_boot_entry.idx])
            .map_err(|e| format!("Invalid ugv_gps JSON: {e}"))?;
        json!({
            "latest_gps": latest_gps,
            "rx_bytes": rx_max,
            "nmea_ok": nmea_max,
            "ubx_ok": ubx_max,
            "checksum_err": err_max,
        })
    } else {
        Value::Null
    };

    let mut sik_records: Vec<Value> = Vec::with_capacity(sik_entries.len());
    for &(idx, is_tx_status) in &sik_entries {
        if is_tx_status {
            let proj: CompactSikTxStatus<'_> = serde_json::from_slice(lines[idx])
                .map_err(|e| format!("Invalid sik_tx/status JSON: {e}"))?;
            sik_records.push(
                serde_json::to_value(proj)
                    .map_err(|e| format!("Failed to encode sik projection: {e}"))?,
            );
        } else {
            let v: Value = serde_json::from_slice(lines[idx])
                .map_err(|e| format!("Invalid sik_rx/uav JSON: {e}"))?;
            sik_records.push(v);
        }
    }

    ugv_timeline.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal));
    sik_rf_timeline.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal));

    let mut ugv_list_out = Vec::with_capacity(ugv_order.len());
    for key in ugv_order {
        let u = ugv_map.remove(&key).unwrap();
        let thinned = thin_trajectory(u.trajectory, 300);
        ugv_list_out.push(json!({
            "id": u.id,
            "label": u.label,
            "ugv_boot_id": u.ugv_boot_id,
            "cluster_id": u.cluster_id,
            "gnss": u.gnss.unwrap_or(Value::Null),
            "trajectory": thinned,
            "seen_gnss": u.seen_gnss,
        }));
    }
    let mut uav_list_out = Vec::with_capacity(uav_order.len());
    for key in uav_order {
        let u = uav_map.remove(&key).unwrap();
        let thinned = thin_trajectory(u.trajectory, 300);
        uav_list_out.push(json!({
            "id": u.id,
            "label": u.label,
            "gnss": u.gnss.unwrap_or(Value::Null),
            "trajectory": thinned,
            "records": u.records,
            "seen_gnss": u.seen_gnss,
        }));
    }

    let connectivity = json!({
        "series": zone_series,
        "occupancy_seconds": occupancy,
        "unknown_seconds": unknown_duration,
        "transitions": transitions_tail,
        "latest": current_zone,
    });
    let ugv_tl_json: Vec<Value> = ugv_timeline
        .into_iter()
        .map(|(t, lat, lon, alt)| json!([t, lat, lon, alt]))
        .collect();
    let sik_rf_json: Vec<Value> = sik_rf_timeline
        .into_iter()
        .map(|(t, ugv_r, uav_r, snr)| json!([t, ugv_r, uav_r, snr]))
        .collect();

    Ok(CachedSession {
        logical_records: lines.len(),
        has_zones,
        has_ugv,
        total_duration,
        zone_transitions: transitions_count,
        connectivity,
        nodes: states,
        nodes_run: states_run,
        storage_summary,
        gps_summary,
        snapshots_tail,
        sik_records,
        ugv_list_out,
        uav_list_out,
        ugv_tl_json,
        sik_rf_json,
        ack_recs,
        uav_rx_recs,
        wifi_samples,
        zone_rssi,
        udp_rows,
    })
}

pub fn evaluate_session(session: &CachedSession, filter_json: &[u8]) -> Result<Vec<u8>, String> {
    let filters: Map<String, Value> = if filter_json.is_empty() {
        Map::new()
    } else {
        serde_json::from_slice(filter_json).map_err(|e| format!("Invalid filter JSON: {e}"))?
    };
    let node_filter = filters
        .get("node")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let boot_filter = filters
        .get("boot")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let status_filter = filters
        .get("status")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let need_hop1_samples = filters
        .get("need_hop1_samples")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    let mut telemetry_idx: Vec<usize> = Vec::new();
    let mut node_latest: HashMap<i64, Value> = HashMap::new();
    let mut node_seen_gnss: [bool; 3] = [false, false, false];
    let mut udp_samples: [Vec<Value>; 3] = [Vec::new(), Vec::new(), Vec::new()];

    for (idx, r) in session.udp_rows.iter().enumerate() {
        let match_node = node_filter
            .as_deref()
            .is_none_or(|nf| value_matches_str(r.node_id_raw, nf));
        let match_boot = boot_filter
            .as_deref()
            .is_none_or(|bf| r.boot_id.as_deref() == Some(bf));
        let match_status = status_filter
            .as_deref()
            .is_none_or(|sf| r.status.as_deref() == Some(sf));
        if !(match_node && match_boot && match_status) {
            continue;
        }
        telemetry_idx.push(idx);
        if let Some(nid) = r.node_id {
            let slot = (nid - 1) as usize;
            if r.gnss_present {
                node_seen_gnss[slot] = true;
                if let Some(ref pos) = r.gnss_pos {
                    node_latest.insert(nid, pos.clone());
                }
            }
            let st = r.status.as_deref().unwrap_or("");
            if let Some(tv) = r.time_s {
                if matches!(st, "ACCEPTED" | "OUT_OF_ORDER") {
                    let rssi_fb = if r.rssi_valid == Some(true) {
                        r.rssi_dbm.as_f64()
                    } else {
                        None
                    };
                    udp_samples[slot].push(json!([
                        tv,
                        r.pdr_est_pct,
                        r.throughput_bps,
                        rssi_fb,
                    ]));
                }
            }
        }
    }

    #[derive(Clone, PartialEq, Eq, Hash)]
    struct GroupKey {
        run: String,
        node: i64,
        boot: String,
        part: usize,
    }
    let mut group_order: Vec<GroupKey> = Vec::new();
    let mut groups: HashMap<GroupKey, Vec<usize>> = HashMap::new();
    let mut previous: HashMap<(String, i64), (String, Option<String>)> = HashMap::new();
    let mut previous_rx: HashMap<(String, i64), f64> = HashMap::new();
    let mut previous_seq: HashMap<(String, i64), f64> = HashMap::new();
    let mut occurrence: HashMap<(String, i64), usize> = HashMap::new();

    for &idx in &telemetry_idx {
        let r = &session.udp_rows[idx];
        let Some(node) = r.node_id else {
            continue;
        };
        let run = opt_str_or(r.ugv_boot_id.as_deref(), "UNKNOWN");
        let boot = opt_str_or(r.boot_id.as_deref(), "UNKNOWN");
        let pkey = (run.clone(), node);
        let marker = (boot.clone(), r.session_index.clone());
        let receiver_time = r.rx_uptime_ms;
        let sequence = r.seq;
        let st = r.status.as_deref().unwrap_or("");
        let clock_backwards = receiver_time.is_some()
            && previous_rx
                .get(&pkey)
                .is_some_and(|&prx| receiver_time.unwrap() < prx);
        let unknown_restart = boot == "UNKNOWN"
            && st == "ACCEPTED"
            && sequence.is_some()
            && previous_seq
                .get(&pkey)
                .is_some_and(|&pseq| sequence.unwrap() < pseq);
        if let Some(prev_m) = previous.get(&pkey) {
            if *prev_m != marker || clock_backwards || unknown_restart {
                *occurrence.entry(pkey.clone()).or_insert(0) += 1;
            }
        }
        previous.insert(pkey.clone(), marker);
        if let Some(rt_v) = receiver_time {
            previous_rx.insert(pkey.clone(), rt_v);
        }
        if let Some(sq_v) = sequence {
            previous_seq.insert(pkey.clone(), sq_v);
        }
        let part = *occurrence.get(&pkey).unwrap_or(&0);
        let gkey = GroupKey {
            run,
            node,
            boot,
            part,
        };
        groups
            .entry(gkey.clone())
            .or_insert_with(|| {
                group_order.push(gkey);
                Vec::new()
            })
            .push(idx);
    }

    let mut qos_out: Vec<Value> = Vec::with_capacity(group_order.len());
    let mut feat_raw: [Vec<Vec<(f64, Option<f64>, String, Option<String>)>>; 3] = [
        vec![Vec::new(); 5],
        vec![Vec::new(); 3],
        vec![Vec::new(); 4],
    ];

    let mut total_payload_bytes = 0.0f64;
    let mut payload_bytes_complete = true;
    let mut run_unique_min: HashMap<String, f64> = HashMap::new();
    let mut run_unique_max: HashMap<String, f64> = HashMap::new();
    let mut run_unique_cnt: HashMap<String, usize> = HashMap::new();

    for gkey in &group_order {
        let group = &groups[gkey];
        let mut seen: HashSet<u64> = HashSet::new();
        let mut min_seq: Option<f64> = None;
        let mut max_seq: Option<f64> = None;
        let mut unique_indices: Vec<usize> = Vec::new();
        let mut status_counts: BTreeMap<String, usize> = BTreeMap::new();
        let part_tag = format!("{}/{}", gkey.boot, gkey.part);
        let slot = (gkey.node - 1) as usize;

        for &idx in group {
            let r = &session.udp_rows[idx];
            let st = opt_str_or(r.status.as_deref(), "UNKNOWN");
            *status_counts.entry(st.clone()).or_insert(0) += 1;
            if matches!(st.as_str(), "ACCEPTED" | "OUT_OF_ORDER") {
                if let Some(seq) = r.seq {
                    if seq > 0.0 {
                        let norm = if seq == 0.0 { 0.0 } else { seq };
                        if seen.insert(norm.to_bits()) {
                            unique_indices.push(idx);
                            if min_seq.is_none_or(|m| seq < m) {
                                min_seq = Some(seq);
                            }
                            if max_seq.is_none_or(|m| seq > m) {
                                max_seq = Some(seq);
                            }
                        }
                    }
                }
            }
            if let Some(tv) = r.time_s {
                if let Some(ref fobj) = r.features {
                    push_features_fast(
                        gkey.node,
                        fobj,
                        tv,
                        &gkey.run,
                        &part_tag,
                        &mut feat_raw[slot],
                    );
                }
            }
        }

        let unique_len = seen.len();
        let expected: i64 = if let (Some(f), Some(l)) = (min_seq, max_seq) {
            (l - f + 1.0) as i64
        } else {
            0
        };
        let ratio = if expected > 0 {
            Some(unique_len as f64 / expected as f64 * 100.0)
        } else {
            None
        };

        let mut clocks: Vec<f64> = Vec::with_capacity(unique_indices.len());
        let mut pbytes_sum = 0.0f64;
        let mut pbytes_ok = !unique_indices.is_empty();
        let mut all_rx_uptime = true;

        for &idx in &unique_indices {
            let r = &session.udp_rows[idx];
            if let Some(tv) = r.time_s {
                clocks.push(tv);
                *run_unique_cnt.entry(gkey.run.clone()).or_insert(0) += 1;
                if let Some(m) = run_unique_min.get_mut(&gkey.run) {
                    if tv < *m {
                        *m = tv;
                    }
                } else {
                    run_unique_min.insert(gkey.run.clone(), tv);
                }
                if let Some(m) = run_unique_max.get_mut(&gkey.run) {
                    if tv > *m {
                        *m = tv;
                    }
                } else {
                    run_unique_max.insert(gkey.run.clone(), tv);
                }
            }
            if r.rx_uptime_ms.is_none() {
                all_rx_uptime = false;
            }
            if pbytes_ok {
                if let Some(pb) = r.packet_bytes.filter(|&b| b >= 0.0) {
                    pbytes_sum += pb;
                } else {
                    pbytes_ok = false;
                }
            }
        }
        let mut deltas: Vec<f64> = Vec::new();
        for w in clocks.windows(2) {
            if w[1] >= w[0] {
                deltas.push(1000.0 * (w[1] - w[0]));
            }
        }
        let mut variations: Vec<f64> = Vec::new();
        for w in deltas.windows(2) {
            variations.push((w[1] - w[0]).abs());
        }
        let duration = if clocks.len() > 1 && clocks.last().unwrap() > &clocks[0] {
            Some(clocks.last().unwrap() - clocks[0])
        } else {
            None
        };
        if pbytes_ok {
            total_payload_bytes += pbytes_sum;
        } else if !unique_indices.is_empty() {
            payload_bytes_complete = false;
        }

        let last_report = group
            .iter()
            .rev()
            .map(|&i| &session.udp_rows[i])
            .find(|r| is_valid_status(r.status.as_deref().unwrap_or("")))
            .unwrap_or_else(|| &session.udp_rows[*group.last().unwrap()]);

        let thr_val = match (pbytes_ok, duration) {
            (true, Some(d)) if d > 0.0 => Some(8.0 * pbytes_sum / d),
            _ => None,
        };
        let node_name = NODE_NAMES
            .iter()
            .find(|&&(id, _)| id == gkey.node)
            .map(|&(_, nm)| nm)
            .unwrap_or("UNKNOWN");
        qos_out.push(json!({
            "run": gkey.run,
            "node_id": gkey.node,
            "node_name": node_name,
            "boot_id": if gkey.boot == "UNKNOWN" { Value::Null } else { Value::String(gkey.boot.clone()) },
            "occurrence": gkey.part,
            "records": group.len(),
            "unique": unique_len,
            "expected": expected,
            "first_seq": min_seq,
            "last_seq": max_seq,
            "statuses": status_counts,
            "pdr": metric(ratio, "%", if ratio.is_none() { Some("Belum ada paket unik valid.") } else { None }, Some(unique_len), Some(expected)),
            "plr": metric(ratio.map(|r| 100.0 - r), "%", None, None, None),
            "throughput": metric(thr_val, "bit/s", Some("Perlu byte payload unik dan durasi positif."), None, None),
            "iat": statistics_from_vals(&deltas),
            "iat_variation": statistics_from_vals(&variations),
            "firmware_pdr": last_report.pdr_est_pct,
            "firmware_plr": last_report.plr_est_pct,
            "firmware_first_seq": last_report.first_seq.to_json(),
            "firmware_expected": last_report.expected_rx_window.to_json(),
            "logger_pdr": last_report.logger_pdr_pct,
            "logger_status": last_report.qos_validation_status.as_deref().map(|s| Value::String(s.to_owned())).unwrap_or(Value::Null),
            "comparison": compare_window_cached(last_report, min_seq, max_seq, unique_len, expected),
            "clock_basis": if all_rx_uptime { "UGV EMISSION UPTIME" } else { "LOGGER MONOTONIC" },
            "basis": "IMPORTED OBSERVED SEQUENCE WINDOW",
            "owd": metric(None, "ms", Some("UTC node/receiver belum tervalidasi."), None, None),
            "window_note": "Window impor/filter dapat berbeda dari counter kumulatif firmware.",
        }));
    }

    let rssi_out = if let Some(ref z_rssi) = session.zone_rssi {
        z_rssi.clone()
    } else {
        let mut rssi_raw: [Vec<(f64, Option<f64>, String, Option<String>)>; 3] =
            [Vec::new(), Vec::new(), Vec::new()];
        let mut rssi_vals: [Vec<f64>; 3] = [Vec::new(), Vec::new(), Vec::new()];
        for &idx in &telemetry_idx {
            let r = &session.udp_rows[idx];
            let Some(nid) = r.node_id else {
                continue;
            };
            let Some(tv) = r.time_s else {
                continue;
            };
            let val = if r.rssi_valid == Some(true) {
                r.rssi_dbm.as_f64()
            } else {
                None
            };
            let run = opt_str_or(r.ugv_boot_id.as_deref(), "UNKNOWN");
            let slot = (nid - 1) as usize;
            rssi_raw[slot].push((tv, val, run, None));
            if let Some(v) = val {
                rssi_vals[slot].push(v);
            }
        }
        let mut out_map = Map::new();
        for (slot, (nid, _)) in NODE_NAMES.iter().enumerate() {
            out_map.insert(
                nid.to_string(),
                json!({
                    "raw": thin_segmented(segment_series(&rssi_raw[slot], 5.0), 600),
                    "ema": [],
                    "statistics": statistics_from_vals(&rssi_vals[slot]),
                }),
            );
        }
        out_map
    };

    let mut features_out = Map::new();
    for (slot, (nid, _)) in NODE_NAMES.iter().enumerate() {
        let mut fmap = Map::new();
        for (fslot, &fname) in feature_names(*nid).iter().enumerate() {
            fmap.insert(
                fname.into(),
                Value::Array(thin_segmented(
                    segment_series(&feat_raw[slot][fslot], 5.0),
                    600,
                )),
            );
        }
        features_out.insert(nid.to_string(), Value::Object(fmap));
    }

    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut observed_nodes_set: HashSet<i64> = HashSet::new();
    for &idx in &telemetry_idx {
        let r = &session.udp_rows[idx];
        let st = opt_str_or(r.status.as_deref(), "UNKNOWN");
        *counts.entry(st.clone()).or_insert(0) += 1;
        if matches!(st.as_str(), "ACCEPTED" | "OUT_OF_ORDER") {
            if let Some(nid) = r.node_id {
                observed_nodes_set.insert(nid);
            }
        }
    }
    let total_expected: i64 = qos_out
        .iter()
        .map(|q| q["expected"].as_i64().unwrap_or(0))
        .sum();
    let unique_total: usize = qos_out
        .iter()
        .map(|q| q["unique"].as_u64().unwrap_or(0) as usize)
        .sum();

    let mut wsn_span = 0.0f64;
    for (rk, cnt) in &run_unique_cnt {
        if *cnt > 1 {
            let mn = run_unique_min[rk];
            let mx = run_unique_max[rk];
            if mx > mn {
                wsn_span += mx - mn;
            }
        }
    }
    let wsn_thr = if unique_total > 0 && payload_bytes_complete && wsn_span > 0.0 {
        Some(8.0 * total_payload_bytes / wsn_span)
    } else {
        None
    };

    let mut node_latest_out = Map::new();
    for (nid, v) in node_latest {
        node_latest_out.insert(nid.to_string(), v);
    }

    let include_hop1 = need_hop1_samples || node_seen_gnss.iter().any(|&b| b);
    let (wifi_samples_out, udp_samples_out) = if include_hop1 {
        (
            json!({"1": session.wifi_samples[0], "2": session.wifi_samples[1], "3": session.wifi_samples[2]}),
            json!({"1": udp_samples[0], "2": udp_samples[1], "3": udp_samples[2]}),
        )
    } else {
        (json!({}), json!({}))
    };

    let out = json!({
        "logical_records": session.logical_records,
        "udp_telemetry": telemetry_idx.len(),
        "has_zones": session.has_zones,
        "has_ugv": session.has_ugv,
        "observed_nodes": observed_nodes_set.len(),
        "statuses": counts,
        "total_duration": session.total_duration,
        "wsn_thr": wsn_thr,
        "unique": unique_total,
        "expected": total_expected,
        "zone_transitions": session.zone_transitions,
        "qos": qos_out,
        "rssi": Value::Object(rssi_out),
        "features": Value::Object(features_out),
        "connectivity": session.connectivity,
        "nodes": session.nodes,
        "nodes_run": session.nodes_run,
        "storage_summary": session.storage_summary,
        "gps_summary": session.gps_summary,
        "snapshots": session.snapshots_tail,
        "sik_records": session.sik_records,
        "spatial_pre": {
            "node_latest": Value::Object(node_latest_out),
            "node_seen_gnss": {
                "1": node_seen_gnss[0],
                "2": node_seen_gnss[1],
                "3": node_seen_gnss[2],
            },
            "ugvs": session.ugv_list_out,
            "uavs": session.uav_list_out,
        },
        "distance_pre": {
            "ugv_timeline": session.ugv_tl_json,
            "sik_rf_timeline": session.sik_rf_json,
            "ack_recs": session.ack_recs,
            "uav_rx_recs": session.uav_rx_recs,
            "wifi_samples": wifi_samples_out,
            "udp_samples": udp_samples_out,
        },
    });
    serde_json::to_vec(&out).map_err(|e| format!("Failed to serialize analysis output: {e}"))
}

static SESSION_CACHE: OnceLock<Mutex<VecDeque<(String, Arc<CachedSession>)>>> = OnceLock::new();

fn session_cache() -> &'static Mutex<VecDeque<(String, Arc<CachedSession>)>> {
    SESSION_CACHE.get_or_init(|| Mutex::new(VecDeque::with_capacity(2)))
}

pub fn analyze_ndjson(ndjson: &[u8], filter_json: &[u8]) -> Result<Vec<u8>, String> {
    let parsed = parse_session(ndjson)?;
    evaluate_session(&parsed, filter_json)
}

pub fn analyze_cached(key: &str, filter_json: &[u8]) -> Result<Option<Vec<u8>>, String> {
    let hit = {
        let mut cache = session_cache().lock().unwrap_or_else(|e| e.into_inner());
        if let Some(pos) = cache.iter().position(|(k, _)| k == key) {
            let entry = cache.remove(pos).unwrap();
            let arc = Arc::clone(&entry.1);
            cache.push_back(entry);
            Some(arc)
        } else {
            None
        }
    };
    match hit {
        Some(arc) => Ok(Some(evaluate_session(&arc, filter_json)?)),
        None => Ok(None),
    }
}

pub fn cache_put_and_analyze(
    key: &str,
    ndjson: &[u8],
    filter_json: &[u8],
) -> Result<Vec<u8>, String> {
    let parsed = Arc::new(parse_session(ndjson)?);
    {
        let mut cache = session_cache().lock().unwrap_or_else(|e| e.into_inner());
        if let Some(pos) = cache.iter().position(|(k, _)| k == key) {
            cache.remove(pos);
        }
        cache.push_back((key.to_owned(), Arc::clone(&parsed)));
        while cache.len() > 2 {
            cache.pop_front();
        }
    }
    evaluate_session(&parsed, filter_json)
}

pub fn clear_session_cache() {
    let mut cache = session_cache().lock().unwrap_or_else(|e| e.into_inner());
    cache.clear();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_analyze_basic_qos_and_thinning() {
        let ndjson = concat!(
            r#"{"record_type":"udp_rx","node_id":1,"boot_id":"B1","ugv_boot_id":"U1","status":"ACCEPTED","seq":1,"packet_bytes":100,"rx_uptime_ms":1000,"rssi_valid":true,"rssi_dbm":-60}"#,
            "\n",
            r#"{"record_type":"udp_rx","node_id":1,"boot_id":"B1","ugv_boot_id":"U1","status":"ACCEPTED","seq":3,"packet_bytes":100,"rx_uptime_ms":3000,"rssi_valid":true,"rssi_dbm":-62}"#,
            "\n"
        );
        let bytes = analyze_ndjson(ndjson.as_bytes(), b"{}").unwrap();
        let val: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(val["unique"], 2);
        assert_eq!(val["expected"], 3);
        assert_eq!(val["qos"][0]["unique"], 2);
        assert_eq!(val["qos"][0]["expected"], 3);
        assert_eq!(val["nodes"][0]["latest_seq"], 3);
    }

    #[test]
    fn test_stateful_cache_matches_stateless_across_filters() {
        clear_session_cache();
        let ndjson = concat!(
            r#"{"record_type":"wifi_status","ugv_boot_id":"U1","rx_uptime_ms":500,"wifi_monitor_ok":true,"zone_id":3,"connected_mask":3,"usable_mask":3,"station_count":2,"nodes":[{"node_id":1,"rssi_valid":true,"rssi_dbm":-61},{"node_id":2,"rssi_valid":true,"rssi_dbm":-70}]}"#,
            "\n",
            r#"{"record_type":"udp_rx","node_id":1,"boot_id":"B1","ugv_boot_id":"U1","status":"ACCEPTED","seq":1,"packet_bytes":100,"rx_uptime_ms":1000,"rssi_valid":true,"rssi_dbm":-60}"#,
            "\n",
            r#"{"record_type":"udp_rx","node_id":2,"boot_id":"B2","ugv_boot_id":"U1","status":"ACCEPTED","seq":1,"packet_bytes":100,"rx_uptime_ms":1500,"rssi_valid":true,"rssi_dbm":-70}"#,
            "\n",
            r#"{"record_type":"udp_rx","node_id":1,"boot_id":"B1","ugv_boot_id":"U1","status":"OUT_OF_ORDER","seq":2,"packet_bytes":100,"rx_uptime_ms":2000,"rssi_valid":true,"rssi_dbm":-62}"#,
            "\n"
        );
        let key = "test-session:4:4";
        let miss = analyze_cached(key, b"{}").unwrap();
        assert!(miss.is_none());

        for flt in [&b"{}"[..], &b"{\"node\":\"1\"}"[..], &b"{\"boot\":\"B2\"}"[..], &b"{\"need_hop1_samples\":false}"[..]] {
            let direct: Value = serde_json::from_slice(&analyze_ndjson(ndjson.as_bytes(), flt).unwrap()).unwrap();
            let put_or_hit: Value = if flt == b"{}" {
                serde_json::from_slice(&cache_put_and_analyze(key, ndjson.as_bytes(), flt).unwrap()).unwrap()
            } else {
                serde_json::from_slice(&analyze_cached(key, flt).unwrap().unwrap()).unwrap()
            };
            assert_eq!(put_or_hit, direct);
        }
        clear_session_cache();
        assert!(analyze_cached(key, b"{}").unwrap().is_none());
    }
}
