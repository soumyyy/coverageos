import { NextRequest, NextResponse } from "next/server";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  const reply = (error: string, status: number) =>
    NextResponse.json({ error }, { status, headers });
  if (
    request.headers.get("origin") !==
    `${request.nextUrl.protocol}//${request.headers.get("host")}`
  )
    return reply("Same-origin request required.", 403);
  const key = process.env.COVERAGE_RAIL_DEMO_KEY;
  if (!key || process.env.COVERAGE_ENABLE_DOCUMENT_INTAKE !== "1")
    return reply("Reviewed comparison is not enabled on this server.", 503);
  const reader = request.body?.getReader();
  if (!reader) return reply("Add reviewed comparison fields.", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 64 * 1024) {
      await reader.cancel();
      return reply("Comparison input exceeds 64 KB.", 413);
    }
    chunks.push(value);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    const response = await fetch(
      `${process.env.COVERAGE_CORE_URL ?? "http://127.0.0.1:8000"}/demo/comparison/reviewed-facts`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-coverage-demo-key": key,
        },
        body: data,
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      },
    );
    const body = await response.json();
    return NextResponse.json(
      response.ok
        ? body
        : {
            error:
              typeof body.detail === "string"
                ? body.detail
                : "Comparison fields need checking.",
          },
      { status: response.status, headers },
    );
  } catch {
    return reply(
      "The comparison service is unavailable. Your inputs were not saved.",
      503,
    );
  }
}
