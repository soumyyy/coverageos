"""Configure a manual WhatsApp eval and capture mock evidence."""
import argparse
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx

CASES = Path(__file__).with_name("cases.json")


def load_case(case_id: str) -> dict[str, Any]:
    for case in json.loads(CASES.read_text()):
        if case["id"] == case_id:
            return case
    raise ValueError("Unknown case; choose E01 through E10")


def run_case(case: dict[str, Any], client: httpx.Client, admin_key: str, *, reset: bool = False,
             snapshot: Path | None = None, capture_only: bool = False) -> Path | None:
    """Set scenarios, print teammate instructions, optionally save current state."""
    headers = {"x-admin-key": admin_key}
    if not capture_only:
        if reset:
            client.post("/_mock/reset", headers=headers).raise_for_status()
        for scenario in case["scenarios"]:
            client.post("/_mock/scenarios", headers=headers, json=scenario).raise_for_status()
        print(f"{case['id']}: {case['title']}")
        print(case["tester_notes"])
        print("Send on real WhatsApp in order at the documented checkpoints:")
        for n, item in enumerate(case["whatsapp_inputs"], 1):
            mode = "voice note (real Gnani STT)" if item["type"] == "voice_text" else "text"
            print(f"{n}. {item['from_role']} / {mode}: {item['text']}")
    if snapshot is None:
        return None
    state = client.get("/_mock/state", headers=headers)
    state.raise_for_status()
    events = client.get("/_mock/events", headers=headers)
    events.raise_for_status()
    now = datetime.now(timezone.utc)
    snapshot.mkdir(parents=True, exist_ok=True)
    path = snapshot / f"{case['id']}-{now:%Y%m%dT%H%M%S%fZ}.json"
    evidence = {"case": case["id"], "captured_at": now.isoformat(),
                "phase": "capture_only" if capture_only else "setup",
                "state": state.json(), "events": events.json()}
    path.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + "\n")
    print("Snapshot saved.")
    return path


def main(argv: list[str] | None = None, *, client: httpx.Client | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case_id")
    parser.add_argument("--base-url", default=os.environ.get("MOCK_BASE_URL"))
    parser.add_argument("--admin-key", default=os.environ.get("MOCK_ADMIN_KEY"))
    parser.add_argument("--reset", action="store_true")
    parser.add_argument("--snapshot", type=Path)
    parser.add_argument("--capture-only", action="store_true", help="Snapshot after the test without changing scenarios")
    args = parser.parse_args(argv)
    if not args.base_url or not args.admin_key:
        parser.error("Set --base-url/--admin-key or MOCK_BASE_URL/MOCK_ADMIN_KEY")
    url = urlsplit(args.base_url)
    if url.scheme not in ("http", "https") or not url.hostname or url.username or url.password or url.query or url.fragment:
        parser.error("Base URL must be HTTP(S), without credentials, query or fragment")
    if args.capture_only and (args.reset or args.snapshot is None):
        parser.error("--capture-only requires --snapshot and cannot use --reset")
    try:
        case = load_case(args.case_id)
    except ValueError:
        parser.error("Unknown case; choose E01 through E10")
    try:
        if client is not None:
            run_case(case, client, args.admin_key, reset=args.reset, snapshot=args.snapshot,
                     capture_only=args.capture_only)
        else:
            with httpx.Client(base_url=args.base_url.rstrip("/"), timeout=60) as http:
                run_case(case, http, args.admin_key, reset=args.reset, snapshot=args.snapshot,
                         capture_only=args.capture_only)
    except (httpx.HTTPError, ValueError, OSError):
        # Exception text may contain request headers, URLs or response bodies.
        print("Eval setup/capture failed; check connectivity, admin access and snapshot permissions.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
