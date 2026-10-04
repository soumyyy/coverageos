#!/usr/bin/env python3
"""Package the reviewable demo and explicit pending-work ledger; never original policies."""
from hashlib import sha256
from pathlib import Path
import json
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'data/demos/coverage-submission-working-pack.zip'
files = list((ROOT / 'docs/round3/submission').glob('*'))
files += list((ROOT / 'docs/round3/prompts').glob('*.md'))
files += list((ROOT / 'docs/round3/kb').glob('*.md'))
files += [ROOT / name for name in [
    'docs/round3/evals.md', 'docs/round3/runs/TEMPLATE.md',
    'docs/round3/runs/2026-10-03-fallback.md',
    'docs/round3/runs/2026-10-04-connector-ui-check.md',
    'docs/round3/platform-incident-2026-10-02.md',
    'docs/research/2026-10-04-life-health-options.md',
    'docs/research/2026-10-04-options-source-manifest.json',
    'apps/web/src/lib/policy-options-catalogue.json',
    'apps/web/src/lib/provider-directory.json',
    'data/demos/coverage-ui-walkthrough.mp4',
]]
manifest = []
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(OUTPUT, 'w', zipfile.ZIP_DEFLATED) as package:
    for path in sorted(files):
        if not path.is_file():
            raise FileNotFoundError(path.relative_to(ROOT))
        name = str(path.relative_to(ROOT))
        data = path.read_bytes()
        manifest.append(dict(file=name, bytes=len(data), sha256=sha256(data).hexdigest()))
        package.writestr(name, data)
    package.writestr('PACKAGE-MANIFEST.json', json.dumps(dict(purpose='Working package, not completed or sent submission', original_policy_included=False, credentials_included=False, platform_film_included=False, files=manifest), indent=2) + '\n')
print(json.dumps(dict(package=str(OUTPUT),files=len(manifest),bytes=OUTPUT.stat().st_size)))
