#!/usr/bin/env python3
"""Small, bounded public-document capture. No logins, private data, crawling or quote fabrication."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import time
import urllib.request
from urllib.parse import urlsplit

repo = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--output", type=Path, default=repo / "data/public-sources")
args = parser.parse_args()
sources = [
    {"id": "hdfc-optima-secure-current", "product": "my:Optima Secure", "uin": "HDFHLIP26058V082526",
     "effective_from": "2026-04-02", "discovery_url": "https://www.hdfcergo.com/download/policy-wordings/health",
     "url": "https://customer-portal-assets.hdfcergo.com/documents/PolicyWordings_myOptimaSecure-76673175551.pdf"},
    {"id": "niva-reassure-2-current", "product": "ReAssure 2.0", "uin": "NBHHLIP26042V022526",
     "discovery_url": "https://transaction.nivabupa.com/pages/downloads.aspx",
     "url": "https://transaction.nivabupa.com/pages/doc/policy_wording/ReAssure-2.0-Policy-Wording.pdf?v=1.5"},
]
allowed = {"customer-portal-assets.hdfcergo.com", "transaction.nivabupa.com"}
args.output.mkdir(parents=True, exist_ok=True)
manifest = []
for source in sources:
    item = {**source, "captured_at": datetime.now(timezone.utc).isoformat(),
            "use": "reference_only", "decision_ready": False, "quote_obtained": False,
            "uin_verification": "checked against official PDF by researcher; confirm against actual policy schedule"}
    try:
        request = urllib.request.Request(source["url"], headers={"User-Agent": "CoverageOS public-document research", "Accept": "application/pdf"})
        with urllib.request.urlopen(request, timeout=30) as response:
            if urlsplit(response.url).hostname not in allowed: raise ValueError("unexpected source redirect")
            data = response.read(12_000_001)
            if len(data) > 12_000_000 or not data.startswith(b"%PDF-"): raise ValueError("unexpected document type or size")
            item["content_type"] = response.headers.get("Content-Type")
        path = args.output / (source["id"] + ".pdf")
        path.write_bytes(data)
        item.update({"status": "captured", "file": path.name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    except Exception as exc:
        item.update({"status": "unavailable", "error_type": type(exc).__name__})
    manifest.append(item)
    print(f"{source['id']}: {item['status']}")
    time.sleep(1)
(args.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
print("Saved provenance manifest. No premiums, binding offers or hospital eligibility were inferred.")
