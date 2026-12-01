"""Chronological, run-scoped reconstruction; payloads must match node identity."""
from datetime import datetime

from .parsers import NODE_NAMES, number, object_json


RELEVANT_TYPES = frozenset({"udp_rx", "wifi_status", "cluster_snapshot", "node_state_transition"})


def wall_time(record):
    raw = record.get("logger_timestamp_local")
    if not raw:
        return None
    try:
        value = datetime.fromisoformat(raw)
        return value.timestamp() if value.tzinfo is not None else None
    except (ValueError, TypeError):
        return None


def reconstruct_latest(records):
    relevant = [(i, r, wall_time(r)) for i, r in enumerate(records) if r.get("record_type") in RELEVANT_TYPES]
    if not relevant:
        return [{"node_id": n, "node_name": name, "has_data": None, "link_state": "UNKNOWN",
                 "data_state": "UNKNOWN", "payload_json": None, "derived": False} for n, name in NODE_NAMES.items()], None
    # Host timestamps determine the latest run when available. No cross-run uptime comparison.
    last = max(relevant, key=lambda item: (item[2] is not None, item[2] if item[2] is not None else item[0], item[0]))[1]
    run = last.get("ugv_boot_id")
    events = [(i, r, wt) for i, r, wt in relevant if r.get("ugv_boot_id") == run]
    host_order = all(wt is not None for _, _, wt in events)
    if host_order:
        events.sort(key=lambda item: (item[2], item[0]))
    else:
        events.sort(key=lambda item: (
            (rx if (rx := number(item[1].get("rx_uptime_ms"))) is not None else item[0]),
            item[0],
        ))
    states = {n: {"node_id": n, "node_name": name, "ugv_boot_id": run, "has_data": None,
                  "link_state": "UNKNOWN", "data_state": "UNKNOWN", "payload_json": None,
                  "boot_id": None, "derived": False} for n, name in NODE_NAMES.items()}
    # Keep one record per boot, so unknown-boot lookups can reject ambiguity in constant time.
    accepted_by_sequence = {}
    pending_source = {n: None for n in NODE_NAMES}

    def _lazy_boot(record):
        boot = record.get("boot_id")
        if boot:
            return boot
        pj = record.get("payload_json")
        return object_json(pj).get("boot_id") if pj else None

    def payload_values(record):
        payload = object_json(record.get("payload_json"))
        data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
        decision = data.get("decision") if isinstance(data.get("decision"), dict) else object_json(record.get("decision"))
        return {"payload_json": record.get("payload_json"), "boot_id": record.get("boot_id") or payload.get("boot_id"),
                "decision_class": decision.get("class") or decision.get("event_class") or record.get("decision_class"),
                "decision_score": decision.get("score", record.get("decision_score"))}

    def observed_node(node, record):
        nid = node.get("node_id")
        if nid not in states:
            return
        current = states[nid]
        updated = {**current, **node, "ugv_boot_id": run, "observed_uptime_ms": record.get("rx_uptime_ms"),
                   "observed_at": record.get("logger_timestamp_local"), "derived": False,
                   "state_basis": record["record_type"].upper()}
        # Never retain an unrelated payload/decision from an earlier observation.
        updated.update(payload_json=None, boot_id=node.get("boot_id"), decision_class=None,
                       decision_score=None, payload_source=None, age_is_estimate=False,
                       age_ms=node.get("age_ms"), state_version=node.get("state_version"))
        if node.get("has_data") is False:
            updated.update(payload_status="NO DATA", latest_seq=node.get("latest_seq"))
            pending_source[nid] = None
        else:
            target = number(node.get("latest_seq"))
            raw_own = node.get("payload_json")
            own_payload = object_json(raw_own) if raw_own else {}
            if target is not None and target > 0 and own_payload and own_payload.get("node_id") == nid and number(own_payload.get("seq")) == target and (
                    not node.get("boot_id") or own_payload.get("boot_id") == node["boot_id"]):
                updated.update(payload_values(node), payload_source="CLUSTER_SNAPSHOT", payload_status="AVAILABLE")
                pending_source[nid] = None
            else:
                boot = node.get("boot_id") or current.get("boot_id")
                candidates = accepted_by_sequence.get((nid, target), {})
                if boot:
                    matched = candidates.get(boot)
                else:
                    matched = next(iter(candidates.values())) if len(candidates) == 1 else None
                if matched is not None:
                    pj = matched.get("payload_json")
                    updated["payload_json"] = pj
                    updated["boot_id"] = _lazy_boot(matched)
                    updated["payload_source"] = "MATCHED_TELEMETRY"
                    updated["payload_status"] = "AVAILABLE" if pj else "NOT AVAILABLE IN SOURCE"
                    pending_source[nid] = matched
                else:
                    updated["payload_status"] = "NOT AVAILABLE IN SOURCE"
                    pending_source[nid] = None
        if record["record_type"] == "cluster_snapshot":
            updated["snapshot_uptime_ms"] = record.get("rx_uptime_ms")
        states[nid] = updated

    for _, record, _ in events:
        kind, nid = record["record_type"], record.get("node_id")
        if kind == "udp_rx" and record.get("status") == "ACCEPTED" and nid in states:
            boot, seq = record.get("boot_id"), number(record.get("seq"))
            if seq is None or seq <= 0:
                continue
            accepted_by_sequence.setdefault((nid, seq), {})[boot] = record
            state = states[nid]
            last_seq = number(state.get("latest_seq"))
            if state.get("boot_id") == boot and last_seq is not None and seq <= last_seq:
                continue
            previous_version = state.get("state_version")
            pj = record.get("payload_json")
            state = {**state, "payload_json": pj, "boot_id": _lazy_boot(record),
                     "decision_class": None, "decision_score": None,
                     "latest_seq": record.get("seq"), "has_data": True,
                     "data_state": "AVAILABLE", "age_ms": 0, "age_is_estimate": True,
                     "state_version": None, "last_reported_state_version": previous_version,
                     "derived": True, "state_basis": "DERIVED_ACCEPTED_TELEMETRY", "payload_source": "TELEMETRY",
                     "payload_status": "AVAILABLE" if pj else "NOT AVAILABLE IN SOURCE",
                     "observed_uptime_ms": record.get("rx_uptime_ms"), "observed_at": record.get("logger_timestamp_local")}
            state.pop("snapshot_uptime_ms", None)
            if record.get("rssi_valid") is True:
                state.update(rssi_valid=True, rssi_dbm=record.get("rssi_dbm"))
            states[nid] = state
            pending_source[nid] = record
        elif kind in {"wifi_status", "cluster_snapshot"}:
            for node in record.get("nodes", []):
                observed_node(node, record)
        elif kind == "node_state_transition":
            observed_node({**record, "data_state": record.get("new_data_state") or record.get("data_state")}, record)
    for nid, src in pending_source.items():
        if src is not None:
            states[nid].update(payload_values(src))
    return list(states.values()), run
