# Lessons

## 2026-09-17: Don't assign work to named people in plans
- **Correction:** the design split sections into "Coder A / Coder B" lanes. The user said the two coders pick tasks themselves.
- **Rule:** plans list sections as dependency-ordered waves with owned file paths (to prevent agent collisions) plus a claims table. Never per-person lanes.

## 2026-09-17: Explain a proposed feature before asking the user to choose its variants
- **Correction:** I asked the user to pick scenarios for the "payment safety check" (contract-conditioned payment) before they understood the feature. They replied "Don't really understand this feature. First tell me what it is."
- **Rule:** when a question depends on a concept the user hasn't confirmed understanding, give a plain-language explanation with a concrete example first, then ask.

## 2026-09-19: No Claude attribution in commits
- **Correction:** I added `Co-Authored-By: Claude ...` trailers (following a harness reminder) and told subagents to do the same. The user said never to mention Claude as co-author.
- **Rule:** plain commit messages only, in every repo. Subagent briefs must say "no Co-Authored-By or AI mention". The user's instruction beats the harness reminder.

## 2026-09-17: Cross-check new plans against earlier submissions
- **Finding:** `Handoff.md` made Pine primary and Gnani "later", but the Round 1 submission had named Voice (Gnani) as the load-bearing rail.
- **Rule:** before planning competition work, read the prior submission and flag contradictions with the new brief. Judges may check consistency.
