// The hub's install and config.json as the window reads them, for the few options a mod acts on by itself. It imports
// nothing of the hub's, so a link handler loads it without it.

import { appHome, readTextFile } from "herdr";

// The hub's own install contract: its install file, its config folder and the file name inside it. These stay cockpit's.
export const INSTALL_FILE = "cockpit.json";
export const CONFIG_DIR = ".config/cockpit";
export const CONFIG_FILE = "config.json";

/** The config.json the hub reads for an install whose HOME is `home`. */
export const configPath = (home) => `${home}/${CONFIG_DIR}/${CONFIG_FILE}`;

/** Where the hub lives, as its installer wrote it: {bin, home, cache, env, machine?}, or null. */
export async function installOf() {
  try {
    return JSON.parse((await readTextFile(`${appHome()}/${INSTALL_FILE}`)) ?? "null");
  } catch {
    return null;
  }
}

/** config.json as the hub reads it: the cache's copy first, else the one in ~/.config/cockpit; null when neither reads. */
export async function readConfig(install) {
  const where = install ?? (await installOf());
  if (!where || where.machine) return null;
  for (const path of [where.cache && `${where.cache}/${CONFIG_FILE}`, where.home && configPath(where.home)].filter(Boolean)) {
    try {
      const config = JSON.parse((await readTextFile(path)) ?? "null");
      if (config) return config;
    } catch {}
  }
  return null;
}

/** The value at a dotted key of a config, or `fallback` when it holds none. */
export function optionOf(config, key, fallback) {
  const value = key.split(".").reduce((node, part) => (node && typeof node === "object" ? node[part] : undefined), config);
  return value === undefined || value === null ? fallback : value;
}

let cached = { config: null, at: 0 };

/** An option as last read, read again at most every 10 s; `fallback` until a read says otherwise. */
export function option(key, fallback) {
  if (Date.now() - cached.at > 10_000) {
    cached.at = Date.now();
    readConfig().then((config) => (cached = { config, at: cached.at }), () => {});
  }
  return optionOf(cached.config, key, fallback);
}
