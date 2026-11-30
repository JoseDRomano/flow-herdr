# Flow

A Herdr app layout for watching every coding agent you run and answering the ones waiting for you. It has one bar
across the top for your tabs, search and the bell, a sidebar under it with your quotas, what needs you and every agent
and space, and soft borderless cards floating on a sky, in three layouts that differ only in their look: Flow, Mist
and Daylight, each in light and dark.

![Flow](preview.png)

Flow's mod is ported from the Herdr app mod of [cockpit](https://github.com/quaresc/cockpit) by quaresc (MIT). Flow
has its own names (the `flow` mod, the `flow` layout, `flow.*` commands), so it installs **beside**
cockpit's layout and a cockpit update never overwrites it.

## What it needs

Flow draws what cockpit's hub knows: agents, PRs, CI, tickets, runbooks, meetings and mail. Install cockpit first and
keep it installed:

```sh
curl -fsSL https://raw.githubusercontent.com/quaresc/cockpit/main/install.sh | sh
cockpit setup
```

In Claude Code, `/plugin install cockpit --marketplace quaresc/cockpit` then `/cockpit:setup` does the same. Without
cockpit, Flow's Home shows how to install it. You also need macOS (Linux should work but is untested), the Herdr app and
`jq`.

## Install

```sh
git clone https://github.com/JoseDRomano/flow-herdr.git
cd flow-herdr
sh scripts/install.sh --switch
```

The installer links this checkout's `layouts/flow*`, `mods/flow/` and `themes/flow*` into the Herdr app home
(`~/.config/herdr-app`, or `HERDR_APP_HOME`), so an edit here shows in the window within a second. It merges the
`layout:flow` section of `keys.json` into yours, and any key you bound there yourself stays
yours. `--copy` copies the files instead of linking them, and `--switch` shows the Flow layout once it's installed.
`⌘⇧L` switches layouts at any time.

`sh scripts/install.sh --uninstall` removes Flow's files and key sections and leaves cockpit's own alone.

## Layouts

- **Flow** (`flow`): one 52px bar across the window (Herdr's brand and search, your tabs as pills, the bell), the
  sidebar under it on the left, the center as borderless cards with a 16px radius, the side panel (Show, Review,
  Runbook, Files, Changes, the side browser) on the right, and the status bar across the bottom, in Geist and Geist
  Mono. Behind them is a sky: a gradient from the theme's `chrome` at the top to its `canvas` at the bottom, with no
  bands of its own for the bar, the sidebar or the status bar.

## Looks

Flow comes as three layouts with the same blocks and keys, each opening in its own look, light and dark. Switch with
`⌘⇧L`, in Settings → Look, or in Flow settings → Look:

- **Flow** (`flow`, themes `flow` and `flow-light`): Flow's own teal.
- **Mist** (`flow-mist`, themes `flow-mist` and `flow-mist-light`): cool lavender greys and a periwinkle accent, with
  the sky lit from above. Peach marks an agent that needs you.
- **Daylight** (`flow-daylight`, themes `flow-daylight` and `flow-daylight-light`): the window's sky follows your
  agents. It's night (or a clear blue day in light) while they work, and a dawn rises from the bottom edge while one
  waits on you. Flow swaps in the dawn twins (`flow-daylight-dawn`, `flow-daylight-light-dawn`) by itself and back once
  nothing waits; the terminals keep their colours through the swap. Cards and panes are frosted glass over the sky,
  terminals included, amber is kept for what needs you, and Home opens on how many agents need you as one big numeral,
  under a greeting in Instrument Serif. Its top bar is Flow's own: the brand over the sidebar and the space's tabs in
  one pill, with Files, Changes and the bell at the right.

`layouts/flow-mist.json` and `layouts/flow-daylight.json` are written from `layouts/flow.json`, with the changes
`scripts/looks.json` gives each look, and their key sections from `layout:flow`, by `python3 scripts/looks.py`.

## Settings

**Flow settings** (from the palette, or the entry at the foot of the sidebar) is built around Flow's window, not
cockpit's whole config:

- **Flow**: a drawing of the window, what is open, what needs you, and the keys worth knowing.
- **Look**: Flow, Mist and Daylight, each in light and dark, with its own colours and a switch.
- **Agents**: who new work starts, how agents are named, the 7-day pace, and the agents this machine runs.
- **Work**: threads, queued prompts and CI, notifications, briefs and recaps, and the apps and browser beside an agent.
- **Data**: GitLab, GitHub and CI, how often each source is read, and the connectors only `config.json` holds.
- **Health**: cockpit's checks, the fixes it can run, and the getting-started list.
- **Advanced**: the cockpit options Flow's own screens do not act on (Start work, cockpit Chat, and anything a later
  cockpit brings), still saved in `~/.config/cockpit/config.json` as you change them.

Every option is in exactly one tab. The rail groups the tabs, says what the open one is doing under its name, counts
what needs a look or is new, and keeps the window's health and the 1–7 keys at its foot.

## Threads

