import pytest

from app.verification.smoke import run_tts_stt_smoke


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_skips_cleanly_without_a_key(monkeypatch, capsys):
    monkeypatch.delenv("GNANI_API_KEY", raising=False)
    exit_code = await run_tts_stt_smoke()
    assert exit_code == 0
    out = capsys.readouterr().out
    assert "skipping live smoke" in out
