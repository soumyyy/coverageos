"""Settings, read once from the environment. Defaults are for local runs only; set real keys when deployed."""
import os
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))


@dataclass(frozen=True)
class Settings:
    api_key: str               # x-api-key for the Gnani consent and policy-rail capabilities
    admin_key: str             # x-admin-key for /_mock control endpoints
    pine_client_id: str
    pine_client_secret: str
    pine_static_token: str     # accepted as a Bearer token, for connectors that cannot run the token call
    delhivery_token: str       # "Authorization: Token <key>", as Delhivery does
    db_path: str
    timeout_s: float           # how long the "timeout" scenario hangs before answering 504
    renewal_date: date
    today_override: date | None
    policyholder_phone: str
    public_base_url: str

    def today(self) -> date:
        return self.today_override or datetime.now(IST).date()


def _date(name: str, default: str | None) -> date | None:
    raw = os.environ.get(name, default)
    return date.fromisoformat(raw) if raw else None


def load() -> Settings:
    env = os.environ.get
    return Settings(
        api_key=env("MOCK_API_KEY", "dev-api-key"),
        admin_key=env("MOCK_ADMIN_KEY", "dev-admin-key"),
        pine_client_id=env("MOCK_PINE_CLIENT_ID", "dev-pine-client"),
        pine_client_secret=env("MOCK_PINE_CLIENT_SECRET", "dev-pine-secret"),
        pine_static_token=env("MOCK_PINE_STATIC_TOKEN", "dev-pine-token"),
        delhivery_token=env("MOCK_DELHIVERY_TOKEN", "dev-delhivery-token"),
        db_path=env("MOCK_DB_PATH", "rails-mock.sqlite3"),
        timeout_s=float(env("MOCK_TIMEOUT_S", "35")),
        renewal_date=_date("MOCK_RENEWAL_DATE", "2026-11-15"),
        today_override=_date("MOCK_TODAY", None),
        policyholder_phone=env("MOCK_POLICYHOLDER_PHONE", "919800000000"),
        public_base_url=env("MOCK_PUBLIC_BASE_URL", "http://localhost:8080").rstrip("/"),
    )
