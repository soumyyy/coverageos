#!/usr/bin/env python3
"""Capture a fixed list of official PDFs, at most 12 MB each.

Run with the core virtualenv (PyMuPDF). Captures stay in ignored data/.
UIN candidates require manual review; they never establish a quote or approval.
Download rejections are recorded, not bypassed. No private data is submitted.
"""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import time
from urllib.parse import urlsplit
import urllib.request

import pymupdf

root = Path(__file__).resolve().parents[1]
sources = json.loads((root / "docs/research/policy-option-sources.json").read_text())
allowed = {urlsplit(source["url"]).hostname for source in sources}
folder = root / "data/public-options"
folder.mkdir(parents=True, exist_ok=True)
manifest = []
for source in sources:
    item = {
        **source,
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "use": "reference_only",
        "quote_obtained": False,
    }
    try:
        request = urllib.request.Request(source["url"], headers={
            "User-Agent": "CoverageOS public-document research",
            "Accept": "application/pdf",
        })
        with urllib.request.urlopen(request, timeout=20) as response:
            if urlsplit(response.url).hostname not in allowed:
                raise ValueError("unexpected source redirect")
            data = response.read(12_000_001)
        if not data.startswith(b"%PDF-") or len(data) > 12_000_000:
            raise ValueError("unexpected document type or size")
        with pymupdf.open(stream=data, filetype="pdf") as pdf:
            if len(pdf) > 150 or pdf.needs_pass:
                raise ValueError("unsupported PDF")
            text = "\n".join(page.get_text() for page in pdf)
            uins = sorted(set(re.findall(
                r"(?:[A-Z]{3}HLIP\d{5}V\d{6}|\d{3}[NBL]\d{3}V\d{2})",
                re.sub(r"\s+", "", text),
            )))
            item["pages"] = len(pdf)
        path = folder / (source["id"] + ".pdf")
        path.write_bytes(data)
        item.update({
            "status": "captured", "file": path.name, "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest(), "detected_uins": uins,
        })
        print(f"{source['id']}: captured, {item['pages']} pages; UIN candidates: {', '.join(uins)}")
    except Exception as exc:
        item.update({"status": "unavailable", "error_type": type(exc).__name__})
        if hasattr(exc, "code"):
            item["http_status"] = exc.code
        print(f"{source['id']}: unavailable ({item['error_type']})")
    manifest.append(item)
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    time.sleep(1)
name = datetime.now(timezone.utc).strftime("%Y-%m-%d") + "-options-source-manifest.json"
(root / "docs/research" / name).write_text(json.dumps(manifest, indent=2) + "\n")
