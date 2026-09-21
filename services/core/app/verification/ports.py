"""Ports the verification service depends on, plus in-memory and file-backed defaults.

S01's privacy.mask and S06/S08's real evidence/audit stores don't exist yet (ruling 6):
these are the seams that will be swapped for real adapters, one file each, once they land.
"""
import hashlib
import json
import re
from pathlib import Path
from typing import Protocol

from app.contracts.common import Evidence
from app.contracts.verification import VerificationTask


class Masker(Protocol):
    def mask(self, text: str) -> str: ...


class EvidenceSink(Protocol):
    def add(self, ev: Evidence) -> None: ...
    def get(self, evidence_id: str) -> Evidence | None: ...


class AuditSink(Protocol):
    def append(self, household_id: str, type: str, summary: str, data: dict) -> None: ...


class RawStore(Protocol):
    def put(self, verification_id: str, raw: dict) -> str: ...  # returns sha256 of the stored bytes


class TaskStore(Protocol):
    def save(self, task: VerificationTask, record: dict | None = None) -> None: ...
    def get(self, verification_id: str) -> VerificationTask | None: ...
    def record(self, verification_id: str) -> dict | None: ...


class MapMasker:
    """Whole-token, case-insensitive replace. Stands in for S01 privacy.mask."""

    def __init__(self, mapping: dict[str, str]):
        self._mapping = dict(mapping)
        self._by_lower = {k.lower(): v for k, v in self._mapping.items()}
        if self._mapping:
            alt = "|".join(re.escape(k) for k in sorted(self._mapping, key=len, reverse=True))
            self._pattern = re.compile(rf"\b(?:{alt})\b", re.IGNORECASE)
        else:
            self._pattern = None

    def mask(self, text: str) -> str:
        if self._pattern is None:
            return text
        return self._pattern.sub(lambda m: self._by_lower[m.group(0).lower()], text)


class InMemoryEvidenceSink:
    def __init__(self):
        self._items: dict[str, Evidence] = {}

    def add(self, ev: Evidence) -> None:
        self._items[ev.id] = ev

    def get(self, evidence_id: str) -> Evidence | None:
        return self._items.get(evidence_id)


class InMemoryAuditSink:
    def __init__(self):
        self.events: list[dict] = []

    def append(self, household_id: str, type: str, summary: str, data: dict) -> None:
        self.events.append({"household_id": household_id, "type": type, "summary": summary, "data": data})


class InMemoryTaskStore:
    def __init__(self):
        self._tasks: dict[str, VerificationTask] = {}
        self._records: dict[str, dict] = {}

    def save(self, task: VerificationTask, record: dict | None = None) -> None:
        self._tasks[task.verification_id] = task
        if record is not None:
            self._records[task.verification_id] = record

    def get(self, verification_id: str) -> VerificationTask | None:
        return self._tasks.get(verification_id)

    def record(self, verification_id: str) -> dict | None:
        return self._records.get(verification_id)


class InMemoryRawStore:
    def __init__(self):
        self._raw: dict[str, bytes] = {}

    def put(self, verification_id: str, raw: dict) -> str:
        data = json.dumps(raw, ensure_ascii=False, sort_keys=True).encode("utf-8")
        self._raw[verification_id] = data
        return hashlib.sha256(data).hexdigest()


def voice_data_dir(base: str | Path | None = None) -> Path:
    import os

    return Path(base if base is not None else os.environ.get("VOICE_DATA_DIR", "data/voice"))


class LocalRawStore:
    """Writes data/voice/raw/<id>.json. Gitignored: raw transcripts are private (ruling 5)."""

    def __init__(self, data_dir: str | Path | None = None):
        self._raw_dir = voice_data_dir(data_dir) / "raw"
        self._raw_dir.mkdir(parents=True, exist_ok=True)

    def put(self, verification_id: str, raw: dict) -> str:
        data = json.dumps(raw, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8")
        (self._raw_dir / f"{verification_id}.json").write_bytes(data)
        return hashlib.sha256(data).hexdigest()


class LocalTaskStore:
    """Keeps VerificationTask objects in memory; writes the masked attribution record
    (what VerificationTask.transcript_ref points at) to data/voice/<id>.json."""

    def __init__(self, data_dir: str | Path | None = None):
        self._dir = voice_data_dir(data_dir)
        self._dir.mkdir(parents=True, exist_ok=True)
        self._tasks: dict[str, VerificationTask] = {}

    def save(self, task: VerificationTask, record: dict | None = None) -> None:
        self._tasks[task.verification_id] = task
        if record is not None:
            path = self._dir / f"{task.verification_id}.json"
            path.write_text(json.dumps(record, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")

    def get(self, verification_id: str) -> VerificationTask | None:
        return self._tasks.get(verification_id)

    def record(self, verification_id: str) -> dict | None:
        path = self._dir / f"{verification_id}.json"
        if not path.exists():
            return None
        return json.loads(path.read_text(encoding="utf-8"))
