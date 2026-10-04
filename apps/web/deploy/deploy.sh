#!/bin/sh
# Publish the public document dashboard; the existing tunnel/proxy is already set up.
set -eu
DEPLOY_HOST="${1:-e}"
cd "$(dirname "$0")/../../.."
NEXT_PUBLIC_BASE_PATH=/dashboard NEXT_PUBLIC_HOSTED_DEMO=1 pnpm --filter web build
cp -R apps/web/.next/static apps/web/.next/standalone/apps/web/.next/
cp -R apps/web/public apps/web/.next/standalone/apps/web/
BUNDLE_PATH="$(mktemp -t coverage-dashboard)"
trap 'rm -f "$BUNDLE_PATH"' EXIT
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$BUNDLE_PATH" --exclude='.env*' --exclude='.DS_Store' -C apps/web/.next/standalone .
ssh "$DEPLOY_HOST" 'mkdir -p ~/projects/coverage-dashboard/releases ~/projects/coverage-dashboard/reader/app ~/projects/coverage-dashboard/deploy'
scp -q "$BUNDLE_PATH" "$DEPLOY_HOST":projects/coverage-dashboard/deploy/coverage-dashboard-release.tgz
scp -q apps/web/deploy/coverage-dashboard-web.service apps/web/deploy/coverage-dashboard-reader.service "$DEPLOY_HOST":projects/coverage-dashboard/deploy/
rsync -az --exclude __pycache__ services/core/app/ "$DEPLOY_HOST":projects/coverage-dashboard/reader/app/
scp -q services/core/pyproject.toml services/core/uv.lock "$DEPLOY_HOST":projects/coverage-dashboard/reader/
ssh "$DEPLOY_HOST" 'bash -s' < apps/web/deploy/install-remote.sh
