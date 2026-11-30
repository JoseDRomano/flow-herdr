// The dialog that opens a thread: its kind (fix, feature or bug), its title, the machine it works on and the folder
// there, typed or picked from a list of that machine's folders. The thread is a Herdr space on that machine, in that
// folder, so Herdr pastes clipboard images and drops files onto it there. Opened on a thread (`edit`), it changes that
// thread's kind, name and folder instead; its machine stays. Enter opens or saves it, Esc cancels.

import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, Popup } from "gpui-base";
import { props, closeOverlay, openOverlay, exec, home, pickFolder, spaces, focused, machines, shared, setShared, run } from "herdr";
import { tokens, TEXT, RADIUS, alpha, Button, Spinner, Icon, Kbd } from "./ui.js";
import { LOCAL, machineWords } from "./bridge.js";
import { stateOf } from "./machines-data.js";
import { listMachines, routesConfig } from "./termmenu.js";
import { THREADS, KINDS, kindOf, mainMachine, folderPath, problem, spaceArgs, begin, edit, threadFolder, normalize as threadsOf, targetChoices, LIST_SCRIPT, parseListing, childOf, parentOf } from "./threads.js";

/** Opens the dialog for a new thread, on `kind` when given, or on the thread of the space `edit` to change it. */
export function openThreadForm({ kind = "fix", edit = null } = {}) {
  openOverlay({ mod: "flow", kind: "dialog", modal: true, width: 560, props: { app: "thread-form", kind, ...(edit ? { edit } : {}) } });
}

/** `exec`'s options to run on a machine key (`local`: this computer). */
const on = (machine) => (machine === LOCAL ? {} : { on: machine });

/** How many folders the list draws; more than that, typing a path narrows it. */
const LISTED = 300;

/** How long the list waits after a keystroke in the folder field before it follows the path typed, ms. */
const FOLLOW_MS = 450;

/** The label column of the machine row, px. */
const LABEL = 58;

/** The machine trigger's height, px; the list hangs under it. */
const MACHINE_H = 32;

/** How tall the machine list grows before it scrolls, px. */
const LIST_H = 186;

export default class ThreadForm {
  init(_props, cx) {
    const p = props() ?? {};
    this.kind = KINDS.some(([k]) => k === p.kind) ? p.kind : "fix";
    this.main = null;
    this.config = {};
    this.machines = [];
    this.target = LOCAL;
    // The machine dropdown: whether it is open, the row the keys are on, and the trigger's width, so the list matches it.
    this.machineOpen = false;
    this.machineAt = 0;
    this.machineWidth = 0;
    // The folder the dialog filled in itself, cleared when the machine changes.
    this.filled = null;
    this.loading = true;
    this.busy = false;
    this.error = "";
    // The folders of the machine picked: the folder listed, its folders, and whether a listing is on its way.
    this.list = { path: null, folders: [], loading: false, error: "" };
    this.listSeq = 0;
    this.typedSeq = 0;
    // The path the list put in the field itself, which the field's change doesn't list again.
    this.navigating = null;
    this.title = InputState.new({ placeholder: "Name the work, like “Login loops on SSO”" });
    this.folder = InputState.new({ placeholder: "Default folder, or a path like ~/src" });
    for (const input of [this.title, this.folder]) input.on("submit", (_e, cx) => this.save(cx));
    // The field with the keyboard, whose border rings; the kind switch's measured track; and the one settle the dialog makes.
    this.focused = null;
    this.kindWidth = 0;
    this.enter = false;
    for (const input of [this.title, this.folder]) {
      input.on("focus", (_e, cx) => {
        this.focused = input;
        cx?.notify?.();
      });
      input.on("blur", (_e, cx) => {
        if (this.focused === input) this.focused = null;
        cx?.notify?.();
      });
    }
    // The thread being changed: its space's id, and the folder it had, which saving leaves alone when it is unchanged.
    const space = p.edit ? spaces().find((s) => s.id === p.edit) : null;
    const thread = space ? threadsOf(shared(THREADS)).threads[space.id] : null;
    this.editing = p.edit ? { id: p.edit, found: Boolean(thread), folder: threadFolder(thread) ?? "" } : null;
    if (thread) {
      this.kind = thread.kind;
      this.title.set_value(space.name || thread.title);
      this.target = thread.where ? thread.where.machine : (space.machine ?? LOCAL);
      this.navigating = this.editing.folder;
      this.folder.set_value(this.editing.folder);
    } else if (this.editing) this.error = "That thread isn't open any more.";
    this.title.on("change", (_e, cx) => {
      this.error = "";
      cx.notify();
    });
    // A path typed in the folder field: the list follows it once the typing pauses.
    this.folder.on("change", (_e, cx) => {
      this.error = "";
      if (this.list.error) this.list = { ...this.list, error: "" };
      cx.notify();
      const typed = this.folder.value().trim();
      if (this.loading || typed === this.navigating || typed === this.list.path) return;
      this.navigating = null;
      const at = ++this.typedSeq;
      cx.timer.after(FOLLOW_MS, (later) => {
        if (at === this.typedSeq) this.browse(later ?? cx, this.folder.value().trim() || null);
      });
    });
    this.handle = cx.focus_handle();
    this.title.focus();
    cx.timer.after(80, () => this.title.focus());
    cx.timer.after(30, () => {
      this.enter = true;
      cx.notify();
    });
    cx.spawn(async (cx) => {
      this.config = await routesConfig();
      this.main = mainMachine(this.config);
      if (this.editing) {
        this.loading = false;
        if (this.editing.found) this.browse(cx, this.folder.value().trim() || null);
        else cx.notify();
        return;
      }
      this.target = this.mainKey();
      this.machines = await listMachines();
      this.loading = false;
      // The focused terminal's folder, when it is on the main machine, is likely where the work is.
      const f = focused();
      const there = f && spaces().find((s) => s.id === f.space);
      if (f?.cwd && there && (there.machine ?? null) === this.main && !this.folder.value()) {
        this.navigating = f.cwd;
        this.folder.set_value(f.cwd);
        this.filled = f.cwd;
      }
      this.browse(cx, this.folder.value().trim() || null);
    });
  }

