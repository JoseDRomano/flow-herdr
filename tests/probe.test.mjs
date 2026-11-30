import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createContext, SourceTextModule, SyntheticModule } from "node:vm";
import { test } from "node:test";

// probe.js with Herdr's natives stubbed: only its schedule runs here, never a real probe.
async function probe(natives = {}) {
  const context = createContext({ console });
  const imports = { ...natives, "./hub.js": { checking: () => false, remoteMachine: () => false, ...(natives["./hub.js"] ?? {}) } };
  const sources = new Map();
  const modules = new Map();
  const folder = new URL("../mods/flow/", import.meta.url);
  for (const name of await readdir(folder)) {
    if (!name.endsWith(".js")) continue;
    const text = await readFile(new URL(name, folder), "utf8");
    sources.set(`./${name}`, text);
    for (const match of text.matchAll(/import\s*\{([^}]+)\}\s*from\s*"(herdr|gpui-kit|gpui-base)"/g)) {
      const exports = (imports[match[2]] ??= {});
      for (const word of match[1].split(",")) {
        const key = word.trim().split(/\s+as\s+/)[0];
        exports[key] ??= () => {
          throw new Error(`unexpected native call: ${key}`);
        };
      }
    }
  }
  function load(name) {
    if (modules.has(name)) return modules.get(name);
    const native = imports[name];
    const module = native
      ? new SyntheticModule(Object.keys(native), function () {
          for (const [key, value] of Object.entries(native)) this.setExport(key, value);
        }, { context })
      : new SourceTextModule(sources.get(name), { context, identifier: name });
    modules.set(name, module);
    return module;
  }
  const module = new SourceTextModule(`export * from "./probe.js";`, { context });
  await module.link(load);
  await module.evaluate();
  return module.namespace;
}

const NOW = 1_800_000_000_000;
const claude = (as_of) => ({ agent: "claude", name: "7d", label: "Claude 7d", as_of });

test("the newest reading is Claude's alone, and a missing one is nothing", async () => {
  const p = await probe();
  assert.equal(p.newest([claude(NOW - 60_000), claude(NOW - 120_000)]), NOW - 60_000);
  assert.equal(p.newest([claude(NOW - 60_000), { agent: "codex", as_of: NOW }]), NOW - 60_000);
  assert.equal(p.newest([]), 0);
  assert.equal(p.newest(null), 0);
});

test("a probe is due only when the reading is five minutes old, none runs and none was just tried", async () => {
  const p = await probe();
  const idle = { running: false, tried: 0 };
  assert.equal(p.due([claude(NOW - 60_000)], idle, NOW), false, "a reading a minute old is fresh");
  assert.equal(p.due([claude(NOW - p.EVERY)], idle, NOW), true, "a reading five minutes old is due");
  assert.equal(p.due([], idle, NOW), true, "no reading at all is due");
  assert.equal(p.due([claude(NOW - p.EVERY * 2)], { running: true, tried: 0 }, NOW), false, "one probe at a time");
  assert.equal(p.due([claude(NOW - p.EVERY * 2)], { running: false, tried: NOW - 60_000 }, NOW), false, "a failed probe waits five minutes");
  assert.equal(p.due([claude(NOW - p.EVERY * 2)], { running: false, tried: NOW - p.EVERY }, NOW), true, "its wait over, it tries again");
});

test("a probe runs the headless turn once, and the next look finds it fresh", async () => {
  const calls = [];
  const p = await probe({ herdr: { exec: async (command, args) => (calls.push([command, args]), { code: 0, stdout: "", stderr: "" }) } });
  const quota = () => [claude(NOW - p.EVERY * 2)];
  let ran = null;
  const cx = { spawn: (fn) => (ran = fn()), timer: { every: () => null } };
  assert.equal(p.tick(cx, quota, NOW), true);
  assert.equal(calls.length, 1, "one probe");
  assert.deepEqual(calls[0], ["claude", p.PROBE_ARGS]);
  await ran;
  assert.equal(p.tick(cx, quota, NOW + 1_000), false, "a probe a second ago is not due again");
});

test("nothing is probed while herdr-app check loads the mod or a remote desk is read", async () => {
  let asked = 0;
  const p = await probe({
    "./hub.js": { checking: () => true, remoteMachine: () => false },
    herdr: { exec: async () => (asked++, { code: 0, stdout: "", stderr: "" }) },
  });
  const cx = { spawn: () => null, timer: { every: () => null } };
  assert.equal(p.tick(cx, () => [], NOW), false);
  assert.equal(p.follow(cx, () => []), null);
  assert.equal(asked, 0);
});
