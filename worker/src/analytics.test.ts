import { describe, expect, it, vi } from "vitest";
import { acceptAnalytics, validEvent, utcDay } from "./analytics";
const valid = { event: "puzzle_complete", size: 7, difficulty: "easy" };
function request(body: unknown, origin = "https://example.test") {
  return new Request("https://example.test/api/analytics", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
describe("aggregate analytics", () => {
  it("uses UTC calendar boundaries", () => {
    expect(utcDay(new Date("2026-12-03T23:59:59Z"))).toBe("2026-12-03");
    expect(utcDay(new Date("2026-12-04T00:00:00Z"))).toBe("2026-12-04");
  });
  it("accepts only fixed, bounded event fields", () => {
    expect(validEvent(valid)).toBe(true);
    expect(validEvent({ ...valid, playerId: "private" })).toBe(false);
    expect(validEvent({ ...valid, size: 8 })).toBe(false);
    expect(validEvent({ ...valid, event: "unknown" })).toBe(false);
    expect(validEvent({ event: "page_view", size: 0, difficulty: "none" })).toBe(true);
  });
  it("writes only aggregate UTC-day and mode counters", async () => {
    const run = vi.fn(async () => ({}));
    const bind = vi.fn((..._args: unknown[]) => ({ run }));
    const prepare = vi.fn((_sql: string) => ({ bind }));
    const db = { prepare } as unknown as D1Database;
    expect((await acceptAnalytics(request(valid), db)).status).toBe(204);
    expect(bind).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), "puzzle_complete", 7, "easy");
    expect(prepare.mock.calls[0][0]).toContain("ON CONFLICT");
    expect((await acceptAnalytics(request(valid, "https://other.test"), db)).status).toBe(403);
    expect((await acceptAnalytics(request({ ...valid, id: "private" }), db)).status).toBe(400);
    expect((await acceptAnalytics(request({ text: "x".repeat(600) }), db)).status).toBe(413);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("does not write when privacy signals are enabled", async () => {
    const req = request(valid);
    req.headers.set("Sec-GPC", "1");
    expect((await acceptAnalytics(req, {} as D1Database)).status).toBe(204);
  });
  it("returns a safe error if analytics storage is unavailable", async () => {
    const db = { prepare: () => { throw new Error("private database detail"); } } as unknown as D1Database;
    const res = await acceptAnalytics(request(valid), db);
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("");
  });
});
