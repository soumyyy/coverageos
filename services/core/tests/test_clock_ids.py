import re, datetime
import pytest
from app import clock, ids

def test_today_honours_demo_today(monkeypatch):
    monkeypatch.setenv("DEMO_TODAY", "2026-09-25")
    assert clock.today() == datetime.date(2026, 9, 25)

def test_today_defaults_to_real_date(monkeypatch):
    monkeypatch.delenv("DEMO_TODAY", raising=False)
    assert clock.today() == datetime.date.today()

def test_now_iso_is_utc():
    assert clock.now_iso().endswith("Z")

def test_new_id_format():
    v = ids.new_id("hh")
    assert re.fullmatch(r"hh_[0-9A-HJKMNP-TV-Z]{26}", v)

def test_new_id_rejects_unknown_prefix():
    with pytest.raises(ValueError):
        ids.new_id("zz")
