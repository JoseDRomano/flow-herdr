import assert from "node:assert/strict";
import { test } from "node:test";
import { normalize, wait, resume, reminded, dueWaits, waitOrder, checkWords, checkAt, resolve, edit, mark, settle, split, WAIT_WHENS } from "../mods/flow/threads.js";

// A thread on this computer, with the folder it works in.
const thread = { kind: "fix", title: "ENG-412", machine: null, at: 1, where: null, folder: "/Users/maya/src/acme" };
const store = { threads: { s1: thread }, pending: [], resolved: [] };

test("the store keeps a well-formed wait and drops one that names nothing", () => {
  const kept = normalize({ threads: { s1: { ...thread, wait: { on: "  Sam's review ", since: 10, check: 20, notifiedAt: 15 } } } });
  assert.deepEqual(kept.threads.s1.wait, { on: "Sam's review", since: 10, check: 20, notifiedAt: 15 });
  assert.equal("wait" in normalize({ threads: { s1: { ...thread, wait: { on: "  " } } } }).threads.s1, false);
  assert.deepEqual(normalize({ threads: { s1: { ...thread, wait: { on: "CI" } } } }).threads.s1.wait, { on: "CI", since: null, check: null, notifiedAt: null });
});

test("parking a thread keeps its kind, title and folder, and starts the wait once", () => {
  const parked = wait(store, "s1", { on: "Sam's review", check: 5000, at: 1000 });
  assert.deepEqual(parked.threads.s1, { ...thread, wait: { on: "Sam's review", since: 1000, check: 5000, notifiedAt: null } });
  const changed = wait(parked, "s1", { on: "CI on ENG-412", check: 5000, at: 2000 });
  assert.equal(changed.threads.s1.wait.since, 1000, "the wait began when it was first parked");
  assert.equal(changed.threads.s1.wait.on, "CI on ENG-412");
  assert.equal(wait(store, "s1", { on: "  ", at: 1000 }).threads.s1.wait, undefined, "a wait that names nothing changes nothing");
  assert.equal(wait(store, "nope", { on: "CI", at: 1000 }).threads.nope, undefined);
});

test("a sent reminder is kept for the same check-back and cleared by another", () => {
  const parked = wait(store, "s1", { on: "CI", check: 5000, at: 1000 });
  const sent = reminded(parked, "s1", 4000);
  assert.equal(sent.threads.s1.wait.notifiedAt, 4000);
  assert.equal(wait(sent, "s1", { on: "CI again", check: 5000, at: 4100 }).threads.s1.wait.notifiedAt, 4000, "the same reminder was already sent");
  assert.equal(wait(sent, "s1", { on: "CI again", check: 9000, at: 4100 }).threads.s1.wait.notifiedAt, null, "another reminder is unsent");
  assert.equal(wait(sent, "s1", { on: "CI again", at: 4100 }).threads.s1.wait.notifiedAt, null, "no reminder is unsent");
});

test("resuming takes the wait away and leaves the rest of the thread", () => {
  const parked = wait(store, "s1", { on: "Sam's review", check: 5000, at: 1000 });
  assert.deepEqual(resume(parked, "s1").threads.s1, thread);
  assert.equal("wait" in resume(store, "s1").threads.s1, false, "a thread that isn't parked stays as it was");
});

test("only reminders due and unsent come back, earliest first", () => {
  const many = { threads: { s1: thread, s2: { ...thread, title: "Scope" }, s3: { ...thread, title: "DB" } }, pending: [], resolved: [] };
  let parked = wait(many, "s1", { on: "CI", check: 3000, at: 1000 });
  parked = wait(parked, "s2", { on: "Review", check: 2000, at: 1000 });
  parked = wait(parked, "s3", { on: "Reply", check: 9000, at: 1000 });
  assert.deepEqual(dueWaits(parked, 4000).map((d) => d.id), ["s2", "s1"]);
  assert.deepEqual(dueWaits(reminded(parked, "s1", 4000), 4000).map((d) => d.id), ["s2"]);
  assert.deepEqual(dueWaits(parked, 1000), []);
});

test("parked threads list reminders due first, then the longest wait", () => {
  const a = { wait: { on: "a", since: 30, check: null, notifiedAt: null } };
  const b = { wait: { on: "b", since: 10, check: null, notifiedAt: null } };
  const c = { wait: { on: "c", since: 15, check: 150, notifiedAt: null } };
  const d = { wait: { on: "d", since: 20, check: 120, notifiedAt: null } };
  assert.deepEqual([a, b, c, d].sort((x, y) => waitOrder(x, y, 200)).map((x) => x.wait.on), ["c", "d", "b", "a"]);
});

test("a reminder reads in a few words, due or ahead", () => {
  const now = 10 * 60_000;
  assert.equal(checkWords({ check: now + 2 * 60_000 }, now), "check in 2m");
  assert.equal(checkWords({ check: now + 3 * 60 * 60_000 }, now), "check in 3h");
  assert.equal(checkWords({ check: now - 30_000 }, now), "check due");
  assert.equal(checkWords({ check: now - 3 * 60 * 60_000 }, now), "check due 3h ago");
  assert.equal(checkWords({ check: null }, now), "");
  assert.equal(checkWords(null, now), "");
});

test("the reminder choices are 30 minutes, an hour, three hours, tomorrow at nine, or none", () => {
  const now = new Date(2026, 10, 30, 15, 0, 0).getTime();
  assert.equal(checkAt("30m", now), now + 30 * 60_000);
  assert.equal(checkAt("1h", now), now + 60 * 60_000);
  assert.equal(checkAt("3h", now), now + 3 * 60 * 60_000);
  const tomorrow = new Date(checkAt("tomorrow", now));
  assert.equal(tomorrow.getDate(), 1);
  assert.equal(tomorrow.getMonth(), 11);
  assert.equal(tomorrow.getHours(), 9);
  assert.equal(tomorrow.getMinutes(), 0);
  assert.equal(checkAt("none", now), null);
  assert.deepEqual(WAIT_WHENS.map(([key]) => key), ["none", "30m", "1h", "3h", "tomorrow"]);
});

test("editing a thread keeps its wait, and resolving it drops the wait with the thread", () => {
  const parked = wait(store, "s1", { on: "Sam's review", check: 5000, at: 1000 });
  assert.equal(edit(parked, "s1", { kind: "bug", title: "Login loops on SSO" }).threads.s1.wait.on, "Sam's review");
  assert.deepEqual(mark(parked, { id: "s1", name: "ENG-412" }, "feature").threads.s1.wait, parked.threads.s1.wait);
  const done = resolve(parked, { id: "s1", name: "ENG-412" }, 6000);
  assert.equal("s1" in done.threads, false);
  assert.equal(done.resolved[0].wait, undefined);
});

test("the sidebar's split and a settle keep the wait on the thread", () => {
  const parked = wait(store, "s1", { on: "Sam's review", check: 5000, at: 1000 });
  assert.deepEqual(split(parked, [{ id: "s1", name: "ENG-412" }]).threads[0].thread.wait, parked.threads.s1.wait);
  assert.deepEqual(settle(parked, [{ id: "s1", name: "ENG-412" }]).threads.s1.wait, parked.threads.s1.wait);
});
