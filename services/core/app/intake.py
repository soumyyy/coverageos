"""Bounded, transient PDF fact intake. No document storage or model calls."""
import asyncio
from datetime import datetime
import hashlib
import re

from fastapi import APIRouter, Depends, HTTPException, Request
import pymupdf
from app.rail_demo import operator

router = APIRouter(prefix='/demo/intake', dependencies=[Depends(operator)])
MAX_BYTES = 8 * 1024 * 1024


def inspect_pdf(data: bytes) -> dict:
    if not data.startswith(b'%PDF-'):
        raise ValueError('Choose a PDF document.')
    try:
        doc = pymupdf.open(stream=data, filetype='pdf')
    except Exception:
        raise ValueError('This PDF could not be read.') from None
    with doc:
        if doc.needs_pass:
            raise ValueError('Use an unlocked, redacted copy of the PDF.')
        if len(doc) > 40:
            raise ValueError('Choose a schedule or illustration with at most 40 pages.')
        pages = [page.get_text()[:60000] for page in doc]
        text = '\n'.join(pages)
        fields = {}
        def put(key, value, page):
            fields[key] = {'value': value, 'page': page, 'status': 'needs_review'}
        kind = 'life' if re.search(r'(pure risk|term assurance|term plan|death benefit)', text, re.I) else 'health' if re.search(r'(health insurance|hospitalisation|hospitalization)', text, re.I) else 'unknown'
        document_type = 'benefit_illustration' if 'BENEFIT ILLUSTRATION' in text.upper() else 'unclassified'
        if pages:
            date = re.search(r'Date and Time of Illustration[^\d]*(\d{1,2} [A-Za-z]+ \d{4})', pages[0])
            if date:
                try: put('illustrated_on', datetime.strptime(date.group(1), '%d %B %Y').date().isoformat(), 1)
                except ValueError: pass
        for i, page in enumerate(pages[:4], 1):
            uin = re.search(r'\b(?:\d{3}[A-Z]\d{3}V\d{2}|[A-Z]{3,12}\d{5,20})\b', page)
            if uin and 'uin' not in fields: put('uin', uin.group(), i)
        # Layout-specific extraction is deliberately narrow. Unsupported layouts
        # remain unknown and go through explicit manual review.
        if pages and re.search(r'Axis Max Life Smart Term Plan Plus', pages[0]):
            put('provider', 'Axis Max Life', 1)
            put('product', 'Smart Term Plan Plus', 1)
            terms = re.findall(r'(?m)^(\d+) Years\s*$', pages[0])
            if len(terms) >= 2:
                put('term_years', terms[0], 1)
                put('pay_years', terms[1], 1)
            cover = re.search(r'Sum Assured Booster\s*\n([\d,]+)', pages[0])
            if cover: put('cover', cover.group(1).replace(',', ''), 1)
            if re.search(r'(?m)^Annual\s*$', pages[0]): put('frequency', 'Annual', 1)
            if len(pages) > 1:
                section = pages[1].split('Installment Premium with GST 2nd year onwards (in Rs.)')
                if len(section) == 2:
                    nums = re.findall(r'(?m)^([\d,]+)\s*$', section[1].split('Policy Year')[0])
                    if len(nums) == 18:
                        put('premium_first', nums[15].replace(',', ''), 2)
                        put('premium_later', nums[17].replace(',', ''), 2)
                        if int(nums[9].replace(',', '')) > 0:
                            put('riders', 'Waiver of Premium Plus; rider shown for 30 years on page 1. Other rider conditions require the rider wording.', 1)
        return {'sha256': hashlib.sha256(data).hexdigest(), 'pages': len(pages), 'kind': kind,
                'document_type': document_type, 'fields': fields,
                'text_readable': bool(text.strip()),
                'notes': ['Extracted facts require your review.', 'No issued-policy status, eligibility or final offer is inferred.', 'Only recognised fields are returned; names, IDs and raw text are excluded.']}


@router.post('/pdf')
async def intake(request: Request):
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BYTES: raise HTTPException(413, 'PDF must be 8 MB or smaller.')
        chunks.append(chunk)
    try:
        return await asyncio.to_thread(inspect_pdf, b''.join(chunks))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
