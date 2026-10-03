# Pine platform diagnostic: 2 October 2026

## Verified through the authenticated portal

Shared browser session: AgenticOrg, Ken's Case Competition, Developer | Operations.

- Connector `pinelabs_plural_coverage` (`c6bf4cab-91d7-4169-84b8-0195733c7008`) is OAuth2, sandbox API URL,
  status `error`.
- Pressing its actual **Test Connection** UI button returned HTTP 200 with:

```json
{"error":"RuntimeError (see server logs for details)","error_class":"RuntimeError","name":"pinelabs_plural_coverage","tested":false}
```

- The UI displayed only "Connection test failed". It ignored the returned `error` field.
- A separately attempted direct fetch returned CSRF mismatch; the result above is from the actual UI's successful
  HTTP request, captured from its XHR response. Do not mistake the diagnostic fetch's 403 for the connector error.
- Coverage's agent ID is `0faceb15-b34a-4c4c-bdd8-1998b2709133`, display name **Coverage**, domain `commerce`,
  status `shadow`, model `deployment:gpt-4o`. Its saved prompt contains Coverage prompt v1.
- That agent is linked to connector `a23bbfe2-f52a-4671-b26a-8822e266ebb5`, named **pinelabs_plural**, marked active
  with API-key auth and no base URL. It is not linked to the personal OAuth2 connector being tested above.
- Renamed the existing agent from Rajesh Sharma to Coverage and restricted its authorized tools to
  `pinelabs_plural__create_order` and `pinelabs_plural__get_order_status`; saved values read back and visible in UI.
- Linking the personal UAT connector was rejected with HTTP 422, `agent_connector_unavailable`:
  "Agents may use only active connectors created by the current user or a tenant administrator."
  The original built-in connector link remains. The attempted `max_retries:1` field did not persist (still 3).
- Uploaded all three `coverage-kb-*` Markdown files; each shows indexed. The portal now contains ten documents,
  preserving the seven unrelated documents. KB search for `Suraksha Family Plus annual premium` returned
  the correct ₹44,200 quote and Coverage source references. This does not yet establish agent retrieval.
- A read-only policy question in **Chat with Coverage** returned HTTP 409 on 2 October at approximately
  22:06 IST. The exact response was:

```json
{"detail":{"error":"connector_not_ready_for_dispatch","message":"This agent cannot run because a required connector is not authenticated, healthy, and refreshable. Go to Dashboard -> Connectors, reconnect the connector, run its health check, then retry the agent.","connectors":[{"connector":"pinelabs_plural","reason":"missing_connector_config"}]}}
```

- Earlier Console errors (503 agent list, 409 run, 403 Composio) still lack their original response bodies.
  The chat refusal above confirms the current dispatch blocker; it does not prove every previous error's cause.
  No payment was initiated.

## Matching source defect, reproduced locally

[BaseConnector.connect](https://github.com/mishrasanjeev/agentic-org/blob/main/connectors/framework/base_connector.py)
calls `_authenticate()` before assigning `_client = _build_http_client()`.
[Pine authentication](https://github.com/mishrasanjeev/agentic-org/blob/main/connectors/finance/pinelabs_plural.py)
calls `_refresh_token()`, which raises `RuntimeError("Connector not connected")` when `_client` is unset.

The actual class definitions from the inspected source were executed locally with placeholder credentials.
`await connector.connect()` raised `RuntimeError: Connector not connected`; `_client` remained `None` and no
HTTP request was made. This confirms the source defect and matches the live error class. The live server
suppresses the exception message, so its stack trace is needed to establish that this is the deployed cause.

The fix belongs on the platform server: ensure Pine's HTTP client exists before its authentication token call,
keep effective endpoint and auth headers correct, and close the temporary client on failure. Verify with a
Pine connector initialization test plus a live sandbox health probe. Do not weaken readiness or CSRF checks.

## Support message (draft only, not sent)

Subject: Round 3 Pine connector test fails before health probe: RuntimeError

Hello,

Our personal `pinelabs_plural_coverage` connector on agenticorg.hackathon.pinelabs.com returns HTTP 200 from
its `/test` endpoint, but the body is `tested:false`, `error_class:RuntimeError`, and
`error:"RuntimeError (see server logs for details)"`. Connector ID: `c6bf4cab-91d7-4169-84b8-0195733c7008`.
The UI hides this error behind "Connection test failed".

The inspected source has a matching initialization defect: BaseConnector.connect calls _authenticate before
creating _client; PinelabsPluralConnector._authenticate calls _refresh_token, which requires _client and raises
"Connector not connected". We reproduced this locally from those class definitions with placeholder credentials
and no network calls. Please confirm the server trace, fix initialization and error display, and redeploy.
Our real Pine UAT credentials independently pass the sandbox token endpoint from our developer machine.

Our Coverage agent ID is `0faceb15-b34a-4c4c-bdd8-1998b2709133`. It still references the built-in Pine connector.
Changing the link to our personal connector returns 422 `agent_connector_unavailable` while that connector is
in error. Even read-only chat returns 409 `connector_not_ready_for_dispatch`, with `pinelabs_plural` reason
`missing_connector_config`. All three Coverage KB files are indexed and KB search works. Please fix the personal
connector so we can attach it and run the agent. Earlier agent-list 503 and Composio-list 403 remain separate
observations without captured response bodies.

Thank you.

## Continue after the platform fix

1. Repeat the personal connector's health test after the server fix and preserve its actual response.
2. Link that healthy connector to Coverage; its prompt, name and two-tool restriction are already saved.
3. Demonstrate agent retrieval with source references, then run recommendation and consent tests.
4. Capture any remaining agent-run refusal before assuming its cause.
5. Resume portal evals, then resolve the Telegram agent handoff.