A thread is a fix, a feature or a bug you're working on. Open one with `⌘N`, the **+** next to Threads in the
sidebar, or **New thread…** in the palette: pick its kind, give it a title, the machine it works on and the folder
there. Under the folder field, the dialog lists that machine's folders, from its home or the path you typed: click one
to open it and fill it in, **Up** to go back. You can also type `/full/path`, `~/path`, or a path in that machine's
home such as `src/scope`. Each thread is a Herdr space named
after it, on the machine it works on (the **main machine** unless you pick another), and you open its tabs and panes
there. Any of its panes can still split onto any other machine (see below), so one thread holds the shells of all the
machines the work touches.

A thread on another machine is a Herdr space on that machine, opened in the folder you gave. Its terminals are that
machine's own, so Herdr does there what it does for any remote space: `⌃V` or `⌘V` with an image copied puts the image
on that machine and pastes its path, so an agent there gets it, and dropped files are copied there too. In that
thread, **Split right on…** and **Split down on…** list its machine first, and a split onto it starts in the thread's
folder there. The sidebar shows the machine beside the thread's name.

The main machine is this computer unless `flow.json` in the Herdr home names another one:

```json
{ "main": "acme-dev" }
```

The sidebar lists the active threads in place of spaces, as cards: the kind's icon, the title, the kind, the machine it works on,
how many panes it has open and how long ago it started, then what its agents are doing (need you, working, done). A
card is one thing to click: it shows the thread, a drag moves it and a double-click renames it; the terminals inside
aren't listed. Right-click one to change its kind, rename it, mark it resolved, turn it back into a plain space (**Not a
thread**) or close it.

When a thread is waiting on something outside Flow, park it with the hourglass on its card or **Waiting on…** in its
menu. Say what it waits on — a review, CI, a deploy, a reply — and pick a check-back: 30 minutes, an hour, three hours,
tomorrow at 9, or none. The thread keeps its space and panes but moves under **Waiting**, with its reason, how long it
has waited and its reminder. **Resume** (▶ on the row, or in its menu) puts it back among the active threads; opening it
does not. A check-back sends one quiet toast, and the row keeps its alarm until you resume it or change the reminder. An
agent that needs you still shows on a waiting row.

When the work is done, mark the thread **resolved** with the ✓ on its card (or **Mark resolved…** in its menu). It asks
once, then closes the thread's panes and their terminals and moves it to **Resolved**, folded under the threads, where a
right-click takes it off the list. Spaces that aren't threads stay under **Other spaces**, folded until you open them; a
space that lives on another machine shows a container and that machine's name in place of its branch.

## Machines

**Machines** (`⌘⌥9`, in the palette, or its server in the sidebar's app strip) lists this computer and the machines you
added in Herdr: whether each answers or why it doesn't, its folders, and the spaces that live there. A **+** starts a
space on that machine, a click on a space shows its panes, and the folder icon makes a folder to group machines in. A
right-click on a machine moves it between folders (a *Scope* folder holding scope and scope-dev, say); a right-click on
a folder renames or deletes it, and a click folds it. **Add machine** opens Herdr's own dialog, the same one at the
sidebar's foot.

These are the machines a thread can work on and a pane can split onto: see below.

## Panes on other machines

Right-click a terminal, then **Split right on…** or **Split down on…**, or use the server button in a pane's header, to
open a pane on another machine in the same tab. Herdr runs a tab's panes on the tab's own machine, so the new pane is a
terminal there that shows the other machine's shell (a bridge pane). How it gets there depends on where the tab lives:

- **A tab on this computer** uses `hc run --on <machine>`: every machine you added in Settings → Machines works.
- **A tab on another machine** reaches the target from this computer too, never from the tab's machine: Flow starts
  the terminal from here (`hc`, or this computer's route in `flow.json`) and shows it in the new pane. A split from
  `acme-dev` onto `acme-build` connects this computer to `acme-build`, so `acme-dev` needs no way there.

Routes live in `flow.json` in the Herdr home (`~/.config/herdr-app/flow.json`), keyed by the machine to reach, then by
the machine the route starts from (`local` is this computer, `*` any machine without a rule of its own). Splits use
this computer's route (`local`, else `*`):

```json
{
  "routes": {
    "acme-build": { "local": { "ssh": "build.acme.example", "jump": "bastion.acme.example" } },
    "acme-db": { "local": { "argv": ["fly", "ssh", "console", "-a", "acme-db"] } }
  }
}
```

| Route | Where it runs |
| --- | --- |
| `"hc"`, `"hc:<name>"` | `hc run --on <machine>`, the default (by another name with `:<name>`) |
| `"ssh"`, `"ssh:<destination>"` | `ssh -t <destination>`, the machine's name by default (a Host of this computer's `~/.ssh/config` works) |
| `{"ssh": "<destination>", "jump": "<host>", "options": [...]}` | `ssh -t -J <host> <options> <destination>` |
| `{"argv": [...]}` | that command; `{folder}` stands for the folder to start in |

The pane starts in the same folder on the other machine when that folder exists there. Flow reads the file on each
split, so a change applies at once. A bridge pane whose machine or terminal went away offers **Reconnect to <machine>**
in its right-click menu, and reconnects the way it first got there.

A bridge pane reached by `hc` shows a terminal on the other machine, so images paste as they do in a thread there. One
reached by ssh or a command of its own is a terminal here running that command, so it sees this computer's clipboard
instead.

## GitLab

**Connect GitLab**, in Flow settings → Data or the palette, points cockpit's hub at GitLab.com or your company's own
server. Pick the kind, give a self-hosted server's address (a page of it pasted whole works too), and choose what to
read: merge requests (always), pipelines and issues. Flow then:

1. checks the server answers and has GitLab's MCP server (`https://<server>/api/v4/mcp`, GitLab 18.6 or later with the
   MCP server and OAuth dynamic client registration turned on by an administrator), and says why when it doesn't: a
   VPN, a certificate this Mac doesn't trust, or an older GitLab;
