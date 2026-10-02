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
    # WhatsApp relay (Meta Cloud API) and real Gnani speech APIs
    whatsapp_verify_token: str
    whatsapp_app_secret: str
    whatsapp_access_token: str
    whatsapp_phone_number_id: str
    gnani_api_key: str
    gnani_voice: str
    stt_language: str
    media_dir: str
    # AgenticOrg agent trigger; when unset, inbound messages wait in the relay inbox for the agent to poll
    agenticorg_base_url: str
    agenticorg_api_key: str
    agenticorg_agent_id: str
    # Twilio WhatsApp sandbox (used to send while Meta's business account is locked)
    twilio_account_sid: str
    twilio_auth_token: str
    twilio_whatsapp_from: str
    send_provider: str           # "telegram", "twilio" or "meta"
    twilio_status_callback: bool # off for trial accounts
    # Telegram bot (the user channel while WhatsApp sending is blocked)
    telegram_bot_token: str
    telegram_webhook_secret: str
    telegram_policyholder_chat_id: str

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
        whatsapp_verify_token=env("WHATSAPP_VERIFY_TOKEN", ""),
        whatsapp_app_secret=env("WHATSAPP_APP_SECRET", ""),
        whatsapp_access_token=env("WHATSAPP_ACCESS_TOKEN", ""),
        whatsapp_phone_number_id=env("WHATSAPP_PHONE_NUMBER_ID", ""),
        gnani_api_key=env("GNANI_API_KEY", ""),
        gnani_voice=env("GNANI_TTS_VOICE", "Chitra"),
        stt_language=env("RELAY_STT_LANGUAGE", "hi-IN"),
        media_dir=env("RELAY_MEDIA_DIR", "media"),
        agenticorg_base_url=env("AGENTICORG_BASE_URL", "").rstrip("/"),
        agenticorg_api_key=env("AGENTICORG_API_KEY", ""),
        agenticorg_agent_id=env("AGENTICORG_AGENT_ID", ""),
        twilio_account_sid=env("TWILIO_ACCOUNT_SID", ""),
        twilio_auth_token=env("TWILIO_AUTH_TOKEN", ""),
        twilio_whatsapp_from=env("TWILIO_WHATSAPP_FROM", "+14155238886"),
        send_provider=env("RELAY_SEND_PROVIDER", "telegram"),
        twilio_status_callback=env("TWILIO_STATUS_CALLBACK", "0") == "1",
        telegram_bot_token=env("TELEGRAM_BOT_TOKEN", ""),
        telegram_webhook_secret=env("TELEGRAM_WEBHOOK_SECRET", ""),
        telegram_policyholder_chat_id=env("TELEGRAM_POLICYHOLDER_CHAT_ID", ""),
    )
