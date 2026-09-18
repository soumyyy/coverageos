import datetime as _dt
import os

def today() -> _dt.date:
    v = os.environ.get("DEMO_TODAY")
    return _dt.date.fromisoformat(v) if v else _dt.date.today()

def now_iso() -> str:
    return _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
