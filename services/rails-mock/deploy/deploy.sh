#!/bin/sh
# Push the current code to the server and restart. Usage: sh deploy/deploy.sh [ssh-host]
set -e
HOST="${1:-e}"
cd "$(dirname "$0")/.."
rsync -az --delete --exclude .venv --exclude '*.sqlite3' --exclude __pycache__ --exclude .pytest_cache \
  --exclude .env --exclude data --exclude 'cloudflared-config.new.yml' --exclude add-ingress.sh ./ "$HOST":~/projects/coverage-rails-mock/
ssh "$HOST" 'cd ~/projects/coverage-rails-mock && ~/.local/bin/uv sync --frozen --no-dev --python /usr/bin/python3.12 -q \
  && systemctl --user restart coverage-rails-mock && sleep 2 && curl -sf 127.0.0.1:8795/health'
