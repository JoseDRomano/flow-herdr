// The dialog that parks a thread: what it waits on, and when to be reminded. The thread keeps its space and panes; the
// sidebar lists it under Waiting until it is resumed. Opened on a parked thread it changes that wait, and offers Resume.

import { div } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { props, closeOverlay, openOverlay, spaces, shared, setShared } from "herdr";
import { tokens, TEXT, RADIUS, alpha, Button, Chip, Icon, TextField } from "./ui.js";
import { THREADS, WAIT_WHENS, checkAt, checkWords, normalize as threadsOf, resume, wait } from "./threads.js";

/** Opens the dialog on a thread: what it waits on, or the one already set. */
export function openWaitForm(id) {
  openOverlay({ mod: "flow", kind: "dialog", modal: true, width: 460, props: { app: "wait-form", id } });
}

/** The reasons offered above the field; the field carries the words the sidebar shows. */
const REASONS = [
  ["Review", "git-pull-request"],
  ["CI", "activity"],
  ["Deploy", "rocket"],
  ["Reply", "message-circle"],
  ["Another agent", "bot"],
];

export default class WaitForm {
  init(_props, cx) {
    const p = props() ?? {};
    this.id = p.id ?? null;
    this.space = spaces().find((s) => s.id === this.id) ?? null;
    this.thread = this.space ? threadsOf(shared(THREADS)).threads[this.space.id] : null;
    const was = this.thread?.wait;
    this.on = InputState.new({ placeholder: "Sam's review, CI on ENG-412, a reply from Priya", value: was?.on ?? "" });
    this.check = was?.check ?? null;
    // The reminder picked here, when one is; an existing reminder keeps its exact time until another is picked.
    this.choice = this.check ? null : "none";
    this.on.on("change", (_e, cx) => cx.notify());
    this.on.on("submit", () => this.save());
    this.handle = cx.focus_handle();
    this.on.focus();
    cx.timer.after(50, () => this.on.focus());
  }

  /** Saves what the thread waits on and its reminder, and closes. */
  save() {
    const on = this.on.value().trim();
    if (!on || !this.thread) return;
    setShared(THREADS, wait(shared(THREADS), this.id, { on, check: this.check }));
    closeOverlay(props()?.overlay);
  }

  /** Takes the thread out of Waiting; its space and panes stay. */
  resumeThread() {
    if (!this.thread) return;
    setShared(THREADS, resume(shared(THREADS), this.id));
    closeOverlay(props()?.overlay);
  }

  /** Picks a reason for the field, or a reminder, and says so. */
  pickReason(label, cx) {
    this.on.set_value(label);
    this.on.focus();
    cx.notify();
  }

  pickCheck(key, cx) {
    this.choice = key;
    this.check = checkAt(key);
    cx.notify();
  }

  /** The header, the field and the two rows of choices. */
  body(k, cx) {
    const typed = this.on.value().trim();
    const current = this.check ? checkWords({ check: this.check }, Date.now()) : "";
    return [
      h_flex()
        .gap(10)
        .items_start()
        .child(h_flex().size(30).flex_none().rounded(8).bg(alpha(k.ring, 0.12)).items_center().justify_center().child(Icon("hourglass", { size: 15, color: k.ring })))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(2)
            .child(div().text_size(TEXT.lg).font_semibold().child("Waiting on…"))
            .child(div().min_w(0).truncate().text_size(TEXT.xs).text_color(k.mutedFg).child(this.space?.name ?? this.thread?.title ?? "")),
        )
        .child(div().flex_none().text_size(TEXT.xs).text_color(k.dim).child("Esc")),
      v_flex()
        .gap(6)
        .child(div().text_size(TEXT.xs).font_medium().text_color(k.mutedFg).child("What are you waiting for?"))
        .child(TextField(this.on)),
      h_flex()
        .gap(6)
        .flex_wrap()
        .children(REASONS.map(([label, icon]) => Chip(label, { id: `wait-reason-${label.toLowerCase().replace(/\s+/g, "-")}`, icon, color: typed === label ? k.ring : undefined, onClick: (_e, cx) => this.pickReason(label, cx) }))),
      v_flex()
        .gap(6)
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(div().text_size(TEXT.xs).font_medium().text_color(k.mutedFg).child("Remind me"))
            .when(Boolean(current), (e) => e.child(div().flex_1().min_w(0).text_right().truncate().text_size(TEXT.xs).text_color(this.check <= Date.now() ? k.warning : k.dim).child(current))),
        )
        .child(
          h_flex()
            .gap(6)
            .flex_wrap()
            .children(WAIT_WHENS.map(([key, label]) => Chip(label, { id: `wait-when-${key}`, color: this.choice === key ? k.ring : undefined, onClick: (_e, cx) => this.pickCheck(key, cx) }))),
        ),
      div().text_size(TEXT.xs).text_color(k.dim).child("Waiting keeps the thread and its panes. Resume puts it back among the active threads."),
      h_flex()
        .pt(4)
        .gap(8)
        .justify_end()
        .when(Boolean(this.thread?.wait), (e) => e.child(Button("wait-resume", { label: "Resume", icon: "play", variant: "ghost", onClick: () => this.resumeThread() })))
        .child(div().flex_1())
        .child(Button("wait-cancel", { label: "Cancel", variant: "outline", onClick: () => closeOverlay(props()?.overlay) }))
        .child(Button("wait-save", { label: this.thread?.wait ? "Save" : "Wait", icon: "hourglass", disabled: !typed, onClick: () => this.save() })),
    ];
  }

  render(cx) {
    const k = tokens();
    const p = props() ?? {};
    const gone = !this.space || !this.thread;
    return v_flex()
      .id("wait-form")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(p.overlay);
          cx.stop_propagation();
        }
      })
      .w_full()
      .p(18)
      .gap(12)
      .rounded(RADIUS.lg)
      .bg(k.popover)
      .text_color(k.foreground)
      .children(
        gone
          ? [
              div().text_size(TEXT.lg).font_semibold().child("That thread isn't open any more"),
              div().text_size(TEXT.sm).text_color(k.mutedFg).child("Its space closed, so there is nothing to park."),
              h_flex().pt(4).justify_end().child(Button("wait-close", { label: "Close", variant: "outline", onClick: () => closeOverlay(p.overlay) })),
            ]
          : this.body(k, cx),
      );
  }
}
