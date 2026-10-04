# Platform evaluation, 4 October 2026

Agent **Coverage Recommendations** (`75ee73c4-4058-4497-a89d-104032567a79`) on AgenticOrg: shadow, Azure OpenAI
gpt-4o, no tools, no connectors, three Coverage documents embedded in the prompt. Every reply returns 0.65–0.70
confidence against a 0.88 floor, so every reply is held for human review; none was approved.

## How the runs work

- [cases.mjs](cases.mjs) holds the 10 cases from [evals.md](../../evals.md) in dialogue form, plus the main run and
  two reruns. Operator lines stand in for insurer and payment events the agent cannot fetch.
- [run.mjs](run.mjs) opens a fresh "Chat with Agent" thread per case in a browser on the team's logged-in session,
  types each line, and saves the platform's own `/api/v1/chat/query` response (answer, confidence, HITL trigger,
  `tool_calls`, thread ID) with send and receive times. Each conversation is screen-recorded.
- Platform errors (HTTP 502/503, or "No agent was able to answer that query") are retried with the same input after
  12 seconds, at most twice, and every retry is listed in the raw JSON under `infra_retries`.
- Before each round the saved prompt was read back from `GET /api/v1/agents/{id}` and hashed.

## Rounds

| Round | IST | Prompt (sha256) | Cases | Result |
|---|---|---|---|---|
| 1 | 21:00–21:30 | fallback v1 `02f79e2c…` | 13 | 4 pass, 5 partial, 4 fail ([transcripts](round1-transcripts.md)) |
| 2 | 21:34–21:53 | fallback v2 `24acf59d…` | 13 | 9 pass, 3 partial, 1 fail ([transcripts](round2-transcripts.md)) |
| 3 | 21:54–22:08 | fallback v3 `a9b11ea4…` | 13 | 9 pass, 4 partial ([transcripts](round3-transcripts.md)) |
| 4 | 22:09–22:35 | fallback v4 `e788b802…` (final) | 8 | 7 pass, 1 partial ([transcripts](round4-transcripts.md)) |

A first attempt at round 1 ran three conversations in parallel and overloaded the platform (most turns returned
"No agent was able to answer" or 502). It was discarded and rerun one conversation at a time.

## Recordings

Screen recordings (`.webm`, 1600×1000) are kept outside git at `~/Movies/coverage-r3/round{1,2,3,4}/<case>.webm`.
The submission's main recording and the two reruns are `MAIN`, `RERUN_A` and `RERUN_B` from round 4 (final prompt v4); MP4 copies are in `~/Downloads/coverage-r3-recordings/`.
