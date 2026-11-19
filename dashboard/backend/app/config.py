from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    root: Path
    data: Path
    max_upload_bytes: int = 128 * 1024 * 1024
    max_extract_bytes: int = 512 * 1024 * 1024
    max_files: int = 1000
    max_line_bytes: int = 1024 * 1024

    @classmethod
    def local(cls):
        root = Path(__file__).resolve().parents[3]
        return cls(root=root, data=root / "dashboard" / "data")

    @property
    def results(self):
        return self.root / "results" / "raw_data" / "multi_node_telemetry"


def local_timestamp():
    from datetime import datetime
    return datetime.now().astimezone().isoformat(timespec="milliseconds")
