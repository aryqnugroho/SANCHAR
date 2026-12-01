/// Howard Hinnant's civil-from-days algorithm: days since 1970-01-01.
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn is_leap(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || (y % 400 == 0)
}

fn days_in_month(y: i64, m: i64) -> i64 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap(y) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

fn parse_2digits(b: &[u8]) -> Option<i64> {
    if b.len() < 2 || !b[0].is_ascii_digit() || !b[1].is_ascii_digit() {
        return None;
    }
    Some(((b[0] - b'0') * 10 + (b[1] - b'0')) as i64)
}

fn parse_4digits(b: &[u8]) -> Option<i64> {
    if b.len() < 4 || !b[0..4].iter().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let d0 = (b[0] - b'0') as i64;
    let d1 = (b[1] - b'0') as i64;
    let d2 = (b[2] - b'0') as i64;
    let d3 = (b[3] - b'0') as i64;
    Some(d0 * 1000 + d1 * 100 + d2 * 10 + d3)
}

/// Parse ISO-8601 timestamp with mandatory timezone offset, matching Python
/// `datetime.fromisoformat(s).timestamp()` when `tzinfo is not None`.
pub fn parse_wall_time(raw: &str) -> Option<f64> {
    let s = raw.trim();
    let b = s.as_bytes();
    if b.len() < 11 {
        return None;
    }
    let year = parse_4digits(b)?;
    if b[4] != b'-' {
        return None;
    }
    let month = parse_2digits(&b[5..])?;
    if !(1..=12).contains(&month) || b[7] != b'-' {
        return None;
    }
    let day = parse_2digits(&b[8..])?;
    if !(1..=days_in_month(year, month)).contains(&day) {
        return None;
    }
    if b.len() == 10 {
        return None; // Naive date has no tzinfo
    }
    let sep = b[10];
    if sep != b'T' && sep != b't' && sep != b' ' {
        return None;
    }
    let mut pos = 11;
    if pos + 5 > b.len() {
        return None;
    }
    let hour = parse_2digits(&b[pos..])?;
    if !(0..=23).contains(&hour) || b[pos + 2] != b':' {
        return None;
    }
    pos += 3;
    let min = parse_2digits(&b[pos..])?;
    if !(0..=59).contains(&min) {
        return None;
    }
    pos += 2;
    let mut sec = 0i64;
    let mut frac = 0.0f64;
    if pos < b.len() && b[pos] == b':' {
        pos += 1;
        if pos + 2 > b.len() {
            return None;
        }
        sec = parse_2digits(&b[pos..])?;
        if !(0..=59).contains(&sec) {
            return None;
        }
        pos += 2;
        if pos < b.len() && (b[pos] == b'.' || b[pos] == b',') {
            pos += 1;
            let start = pos;
            let mut scale = 0.1f64;
            while pos < b.len() && b[pos].is_ascii_digit() {
                if pos - start < 9 {
                    frac += (b[pos] - b'0') as f64 * scale;
                    scale *= 0.1;
                }
                pos += 1;
            }
            if pos == start {
                return None;
            }
        }
    }
    if pos >= b.len() {
        return None; // Naive datetime has no tzinfo
    }
    let offset_secs: i64 = if b[pos] == b'Z' || b[pos] == b'z' {
        if pos + 1 != b.len() {
            return None;
        }
        0
    } else if b[pos] == b'+' || b[pos] == b'-' {
        let sign = if b[pos] == b'-' { -1i64 } else { 1i64 };
        pos += 1;
        let off_h = parse_2digits(&b[pos..])?;
        if !(0..=23).contains(&off_h) {
            return None;
        }
        pos += 2;
        let mut off_m = 0i64;
        let mut off_s = 0i64;
        if pos < b.len() {
            if b[pos] == b':' {
                pos += 1;
            }
            off_m = parse_2digits(&b[pos..])?;
            if !(0..=59).contains(&off_m) {
                return None;
            }
            pos += 2;
            if pos < b.len() {
                if b[pos] == b':' {
                    pos += 1;
                }
                off_s = parse_2digits(&b[pos..])?;
                if !(0..=59).contains(&off_s) {
                    return None;
                }
                pos += 2;
                if pos < b.len() && b[pos] == b'.' {
                    pos += 1;
                    while pos < b.len() && b[pos].is_ascii_digit() {
                        pos += 1;
                    }
                }
            }
        }
        if pos != b.len() {
            return None;
        }
        sign * (off_h * 3600 + off_m * 60 + off_s)
    } else {
        return None;
    };

    let days = days_from_civil(year, month, day);
    let whole_secs = days * 86400 + hour * 3600 + min * 60 + sec - offset_secs;
    Some(whole_secs as f64 + frac)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_iso_timestamps() {
        let t1 = parse_wall_time("2026-11-11T10:00:00+07:00").unwrap();
        let t2 = parse_wall_time("2026-11-11T03:00:00Z").unwrap();
        assert!((t1 - t2).abs() < 1e-6);

        let t3 = parse_wall_time("2026-11-26T13:56:33.125+07:00").unwrap();
        assert!((t3 - (t1 + (3 * 3600 + 56 * 60 + 33) as f64 + 15.0 * 86400.0 + 0.125)).abs() < 1e-3);

        assert!(parse_wall_time("2026-11-11T10:00:00").is_none());
        assert!(parse_wall_time("").is_none());
        assert!(parse_wall_time("not-a-date").is_none());
    }
}