2. saves the server as `servers.GitLab` in `~/.config/cockpit/config.json`;
3. signs in through your browser (`cockpit connector login GitLab`), so it reads GitLab as the account you use there;
4. has your default agent map GitLab's tools for each part (`cockpit connector map code|ci|tickets GitLab`), a minute
   or two each, since the tools differ between GitLab versions;
5. reads your open merge requests once to show it works.

Pipelines replace GitHub's checks as cockpit's CI source, and issues replace your tickets connector; the dialog says so
before you connect. **Manage** in the same card connects again or disconnects.

The **GitLab screen** (`⌘⌥1`, **GitLab** in the palette, or its tanuki in the sidebar's app strip) reads that server
whole, straight through the connector:
your contribution activity and to-dos, merge requests (yours, waiting on your review, and merged) with the state of the
pipeline on their branch, pipelines per project, the issues assigned to you in your groups (every open one when none
is), and your projects. `1`–`5` switch tabs, `j`/`k` move, `⏎` opens the row in GitLab, `/` filters, `p` opens the
project menu, `r` reads again, and `m` has the row's menu. The project menu in the top bar narrows every tab — and the
reads behind it — to one project; **All projects** brings the rest back. It only reads and opens pages: it never
merges, retries or comments.

## Notion

The **Notion screen** (`⌘⌥2`, **Notion** in the palette, or its mark in the sidebar's app strip) reads Notion through
cockpit's connector and Notion's hosted MCP server (`https://mcp.notion.com/mcp`), as the Notion account cockpit is
signed in with. It lists your pinned pages and databases, favourites and recent pages, searches the workspace, and
draws a page whole: its icon and title, its properties, and its content as Notion writes it — headings, lists and
to-dos, callouts, toggles, tables, code, columns, media and the pages it links to. A link to another Notion page opens
it in Flow, not in the browser, and `esc` (or **Back**) returns to the page it came from. A database becomes its own
kanban: its board view decides the columns (its status or select property) and the properties each card shows, and a
page's inline databases are drawn in place, inside the page, so a project page shows its board where the board lives.

A board is a working board, not a picture. Drag a card to another column, use the arrows that appear on it, or pick a
column from its right-click menu. `a`, the board's **New task**, or a column's `+` adds a card; `d` shows and hides done
cards; `p` pins the page or database, so the screen opens on it next time. `j`/`k` move the page list, a click opens a
card's page in Flow, `⏎` opens the page or database in Notion, `/` searches, `s` (or the button beside the search)
hides and shows the page list — Flow remembers the choice — `r` reads again, and `esc` goes back. Moving and creating
cards are the only writes: page content and properties stay read-only here.

Sign in the first time from the screen's **Sign in to Notion** button, or with
`cockpit connector login https://mcp.notion.com/mcp`: cockpit keeps the login, so the screen and your agents share it.
Only workspace members can connect, and the screen shows what that account can see.

## What stays cockpit's

- The **hub and the `cockpit` binary**. Flow reads `cockpit.json` in the Herdr home to find them, runs `cockpit`
  commands (doctor, notify, hub start) and shows the installed cockpit's version in its settings. It never checks
  for or installs cockpit updates: run `cockpit update` yourself when you want one.
- What the **hub drives in the window by itself** still names cockpit's mod and layout. `cockpit focus <app>` from a
  shell switches the window to cockpit's layout. An agent's `show` tool opens its pane with cockpit's mod. A Start
  work that opens a chat runs cockpit's command. Notification clicks don't do any of this: Flow shows the row itself.

## Develop

```sh
node --experimental-vm-modules --test tests/*.test.mjs      # the mod's tests
for f in mods/flow/*.js; do node --input-type=module --check < "$f" || echo "$f"; done
shellcheck -S warning scripts/*.sh
python3 scripts/preview.py                                 # layouts/flow.svg and the Look tab's pictures
```

`scripts/sandbox.sh` opens a separate Herdr window on cockpit's acme demo world with Flow in it. It needs a cockpit
checkout beside this one (`COCKPIT_REPO`, default `../cockpit-herdr`) for the demo data, and the installed `cockpit`
binary for the hub (`COCKPIT_BIN`). See the top of the script for its commands. `AGENTS.md` has the rules for working
on Flow.

MIT, see `LICENSE` and `THIRD_PARTY_NOTICES.md`.
