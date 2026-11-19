# Repository Guidelines

## Project Structure & Module Organization

- `firmware/ugv/esp32s3_ugv/`: ESP32-S3 UGV receiver.
- `firmware/nodes/node_{shm,stability,victim}/esp32_wroom32/`: three ESP32 sensor-node projects.
- Each firmware project has `src/main.cpp`, `platformio.ini`, and `include/`, `lib/`, and `test/` directories.
- `analysis/python_scripts/multi_node_telemetry_logger.py`: serial discovery, telemetry capture, and QoS cross-checks.
- `docs/`: architecture, setup guides, and test reports. `dashboard/` currently contains requirements and implementation guidance, with no runnable application.
- `results/`: captured CSV/JSONL sessions, archives, and analysis workbooks.

## Build, Test, and Development Commands

Run from the repository root with PlatformIO CLI and Python installed:

```powershell
pio run -d firmware/ugv/esp32s3_ugv
pio run -d firmware/nodes/node_shm/esp32_wroom32
```

These build the UGV and SHM firmware. Substitute `node_stability` or `node_victim` to build other nodes. PlatformIO resolves dependencies from each `platformio.ini`.

```powershell
pio run -d firmware/ugv/esp32s3_ugv -t upload --upload-port COM5
pio device monitor -p COM5 -b 115200
python -m pip install pyserial
python analysis/python_scripts/multi_node_telemetry_logger.py --port COM5 --duration 600
```

These flash firmware, monitor serial output, install the logger dependency, and capture a ten-minute session. Replace `COM5` with the actual port. Close the serial monitor before starting the logger.

## Coding Style & Naming Conventions

Match existing four-space indentation. Use C++ `camelCase` functions/variables, `PascalCase` types, and `UPPER_SNAKE_CASE` configuration constants within `Config`. Python uses `snake_case` functions/variables and uppercase constants. Preserve JSON field names and CSV schemas across firmware and logger changes. No formatter or linter configuration is supplied.

## Testing Guidelines

The PlatformIO `test/` directories contain placeholders; no automated suite or coverage threshold is configured. Build every affected firmware project. For hardware validation, capture a fresh session and check node identity, sequence/boot transitions, malformed-packet handling, and firmware/logger QoS agreement. Record hardware, duration, commands, and observed results. Use `docs/README_Update_Stage1.md` for metric semantics.

## Commit & Pull Request Guidelines

This checkout has no Git metadata, so historical conventions cannot be verified. Use concise imperative subjects, optionally prefixed by scope, such as `firmware: Fix sequence tracking`. Keep changes focused. PRs should explain behavior changes, reference relevant requirements/issues, and include build results and hardware evidence; attach screenshots for UI changes.

## Data & Configuration

Preserve original files under `results/`; write derived analyses separately. Coordinate Wi-Fi settings, node IDs, IP addresses, and UDP ports across nodes and UGV. Keep local credentials out of commits.
