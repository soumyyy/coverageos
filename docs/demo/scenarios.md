# Insurer-sim demo scenarios

Everything here is produced by the **Simulated insurer (for demo)**. No Indian insurer exposes a renewal, proposal or bind API, so the sim plays that side. Final terms are always derived from verified corpus terms and captured quotes, then one documented mutation is applied. The approved and final terms differ only by that mutation. Numbers marked *illustrative* are not from any filing or quote.

Operator control (only when `DEMO_MODE=1`, otherwise 404):

```bash
curl -s -X PUT localhost:8200/v1/_scenario -H 'content-type: application/json' \
  -d '{"scenario":"room_rent_modified"}'
```

The scenario in force when `GET /v1/proposals/:id/final-terms` is called is the one applied. Create the proposal first, flip the scenario, then run the gate's final recheck.

If a scenario does not apply to the action, the sim returns the `match` terms and sets `underwriting_note` to `scenario_not_applicable: <scenario> <reason>` (headers `X-Sim-Scenario: match`, `X-Sim-Scenario-Requested: <scenario>`). It never fakes a mutation.

| Scenario | Applies when | Mutation | Gate outcome |
|---|---|---|---|
| `match` | always | none | pay |
| `room_rent_modified` (hero) | action is migrate or port, target has an optional Room Rent Modification cover, band is not already single private AC | `room_rent` band becomes `single_private_ac`; premium lowered by the discount | pause, diff shown, re-approval asked. Premium is under the cap, so Pine alone would pay. |
| `port_underwriting_loading` | action is migrate or port and the loaded member is on the policy | premium x 1.18; `underwriting_note` set | pause (premium above approval), re-approval needs a new consent |
| `version_revised` | any action with a UIN ending `V<nn><yyyy>` | UIN version + 1 (V02 to V03); nothing else | informational note, pay |

## `room_rent_modified`

- **Real basis:** Star Health Super Star offers an optional Room Rent Modification that steps the room entitlement from Any Room down to single private A/C, shared room or general ward in exchange for a premium discount. Channels apply such options at proposal stage, so a final proposal can differ from the quoted one.
- **Citation:** Star Super Star Policy Wording (UIN SHAHLIP27049V022627) p.10 (room rent, Any Room) and p.31 (optional cover: Room Rent Modification). Summary row in `docs/research/2026-09-17-corpus-shortlist.md`.
- **Illustrative:** the discount. If the verified optional-cover text carries a percentage the sim uses it. Otherwise it defaults to 5% and says so in `X-Sim-Scenario-Note`. `overrides.room_rent_discount_percent` sets it explicitly.
- **Fixture note:** until S02 supplies verified terms the sim reads `fixtures/corpus_min`, whose products list no optional covers. `services/insurer-sim/config/fixture_overlays.json` adds the cover to `test-flagship` only. The overlay does not touch any field that enters ComparableTerms.

## `port_underwriting_loading`

- **Deviation from S10 spec §4:** the spec said port only. The sim applies this scenario to migrate as well as port, because household A's demo recommendation is a migrate and `rail-slice-interfaces.md` requires this scenario to pause it. Renew and si_change stay not applicable.
- **Real basis:** a port is subject to the acquiring insurer's underwriting under its Board-approved policy, so acceptance can come with a premium loading for a declared condition.
- **Citation:** IRDAI (Insurance Products) Regulations 2024, Schedule III, para 10.2 (`docs/research/2026-09-17-external-facts.md` §3).
- **Illustrative:** the 18% loading and the choice of `MEMBER_02` (the household A member with a declared condition). Both can be overridden with `overrides.loading_percent` and `overrides.loaded_member_token`.
- **Note text:** `Accepted with 18% loading for MEMBER_02 (declared condition). Illustrative loading, not an insurer decision.`

## `version_revised`

- **Real basis:** insurers file revised versions of a product with the regulator, and the version is the `V<nn>` segment of the UIN. The corpus already shows different live versions (`V09` on Star Family Health Optima, `V10` on HDFC ERGO Optima Restore).
- **Citation:** UINs in `docs/research/2026-09-17-corpus-shortlist.md` (Family Health Optima `SHAHLIP26046V092526`, Optima Restore `HDFHLIP26055V102526`).
- **Mutation:** the same UIN prefix, version incremented by one. Terms are identical, so the terms hash still changes (the UIN is inside ComparableTerms) and the gate should show an informational, not material, difference.

## Cut from R1

`bonus_reduced_after_claim` needed household B on a Care base policy, which is no longer in the core corpus. It comes back with the expansion corpus.
