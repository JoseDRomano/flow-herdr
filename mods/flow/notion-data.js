// Notion for Flow: the calls the Notion screen makes to Notion's hosted MCP server through cockpit's connector, and the
// pages, search results and boards it makes of each answer. `callArgs` builds the caller's call; nothing here has side
// effects.

import {
  SERVER, parseSources, shapeOf, cardsOf, columnsOf, queryArgs, failure, viewsOf, boardViewOf, pinnedItems, pinItem, pinCurrent,
  doneColumn, openColumn, isDoneColumn, shownColumns, withCards, withDone, moveInBoard, words,
} from "./board-data.js";

export {
  SERVER, viewsOf, boardViewOf, pinnedItems, pinItem, pinCurrent,
  doneColumn, openColumn, isDoneColumn, shownColumns, withCards, withDone, moveInBoard,
};

/** How much the screen reads at a time. */
export const LIMITS = { favorites: 8, recent: 20, search: 20 };

/** cockpit's command line that calls one tool of Notion's MCP server. */
export const callArgs = (tool, args = {}) => ["connector", "call", SERVER, tool, JSON.stringify(args)];

/** cockpit's command line that signs in to Notion in the browser. */
export const loginArgs = ["connector", "login", SERVER];

/** The arguments of the reads the screen makes. */
export const listArgs = (limit = LIMITS.recent) => ({ limit });
export const searchArgs = (query) => ({ query: String(query ?? "").trim(), page_size: LIMITS.search });
export const fetchArgs = (url) => ({ id: String(url ?? ""), include_file_urls: true });

/** The arguments of a database's open cards, through board-data's board shape. */
export const rowsArgs = (source, shape, done = false) => queryArgs(source, shape, done);

/** An answer as an object; `{}` for an empty one, and a thrown reason for one that is not JSON. */
export function parseAnswer(stdout, tool = "Notion") {
  const text = String(stdout ?? "").trim();
  if (!text) return {};
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    throw new Error(`${tool}: Notion's answer was not JSON`);
  }
  return answer && typeof answer === "object" ? answer : {};
}

/** A failed call's reason, and whether signing in again is the fix. */
export function errorOf(result) {
  const text = [result?.stderr, result?.stdout].map((s) => String(s ?? "").trim()).filter(Boolean).join("\n");
  const found = failure(text);
  if (found.login) return found;
  if (/(not signed in|no stored login|login required|not authenticated|reconnect)/i.test(text)) {
    return { login: true, message: "cockpit isn't signed in to Notion." };
  }
  if (/(read-only|remote cockpit|another machine)/i.test(text)) {
    return { login: false, remote: true, message: "This window shows a cockpit on another machine: connect Notion there." };
  }
  return found;
}

const text = (s) => String(s ?? "").trim();

/** A fetch answer's title, whether it arrives as a string or as rich text. */
const answerTitle = (value) => (typeof value === "string" ? value.trim() : text(value?.plain_text ?? value?.title ?? value?.name));

/** A list icon: an emoji, or null for an uploaded image and none. */
const iconOf = (icon) => {
  if (typeof icon === "string") {
    const value = icon.trim();
    return value && !value.startsWith("attachment:") ? value : null;
  }
  return icon?.emoji ?? icon?.custom_emoji?.name ?? null;
};

/** A page's cover as its URL, from the fetch answer's REST-shaped metadata. */
const coverOf = (answer) => {
  const cover = answer?.cover;
  if (typeof cover === "string") return cover.trim() || null;
  return cover?.external?.url ?? cover?.file?.url ?? null;
};

/** A fetch answer's text without the line that says what was fetched and when. */
export function stripPreamble(source) {
  return String(source ?? "").replace(/^\s*Here is the result of [^\n]*:\s*\n?/i, "");
}

