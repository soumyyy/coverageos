#!/usr/bin/env python3
"""Read two public council directories; retain company data, never personal contacts."""
from datetime import datetime, timezone
from hashlib import sha256
from html import unescape
from pathlib import Path
from urllib.parse import urljoin, urlparse
import json
import re
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
SOURCES = [
    ('life', 'https://www.lifeinscouncil.org/election/ListOfCouncilMembers'),
    ('general', 'https://www.gicouncil.in/office-locator/'),
]

def plain(text):
    return ' '.join(unescape(re.sub(r'<[^>]+>', ' ', text)).split())

def capture():
    records, sources = [], []
    for kind, url in SOURCES:
        request = urllib.request.Request(url, headers={'User-Agent': 'CoverageOS public company-directory research'})
        with urllib.request.urlopen(request, timeout=30) as response:
            payload = response.read(3 * 1024 * 1024 + 1)
        if len(payload) > 3 * 1024 * 1024:
            raise ValueError('Source exceeds bounded capture size')
        html = re.sub(r'<!--.*?-->', '', payload.decode('utf-8'), flags=re.S)
        source_index = len(sources)
        sources.append(dict(url=url, captured_at=datetime.now(timezone.utc).isoformat(), sha256=sha256(payload).hexdigest(), bytes=len(payload), evidence='public_council_listing'))
        for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>', html, re.S | re.I):
            cells = re.findall(r'<td\b[^>]*>(.*?)</td>', row, re.S | re.I)
            if len(cells) != 4:
                continue
            if kind == 'life':
                match = re.search(r'<strong\b[^>]*>(.*?)</strong>', cells[1], re.S | re.I)
                if not match:
                    continue
                name = plain(match.group(1))
                company_kind = 'life'
                links = re.findall(r'href=[\"\x27]([^\"\x27]+)', cells[3], re.I)
            else:
                if not plain(cells[0]).isdigit():
                    continue
                name = plain(cells[2])
                if any(term in name.lower() for term in ['reinsurance', 're –', 're -', 're-', 'gic re', 'lloyd', 'ruck', 'rück', 'allianz global', 'factory mutual', 'scor se']):
                    continue
                company_kind = 'standalone_health' if 'health' in name.lower() else 'general'
                links = re.findall(r'href=[\"\x27]([^\"\x27]+)', cells[3], re.I)
            website = urljoin(url, unescape(links[-1])) if links else None
            if website and (urlparse(website).scheme not in ('https', 'http') or urlparse(website).hostname in ('www.gicouncil.in', 'www.lifeinscouncil.org')):
                website = None
            records.append(dict(name=name, kind=company_kind, website_as_listed=website, source_index=source_index, registration_id=None, current_registration_verified=False, retail_health_offer_verified=False, availability_verified=False, note='Listing may include historic entries; confirm current status and product availability with the insurer.' if 'sahara' in name.lower() else None))
        time.sleep(1)
    if len([r for r in records if r['kind'] == 'life']) < 20 or len(records) < 50:
        raise ValueError('Directory structure changed: review before replacing curated input')
    result = dict(as_of='2026-10-04', scope='Company discovery from two public council listings; not a verified current IRDAI register, product inventory, popularity ranking or insurer recommendation.', current_irdai_register_verified=False, sources=sources, providers=records)
    output = ROOT / 'apps/web/src/lib/provider-directory.json'
    output.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps({'companies':len(records),'by_kind':{k:sum(r['kind']==k for r in records) for k in ['life','standalone_health','general']}}))

if __name__ == '__main__':
    capture()
