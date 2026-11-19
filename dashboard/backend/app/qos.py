"""Dashboard comparison status is separate from immutable logger status."""
from .parsers import number

PDR_TOLERANCE_PP = 0.5


def compare_window(record, first, last, unique, expected):
    firmware = {"first_seq": number(record.get("first_seq")), "last_seq": number(record.get("highest_seq")),
                "expected": number(record.get("expected_rx_window")), "unique": number(record.get("unique_rx"))}
    dashboard = {"first_seq": first, "last_seq": last, "unique": unique, "expected": expected}
    result = {"status": "NOT COMPARABLE", "firmware_window": firmware, "dashboard_window": dashboard,
              "tolerance_pp": PDR_TOLERANCE_PP, "source_logger_status": record.get("qos_validation_status")}
    if record.get("tx_counter_consistent") is False:
        result.update(status="TX_COUNTER_INCONSISTENT", reason="Counter TX sumber tidak konsisten.")
    elif first is None or any(v is None for v in firmware.values()):
        result["reason"] = "Metadata batas window/counter belum cukup untuk perbandingan."
    elif firmware["first_seq"] != first or firmware["last_seq"] != last or firmware["expected"] != expected:
        result.update(status="DIFFERENT_OBSERVATION_WINDOW", reason="Awal/akhir window sumber dan impor berbeda; bukan otomatis error QoS.")
    elif expected > 0:
        pdr, plr = number(record.get("pdr_est_pct")), number(record.get("plr_est_pct"))
        if pdr is None or plr is None:
            result["reason"] = "Nilai PDR/PLR firmware belum tersedia."
        else:
            actual = unique / expected * 100
            matches = firmware["unique"] == unique and abs(actual - pdr) <= PDR_TOLERANCE_PP and abs(100 - actual - plr) <= PDR_TOLERANCE_PP
            result.update(status="MATCH" if matches else "REVIEW_DIFFERENCE",
                          reason=None if matches else "Nilai/counter berbeda pada window yang sama.", pdr_delta_pp=abs(actual - pdr))
    return result