/** A page's parent from the answer's `path`, dropping the page's own title when the path ends with it. */
export function parentPathOf(path, title = "") {
  const parts = (Array.isArray(path) ? path.join(" / ") : text(path))
    .split(/\s*(?:\/|›|>)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (title && parts[parts.length - 1] === title) parts.pop();
  return parts.join(" / ");
}

/** Markdown's marks out of a search result's highlight, on one line. */
export function plainMark(s) {
  return text(s)
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The lists in a search or browse answer as rows, each page or database once. */
export function listItems(answer) {
  const raw = Array.isArray(answer) ? answer : Array.isArray(answer?.results) ? answer.results : [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const url = text(item?.url);
    const id = text(item?.id);
    const key = url || id;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      id: id || null,
      url: url || null,
      title: (typeof item?.title === "string" ? item.title.trim() : "") || "(untitled)",
      type: item?.type === "database" || item?.type === "data_source" ? "database" : "page",
      icon: iconOf(item?.icon),
      path: text(item?.path),
      highlight: plainMark(item?.highlight).slice(0, 240),
    });
  }
  return out;
}

/** A page's properties, as the fetch answer writes them. */
export function propertiesOf(source) {
  const found = /<properties>\s*([\s\S]*?)\s*<\/properties>/i.exec(String(source ?? ""));
  if (!found) return {};
  try {
    const value = JSON.parse(found[1]);
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** A page's title: its title property, else the first plain text property. */
export function titleOf(source, fallback = "Untitled") {
  const props = propertiesOf(source);
  for (const key of ["title", "Name", "name"]) {
    if (typeof props[key] === "string" && props[key].trim()) return props[key].trim();
  }
  const first = Object.entries(props).find(([key, value]) => typeof value === "string" && value.trim() && !/^https?:\/\//i.test(value) && !key.includes(":"));
  return first ? first[1].trim() : fallback;
}

/** An attribute of a tag's text. */
function attribute(attrs, name) {
  const found = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i").exec(String(attrs ?? ""));
  return found ? decode(found[1]) : "";
}

/** A page's or database's icon, as an emoji; an inline database's icon is not the page's. */
function iconIn(source) {
  const tag = /<(page|database)\b([^>]*)>/i.exec(String(source ?? ""));
  const icon = tag && iconOf(attribute(tag[2], "icon"));
  if (icon) return icon;
  const metadata = /<iconMetadata>\s*(\{[\s\S]*?\})\s*<\/iconMetadata>/i.exec(String(source ?? ""));
  if (metadata) {
    try {
      const value = JSON.parse(metadata[1]);
      if (value?.type === "emoji" && value.emoji) return String(value.emoji);
    } catch {}
  }
  return null;
}

/** The page's or database's URL, from its first tag. */
function urlIn(source) {
  const page = /<page\b([^>]*)>/i.exec(String(source ?? ""));
  if (page) return attribute(page[1], "url");
  const database = /<database\b([^>]*)>/i.exec(String(source ?? ""));
  return database ? attribute(database[1], "url") : "";
}

/** The name of the page or database this one sits under, when the answer says. */
export function parentOf(source) {
  const s = String(source ?? "");
  const dataSource = /<parent-data-source\b[^>]*\bname="([^"]*)"/i.exec(s);
  if (dataSource?.[1]) return decode(dataSource[1]);
  const parent = /<parent-page\b[^>]*\btitle="([^"]*)"/i.exec(s);
  if (parent?.[1]) return decode(parent[1]);
  const ancestor = /<ancestor-2-(?:page|database)\b[^>]*\b(?:title|name)="([^"]*)"/i.exec(s);
  return ancestor?.[1] ? decode(ancestor[1]) : "";
}

/** The database's name: the fetch answer's title line, else its source's name. */
export function databaseTitle(source, sources = []) {
  const named = /The title of this (?:Database|Data Source) is:\s*([^\n<]+)/i.exec(String(source ?? ""));
  if (named?.[1]) return named[1].trim();
  const tag = /<database\b[^>]*>([\s\S]*?)<\/database>/i.exec(String(source ?? ""));
  const inner = tag && stripTags(tag[1]).trim().split("\n")[0].trim();
  return inner || sources[0]?.name || "Untitled database";
}

