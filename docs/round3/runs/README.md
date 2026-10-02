# Round 3 run records

Copy TEMPLATE.md to round-01.md, round-02.md and so on. Record every test round and attempt, including failures. These files start empty because the eval kit is not evidence that the platform agent passed. Keep each used system prompt unchanged under ../prompts/v0.md, v1.md, etc. Record the exact prompt changes after every round, including “no change” when appropriate. Submit all ten cases, all rounds, every prompt version and remaining failures.

From services/rails-mock, configure a case with the CLI below. Set MOCK_ADMIN_KEY securely in the process environment and MOCK_BASE_URL to https://coverage.eclipsn.com; the runner also accepts --admin-key and --base-url. Prefer the environment for the secret so it is not in shell history.

```sh
uv run python -m evals.run_case E05 --reset --snapshot /tmp/coverage-round-01/setup
```

Reset is destructive to mock test state; use it only before an independent run on an isolated test session. It does not reset AgenticOrg memory or Sheets. Without --reset, existing scenarios on other targets remain active. The runner prints teammate instructions; it never sends WhatsApp messages or makes agent decisions. Follow ../evals.md for timing and read-back checkpoints. Keep actual voice notes on real WhatsApp and use real Gnani STT/TTS.

--snapshot captures state at invocation time, so the command above is a setup snapshot. After the case completes, capture the result without altering any scenarios or state:

```sh
uv run python -m evals.run_case E05 --capture-only --snapshot /tmp/coverage-round-01/results
```

Each file is <case>-<UTC timestamp>.json, containing state, relay events and capture phase. Capture intermediate states the same way, especially E08 before retry. E07 has malformed and timeout runs under the same case ID: for timeout apply POST /_mock/scenarios with {"target":"pine.pay","scenario":"timeout","remaining":1} after setup and before the payment; record the override in that run row.

Mock events contain relay inbound/STT, TTS and delivery events, not a full rail call audit. Preserve AgenticOrg connector traces, WhatsApp messages/delivery, Gnani evidence and Sheet rows alongside snapshots; these establish call ordering, no forbidden calls and prompt compliance. Snapshot files may contain personal messages, phone numbers and token-like content supplied by users. Keep originals restricted outside git, redact submission copies and never include keys or actual credentials. Log evidence paths and distinguish setup, intermediate and final snapshots. Do not deploy or change prompt versions silently during a round.