  /**
   * Lists the folders of `path` (null: the home folder) on the machine picked. A path that isn't a folder there keeps
   * the list where it was and says so; an answer that comes after a newer ask is dropped.
   */
  browse(cx, path = null) {
    const seq = ++this.listSeq;
    const target = this.target;
    this.list = { ...this.list, loading: true, error: "" };
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", LIST_SCRIPT, "sh", path ?? ""], { ...on(target), timeout: 8000 }).catch((e) => ({ code: -1, stdout: "", stderr: e?.message ?? String(e) }));
      if (seq !== this.listSeq) return;
      const got = r.code === 0 ? parseListing(r.stdout) : null;
      if (got) this.list = { ...got, loading: false, error: "" };
      else if (r.code === 3 && path) this.list = { ...this.list, loading: false, error: `${path} isn't a folder on ${machineWords(target)}.` };
      else {
        const why = (r.stderr || "").trim();
        this.list = { path: null, folders: [], loading: false, error: `Couldn't list the folders on ${machineWords(target)}${why ? `: ${why}` : "."} Type the folder instead.` };
      }
      cx.notify();
    });
  }

  /** Opens a folder in the list and puts it in the field. */
  go(cx, path) {
    this.navigating = path;
    this.filled = null;
    this.folder.set_value(path);
    this.folder.focus();
    this.browse(cx, path);
  }

  /** The main machine as a machine key: its name, or `local` for this computer. */
  mainKey() {
    return this.main ?? LOCAL;
  }

  /** Whether the thread works on a machine other than the main one. */
  away() {
    return this.target !== this.mainKey();
  }

  close() {
    closeOverlay(props()?.overlay);
  }

  ready() {
    return !this.loading && !this.busy && (!this.editing || this.editing.found) && Boolean(this.title.value().trim()) && !this.folderMissing();
  }

  /** The machines to offer, the main first, each with whether it answers: only those can be picked. */
  machineRows() {
    const ready = machines() ?? [];
    return targetChoices(this.main, this.machines.map((m) => m.name)).map(([key, label]) => {
      if (key === LOCAL) return { key, label, online: true, words: "" };
      const st = stateOf(key, this.machines, ready);
      return { key, label, online: st.connected, words: st.connected ? "" : st.words };
    });
  }

  /** Opens or closes the machine dropdown; opened, the keys start on the machine in use. */
  toggleMachines(cx) {
    if (this.machineOpen) return this.closeMachines(cx);
    this.machineOpen = true;
    const at = this.machineRows().findIndex((r) => r.key === this.target);
    this.machineAt = Math.max(0, at);
    // The keys go to the list, not the title field, so Enter picks instead of opening the thread.
    this.handle.focus();
    cx.notify();
  }

  /** Closes the machine list, the trigger's chevron turning back. */
  closeMachines(cx) {
    if (!this.machineOpen) return;
    this.machineOpen = false;
    cx.notify();
  }

  /** Picks a machine from the dropdown, when it answers; one that doesn't is only read. */
  pickMachine(row, cx) {
    if (!row.online) return;
    this.closeMachines(cx);
    this.pick(row.key, cx);
  }

  pick(target, cx) {
    if (target === this.target) return (this.focused ?? this.title).focus();
    const was = this.focused;
    this.target = target;
    // A folder filled in for the main machine is likely not there on another one.
    if (this.filled && this.folder.value() === this.filled) {
      this.navigating = "";
      this.folder.set_value("");
    }
    this.filled = null;
    this.error = "";
    this.list = { path: null, folders: [], loading: false, error: "" };
    this.browse(cx, this.folder.value().trim() || null);
    (was ?? this.title).focus();
  }

  save(cx) {
    if (!this.ready()) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await (this.editing ? this.change() : this.open());
      } catch (e) {
        this.error = e?.message ?? String(e);
      }
      this.busy = false;
      cx.notify();
    });
  }

  /** The home folder on the thread's machine, for a folder typed from it. */
  async homeThere() {
    if (this.target === LOCAL) return home();
    const r = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: this.target, timeout: 8000 }).catch((e) => ({ code: -1, stderr: e?.message ?? String(e) }));
    if (r.code !== 0 || !r.stdout?.trim()) throw new Error(`Couldn't ask ${this.target} for its home folder: ${(r.stderr || "").trim() || `exit ${r.code}`}`);
    return r.stdout.trim();
  }

  /** The form's kind, title and folder (a full path), checked: the folder must be one on the thread's machine. */
  async checked() {
    const typed = this.folder.value().trim();
    const folder = typed && !typed.startsWith("/") ? folderPath(typed, await this.homeThere()) : typed;
    const title = this.title.value().trim();
    const wrong = problem({ kind: this.kind, title, folder });
    if (wrong) throw new Error(wrong);
    if (folder && folder !== this.editing?.folder) {
      // `test -d` says 1 for a folder that isn't there; a machine this computer can't ask is left to Herdr.
      const r = await exec("test", ["-d", folder], { ...on(this.target), timeout: 8000 }).catch(() => ({ code: -1 }));
      if (r.code === 1) throw new Error(`${folder} isn't a folder on ${machineWords(this.target)}.`);
    }
    return { kind: this.kind, title, folder };
  }

  /** Saves the thread being changed: its kind and folder in the threads, its name as its space's. */
  async change() {
    const { kind, title, folder } = await this.checked();
    const space = spaces().find((s) => s.id === this.editing.id);
    if (!space) throw new Error("That thread isn't open any more.");
    setShared(THREADS, edit(shared(THREADS), space.id, { kind, title, folder }));
    if (title !== space.name) run("space.rename", { id: space.id, name: title });
    this.close();
  }

  async open() {
    const { title, folder } = await this.checked();
    const where = this.away() ? { machine: this.target, folder: folder || null } : null;
    const machine = this.target === LOCAL ? null : this.target;
    const before = spaces().map((s) => s.id);
    setShared(THREADS, begin(shared(THREADS), { kind: this.kind, title, machine, before, where }));
    run("space.new", spaceArgs({ title, folder, machine }));
    this.close();
  }

  /** Picks a folder in the system's dialog: only on this computer, where the dialog looks. */
  choose(cx) {
    cx.spawn(async (cx) => {
      const picked = await pickFolder({ prompt: "Where the thread starts" });
      if (picked) this.go(cx, picked);
      cx.notify();
    });
  }

  /** A folder as a person reads it: this computer's home folder as `~`. */
  shortPath(path) {
    if (!path) return "";
    const here = this.target === LOCAL ? home() : null;
    return here && (path === here || path.startsWith(`${here}/`)) ? `~${path.slice(here.length)}` : path;
  }

  /** A path as crumbs, each [label, path], this computer's home folder as `~`; the middle folds away when deep. */
  crumbs(path) {
    if (!path) return [];
    const here = this.target === LOCAL ? home() : null;
    const inside = here && (path === here || path.startsWith(`${here}/`));
    const rest = (inside ? path.slice(here.length) : path).split("/").filter(Boolean);
    const out = inside ? [["~", here]] : [["/", "/"]];
    let at = inside ? here : "";
    for (const part of rest) {
      at = at === "/" ? `/${part}` : at ? `${at}/${part}` : `/${part}`;
      out.push([part, at]);
    }
    return out.length > 5 ? [out[0], ["…", null], ...out.slice(-3)] : out;
  }

  /** What the folder field's mark says: the folder exists, it doesn't, or nothing while it is being read. */
  folderMark(k) {
    const typed = this.folder.value().trim();
    if (this.loading || !typed || this.list.loading) return null;
    if (this.list.error) {
      return div().id("thread-form-folder-mark").flex_none().tooltip(this.list.error).child(Icon("circle-x", { size: 14, color: k.destructive }));
    }
    const resolved = typed.startsWith("/") ? typed : this.target === LOCAL ? folderPath(typed, home()) : null;
    if (resolved && this.list.path === resolved) {
      return div().id("thread-form-folder-mark").flex_none().tooltip("This folder exists.").child(Icon("circle-check", { size: 14, color: k.success }));
    }
    return null;
  }

  /** Whether the list said the folder typed isn't one on this machine; the thread's own folder may be gone, and stay. */
  folderMissing() {
    const typed = this.folder.value().trim();
    if (!typed || typed === this.editing?.folder) return false;
    if (!this.list.error || this.list.loading || !this.list.error.includes("isn't a folder")) return false;
    const resolved = typed.startsWith("/") ? typed : this.target === LOCAL ? folderPath(typed, home()) : null;
    return !resolved || this.list.path !== resolved;
  }

  /** Why the folder typed can't be listed, in a few words, or null while it can. */
  folderProblem() {
    const typed = this.folder.value().trim();
    if (!typed || typed === this.editing?.folder) return null;
    if (!this.list.error || this.list.loading) return null;
    const resolved = typed.startsWith("/") ? typed : this.target === LOCAL ? folderPath(typed, home()) : null;
    if (!resolved || this.list.path === resolved) return null;
    return this.folderMissing() ? "That folder isn't there." : "Couldn't read that folder.";
  }

  /** The footer's line: what the dialog still wants, or what opening the thread does once it has everything. */
  footerNote() {
    if (!this.title.value().trim()) return this.editing ? "Name it to save." : "Give it a title to open it.";
    if (this.editing) return this.folder.value().trim() ? "New splits start here." : "Empty: splits start where the pane is.";
    const folder = this.folder.value().trim();
    if (this.away()) return folder ? `A new space on ${machineWords(this.target)}; files land there.` : `A new space on ${machineWords(this.target)}.`;
    return folder ? "A new space here; panes can split anywhere." : "A new space here, in its default folder.";
  }

  /** A text field that rings while it has the keyboard; the title's is taller, and the folder's carries its mark. */
  field(k, state, { height = 32, size = TEXT.base, hero = false, leading = null, trailing = null } = {}) {
    const focused = this.focused === state;
    let el = h_flex()
      .h(height)
      .px(hero ? 12 : 10)
      .gap(8)
      .flex_1()
      .min_w(0)
      .items_center()
      .rounded(RADIUS.md)
      .border_1()
      .border_color(focused ? k.ring : k.input)
      .bg(k.background)
      .when(focused, (e) => e.shadow_sm())
      .when(Boolean(leading), (e) => e.child(leading))
      .child(Input.new(state).flex_1().min_w(0).h_full().text_size(size).text_color(k.foreground).when(hero, (i) => i.font_medium()));
    if (trailing) el = el.child(trailing);
    return el;
  }

  /** The dialog's head: the kind's tile, the thread it will be, and the way out. */
  header(k) {
    const [, kindLabel, kindIcon] = kindOf(this.kind);
    const line = this.loading ? "Reading this machine's folders…" : `${kindLabel} on ${machineWords(this.target)}`;
    return h_flex()
      .gap(12)
      .items_center()
      .child(
        h_flex()
          .size(34)
          .flex_none()
          .rounded(RADIUS.lg)
          .border_1()
          .border_color(alpha(k.ring, 0.32))
          .bg(alpha(k.ring, 0.14))
          .items_center()
          .justify_center()
          .child(Icon(kindIcon, { size: 16, color: k.ring })),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(div().truncate().text_size(TEXT.lg).font_semibold().text_color(k.foreground).child(this.editing ? "Edit thread" : "New thread"))
          .child(
            h_flex()
              .gap(6)
              .min_w(0)
              .items_center()
              .text_size(TEXT.sm)
              .text_color(k.mutedFg)
              .when(this.loading, (e) => e.child(Spinner({ size: 11, color: k.mutedFg })))
              .child(div().flex_1().min_w(0).truncate().child(line)),
          ),
      )
      .child(Kbd("esc"));
  }

  /** Fix, feature or bug: one track, the picked third raised and sliding between the three. */
  kindRow(k) {
    const seg = this.kindWidth / KINDS.length;
    const index = Math.max(0, KINDS.findIndex(([value]) => value === this.kind));
    const pick = (value, cx) => {
      if (value === this.kind) return (this.focused ?? this.title).focus();
      const was = this.focused;
      this.kind = value;
      this.error = "";
      cx.notify();
      (was ?? this.title).focus();
    };
    return h_flex()
      .id("thread-form-kind")
      .h(36)
      .p(3)
      .rounded(RADIUS.lg)
      .bg(k.muted)
      .child(
        h_flex()
          .id("thread-form-kind-track")
          .relative()
          .flex_1()
          .min_w(0)
          .h_full()
          .on_size_change((size, cx) => {
            const width = size?.width ?? 0;
            if (width <= 0 || Math.abs(width - this.kindWidth) <= 0.5) return;
            this.kindWidth = width;
            cx?.notify?.();
          })
          .when(this.kindWidth > 0, (e) =>
            e.child(
              div()
                .id("thread-form-kind-slider")
                .absolute()
                .top(0)
                .left(index * seg)
                .w(seg)
                .h_full()
                .rounded(RADIUS.md)
                .bg(k.background)
                .shadow_sm()
                .spring("left", { response: 260, damping: 1 })
                .transition("width", { duration: 180, easing: "ease-out" }),
            ),
          )
          .children(
            KINDS.map(([value, label, icon]) => {
              const on = value === this.kind;
              return h_flex()
                .id(`thread-form-kind-${value}`)
                .flex_1()
                .h_full()
                .gap(6)
                .items_center()
                .justify_center()
                .rounded(RADIUS.md)
                .text_size(TEXT.sm)
                .font_medium()
                .text_color(on ? k.foreground : k.mutedFg)
                .cursor_pointer()
                .hover((s) => s.text_color(k.foreground))
                .on_click((_e, cx) => pick(value, cx))
                .child(Icon(icon, { size: 14 }))
                .child(label);
            }),
          ),
      );
  }

  /** The machine and folder it starts in, then the folders of the one listed, open to a click. */
  where(k) {
    const rows = this.loading ? [] : this.machineRows();
    const pickable = rows.length > 1 && !this.editing;
    return v_flex()
      .gap(8)
      .when(pickable, (e) => e.child(this.machineField(k, rows)))
      .child(
        h_flex()
          .items_center()
          .gap(10)
          .child(this.field(k, this.folder, { leading: Icon("folder", { size: 13, color: k.mutedFg }), trailing: this.folderMark(k) }))
          .when(!this.loading && this.target === LOCAL, (e) =>
            e.child(Button("thread-form-choose", { label: "Choose…", icon: "folder-open", variant: "outline", onClick: (_e, cx) => this.choose(cx) })),
          ),
      )
      .child(this.browser(k));
  }

  /** The machine as a dropdown: the one in use, with the list hung under it in a layer of its own. */
  machineField(k, rows) {
    const picked = rows.find((r) => r.key === this.target) ?? rows[0];
    const open = this.machineOpen;
    const off = !picked.online && Boolean(picked.words);
    const trigger = h_flex()
      .id("thread-form-machine")
      .h(MACHINE_H)
      .px(10)
      .gap(8)
      .flex_1()
      .min_w(0)
      .items_center()
      .rounded(RADIUS.md)
      .border_1()
      .border_color(open ? k.ring : k.input)
      .bg(k.background)
      .cursor_pointer()
      .hover((s) => s.bg(k.accent))
      .on_click((_e, cx) => this.toggleMachines(cx))
      .on_size_change((size, cx) => {
        const width = size?.width ?? 0;
        if (width <= 0 || Math.abs(width - this.machineWidth) <= 0.5) return;
        this.machineWidth = width;
        cx?.notify?.();
      })
      .child(div().size(6).flex_none().rounded_full().bg(picked.online ? k.success : k.dim))
      .child(div().min_w(0).truncate().text_size(TEXT.sm).font_medium().text_color(k.foreground).child(picked.key === LOCAL ? "This computer" : picked.key))
      .when(off, (e) => e.child(div().flex_none().text_size(TEXT.xs).text_color(k.dim).child(picked.words)))
      .child(div().flex_1())
      .child(Icon(open ? "chevron-up" : "chevron-down", { size: 14, color: k.mutedFg }));
    return h_flex()
      .items_center()
      .gap(10)
      .child(div().w(LABEL).flex_none().text_size(TEXT.xs).text_color(k.mutedFg).child("Machine"))
      .child(
        Popup.new("thread-form-machine-popup", trigger)
          .flex_1()
          .min_w(0)
          .anchor("top_left")
          .when(open, (el) => el.content(this.machineList(k, rows))),
      );
  }

  /** The machines, floating under the trigger: a row each, the ones that answer pickable, the rest only read. */
  machineList(k, rows) {
    const row = (r, i) => {
      const on = r.key === this.target;
      const hot = i === this.machineAt && r.online;
      return h_flex()
        .id(`thread-form-machine-${r.key}`)
        .h(30)
        .px(8)
        .gap(8)
        .flex_none()
        .items_center()
        .rounded(RADIUS.sm)
        .text_size(TEXT.sm)
        .text_color(r.online ? k.foreground : k.dim)
        .when(r.online, (e) => e.cursor_pointer().hover((s) => s.bg(k.accent)))
        .when(hot, (e) => e.bg(k.accent))
        .when(!r.online, (e) => e.tooltip(`${r.key} is offline${r.words ? ` (${r.words})` : ""}: it can't open a thread now.`).cursor_default())
        .on_click((_e, cx) => this.pickMachine(r, cx))
        .child(div().size(6).flex_none().rounded_full().bg(r.online ? k.success : k.dim))
        .child(div().flex_1().min_w(0).truncate().child(r.label))
        .when(!r.online && Boolean(r.words), (e) => e.child(div().flex_none().text_size(TEXT.xs).text_color(k.dim).child(r.words)))
        .when(on, (e) => e.child(Icon("check", { size: 13, color: k.mutedFg })));
    };
    return v_flex()
      .id("thread-form-machines")
      .when(this.machineWidth > 0, (e) => e.w(this.machineWidth))
      .h(Math.min(rows.length * 30 + (rows.length - 1) + 8, LIST_H))
      .p(4)
      .gap(1)
      .overflow_y_scrollbar()
      .rounded(RADIUS.lg)
      .border_1()
      .border_color(k.border)
      // A floating surface stays opaque in a look whose cards are glass: the folder list behind it must not show through.
      .bg(k.popover)
      .shadow_lg()
      .children(rows.map(row));
  }

  /** The folders of the machine picked: a breadcrumb of where the list is, Up, then a row per folder. */
  browser(k) {
    const l = this.list;
    const busy = this.loading || l.loading;
    const parent = !this.loading && l.path ? parentOf(l.path) : null;
    const up = parent && parent !== l.path ? parent : null;
    const shown = l.folders.slice(0, LISTED);
    const note = (text, color = k.dim) => div().px(8).py(6).text_size(TEXT.xs).text_color(color).child(text);
    const crumbs = this.crumbs(l.path);
    const trail = crumbs.flatMap(([label, at], i) => {
      const last = i === crumbs.length - 1;
      const crumb = h_flex()
        .id(`thread-form-crumb-${i}`)
        .flex_none()
        .h_full()
        .max_w(last ? 240 : 110)
        .items_center()
        .px(4)
        .rounded(RADIUS.sm)
        .text_size(TEXT.xs)
        .text_color(last ? k.foreground : k.mutedFg)
        .when(Boolean(at) && !last, (e) => e.cursor_pointer().hover((s) => s.bg(k.accent).text_color(k.foreground)).on_click((_e, cx) => this.go(cx, at)))
        .child(div().min_w(0).truncate().child(label));
      return i > 0 ? [Icon("chevron-right", { size: 10, color: k.dim }), crumb] : [crumb];
    });
    const row = (name) =>
      h_flex()
        .id(`thread-form-folder-${name}`)
        .h(28)
        .px(8)
        .gap(9)
        .flex_none()
        .items_center()
        .rounded(RADIUS.md)
        .cursor_pointer()
        .text_size(TEXT.sm)
        .text_color(k.foreground)
        .hover((st) => st.bg(k.accent))
        .on_click((_e, cx) => this.go(cx, childOf(l.path, name)))
        .child(Icon("folder", { size: 13, color: k.mutedFg }))
        .child(div().flex_1().min_w(0).truncate().child(name))
        .child(Icon("chevron-right", { size: 12, color: k.dim }));
    return v_flex()
      .rounded(RADIUS.md)
      .border_1()
      .border_color(k.border)
      .bg(k.background)
      .overflow_hidden()
      .child(
        h_flex()
          .h(34)
          .pl(8)
          .pr(4)
          .gap(6)
          .items_center()
          .border_b_1()
          .border_color(k.border)
          .child(Icon("folder-open", { size: 13, color: k.mutedFg }))
          .when(crumbs.length > 0, (e) => e.child(h_flex().flex_1().min_w(0).h_full().items_center().gap(1).children(trail)))
          .when(crumbs.length === 0, (e) => e.child(div().flex_1().text_size(TEXT.xs).text_color(k.mutedFg).child(busy ? "Reading…" : "No folder listed")))
          .when(busy && l.folders.length > 0, (e) => e.child(Spinner({ size: 12, color: k.mutedFg })))
          .when(Boolean(up), (e) =>
            e.child(Button("thread-form-up", { icon: "arrow-up", variant: "ghost", size: "icon-sm", tooltip: `Up to ${this.shortPath(up)}`, onClick: (_e, cx) => this.go(cx, up) })),
          ),
      )
      .child(
        v_flex()
          .id("thread-form-folders")
          .h(176)
          .p(4)
          .overflow_y_scrollbar()
          .when(busy && shown.length === 0, (e) =>
            e.child(
              v_flex()
                .h_full()
                .gap(8)
                .items_center()
                .justify_center()
                .child(Spinner({ size: 14, color: k.mutedFg }))
                .child(div().text_size(TEXT.xs).text_color(k.dim).child("Reading the folders…")),
            ),
          )
          .when(!busy && Boolean(l.error) && shown.length === 0, (e) =>
            e.child(
              v_flex()
                .h_full()
                .px(16)
                .gap(6)
                .items_center()
                .justify_center()
                .child(Icon("folder", { size: 22, color: k.dim }))
                .child(div().text_center().text_size(TEXT.sm).text_color(k.destructive).child(l.error))
                .child(div().text_center().text_size(TEXT.xs).text_color(k.dim).child("Pick a folder above, or type another path.")),
            ),
          )
          .when(Boolean(l.error) && shown.length > 0, (e) => e.child(note(l.error, k.destructive)))
          .when(!busy && !l.error && Boolean(l.path) && shown.length === 0, (e) => e.child(note("No folders here.")))
          .children(shown.map(row))
          .when(l.folders.length > shown.length, (e) => e.child(note(`${l.folders.length - shown.length} more: type a path to narrow it.`))),
      );
  }

  /** What went wrong, as a tinted line above the footer. */
  errorRow(k) {
    return h_flex()
      .id("thread-form-error")
      .px(10)
      .py(8)
      .gap(8)
      .items_start()
      .rounded(RADIUS.md)
      .bg(alpha(k.destructive, 0.12))
      .text_size(TEXT.sm)
      .text_color(k.destructive)
      .child(Icon("circle-x", { size: 14, color: k.destructive }))
      .child(div().flex_1().min_w(0).whitespace_normal().child(this.error));
  }

  /**
   * A key, from the window or `flow.key:` (tests): true when the dialog used it. Esc closes the machine dropdown first,
   * then the dialog; the arrows move through the machines and Enter picks one.
   */
  key(e, cx) {
    const key = e.keystroke ?? e.key;
    if (this.machineOpen) {
      const rows = this.machineRows();
      if (e.key === "escape") {
        this.closeMachines(cx);
        this.title.focus();
        return true;
      }
      if (e.key === "down" || e.key === "up") {
        const step = e.key === "down" ? 1 : -1;
        let at = this.machineAt;
        for (let n = 0; n < rows.length; n += 1) {
          at = (at + step + rows.length) % rows.length;
          if (rows[at]?.online) break;
        }
        this.machineAt = at;
        cx.notify();
        return true;
      }
      if (key === "enter" || key === "return") {
        const row = rows[this.machineAt];
        if (row?.online) this.pickMachine(row, cx);
        return true;
      }
    }
    if (e.key === "escape") {
      this.close();
      return true;
    }
    if (key === "cmd-enter" || key === "ctrl-enter") {
      this.save(cx);
      return true;
    }
    return false;
  }

  render() {
    const k = tokens();
    const problem = this.folderProblem();
    const body = v_flex()
      .id("thread-form-body")
      .relative()
      .p(20)
      .gap(16)
      .opacity(this.enter ? 1 : 0)
      .top(this.enter ? 0 : 8)
      .transition("opacity", { duration: 180, easing: "ease-out" })
      .transition("top", { duration: 260, easing: "ease-out" })
      .child(this.header(k))
      .child(v_flex().gap(10).child(this.field(k, this.title, { height: 46, size: 16, hero: true })).child(this.kindRow(k)))
      .child(this.where(k))
      .when(Boolean(this.error), (e) => e.child(this.errorRow(k)));
    return v_flex()
      .id("thread-form")
      .w_full()
      .relative()
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (this.key(e, cx)) cx.stop_propagation();
      })
      .text_color(k.foreground)
      .rounded(RADIUS.xl)
      .bg(k.popover)
      .child(body)
      .child(
        h_flex()
          .id("thread-form-foot")
          .relative()
          .px(20)
          .py(12)
          .gap(12)
          .items_center()
          .border_t_1()
          .border_color(k.border)
          .opacity(this.enter ? 1 : 0)
          .top(this.enter ? 0 : 6)
          .transition("opacity", { duration: 220, delay: 60, easing: "ease-out" })
          .transition("top", { duration: 260, delay: 60, easing: "ease-out" })
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .gap(8)
              .items_center()
              .when(this.busy, (e) => e.child(Spinner({ size: 13, color: k.mutedFg })))
              .when(Boolean(problem) && !this.busy, (e) => e.child(Icon("circle-x", { size: 12, color: k.destructive })))
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(TEXT.xs)
                  .text_color(problem && !this.busy ? k.destructive : k.mutedFg)
                  .child(this.busy ? (this.editing ? "Saving…" : "Opening…") : problem ?? this.footerNote()),
              ),
          )
          .child(Button("thread-form-cancel", { label: "Cancel", variant: "ghost", onClick: () => this.close() }))
          .child(Button("thread-form-save", { label: this.editing ? "Save" : "Open thread", kbd: "↵", disabled: !this.ready(), onClick: (_e, cx) => this.save(cx) })),
      )
      // The machine list floats in its own layer; a press anywhere else in the dialog puts it away.
      .when(this.machineOpen, (e) =>
        e.child(div().id("thread-form-machine-veil").absolute().inset_0().on_click((_event, cx) => this.closeMachines(cx))),
      );
  }
}
