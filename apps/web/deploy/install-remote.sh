set -eu
cd "$HOME/projects/coverage-dashboard"
RELEASE_ID="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir "releases/$RELEASE_ID"
tar --warning=no-unknown-keyword -xzf deploy/coverage-dashboard-release.tgz -C "releases/$RELEASE_ID"
python3 - <<'PY'
from pathlib import Path
import os,secrets
p=Path('runtime.env')
if not p.exists():
 text='\n'.join(['NODE_ENV=production','HOSTNAME=127.0.0.1','PORT=8796','DEMO_MODE=1','COVERAGE_ENABLE_DOCUMENT_INTAKE=1','COVERAGE_ENABLE_RAIL_DEMO=0','COVERAGE_CORE_URL=http://127.0.0.1:8797','COVERAGE_RAIL_DEMO_KEY='+secrets.token_urlsafe(32)])+'\n'
 fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
 with os.fdopen(fd,'w') as f:f.write(text)
PY
cd reader
~/.local/bin/uv sync --frozen --no-dev --python /usr/bin/python3.12 -q
cd ..
if test -L current; then readlink current > deploy/previous-release.txt; fi
ln -sfn "releases/$RELEASE_ID" current
cp deploy/coverage-dashboard-web.service deploy/coverage-dashboard-reader.service "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable coverage-dashboard-web coverage-dashboard-reader >/dev/null
systemctl --user restart coverage-dashboard-reader coverage-dashboard-web