/** A fetch answer as a page or a database: its title, icon, parent, URL and content or data sources. */
export function viewOf(answer) {
  const source = stripPreamble(String(answer?.text ?? ""));
  const type = text(answer?.metadata?.type);
  const references = answer?.metadata?.references ?? answer?.references ?? null;
  const views = viewsOf(source);
  const boardView = boardViewOf(views);
  const sources = parseSources(source)
    .filter((s) => s.url)
    .map((s) => ({ ...s, shape: shapeOf(s.schema, boardView) }));
  const first = /^\s*<(page|database)\b/i.exec(source)?.[1]?.toLowerCase() ?? "";
  const database = type === "database" || type === "data_source" || (type !== "page" && first === "database");
  const title = answerTitle(answer?.title) || (database ? databaseTitle(source, sources) : titleOf(source));
  const url = text(answer?.url) || urlIn(source);
  if (database) {
    return {
      kind: "database",
      title,
      icon: iconOf(answer?.icon) ?? iconIn(source),
      parent: parentPathOf(answer?.path, title) || parentOf(source),
      url,
      cover: coverOf(answer),
      truncated: Boolean(answer?.truncated),
      unknownCount: Number(answer?.unknown_block_count) || 0,
      sources,
      views,
      boardView,
      markdown: "",
    };
  }
  const content = bodyOf(source, type, url);
  const blocks = content ? blocksOf(content) : [];
  const properties = pagePropertiesOf(source).filter((p) => !(p.values.length === 1 && p.values[0] === title));
  return {
    kind: "page",
    title,
    icon: iconOf(answer?.icon) ?? iconIn(source),
    parent: parentPathOf(answer?.path, title) || parentOf(source),
    url,
    cover: coverOf(answer),
    truncated: Boolean(answer?.truncated),
    unknownCount: Number(answer?.unknown_block_count) || 0,
    markdown: content ? markdownOf(blocks.filter((b) => b.kind === "markdown").map((b) => b.text).join("\n\n"), { references }) : "",
    blocks,
    references: references ?? null,
    properties,
    parentSource: parentSourceOf(source),
    sources: [],
  };
}

/** The data source a page in a database sits in, from its fetch answer. */
export function parentSourceOf(source) {
  const found = /<parent-data-source(?:-schema)?\b[^>]*\burl="(collection:\/\/[0-9a-f-]+)"/i.exec(String(source ?? ""));
  return found ? found[1] : null;
}

/** Notion's content split around the databases it embeds, as Markdown blocks and database blocks in order. */
export function blocksOf(content) {
  const protectedCode = protectCode(content);
  const source = protectedCode.text;
  const out = [];
  let last = 0;
  for (const found of source.matchAll(/<database\b([^>]*)>([\s\S]*?)<\/database>/gi)) {
    const attrs = found[1];
    const url = attribute(attrs, "url");
    const dataSource = attribute(attrs, "data-source-url").replace(/^\{\{|\}\}$/g, "");
    if (!url && !dataSource) continue;
    const before = source.slice(last, found.index);
    if (before.trim()) out.push({ kind: "markdown", text: before });
    out.push({
      kind: "database",
      url: url || null,
      source: dataSource || null,
      title: blockLabel(attrs, found[2], "Database"),
      icon: attribute(attrs, "icon") || null,
    });
    last = found.index + found[0].length;
  }
  const tail = source.slice(last);
  if (tail.trim()) out.push({ kind: "markdown", text: tail });
  if (!out.length) return [{ kind: "markdown", text: protectedCode.restore(source) }];
  for (const block of out) if (block.kind === "markdown") block.text = protectedCode.restore(block.text);
  return out;
}

/** A page's properties as rows of `{ name, values }`, without the answer's own links and ids. */
export function pagePropertiesOf(source) {
  const props = propertiesOf(source);
  const out = [];
  for (const [name, value] of Object.entries(props)) {
    if (["url", "title", "id", "createdTime"].includes(name) || name.includes(":") || value === null || value === undefined || value === "") continue;
    let values = words(value).filter((v) => v && v !== "[object Object]");
    if (!Array.isArray(value) && typeof value === "object") {
      const one = value?.name ?? value?.title ?? value?.plain_text ?? null;
      values = one ? [String(one)] : [];
    }
    if (values.length) out.push({ name, values });
  }
  return out;
}

/** The body inside a fetch answer's `<content>`. */
export function contentOf(source) {
  const found = /<content>([\s\S]*?)<\/content>/i.exec(String(source ?? ""));
  return found ? found[1] : "";
}

