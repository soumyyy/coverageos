import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
const cookieName = "coverage_rail_run";
const noCache = { "Cache-Control": "no-store" };

async function rail(path: string, method = "GET", body?: unknown) {
  const key = process.env.COVERAGE_RAIL_DEMO_KEY;
  if (!key || process.env.COVERAGE_ENABLE_RAIL_DEMO !== "1") {
    return NextResponse.json(
      { error: "Sandbox rehearsal is not enabled on this server." },
      { status: 503, headers: noCache },
    );
  }
  try {
    const response = await fetch(
      (process.env.COVERAGE_CORE_URL ?? "http://127.0.0.1:8000") +
        "/demo/checkout" +
        path,
      {
        method,
        headers: {
          "Content-Type": "application/json",
          "x-coverage-demo-key": key,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      },
    );
    const data = await response.json();
    if (!response.ok) {
      const error =
        typeof data.detail === "string"
          ? data.detail
          : "Invalid rehearsal request.";
      return NextResponse.json(
        { error },
        { status: response.status, headers: noCache },
      );
    }
    return NextResponse.json(data, {
      status: response.status,
      headers: noCache,
    });
  } catch {
    return NextResponse.json(
      {
        error:
          "The core or rail service is unavailable. Check the dev servers, then refresh status before retrying.",
      },
      { status: 503, headers: noCache },
    );
  }
}

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get("view") === "info") return rail("/info");
  const run = request.cookies.get(cookieName)?.value;
  if (!run || !/^apr_[A-Za-z0-9]+$/.test(run))
    return NextResponse.json({ run: null }, { headers: noCache });
  return rail(`/runs/${encodeURIComponent(run)}`);
}

export async function POST(request: NextRequest) {
  // Next dev can normalize nextUrl's hostname to localhost even when the
  // browser used 127.0.0.1. Compare with the actual HTTP Host instead.
  const expectedOrigin = `${request.nextUrl.protocol}//${request.headers.get("host")}`;
  if (request.headers.get("origin") !== expectedOrigin) {
    return NextResponse.json(
      { error: "Same-origin operator request required." },
      { status: 403, headers: noCache },
    );
  }
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (body.action === "start") {
    // Do not replace an outstanding order/consent with a new test from this browser session.
    const previous = request.cookies.get(cookieName)?.value;
    if (previous && /^apr_[A-Za-z0-9]+$/.test(previous)) {
      const status = await rail(`/runs/${encodeURIComponent(previous)}`);
      if (status.ok) {
        const existing = await status.json();
        if (
          ![
            "paid",
            "memory_updated",
            "paused_terms_changed",
            "cancelled",
            "expired",
          ].includes(existing.state)
        ) {
          return NextResponse.json(
            {
              error:
                "An existing rail run is outstanding. Refresh or resume it before starting another.",
            },
            { status: 409, headers: noCache },
          );
        }
      } else return status; // Missing recovery record is a reconciliation problem, not permission to create another order.
    }
    const response = await rail("/runs", "POST", {
      request_id: body.request_id,
      scenario: body.scenario,
      acknowledge_fixture: body.acknowledge_fixture,
    });
    if (response.ok) {
      const data = await response.clone().json();
      response.cookies.set(cookieName, data.run_id, {
        httpOnly: true,
        sameSite: "strict",
        secure: request.nextUrl.protocol === "https:",
        path: "/",
        maxAge: 3 * 24 * 60 * 60,
      });
    }
    return response;
  }
  const run = request.cookies.get(cookieName)?.value;
  if (!run || !/^apr_[A-Za-z0-9]+$/.test(run))
    return NextResponse.json(
      { error: "No saved run in this operator session." },
      { status: 409 },
    );
  if (body.action === "execute")
    return rail(`/runs/${encodeURIComponent(run)}/execute`, "POST");
  if (body.action === "cancel")
    return rail(`/runs/${encodeURIComponent(run)}/cancel`, "POST");
  if (body.action === "callback") {
    return rail(`/runs/${encodeURIComponent(run)}/callback`, "POST", {
      code: body.code,
      state: body.state,
    });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
