#!/usr/bin/env python3
"""Start the local UI/core/payment/insurer stack without printing credentials."""
import argparse
import json
import os
import secrets
import shutil
import signal
import socket
import subprocess
import time
import urllib.request
from pathlib import Path

repo = Path(__file__).resolve().parents[1]
common = Path(subprocess.check_output(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=repo, text=True).strip()).parent
parser = argparse.ArgumentParser()
parser.add_argument("--mode", choices=["mock", "fallback_checkout"], default="mock")
parser.add_argument("--env-file", type=Path, default=common / ".env")
args = parser.parse_args()
env = dict(os.environ)
if args.env_file.exists():
    result = subprocess.run(["node", f"--env-file={args.env_file}", "-e", "console.log(JSON.stringify(process.env))"], capture_output=True, text=True, check=True)
    env.update(json.loads(result.stdout))
if args.mode == "fallback_checkout":
    missing = [key for key in ["PINE_CLIENT_ID", "PINE_CLIENT_SECRET", "GRANTEX_API_KEY", "GRANTEX_AGENT_ID"] if not env.get(key)]
    if missing:
        raise SystemExit("Missing server-side configuration: " + ", ".join(missing))
    # The previous successful run registered this URI. Manual return URL validation is supported by the UI.
    env.setdefault("GRANTEX_REDIRECT_URI", "https://example.com/grantex/callback")
    env.setdefault("PINE_BASE_URL", "https://pluraluat.v2.pinepg.in")
    if env["PINE_BASE_URL"].rstrip("/") != "https://pluraluat.v2.pinepg.in":
        raise SystemExit("This rehearsal launcher only permits Pine UAT.")

runtime = Path("/tmp/coverageos-dev")
runtime.mkdir(exist_ok=True)
private = common / "data" / "dev-rail-settings.json"
private.parent.mkdir(exist_ok=True)
if private.exists():
    settings = json.loads(private.read_text())
else:
    settings = {"COVERAGE_RAIL_DEMO_KEY": secrets.token_urlsafe(32), "GATE_HMAC_SECRET": secrets.token_urlsafe(32)}
    fd = os.open(private, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as output: json.dump(settings, output)
env.update(settings)
env.update({"PINE_MODE": args.mode, "PORT": "8100", "INSURER_SIM_PORT": "8200", "DEMO_MODE": "1",
    "COVERAGE_ENABLE_RAIL_DEMO": "1", "COVERAGE_ENABLE_DOCUMENT_INTAKE": "1", "COVERAGE_WEB_URL": "http://127.0.0.1:3100",
    "COVERAGE_CORE_URL": "http://127.0.0.1:8000", "PAYMENTS_URL": "http://127.0.0.1:8100",
    "INSURER_SIM_URL": "http://127.0.0.1:8200", "INSURER_SIM_PUBLIC_URL": "http://127.0.0.1:8200", "SIM_CORPUS": "min",
    "PAYMENTS_DB_PATH": str(common / "data" / f"payments-rehearsal-{args.mode}.db"),
    "INSURER_SIM_DATA_FILE": str(common / "data" / f"insurer-rehearsal-{args.mode}.json"),
    "COVERAGE_RAIL_STATE_PATH": str(common / "data" / f"rail-rehearsal-{args.mode}.json")})

pids_path = runtime / "pids.json"
old = json.loads(pids_path.read_text()) if pids_path.exists() else {}
stopped = []
for name in ["web", "core", "payments", "insurer-sim"]:
    pid = old.get(name, {}).get("pid")
    if not pid: continue
    try:
        cwd = subprocess.run(["lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn"], capture_output=True, text=True).stdout
        owned = any(f"n{path}\n" in cwd for path in [repo, common, repo / "services/core", common / "services/core"])
        if owned and os.getpgid(pid) == pid:
            os.killpg(pid, signal.SIGTERM)
            stopped.append(pid)
    except ProcessLookupError: pass
def listening(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=.2): return True
    except OSError: return False
deadline = time.monotonic() + 6
while any(listening(port) for port in [3100, 8000, 8100, 8200]) and time.monotonic() < deadline:
    time.sleep(.2)
if any(listening(port) for port in [3100, 8000, 8100, 8200]):
    for pid in stopped:
        try: os.killpg(pid, signal.SIGKILL)
        except ProcessLookupError: pass
    time.sleep(.3)
if any(listening(port) for port in [3100, 8000, 8100, 8200]):
    raise SystemExit("A development port is still owned by an unmanaged process; no unrelated process was stopped.")

python = repo / "services/core/.venv/bin/python"
if not python.exists(): python = common / "services/core/.venv/bin/python"
pnpm = shutil.which("pnpm")
commands = [
    ("web", repo, [pnpm, "--filter", "web", "dev", "--hostname", "127.0.0.1", "--port", "3100"]),
    ("core", repo / "services/core", [str(python), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"]),
    ("payments", repo, [pnpm, "--filter", "@coverageos/payments", "dev"]),
    ("insurer-sim", repo, [pnpm, "--filter", "@coverageos/insurer-sim", "dev"]),
]
for name, cwd, command in commands:
    with (runtime / f"{name}.log").open("a") as output:
        process = subprocess.Popen(command, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
    old[name] = {"pid": process.pid, "log": str(runtime / f"{name}.log"), "mode": args.mode}
pids_path.write_text(json.dumps(old, indent=2))
for name, url in [("core", "http://127.0.0.1:8000/health"), ("payments", "http://127.0.0.1:8100/health"),
                  ("insurer-sim", "http://127.0.0.1:8200/health"), ("web", "http://127.0.0.1:3100/sandbox-checkout")]:
    deadline = time.monotonic() + 15
    while True:
        try:
            with urllib.request.urlopen(url, timeout=5) as response:
                if response.status == 200: break
        except Exception:
            if time.monotonic() >= deadline:
                raise SystemExit(f"{name} did not become healthy; inspect {runtime / (name + '.log')}")
            time.sleep(.25)
print(f"Started UI + core + payments + insurer in {args.mode} mode.")
print("Sandbox practice: http://127.0.0.1:3100/sandbox-checkout")
print("Server logs: /tmp/coverageos-dev/")
