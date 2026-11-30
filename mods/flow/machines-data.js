// The machines Flow can work on, as the Machines screen lists them: this computer and the ones Herdr added, the state
// `hc machine ls` gives each, and the spaces that live on each. Plain functions, so the screen and the tests read the
// same list.

import { stateWords } from "./bridge.js";

/** `hc machine ls --json` as the screen reads it: named, not an agent's short-lived one, by name. */
export function listed(raw) {
  const list = Array.isArray(raw) ? raw : (raw?.machines ?? []);
  return list
    .filter((m) => m && typeof m.name === "string" && m.name && !m.temporary)
    .map((m) => ({
      name: m.name,
      state: typeof m.state === "string" ? m.state : null,
      why: typeof m.why === "string" && m.why ? m.why : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** This computer first, then every machine a space, a layout document or `hc machine ls` names, by name. */
export function keys(spaces, ready, listedMachines) {
  const names = new Set();
  for (const s of spaces ?? []) if (s.machine) names.add(s.machine);
  for (const m of ready ?? []) if (m.name) names.add(m.name);
  for (const m of listedMachines ?? []) if (m.name) names.add(m.name);
  return [null, ...[...names].sort((a, b) => a.localeCompare(b))];
}

/**
 * A machine's state as its card says it: whether it answers, whether its layout is still loading, the words for its
 * state ("asleep", "needs login") and why `hc` gives when it is down.
 */
export function stateOf(machine, listedMachines = [], ready = []) {
  if (machine === null) return { connected: true, loading: false, words: "this computer", why: null };
  const entry = listedMachines.find((m) => m.name === machine) ?? null;
  const layout = ready.find((m) => (m.name ?? null) === machine)?.layout ?? null;
  const connected = layout === "ready" || (layout === null && entry?.state === "connected");
  const loading = layout === "loading";
  const words = connected ? "connected" : loading ? "loading" : stateWords(entry?.state) || (layout === "unavailable" ? "unavailable" : "asleep");
  return { connected, loading, words, why: connected ? null : entry?.why ?? null };
}

/** The spaces that live on a machine, this computer's for null, in Herdr's order. */
export const spacesOn = (spaces, machine) => (spaces ?? []).filter((s) => (s.machine ?? null) === machine);
