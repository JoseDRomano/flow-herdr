import assert from "node:assert/strict";
import { test } from "node:test";

import { listed, keys, stateOf, spacesOn } from "../mods/flow/machines-data.js";

// The acme machines `hc machine ls --json` lists: a build box connected, a database box asleep, an agent's short-lived
// one, and a box that stopped answering.
const raw = {
  machines: [
    { name: "acme-db", state: "asleep", temporary: false },
    { name: "acme-build", state: "connected", temporary: false },
    { name: "sandbox-3f2a", state: "connected", temporary: true },
    { name: "acme-old", state: "unreachable", why: "cannot reach acme-old: connection timed out", temporary: false },
    { state: "connected" },
  ],
};

test("hc machine ls is read as the screen lists it: named, not an agent's, by name", () => {
  assert.deepEqual(listed(raw), [
    { name: "acme-build", state: "connected", why: null },
    { name: "acme-db", state: "asleep", why: null },
    { name: "acme-old", state: "unreachable", why: "cannot reach acme-old: connection timed out" },
  ]);
  assert.deepEqual(listed(raw.machines).map((m) => m.name), ["acme-build", "acme-db", "acme-old"], "a bare list reads the same");
  assert.deepEqual(listed(null), []);
});

test("the keys are this computer first, then every machine anything names, by name", () => {
  const spaces = [{ id: "s1", machine: null }, { id: "acme-build/s2", machine: "acme-build" }, { id: "scope/s3", machine: "scope" }];
  const ready = [{ name: null, layout: "ready" }, { name: "acme-build", layout: "ready" }, { name: "acme-db", layout: "loading" }];
  assert.deepEqual(keys(spaces, ready, []), [null, "acme-build", "acme-db", "scope"]);
  assert.deepEqual(keys([], [], [{ name: "zz" }, { name: "aa" }]), [null, "aa", "zz"]);
  assert.deepEqual(keys(null, null, null), [null]);
});

test("a machine's state says whether it answers, whether it is loading, and why it is down", () => {
  const now = listed(raw);
  const ready = [
    { name: null, layout: "ready" },
    { name: "acme-build", layout: "ready" },
    { name: "acme-db", layout: "loading" },
    { name: "acme-old", layout: "unavailable" },
  ];
  assert.deepEqual(stateOf(null), { connected: true, loading: false, words: "this computer", why: null });
  assert.deepEqual(stateOf("acme-build", now, ready), { connected: true, loading: false, words: "connected", why: null });
  assert.deepEqual(stateOf("acme-db", now, ready), { connected: false, loading: true, words: "loading", why: null });
  assert.deepEqual(stateOf("acme-old", now, ready), { connected: false, loading: false, words: "unreachable", why: "cannot reach acme-old: connection timed out" });
  assert.deepEqual(stateOf("acme-new", [], []), { connected: false, loading: false, words: "asleep", why: null }, "a machine Herdr has not read yet");
  assert.deepEqual(stateOf("acme-ssh", [{ name: "acme-ssh", state: "needs_login" }], []), { connected: false, loading: false, words: "needs login", why: null });
});

test("a machine's spaces are the ones that live on it, in Herdr's order", () => {
  const spaces = [{ id: "s1", machine: null }, { id: "acme-build/s2", machine: "acme-build" }, { id: "acme-build/s3", machine: "acme-build" }];
  assert.deepEqual(spacesOn(spaces, "acme-build").map((s) => s.id), ["acme-build/s2", "acme-build/s3"]);
  assert.deepEqual(spacesOn(spaces, null).map((s) => s.id), ["s1"]);
  assert.deepEqual(spacesOn(spaces, "acme-db"), []);
  assert.deepEqual(spacesOn(null, null), []);
});
