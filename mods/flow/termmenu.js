// The terminal's right-click menu in the Flow layouts (their root `terminal_menu`): Herdr's own pane items plus
// Split right on… and Split down on…, which open a dropdown of machines. A split onto another machine is a bridge
// pane (bridge.js), reached from this computer as flow.json's routes say. Herdr opens this copy at the pointer at a
// fixed size, so it hands its items to Flow's menu (menu.js), sized to them, and closes itself.

import { div } from "gpui-kit";
import { props, run, closeOverlay, panes, terminals, focused, spaces, machines, hc, exec, notify, shared, setShared, appHome, readTextFile } from "herdr";
import { openMenu } from "./ui.js";
import { BRIDGES, LOCAL, ROUTES_FILE, addressOf, bridgeOf, lost, machineChoices, machineItems, machineWords, normalize, paneItems, reconnectLine, remember, routeArgv, routeFor, runArgs, splitPath } from "./bridge.js";
import { openMachineForm } from "./machine-form.js";
import { THREADS, folderOn, normalize as threadsOf } from "./threads.js";

/** The right-click menu's items for Herdr's target `{pane, terminal}`. */
export function menuFor(target) {
  const pane = target?.pane ?? null;
  const terminal = target?.terminal ?? null;
  const all = terminals();
  const term = all.find((t) => t.address === terminal);
  const parent = term?.parent ? all.find((t) => t.address === term.parent) : null;
  const shown = panes().find((p) => p.pane === pane) ?? null;
  const bridge = shown ? bridgeOf(shared(BRIDGES), pane) : null;
  return paneItems({
    pane,
    terminal: term ? terminal : null,
    inTab: Boolean(shown),
    parent: parent ? parent.name || parent.address : null,
    toProgram: term?.labels?.["herdr.right-click"] === "program",
    bridge,
    reconnect: lost(bridge, shown),
  });
}

export default class TerminalMenu {
  init(p) {
    const given = p ?? props() ?? {};
    // Shown in Herdr's own popup only for the frame it takes to open cockpit's.
    try {
      openMenu(menuFor(given.target));
    } finally {
      if (given.overlay) closeOverlay(given.overlay);
    }
  }

  render() {
    return div();
  }
}

/** The machines a split can go to, as `hc machine ls` lists them; none when it can't say. */
export async function listMachines() {
  try {
    const r = await hc(["machine", "ls", "--json"]);
    return r.code === 0 ? machineChoices(JSON.parse(r.stdout)) : [];
  } catch {
    return [];
  }
}

/** The space a pane's tab is in, or null. */
function spaceOf(pane) {
  const tab = panes().find((p) => p.pane === pane)?.tab;
  return (tab && spaces().find((s) => s.tabs?.some((t) => t.id === tab))) || null;
}

/** The machine a pane's tab lives on, as `hc machine ls` names it; null for this computer. */
function originOf(pane) {
  return spaceOf(pane)?.machine || null;
}

/** flow.json in the Herdr home, `{}` when there is none; a file that doesn't parse says so and counts as none. */
export async function routesConfig() {
  const path = `${appHome()}/${ROUTES_FILE}`;
  try {
    return JSON.parse((await readTextFile(path)) ?? "{}") ?? {};
  } catch (e) {
    notify({ title: `${ROUTES_FILE} can't be read`, body: `${path}: ${e?.message ?? e}`, level: "warning", timeout: 8000 });
    return {};
  }
}

/** Opens the dropdown of machines to split `pane` onto, to the right or down (`direction` null: both). */
export async function openMachineMenu(direction, pane) {
  const space = spaceOf(pane);
  const thread = space ? threadsOf(shared(THREADS)).threads[space.id]?.where?.machine ?? null : null;
  openMenu(machineItems(direction, pane, await listMachines(), space?.machine || null, thread), { width: 300 });
}

/** Opens the form that says how this computer reaches another machine, picked among the machines. */
export async function openRouteForm(direction, pane) {
  openMachineForm({ origin: null, targets: (await listMachines()).map((m) => m.name), direction, pane });
}

/** Whether a folder exists on a machine (`local`: this computer), asked there; false when it doesn't answer in time. */
export async function hasFolder(folder, machine) {
  try {
    return (await exec("test", ["-d", folder], { ...(machine === LOCAL ? {} : { on: machine }), timeout: 5000 })).code === 0;
  } catch {
    return false;
  }
}

