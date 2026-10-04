# Existing eclipsn hosting

Live dashboard: https://coverage.eclipsn.com/dashboard
Policyholder entry: https://coverage.eclipsn.com/dashboard/policyholder

The existing `ssh e` DigitalOcean server and Cloudflare Tunnel are used. There
was no DNS or root tunnel change. `coverage.eclipsn.com` still forwards to the
original rails mock on 127.0.0.1:8795. Its opt-in `/dashboard` proxy forwards only
that prefix to the new Next server on 8796; original rail endpoints are preserved.

User systemd services:

- `coverage-dashboard-web`: standalone Next runtime, loopback 8796, max 384 MB.
- `coverage-dashboard-reader`: PDF intake routes only, loopback 8797, max 224 MB.
- Existing `coverage-rails-mock`: dashboard proxy enabled by a non-secret unit
  drop-in `coverage-rails-mock.service.d/dashboard.conf`.

The UI uses build-time `NEXT_PUBLIC_BASE_PATH=/dashboard` and
`NEXT_PUBLIC_HOSTED_DEMO=1`. Fetch paths include the prefix; Next Links handle it
automatically. The public app has transient document intake enabled and live
checkout disabled. The server generates its own private intake key in 0600
`~/projects/coverage-dashboard/runtime.env`. No local .env, Pine credentials,
Grantex credentials, policy attachments, run-state database or private PDF was
uploaded. The browser test used a synthetic PDF.

This is a public prototype without accounts or stored policy histories. The user
supplies a redacted PDF. The reader retains no document or raw-text copy, makes
no model calls, and returns recognised facts plus source pages for review.
Unknown layouts require manual entries; facts remain in the browser session.
Cloudflare serves HTTPS. Persistent private policy workspaces are future work.

## Redeploy

From the repository/worktree containing these changes:

```sh
sh apps/web/deploy/deploy.sh e
```

This builds locally, transfers a small standalone bundle plus reader code,
updates locked Python dependencies, switches the release symlink and restarts
only the two dashboard services. The installer does not print secret values.
It retains the previous release path in `deploy/previous-release.txt`.

The initial proxy installation backed up the original mock entrypoint at
`~/projects/coverage-dashboard/deploy/rails-main-before-dashboard.py` and checked
its SHA before replacing it. The branch's `dashboard_proxy.py` and main import
must be retained in future mock deployments. Deploying an older master copy of
the mock can remove this route; merge the branch through the usual PR workflow.

## Operations and rollback

```sh
ssh e 'systemctl --user status coverage-dashboard-web coverage-dashboard-reader --no-pager'
ssh e 'journalctl --user -u coverage-dashboard-web -u coverage-dashboard-reader -n 30 --no-pager'
```

To roll back the UI, point `current` at the recorded previous release and restart
`coverage-dashboard-web`. Reader source is separate; retain a matching reader
version if its API changes. To remove the dashboard route entirely, restore the
backed-up mock main file, remove its dashboard systemd drop-in, reload systemd
and restart the mock. Connector data and .env files must stay untouched.

## Verified on 4 October 2026

- Public dashboard, policyholder route and legacy sample link load correctly.
- Synthetic PDF upload, manual review, comparison and follow-up complete through
  Cloudflare, without browser errors or an enabled checkout.
- Hosted checkout API returns disabled status; no live payment controls enabled.
- Existing rail health and Bima Sugam OpenAPI endpoints still return 200.
- 83 rail tests pass, including opt-in proxy, fixed upstream, body/headers,
  preserved connector endpoints and upload size rejection.