/** A page's body with the wrapper's own properties, icon and ancestors taken out, code left alone. */
function pageBodyOf(source) {
  const protectedCode = protectCode(source);
  const body = protectedCode.text
    .replace(/<properties>[\s\S]*?<\/properties>/gi, "")
    .replace(/<iconMetadata>[\s\S]*?<\/iconMetadata>/gi, "")
    .replace(/<ancestor-path>[\s\S]*?<\/ancestor-path>/gi, "")
    .replace(/<parent-(?:page|data-source)\b[^>]*\/>/gi, "")
    .replace(/<cover>[\s\S]*?<\/cover>/gi, "")
    .trim();
  return protectedCode.restore(body);
}

/**
 * A page's body from a fetch answer: the `<content>` of an older wrapped answer, the inside of its `<page>` when it
 * carries no `<content>`, or the whole Markdown of an answer that has no wrapper. Empty for a page with no body.
 */
export function bodyOf(source, type = "", url = "") {
  const s = stripPreamble(source);
  const wrapped = contentOf(s);
  if (wrapped) return wrapped;
  const kind = text(type).toLowerCase();
  if (kind === "database" || kind === "data_source") return "";
  const root = /^\s*<page\b([^>]*)>([\s\S]*?)<\/page>/i.exec(s);
  const own = root && ((url && attribute(root[1], "url") === url) || /<properties\b|<ancestor-path\b/i.test(root[2]));
  if (own) return pageBodyOf(root[2]);
  return pageBodyOf(s);
}