/** Waits `ms` on the window's timer. */
const sleep = (cx, ms) => new Promise((resolve) => cx.timer.after(ms, resolve));

/** The panes whose hosted terminal this window shows, so a live one isn't shown again every few seconds. */
const shownHosted = new Set();

/** When a hosted terminal first went missing from the list, so a core still syncing isn't taken for a lost one. */
const missingHosted = new Map();

/** Whether Herdr lists `address` as a live terminal yet; `cx` waits a few seconds for a new one. */
async function isLive(address, cx) {
  if (terminals().some((t) => t.address === address)) return true;
  if (!cx?.timer) return false;
  for (let i = 0; i < 30; i += 1) {
    await sleep(cx, 100);
    if (terminals().some((t) => t.address === address)) return true;
  }
  return false;
}

/** Focuses `pane` without dropping the terminal a hosted bridge shows there (`pane.focus` would). */
export function focusPane(pane) {
  const bridge = bridgeOf(shared(BRIDGES), pane);
  if (bridge?.terminal && terminals().some((t) => t.address === bridge.terminal)) {
    run("terminal.show", { terminal: bridge.terminal, pane });
    return;
  }
  run("pane.focus", { pane });
}

/** The folder a split onto `target` starts in: the bridge's, the thread's, else the pane's, when the target has it. */
async function folderFor(pane, target) {
  const source = panes().find((p) => p.pane === pane);
  const from = bridgeOf(shared(BRIDGES), pane);
  // A split of a bridge pane onto its own machine keeps its folder there; onto the machine its thread works on, the
  // thread's folder; else the pane's own folder.
  const wanted = (from?.machine === target ? from.folder : null) ?? folderOn(shared(THREADS), spaceOf(pane)?.id, target) ?? source?.cwd ?? null;
  return wanted && (await hasFolder(wanted, target)) ? wanted : null;
}

/**
 * Starts from this computer a terminal on `route`'s machine (hc), or a terminal here running `route` (ssh or any
 * command), in `folder` when it is there, and returns its address.
 */
async function startHere(route, folder) {
  const r = await hc(runArgs(route, folder));
  if (r.code !== 0) throw new Error((r.stderr || "").trim() || `hc run exited with ${r.code}`);
  const address = addressOf(r.stdout);
  if (!address) throw new Error((r.stdout || r.stderr || "").trim() || "hc run did not say where the terminal is");
  return address;
}

/** Splits `pane` right or down with a pane showing a terminal reached from this computer, a folder there when it has it. */
async function splitHosted(direction, pane, target, route, folder, cx) {
  const source = panes().find((p) => p.pane === pane);
  focusPane(pane);
  run("terminal.open", { place: direction, ...(source?.cwd ? { folder: source.cwd } : {}) });
  const opened = focused()?.pane;
  if (!opened || opened === pane) return notify({ title: `Could not split onto ${machineWords(target)}`, body: "Herdr did not open a pane.", level: "error" });
  try {
    const address = await startHere(route, folder);
    setShared(BRIDGES, remember(shared(BRIDGES), opened, target, folder, null, null, address));
    // Herdr may list a new terminal a moment later: tendHosted then shows it, so no race closes the pane.
    if (await isLive(address, cx)) {
      run("terminal.show", { terminal: address, pane: opened });
      shownHosted.add(opened);
    }
  } catch (e) {
    run("pane.close", { pane: opened });
    notify({ title: `Could not open a pane on ${machineWords(target)}`, body: e?.message ?? String(e), level: "error" });
  }
}

/**
 * Splits `pane` right or down with a terminal on `target` (a machine's name, or `local` for this computer). On the tab's
 * own machine it is Herdr's own split. Anywhere else the target is reached from this computer: from a tab on another
 * machine, the terminal starts here and the pane shows it. With no route, the form asks for one.
 */
export async function splitOnto(direction, pane, target, cx = null) {
  const origin = originOf(pane);
  const plan = splitPath(await routesConfig(), target, origin);
  if (plan.kind === "split") return run("pane.split", { direction, pane });
  // No way there yet: the form asks for one, saves it to flow.json and makes this split.
  if (plan.kind === "ask") return openMachineForm({ origin: plan.from, target, direction, pane });
  const folder = await folderFor(pane, target);
  if (plan.hosted) return splitHosted(direction, pane, target, plan.route, folder, cx);
  const source = panes().find((p) => p.pane === pane);
  const argv = routeArgv(plan.route, folder);
  focusPane(pane);
  run("terminal.open", { argv, place: direction, ...(source?.cwd ? { folder: source.cwd } : {}) });
  const opened = focused()?.pane;
  if (opened && opened !== pane) setShared(BRIDGES, remember(shared(BRIDGES), opened, target, folder, null, argv));
}

