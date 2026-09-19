"""Render synthetic schedule / renewal-notice PDFs from *.source.json. Plain layout, no real insurer branding."""
import json
from pathlib import Path
import pymupdf
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

def _rows(src: dict) -> list[tuple[str, str]]:
    common = [
        ("Name of Insurer", src["insurer"]), ("Product Name", src["product"]), ("UIN", src["uin"]),
        ("Policy No", src["policy_number"]), ("Customer ID", src["customer_id"]),
        ("Proposer Name", src["members"][0]["name"]), ("Mobile", src["phone"]), ("Email", src["email"]),
        ("Communication Address", src["address"]), ("PAN", src["pan"]), ("Aadhaar", src["aadhaar"]),
        ("Policy Type", src["policy_type"]), ("Sum Insured", src["sum_insured"]),
        ("Period of Insurance", src["period"]), ("Date of First Enrolment", src["first_enrolment"]), ("Zone", src["zone"]),
        ("Nominee", src["nominee"]), ("Intermediary Name", src["intermediary_name"]), ("Intermediary Code", src["intermediary_code"]),
    ]
    if src["kind"] == "policy_schedule":
        return common + [("Loyalty Bonus", src["loyalty_bonus"]), ("Total Premium", src["total_premium"])]
    return [("Renewal Notice Date", src["notice_date"])] + common + [
        ("No Claim Bonus", src["no_claim_bonus"]), ("Renewal Premium", src["renewal_premium"]),
        ("Claims in current policy year", src["claims_as_on_notice"])]

def render(source_path: Path, out_pdf: Path, png: bool = False) -> None:
    src = json.loads(source_path.read_text())
    c = canvas.Canvas(str(out_pdf), pagesize=A4, invariant=1)
    w, h = A4
    y = h - 50
    title = "Policy Schedule" if src["kind"] == "policy_schedule" else "Renewal Notice"
    c.setFont("Helvetica-Bold", 15); c.drawString(40, y, f"{title} - {src['product']}"); y -= 18
    c.setFont("Helvetica", 8); c.drawString(40, y, src["synthetic_notice"]); y -= 24
    c.setFont("Helvetica", 10)
    for label, value in _rows(src):
        c.drawString(40, y, f"{label}:"); c.drawString(220, y, value); y -= 16
    y -= 10
    c.setFont("Helvetica-Bold", 11); c.drawString(40, y, "Insured Members"); y -= 16
    c.setFont("Helvetica-Bold", 9)
    headers = ["Name of Insured", "Relationship", "Date of Birth", "Gender", "Insured Since", "PED Declared"]
    xs = [40, 175, 260, 340, 400, 475]
    for x, head in zip(xs, headers):
        c.drawString(x, y, head)
    y -= 14
    c.setFont("Helvetica", 9)
    for m in src["members"]:
        for x, val in zip(xs, [m["name"], m["relationship"], m["dob"], m["sex"], m["insured_since"], m["ped_declared"]]):
            c.drawString(x, y, val)
        y -= 14
    c.setFont("Helvetica", 7)
    c.drawString(40, 40, src["synthetic_notice"])
    c.showPage(); c.save()
    if png:
        doc = pymupdf.open(out_pdf)
        doc[0].get_pixmap(dpi=150).save(out_pdf.with_suffix(".png"))
