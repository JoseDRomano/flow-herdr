// Flow's own configuration and screens are Flow's: the cockpit names belong to the hub's adapter, its real commands and
// paths, and the port's attribution. These checks keep the boundary from drifting back into the layouts or the UI.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

const app = new URL("../", import.meta.url);
const read = (url) => readFile(url, "utf8");

test("the mod is Flow's, not a second cockpit", async () => {
  const mod = JSON.parse(await read(new URL("mods/flow/mod.json", app)));
  assert.equal(mod.title, "Flow");
});

test("no layout, theme, key map or mod title names cockpit", async () => {
  const files = [];
  for (const folder of ["layouts/", "themes/"]) {
    for (const name of await readdir(new URL(folder, app))) if (name.endsWith(".json")) files.push(`${folder}${name}`);
  }
  files.push("keys.json", "mods/flow/mod.json");
  for (const file of files) assert.doesNotMatch(await read(new URL(file, app)), /cockpit/i, file);
});

test("Flow's screens never show the name Cockpit", async () => {
  const folder = new URL("mods/flow/", app);
  for (const name of await readdir(folder)) {
    if (!name.endsWith(".js")) continue;
    assert.doesNotMatch(await read(new URL(name, folder)), /\bCockpit\b/, name);
  }
});
