.PHONY: setup dev test contracts contracts-check fixtures
setup:
	cd services/core && uv sync
	pnpm install
dev:
	pnpm dlx concurrently -n core,pay,sim,web \
	  "cd services/core && uv run uvicorn app.main:app --port 8000 --reload" \
	  "pnpm --filter @coverageos/payments dev" \
	  "pnpm --filter @coverageos/insurer-sim dev" \
	  "pnpm --filter web dev"
test:
	cd services/core && uv run pytest -q
	pnpm test
contracts:
	cd services/core && uv run python -m app.contracts.export ../../packages/contracts/schemas
	pnpm contracts:generate
contracts-check: contracts
	git diff --exit-code packages/contracts
fixtures:
	cd services/core && PYTHONPATH=. uv run python ../../fixtures/scripts/make_all.py