/** Whether a link names a Notion page, database or data source Flow can read itself. */
export function notionLink(url) {
  const value = text(url);
  if (/^collection:\/\/[0-9a-f-]+$/i.test(value)) return true;
  const host = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1]?.toLowerCase() ?? "";
  const id = value.replace(/-/g, "");
  return /(^|\.)notion\.(so|com|site)$/.test(host) && /[0-9a-f]{32}(?:[?#]|$)/i.test(id);
}

/** Whether the page list shows, from the shared state's `sidebar` field. */
export const sidebarOpen = (value) => value?.sidebar !== false;

/** The shared state with the page list shown (`on`) or hidden. */
export const withSidebar = (value, on) => ({ ...(value && typeof value === "object" ? value : {}), sidebar: Boolean(on) });

/** A database's board from its view and a rows answer: null without a status or select property. */
export function boardOf(view, answer) {
  const source = (view?.sources ?? []).find((s) => s.shape) ?? null;
  if (!source) return null;
  const rows = Array.isArray(answer) ? answer : Array.isArray(answer?.results) ? answer.results : [];
  const cards = cardsOf(rows, source.shape);
  return {
    source,
    shape: source.shape,
    cards,
    columns: columnsOf(source.shape, cards),
    count: cards.length,
    hasMore: Boolean(answer?.has_more),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Notion's tagged text → Markdown

const ENTITIES = [
  ["&nbsp;", " "],
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&#39;", "'"],
  ["&amp;", "&"],
];

function decode(value) {
  let out = String(value ?? "");
  for (const [from, to] of ENTITIES) out = out.split(from).join(to);
  out = out.replace(/&#(\d+);/g, (m, n) => {
    const code = Number(n);
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
  return out.replace(/&#x([0-9a-f]+);/gi, (m, n) => {
    const code = Number.parseInt(n, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

const stripTags = (value) => String(value ?? "").replace(/<[^>]*>/g, "");

/** The text inside a tag, with its inline markup and entities read. */
function inline(value) {
  let out = String(value ?? "");
  out = out.replace(/<br\s*\/?>/gi, "\n");
  out = out.replace(/<\s*\/?\s*(?:b|strong)\s*>/gi, "**");
  out = out.replace(/<\s*\/?\s*(?:i|em)\s*>/gi, "*");
  out = out.replace(/<\s*\/?\s*(?:s|strike|del)\s*>/gi, "~~");
  out = out.replace(/<code\b[^>]*>/gi, "`").replace(/<\/code>/gi, "`");
  out = out.replace(/<[^>]+>/g, "");
  return decode(out);
}

/** A Notion link: the label on its URL, and the label alone without one. */
function linkOf(attrs, label, fallback) {
  const url = attribute(attrs, "url");
  const words = inline(label).replace(/\s+/g, " ").trim() || fallback;
  if (!url) return words;
  return `[${words.replace(/([\\\[\]])/g, "\\$1")}](${url})`;
}

/** A page or database block's label, without the data source tags Notion puts inside an inline database. */
function blockLabel(attrs, body, fallback) {
  const named = attribute(attrs, "title");
  if (named) return named;
  const plain = String(body ?? "")
    .replace(/<data-source\b[\s\S]*?<\/data-source>/gi, "")
    .replace(/<data-source-state>[\s\S]*?<\/data-source-state>/gi, "");
  return inline(plain).split("\n").map((line) => line.trim()).filter(Boolean)[0] || fallback;
}

/** An HTML table as bullets, one per row: the header's cells label them when the table has a header row. */
function tableOf(attrs, body) {
  const rows = [...String(body ?? "").matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => inline(cell[1]).replace(/\s+/g, " ").trim()),
  );
  if (!rows.length) return "";
  const header = /header-row\s*=\s*"true"/i.test(attrs) ? rows.shift() : null;
  if (!rows.length && header) {
    const cells = header.map((cell) => cell.replace(/[*_~`]/g, "").trim()).filter(Boolean);
    return cells.length ? `\n\n- ${cells.join(" · ")}\n\n` : "";
  }
  const lines = rows
    .map((cells) => {
      const parts = cells
        .map((cell, i) => {
          const head = (header?.[i] ?? "").replace(/[*_~`]/g, "").trim();
          if (!cell) return head ? `**${head}:**` : "";
          return head ? `**${head}:** ${cell}` : cell;
        })
        .filter(Boolean);
      return parts.length ? `- ${parts.join(" · ")}` : "";
    })
    .filter(Boolean);
  return lines.length ? `\n\n${lines.join("\n")}\n\n` : "";
}

/** A callout as a blockquote, every line quoted. */
const quoteOf = (body) =>
  String(body ?? "")
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");

/** The signs Notion's media tags wear in Flow, so an image or a file reads as what it is. */
const MEDIA = { image: "🖼", audio: "🎧", video: "🎬", file: "📎", pdf: "📄", bookmark: "🔖", embed: "🔗" };

/** A file reference as the signed URL a fetch answer brought, when it has one. */
const signedUrl = (url, references) => {
  const value = String(url ?? "").trim();
  const refs = references && typeof references === "object" ? references : {};
  return refs[value] ? String(refs[value]) : value;
};

/** A media tag as a link a person can open, with its caption. */
function mediaOf(tag, url, caption, references) {
  const src = signedUrl(url, references);
  const words = inline(caption).replace(/\s+/g, " ").trim();
  const label = `${MEDIA[tag] ?? "🔗"} ${words || tag[0].toUpperCase() + tag.slice(1)}`.replace(/([\\\[\]])/g, "\\$1");
  if (/^https?:\/\//i.test(src)) return `\n\n[${label}](${src})\n\n`;
  return `\n\n_${label}_\n\n`;
}

/** A link to an image as a link a person can open. */
function imageOf(caption, url, references) {
  const src = signedUrl(url, references);
  const words = inline(caption).replace(/\s+/g, " ").trim() || "Image";
  const label = `🖼 ${words}`.replace(/([\\\[\]])/g, "\\$1");
  return /^https?:\/\//i.test(src) ? `[${label}](${src})` : `_${label}_`;
}

/** A date mention as its day, or its range. */
function dateOf(attrs) {
  const start = attribute(attrs, "start");
  const end = attribute(attrs, "end");
  return start && end && end !== start ? `${start} → ${end}` : start || "Date";
}

/** A generic Notion mention as a link, a person's name or plain words. */
function mentionOf(attrs, label) {
  const url = attribute(attrs, "url");
  const type = attribute(attrs, "type");
  const fallback = type === "database" ? "Database" : type === "page" ? "Page" : type === "user" ? "Someone" : "Mention";
  const words = inline(label).replace(/\s+/g, " ").trim() || fallback;
  if (/^https?:\/\//i.test(url)) return `[${words.replace(/([\\\[\]])/g, "\\$1")}](${url})`;
  if (/^user:\/\//i.test(url)) return `**${words}**`;
  return words;
}

/** A toggle as a bold title and its body quoted, since Markdown has no fold of its own. */
function toggleOf(inner, references) {
  const found = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(inner);
  const label = found ? inline(found[1]).replace(/\s+/g, " ").trim() : "";
  const rest = found ? inner.slice(found.index + found[0].length) : inner;
  const body = markdownOf(rest, { references });
  const head = `**▸ ${label || "Toggle"}**`;
  return `\n\n${head}\n\n${body ? `${quoteOf(body)}\n\n` : ""}`;
}

/** A toggle heading's title and children, written as a toggle. */
function toggleBlockOf(attrs, inner, references) {
  const lines = String(inner ?? "").split("\n");
  const label = inline(lines.shift() ?? "").replace(/\s+/g, " ").trim();
  const body = markdownOf(lines.join("\n"), { references });
  const head = attribute(attrs, "heading") ? `**${label || "Toggle"}**` : `**▸ ${label || "Toggle"}**`;
  return `\n\n${head}\n\n${body ? `${quoteOf(body)}\n\n` : ""}`;
}

/** Fenced code out of the way while Notion's tags are turned into Markdown, so code stays literal. */
function protectCode(source) {
  const blocks = [];
  const text = String(source ?? "").replace(/(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2(?=\n|$)/g, (m, lead) => {
    blocks.push(m);
    return `${lead}\u0000${blocks.length - 1}\u0000`;
  });
  return { text, restore: (out) => out.replace(/\u0000(\d+)\u0000/g, (_m, i) => blocks[Number(i)] ?? "") };
}

/** Removes Notion's block colour and toggle attributes from the ends of lines, leaving fenced code alone. */
function stripBlockAttrs(source) {
  let fenced = null;
  return String(source ?? "")
    .split("\n")
    .map((line) => {
      const fence = /^\s*(`{3,}|~{3,})/.exec(line);
      if (fenced) {
        if (fence && fence[1][0] === fenced[0] && fence[1].length >= fenced.length) fenced = null;
        return line;
      }
      if (fence) {
        fenced = fence[1];
        return line;
      }
      return line.replace(/[ \t]*\{[^{}\n]*\b(?:color|toggle)\s*=[^{}\n]*\}[ \t]*$/, "");
    })
    .join("\n");
}

/** Notion's content as Markdown: headings, lists, code and quotes as they arrive, its tags turned into Markdown. */
export function markdownOf(source, { references = null } = {}) {
  const protectedCode = protectCode(source);
  let out = protectedCode.text;
  out = out.replace(/<!--[\s\S]*?-->/g, "");
  out = out.replace(/<unknown\b[^>]*\/?>/gi, "");
  out = out.replace(/<empty-block\s*\/?>/gi, "");
  out = out.replace(/<table[-_]of[-_]contents\b[^>]*\/>/gi, "");
  out = out.replace(/<custom-block\b[^>]*\/>/gi, "_Custom block_");
  out = out.replace(/<details\b([^>]*)>([\s\S]*?)<\/details>/gi, (_m, _attrs, inner) => toggleOf(inner, references));
  out = out.replace(/<toggle\b([^>]*)>([\s\S]*?)<\/toggle>/gi, (_m, attrs, inner) => toggleBlockOf(attrs, inner, references));
  out = out.replace(/<quote\b([^>]*)>([\s\S]*?)<\/quote>/gi, (_m, _attrs, inner) => `\n\n${quoteOf(markdownOf(inner, { references }))}\n\n`);
  out = out.replace(/<callout\b([^>]*)>([\s\S]*?)<\/callout>/gi, (_m, attrs, inner) => {
    const icon = attribute(attrs, "icon");
    const body = markdownOf(inner, { references });
    const lines = body.split("\n");
    if (icon && lines.length && lines[0].trim()) lines[0] = `${icon} ${lines[0]}`;
    return `\n\n${quoteOf(lines.join("\n"))}\n\n`;
  });
  out = out.replace(/<(image|audio|video|file|pdf|bookmark|embed)\b([^>]*)\/>/gi, (_m, tag, attrs) => mediaOf(tag, attribute(attrs, "url") || attribute(attrs, "src") || attribute(attrs, "source"), "", references));
  out = out.replace(/<(image|audio|video|file|pdf|bookmark|embed)\b([^>]*)>([\s\S]*?)<\/\1>/gi, (_m, tag, attrs, inner) => mediaOf(tag, attribute(attrs, "url") || attribute(attrs, "src") || attribute(attrs, "source"), inner, references));
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_m, caption, url) => imageOf(caption, url, references));
  out = out.replace(/<mention-(page|database|agent)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mention-\1>)/gi, (_m, _kind, attrs, label) => linkOf(attrs, label, "Page"));
  out = out.replace(/<mention-data-source\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mention-data-source>)/gi, (_m, _attrs, label) => inline(label).replace(/\s+/g, " ").trim() || "Data source");
  out = out.replace(/<mention-user\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mention-user>)/gi, (_m, _attrs, label) => `**${inline(label).replace(/\s+/g, " ").trim() || "Someone"}**`);
  out = out.replace(/<(?:mention-)?date\b([^>]*)\/>/gi, (_m, attrs) => dateOf(attrs));
  out = out.replace(/<mention\b([^>]*?)>([\s\S]*?)<\/mention>/gi, (_m, attrs, label) => mentionOf(attrs, label));
  out = out.replace(/<mention\b([^>]*?)\/>/gi, (_m, attrs) => mentionOf(attrs, ""));
  out = out.replace(/<(page|folder)\b([^>]*)\/>/gi, (_m, _tag, attrs) => linkOf(attrs, "", _tag === "folder" ? "Folder" : "Page"));
  out = out.replace(/<database\b([^>]*)\/>/gi, (_m, attrs) => linkOf(attrs, "", "Database"));
  out = out.replace(/<(page|folder)\b([^>]*)>([\s\S]*?)<\/\1>/gi, (_m, _tag, attrs, inner) => `\n\n${linkOf(attrs, inner, _tag === "folder" ? "Folder" : "Page")}\n\n`);
  out = out.replace(/<database\b([^>]*)>([\s\S]*?)<\/database>/gi, (_m, attrs, inner) => `\n\n${linkOf(attrs, blockLabel(attrs, inner, "Database"), "Database")}\n\n`);
  out = out.replace(/<table\b([^>]*)>([\s\S]*?)<\/table>/gi, (_m, attrs, inner) => tableOf(attrs, inner));
  out = out.replace(/<columns\b[^>]*>/gi, "").replace(/<\/columns>/gi, "");
  out = out.replace(/<column\b[^>]*>/gi, "\n\n").replace(/<\/column>/gi, "\n\n");
  out = out.replace(/<todo\b([^>]*)>([\s\S]*?)<\/todo>/gi, (_m, attrs, inner) => `- [${/checked\s*=\s*"true"/i.test(attrs) ? "x" : " "}] ${inline(inner).trim()}`);
  out = out.replace(/<equation\b[^>]*>([\s\S]*?)<\/equation>/gi, (_m, inner) => `\`${inline(inner).trim()}\``);
  out = out.replace(/<link-preview\b([^>]*)\/>/gi, (_m, attrs) => linkOf(attrs, "", "Link"));
  out = out.replace(/<p\b[^>]*\/>/gi, "\n\n").replace(/<p\b[^>]*>/gi, "\n\n").replace(/<\/p>/gi, "\n\n");
  out = out.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner) => {
    const items = [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m, i) => `${i + 1}. ${inline(m[1]).trim()}`).filter((line) => !/^\d+\.\s*$/.test(line));
    return items.length ? `\n${items.join("\n")}\n` : "";
  });
  out = out.replace(/<li\b[^>]*>/gi, "\n- ").replace(/<\/li>/gi, "").replace(/<\s*\/?\s*ul\b[^>]*>/gi, "\n\n");
  out = stripBlockAttrs(out);
  out = inline(out);
  out = out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return protectedCode.restore(out);
}
