// Claude's limits, kept fresh: Claude Code reports them only while one of its sessions runs, so the hub's reading ages
// while everything idles. A probe — a headless turn, `claude -p "Reply with the single word: ok." --model haiku` — makes
// Claude Code's own plugin report the limits again, and the hub reads that within half a minute for every surface to draw.

import { exec } from "herdr";
import * as hub from "./hub.js";

/** How old a reading may get before a probe reads it again: five minutes. */
export const EVERY = 5 * 60_000;

/** How often a copy looks whether a probe is due. */
export const CHECK_MS = 60_000;

/** The probe: one headless turn, cheap on purpose. Its answer is thrown away; the file it leaves behind is the reading. */
export const PROBE_ARGS = ["-p", "Reply with the single word: ok.", "--model", "haiku", "--output-format", "stream-json", "--max-turns", "1", "--verbose"];

/** What the probe is doing, in one state every copy of the window shares: no two probes run at once. */
const state = () => (globalThis.flowClaudeProbe ??= { running: false, tried: 0, error: null });

/** When Claude's limits were last reported, in ms: the newest reading of its windows, 0 when none has one. */
export function newest(quota) {
  return Math.max(0, ...(quota ?? []).filter((q) => q.agent === "claude" || q.icon === "claude").map((q) => Number(q.as_of) || 0));
}

/** Whether a probe is due: a reading older than `EVERY`, none running, and none tried within `EVERY` either. */
export function due(quota, s = state(), now = Date.now()) {
  return !s.running && now - s.tried >= EVERY && now - newest(quota) >= EVERY;
}

/** Reads Claude's limits again when one is due; `quota` gives the hub's rows as they are now. */
export function tick(cx, quota, now = Date.now()) {
  if (hub.checking?.() || hub.remoteMachine?.()) return false;
  const s = state();
  if (!due(quota?.(), s, now)) return false;
  s.running = true;
  s.tried = now;
  cx.spawn(async () => {
    try {
      const r = await exec("claude", PROBE_ARGS, { timeout: 120_000 });
      s.error = r.code === 0 ? null : String(r.stderr || r.stdout || "").trim().slice(0, 200) || "the probe came back nonzero";
    } catch (e) {
      s.error = String(e?.message ?? e).slice(0, 200);
    }
    s.running = false;
    return !s.error;
  });
  return true;
}

/** Starts a copy's beat: the first copy to look runs the probe, the others find one running or a reading fresh. */
export function follow(cx, quota) {
  if (hub.checking?.()) return null;
  return cx.timer.every(CHECK_MS, (cxs) => tick(cxs, quota));
}
