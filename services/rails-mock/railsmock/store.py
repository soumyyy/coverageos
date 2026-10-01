"""Tiny SQLite key-value store so state survives restarts (a user who replies a day late must still find their order)."""
import json
import sqlite3
import threading
from typing import Any


class Store:
    def __init__(self, path: str):
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self._lock = threading.Lock()
        with self._lock:
            self._conn.execute("CREATE TABLE IF NOT EXISTS kv (ns TEXT, k TEXT, v TEXT, PRIMARY KEY (ns, k))")
            self._conn.commit()

    def get(self, ns: str, key: str) -> Any | None:
        with self._lock:
            row = self._conn.execute("SELECT v FROM kv WHERE ns=? AND k=?", (ns, key)).fetchone()
        return json.loads(row[0]) if row else None

    def put(self, ns: str, key: str, value: Any) -> None:
        with self._lock:
            self._conn.execute("INSERT OR REPLACE INTO kv (ns, k, v) VALUES (?, ?, ?)", (ns, key, json.dumps(value)))
            self._conn.commit()

    def delete(self, ns: str, key: str) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM kv WHERE ns=? AND k=?", (ns, key))
            self._conn.commit()

    def items(self, ns: str) -> dict[str, Any]:
        with self._lock:
            rows = self._conn.execute("SELECT k, v FROM kv WHERE ns=? ORDER BY k", (ns,)).fetchall()
        return {k: json.loads(v) for k, v in rows}

    def next_seq(self, name: str) -> int:
        with self._lock:
            row = self._conn.execute("SELECT v FROM kv WHERE ns='seq' AND k=?", (name,)).fetchone()
            n = (json.loads(row[0]) if row else 0) + 1
            self._conn.execute("INSERT OR REPLACE INTO kv (ns, k, v) VALUES ('seq', ?, ?)", (name, json.dumps(n)))
            self._conn.commit()
        return n

    def clear(self) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM kv")
            self._conn.commit()
