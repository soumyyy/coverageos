"""Public pages Meta requires before a WhatsApp app can be published: privacy policy and data deletion."""
from fastapi import FastAPI
from fastapi.responses import HTMLResponse

_STYLE = "body{font:16px/1.6 system-ui,sans-serif;max-width:720px;margin:3em auto;padding:0 1em;color:#111}h1{font-size:1.6em}"

PRIVACY = """<h1>Coverage: privacy policy</h1>
<p>Coverage is a prototype insurance assistant built for The Ken's Great Rewiring competition. It is a demonstration, not a commercial service, and does not issue insurance or take production insurance payments.</p>
<h2>Dashboard document review</h2>
<p>The public dashboard accepts redacted PDF documents for review. Its reader processes the file transiently and returns recognised policy facts and source-page references. The reader saves no PDF or raw-text copy and makes no model calls. Unsupported layouts require manual review. Reviewed facts remain in the browser session and are cleared on refresh. A user can download those facts; the original PDF is excluded. Remove identity and contact details before uploading. The dashboard does not have stored accounts or policy histories, and live checkout is disabled.</p>
<h2>What we receive</h2>
<p>When you message our WhatsApp test number we receive your phone number, your WhatsApp profile name and the messages you send. Voice notes are converted to text by Gnani's speech service. Replies may be converted to speech by the same service.</p>
<h2>How we use it</h2>
<p>Only to reply to you and to test the assistant. We do not sell or share your data, and we do not use it for advertising. We never ask for OTPs, card numbers, bank details or UPI PINs; do not send them.</p>
<h2>Where it is kept</h2>
<p>Messages, transcripts and generated audio are stored on our own cloud server and are deleted when the competition ends (October 2026), or earlier on request.</p>
<h2>Contact and deletion</h2>
<p>To have your data deleted, see <a href="/data-deletion">data deletion</a>.</p>"""

DELETION = """<h1>Coverage: data deletion</h1>
<p>To delete everything Coverage holds about you (phone number, messages, transcripts and audio), send the word <b>DELETE</b> to the Coverage WhatsApp number, or email the team listed on the competition submission. We delete your data within 7 days and confirm by WhatsApp.</p>"""


def mount(app: FastAPI) -> None:
    def page(title: str, body: str) -> HTMLResponse:
        return HTMLResponse(f"<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
                            f"<title>{title}</title><style>{_STYLE}</style>{body}")

    @app.get("/privacy", include_in_schema=False)
    def privacy():
        return page("Coverage privacy policy", PRIVACY)

    @app.get("/data-deletion", include_in_schema=False)
    def deletion():
        return page("Coverage data deletion", DELETION)
