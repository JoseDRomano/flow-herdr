// The Machines screen: this computer and the machines Herdr added over ssh, whether each answers, the folders they are
// grouped in, and the spaces that live on each. A machine's plus opens a space there, a space opens its panes, and a
// right-click moves a machine between folders.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, shared, setShared, spaces, machines, hc, settings } from "herdr";
import { tokens, TEXT, RADIUS, Icon, Button, PageHeader, openMenu, alpha } from "./ui.js";
import { FOLDERS, normalize as normalizeFolders, arrange as arrangeFolders, toggleFolder as toggleFolders, machineKey, machineOfKey } from "./folders.js";
import { openFolderName } from "./folder-name.js";
import { THREADS, split as splitThreads, kindOf } from "./threads.js";
import { listed, keys, stateOf, spacesOn } from "./machines-data.js";
import { agentStatus } from "./fleet.js";
import { statusColor } from "./agentsui.js";
import { showWork } from "./screens.js";

const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default class Machines {
  init(_props, cx) {
    this.list = [];
    this.width = 1000;
    this.load(cx);
    cx.timer.every(15000, (cx) => this.load(cx));
  }

  /** The machines' states, as `hc machine ls` has them; none when it can't say. */
  load(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) this.list = listed(JSON.parse(r.stdout));
      } catch {}
      cx.notify();
    });
  }

  render(cx) {
    const k = tokens();
    const sp = spaces();
    const threadOf = new Map(splitThreads(shared(THREADS), sp).threads.map((t) => [t.space.id, t.thread]));
    const names = keys(sp, machines(), this.list);
    const groups = normalizeFolders(shared(FOLDERS));
    const ctx = { sp, threadOf, groups };
    const others = names.length - 1;
    const rows = [];
    for (const item of arrangeFolders(groups, names.map(machineKey))) {
      if (item.kind === "machine") {
        rows.push(this.machineCard(k, machineOfKey(item.key), ctx));
        continue;
      }
      const { folder, members } = item;
      const inside = members.map(machineOfKey);
      const connected = inside.length > 0 && inside.every((m) => stateOf(m, this.list, machines()).connected);
      rows.push(this.folderHeader(k, folder, inside.length, connected));
      if (folder.folded) continue;
      if (!members.length) rows.push(h_flex().id(`machine-folder-empty-${folder.id}`).h(26).pl(10).text_size(TEXT.xs).text_color(k.dim).child("Right-click a machine to move it here"));
      rows.push(v_flex().id(`machine-folder-body-${folder.id}`).pl(10).gap(10).children(inside.map((m) => this.machineCard(k, m, ctx))));
    }
    if (names.length === 1) rows.push(this.noOthers(k));
    return v_flex()
      .id("machines")
      .size_full()
      .relative()
      .bg(k.sheet)
      .text_color(k.foreground)
      .text_size(TEXT.base)
      .on_size_change((size, cx) => {
        const w = size.width / (settings().zoom ?? 1);
        if (Math.abs(w - this.width) > 1) {
          this.width = w;
          cx.notify();
        }
      })
      .child(
        PageHeader({
          icon: "server",
          title: "Machines",
          description: `${others ? `This computer and ${many(others, "other machine")}` : "This computer"} · ${many(sp.length, "space")}`,
          narrow: this.width < 760,
          actions: [
            Button("machines-folder", { icon: "folder-plus", variant: "ghost", size: "icon", tooltip: "New folder for machines", onClick: () => openFolderName() }),
            Button("machines-add", { label: "Add machine", icon: "plus", variant: "outline", size: "sm", onClick: () => run("mod.open", { name: "machine-add" }) }),
          ],
        }),
      )
      .child(v_flex().id("machines-body").flex_1().min_h(0).overflow_y_scrollbar().p(24).gap(12).children(rows));
  }

  /** A machine's card: its name and state, what lives there, and a row per space, folded into its folder when it has one. */
  machineCard(k, m, ctx) {
    const { sp, threadOf, groups } = ctx;
    const name = m ?? "This computer";
    const st = stateOf(m, this.list, machines());
    const mine = spacesOn(sp, m);
    const threadsHere = mine.filter((s) => threadOf.has(s.id)).length;
    const key = machineKey(m);
    const holder = groups.find((g) => g.machines.includes(key));
    const menu = () =>
      openMenu(
        [
          { label: "New space there", icon: "plus", command: `folder:space|${key}` },
          "separator",
          ...groups.filter((g) => g.id !== holder?.id).map((g) => ({ label: `Move to ${g.name}`, icon: "folder-input", command: `folder:move|${g.id}|${key}` })),
          { label: "New folder with this machine…", icon: "folder-plus", command: `folder:new|${key}` },
          holder && { label: `Remove from ${holder.name}`, icon: "folder-output", command: `folder:out|${key}` },
        ],
        { width: 250 },
      );
    const body = mine.map((s) => this.spaceRow(k, s, threadOf.get(s.id)));
    if (!body.length) {
      body.push(
        st.loading
          ? h_flex().h(26).pl(22).gap(6).items_center().text_size(TEXT.xs).text_color(k.dim).child("Loading…")
          : h_flex()
              .id(`machine-empty-${m ?? "local"}`)
              .h(26)
              .pl(22)
              .gap(6)
              .items_center()
              .rounded(RADIUS.md)
              .cursor_pointer()
              .text_size(TEXT.xs)
              .text_color(k.dim)
              .hover((s2) => s2.bg(k.accent).text_color(k.foreground))
              .on_click(() => run("space.new", { machine: m ?? "" }))
              .child(Icon("plus", { size: 11 }))
              .child("New space there"),
      );
    }
    return v_flex()
      .id(`machine-${m ?? "local"}`)
      .w_full()
      .p(12)
      .gap(4)
      .rounded(RADIUS.xl)
      .border_1()
      .border_color(alpha(k.border, 0.85))
      .bg(alpha(k.muted, 0.22))
      .child(
        h_flex()
          .h(28)
          .gap(8)
          .items_center()
          .on_mouse_down("right", () => menu())
          .tooltip(`${name}  (right-click to move it into a folder)`)
          .child(Icon(m ? "container" : "terminal", { size: 14, color: k.mutedFg }))
          .child(div().text_size(TEXT.base).font_semibold().child(name))
          .child(div().size(7).flex_none().rounded(4).bg(st.connected ? k.success : k.dim).tooltip(st.connected ? "connected" : st.words))
          .when(m !== null && !st.connected, (e) => e.child(div().text_size(TEXT.xs).text_color(st.loading ? k.dim : k.warning).child(st.words)))
          .child(div().text_size(TEXT.xs).text_color(k.dim).child(`${many(mine.length, "space")}${threadsHere ? ` · ${many(threadsHere, "thread")}` : ""}`))
          .child(div().flex_1())
          .child(Button(`machine-new-${m ?? "local"}`, { icon: "plus", variant: "ghost", size: "icon-sm", tooltip: `New space on ${name}`, onClick: () => run("space.new", { machine: m ?? "" }) })),
      )
      .when(Boolean(st.why), (e) =>
        e.child(
          h_flex()
            .pl(22)
            .gap(6)
            .items_center()
            .text_size(TEXT.xs)
            .text_color(k.dim)
            .child(Icon("triangle-alert", { size: 11, color: k.warning }))
            .child(div().flex_1().min_w(0).truncate().tooltip(st.why).child(st.why)),
        ),
      )
      .child(v_flex().gap(1).children(body));
  }

  /** A space on a machine: its thread's kind or a terminal, its name, branch and status; a click shows its panes. */
  spaceRow(k, s, thread) {
    const status = s.status == null ? "idle" : agentStatus(s.status);
    return h_flex()
      .id(`machine-space-${s.id}`)
      .h(28)
      .px(8)
      .gap(8)
      .items_center()
      .rounded(RADIUS.md)
      .cursor_pointer()
      .hover((st) => st.bg(k.accent))
      .tooltip(`${s.name}${thread ? ` · ${kindOf(thread.kind)[1]}` : ""}${thread?.wait ? ` · waiting on ${thread.wait.on}` : ""}${s.branch ? ` · ${s.branch}` : ""}${s.folder ? `\n${s.folder}` : ""}`)
      .on_click(() => {
        run("space.select", { id: s.id });
        showWork();
      })
      .child(Icon(thread ? kindOf(thread.kind)[2] : "terminal", { size: 12, color: k.mutedFg }))
      .child(div().flex_shrink_1().min_w(0).truncate().font_medium().child(s.name))
      .child(div().flex_1())
      .when(Boolean(s.branch), (e) => e.child(div().max_w(200).truncate().text_size(TEXT.xs).text_color(k.dim).child(s.branch)))
      .when(Boolean(thread?.wait), (e) => e.child(Icon("hourglass", { size: 11, color: k.warning })))
      .when(status !== "idle", (e) => e.child(div().size(7).flex_none().rounded(4).bg(statusColor(k, status))));
  }

  /** A folder's header: a click folds it, a right-click renames or deletes it, and its machines follow under it. */
  folderHeader(k, folder, count, connected) {
    return h_flex()
      .id(`machine-folder-${folder.id}`)
      .h(30)
      .mt(4)
      .px(4)
      .gap(8)
      .items_center()
      .rounded(RADIUS.md)
      .cursor_pointer()
      .text_size(TEXT.sm)
      .text_color(k.mutedFg)
      .hover((st) => st.bg(k.accent).text_color(k.foreground))
      .tooltip(`${folder.name}  (click to ${folder.folded ? "open" : "fold"}, right-click for more)`)
      .on_click(() => setShared(FOLDERS, toggleFolders(shared(FOLDERS), folder.id)))
      .on_mouse_down("right", () =>
        openMenu(
          [
            { label: folder.folded ? "Open" : "Fold", icon: folder.folded ? "chevron-down" : "chevron-right", command: `folder:fold|${folder.id}` },
            { label: "Rename…", icon: "pencil", command: `folder:rename|${folder.id}` },
            "separator",
            { label: "Delete folder", icon: "trash-2", command: `folder:delete|${folder.id}` },
          ],
          { width: 200 },
        ),
      )
      .child(Icon(folder.folded ? "chevron-right" : "chevron-down", { size: 13, color: k.dim }))
      .child(Icon(folder.folded ? "folder" : "folder-open", { size: 15 }))
      .child(div().flex_shrink_1().min_w(0).truncate().font_medium().child(folder.name))
      .child(div().text_size(TEXT.xs).text_color(k.dim).child(String(count)))
      .child(div().flex_1())
      .when(count > 0, (e) => e.child(div().size(6).flex_none().rounded(3).bg(connected ? k.success : k.dim)));
  }

  /** What a setup with this computer alone says: machines come from Herdr, and Flow opens their spaces there. */
  noOthers(k) {
    return h_flex()
      .id("machines-none")
      .w_full()
      .gap(12)
      .p(14)
      .items_center()
      .rounded(RADIUS.lg)
      .border_1()
      .border_color(alpha(k.border, 0.8))
      .child(Icon("server", { size: 15, color: k.mutedFg }))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(div().text_size(TEXT.sm).font_medium().child("No other machines yet"))
          .child(div().text_size(TEXT.xs).text_color(k.mutedFg).child("Add a machine you reach over ssh, and a thread's panes can run there while its tabs stay here.")),
      )
      .child(Button("machines-none-add", { label: "Add machine", icon: "plus", variant: "outline", size: "sm", onClick: () => run("mod.open", { name: "machine-add" }) }));
  }
}
