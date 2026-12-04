import type { Puzzle } from "./puzzle";

type Event = "page_view" | "puzzle_start" | "puzzle_request" | "puzzle_complete" |
  "unique_complete" | "reveal" | "restart" | "repeat_served";
type Mode = Pick<Puzzle, "size" | "difficulty">;
const optOut = "crossword:analytics:disabled";
const completedKey = "crossword:analytics:local-completions:v1";
let pageReported = false;

export function analyticsEnabled(): boolean {
  try {
    const privacy = navigator as Navigator & { globalPrivacyControl?: boolean };
    return localStorage.getItem(optOut) !== "true" &&
      privacy.globalPrivacyControl !== true && navigator.doNotTrack !== "1";
  } catch { return false; }
}

export function setAnalyticsEnabled(enabled: boolean): void {
  try { localStorage.setItem(optOut, String(!enabled)); } catch { /* optional */ }
}

export function report(event: Event, mode?: Mode): void {
  if (import.meta.env.VITE_USE_API !== "true" || !analyticsEnabled()) return;
  try {
    // No IP, player ID, puzzle ID, typed letters, or precise timestamp is transmitted.
    void fetch("/api/analytics", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, size: mode?.size ?? 0, difficulty: mode?.difficulty ?? "none" }),
      keepalive: true, credentials: "omit", referrerPolicy: "no-referrer",
    }).catch(() => {});
  } catch { /* analytics must never affect play */ }
}

export function reportPage(): void {
  if (pageReported) return;
  pageReported = true;
  report("page_view");
}

function localCompleted(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(completedKey) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string =>
      typeof id === "string" && /^[a-f0-9]{20}$/.test(id)) : [];
  } catch { return []; }
}

export function localCompletionCount(): number {
  return new Set(localCompleted()).size;
}

export function recordCompletion(puzzle: Puzzle): void {
  report("puzzle_complete", puzzle);
  try {
    const ids = new Set(localCompleted());
    if (ids.has(puzzle.id)) return;
    ids.add(puzzle.id);
    // Local-only history. Existing crossword storage keys are never rewritten.
    localStorage.setItem(completedKey, JSON.stringify([...ids]));
    report("unique_complete", puzzle);
  } catch { /* no unique-completion claim if storage fails */ }
}
