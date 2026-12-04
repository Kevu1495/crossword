const events = new Set(["page_view","puzzle_start","puzzle_request","puzzle_complete","unique_complete","reveal","restart","repeat_served","resume","switch_unfinished","reveal_letter","reveal_word","word_check","load_failed","solve_active_under_5m","solve_active_5_15m","solve_active_over_15m"]);

const reply = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });

export function validEvent(value: unknown): value is {
  event: string; size: number; difficulty: string;
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join(",") !== "difficulty,event,size") return false;
  if (typeof v.event !== "string" || !events.has(v.event)) return false;
  return v.event === "page_view"
    ? v.size === 0 && v.difficulty === "none"
    : typeof v.size === "number" && [7, 11, 15].includes(v.size) &&
      typeof v.difficulty === "string" &&
      ["easy", "medium", "hard"].includes(v.difficulty);
}

export function istDay(now: Date): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export async function acceptAnalytics(request: Request, db: D1Database): Promise<Response> {
  if (request.method !== "POST") return reply(405);
  if (request.headers.get("Origin") !== new URL(request.url).origin ||
      request.headers.get("Sec-Fetch-Site") === "cross-site") return reply(403);
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) return reply(415);
  if (request.headers.get("Sec-GPC") === "1" || request.headers.get("DNT") === "1")
    return reply(204);
  // Read a bounded body, including when Content-Length is absent.
  try {
    if (Number(request.headers.get("Content-Length") ?? 0) > 512) return reply(413);
    const reader = request.body?.getReader();
    if (!reader) return reply(400);
    let bytes = 0;
    const decoder = new TextDecoder();
    let body = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 512) {
        await reader.cancel();
        return reply(413);
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    let event: unknown;
    try { event = JSON.parse(body); } catch { return reply(400); }
    if (!validEvent(event)) return reply(400);
    await db.prepare(
      "INSERT INTO analytics_daily_ist(day_ist,event,size,difficulty,count) VALUES (?1,?2,?3,?4,1) " +
      "ON CONFLICT(day_ist,event,size,difficulty) DO UPDATE SET count=count+1"
    ).bind(istDay(new Date()), event.event, event.size, event.difficulty).run();
    return reply(204);
  } catch {
    // Never log request contents, identifiers, or personal data.
    return reply(503);
  }
}