/**
 * Keeps hosted bridges true: a pane that closed ends the terminal it showed, a terminal that ended leaves the pane to
 * reconnect, and a live one is shown again in an active tab after the window restarts. The status bar calls it.
 */
export function tendHosted() {
  const live = new Set(terminals().map((t) => t.address));
  const shown = new Set(panes().map((p) => p.pane));
  if (!shown.size || !live.size) return;
  const ready = new Map(machines().map((m) => [m.name ?? null, m.layout]));
  const stored = normalize(shared(BRIDGES));
  let next = stored;
  let changed = false;
  for (const [pane, bridge] of Object.entries(stored)) {
    // A remote machine's panes aren't listed until its layout loads: leave its bridges alone until then.
    const origin = pane.includes("/") ? pane.slice(0, pane.indexOf("/")) : null;
    if (origin && ready.get(origin) !== "ready") continue;
    if (!shown.has(pane)) {
      if (bridge.terminal && live.has(bridge.terminal)) run("terminal.kill", { terminal: bridge.terminal });
      const { [pane]: _gone, ...rest } = next;
      next = rest;
      changed = true;
      shownHosted.delete(pane);
      missingHosted.delete(pane);
    } else if (!bridge.terminal) {
      continue;
    } else if (!live.has(bridge.terminal)) {
      const since = missingHosted.get(pane) ?? Date.now();
      missingHosted.set(pane, since);
      if (Date.now() - since < 10000) continue;
      const { terminal: _ended, ...rest } = bridge;
      next = { ...next, [pane]: rest };
      changed = true;
      shownHosted.delete(pane);
      missingHosted.delete(pane);
    } else {
      missingHosted.delete(pane);
    }
  }
  if (changed) setShared(BRIDGES, next);
  const active = new Set(spaces().filter((s) => s.active).flatMap((s) => (s.tabs ?? []).filter((t) => t.active).map((t) => t.id)));
  if (!active.size) return;
  const zoomed = new Set(panes().filter((p) => p.zoomed).map((p) => p.tab));
  const before = focused()?.pane ?? null;
  let moved = false;
  for (const p of panes()) {
    const bridge = next[p.pane];
    if (!active.has(p.tab) || (zoomed.has(p.tab) && !p.zoomed)) continue;
    if (!bridge?.terminal || !live.has(bridge.terminal) || shownHosted.has(p.pane)) continue;
    run("terminal.show", { terminal: bridge.terminal, pane: p.pane });
    shownHosted.add(p.pane);
    moved = true;
  }
  if (moved && before) focusPane(before);
}

/** Puts a bridge pane back on its machine: shows its terminal again, or starts the way it first got there. */
export async function reconnect(pane, cx = null) {
  const bridge = bridgeOf(shared(BRIDGES), pane);
  const shown = panes().find((p) => p.pane === pane);
  if (!bridge || !shown?.terminal) return;
  if (bridge.terminal) {
    if (terminals().some((t) => t.address === bridge.terminal)) {
      run("terminal.show", { terminal: bridge.terminal, pane });
      shownHosted.add(pane);
      return;
    }
    const route = routeFor(await routesConfig(), bridge.machine, null);
    if (!route) return notify({ title: `Could not reconnect to ${bridge.machine}`, body: `flow.json has no way for this computer to reach ${bridge.machine}.`, level: "error" });
    try {
      const address = await startHere(route, bridge.folder);
      setShared(BRIDGES, remember(shared(BRIDGES), pane, bridge.machine, bridge.folder, null, null, address));
      if (await isLive(address, cx)) {
        run("terminal.show", { terminal: address, pane });
        shownHosted.add(pane);
      }
    } catch (e) {
      notify({ title: `Could not reconnect to ${bridge.machine}`, body: e?.message ?? String(e), level: "error" });
    }
    return;
  }
  try {
    const r = await hc(["send", shown.terminal, reconnectLine(bridge)]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || `hc send exited with ${r.code}`);
  } catch (e) {
    notify({ title: `Could not reconnect to ${bridge.machine}`, body: e?.message ?? String(e), level: "error" });
  }
}
