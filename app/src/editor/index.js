// In-app editor: a palette with three modes for dialling in the app while it
// runs on the local dev server. Loaded only when import.meta.env.DEV (see
// main.js), so it is never part of the published build.
//
// Edits show live and collect in the session (session.js); the toolbar's Save
// button (or Ctrl+S) writes them all to the source files at once, through the
// dev-server plugin in editor/vite-plugin.js. Reloading or closing the page
// without saving drops them.
//
//   Text            click a piece of copy, edit the string, save it to the source
//   UI              click any element, edit the stylesheet rules that style it
//   Map symbology   click a map feature, edit its symbol class
//
// While a mode is on, body[data-editor-mode] is set: the app should ignore its
// own map clicks and hovers then. Hold Alt to use the app normally.
//
// startEditor(options):
// - textSources: config objects holding the app's strings; text edits are also
//   applied to them in memory, so text the app builds later uses the new value.
//   Text that isn't one of these strings comes from data or code: Text mode
//   greys it out and won't edit it.
// - cssFile: the stylesheet UI mode edits (path relative to the project root)
// - symbology: { view, layers(): layers to pick from, describe(hit) } (see symbology.js)
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import "./editor.css";
import { createTextMode } from "./text.js";
import { createCssMode } from "./css.js";
import { createSymbologyMode } from "./symbology.js";
import { createSession } from "./session.js";
import { h, createPopup, createHighlight, toast } from "./ui.js";

export function startEditor({ textSources = [], cssFile, symbology } = {}) {
  // The editor sits in the browser's top layer, so it stays above the app's own
  // top-layer UI (Calcite dialogs and popovers are popovers too). The layer
  // stacks in opening order, so the editor re-opens itself whenever one opens.
  const root = h("div", { id: "app-editor", "data-editor-ui": "", popover: "manual" });
  document.body.append(root);
  const raise = () => {
    if (!root.isConnected) return;
    if (root.matches(":popover-open")) root.hidePopover();
    root.showPopover();
  };
  raise();
  const raiseSoon = () => requestAnimationFrame(() => {
    raise();
    if (document.body.dataset.editorMode) releaseTraps();
  });
  document.addEventListener("toggle", (e) => { if (e.target !== root && e.newState === "open") raiseSoon(); }, true);
  for (const type of ["calciteDialogOpen", "calciteModalOpen", "calciteSheetOpen", "calcitePopoverOpen", "calciteTooltipOpen", "calciteDropdownOpen", "calciteComboboxOpen"]) {
    document.addEventListener(type, raiseSoon, true);
  }
  const session = createSession(() => updateSave());
  const ui = {
    root, session,
    popup: createPopup(root), highlight: createHighlight(root), toast: (m, k) => toast(root, m, k),
  };

  const modes = {
    text: createTextMode(ui, { textSources }),
    ui: createCssMode(ui, { cssFile }),
    ...(symbology ? { map: createSymbologyMode(ui, symbology) } : {}),
  };
  const meta = {
    text: { label: "Text", icon: "text-large", hint: "Click a piece of text to edit it." },
    ui: { label: "UI", icon: "brackets-curly", hint: "Click an element to edit its CSS." },
    map: { label: "Map symbology", icon: "palette", hint: "Click a point or line on the map to edit its symbol." },
  };

  let active = null;
  const hint = h("div", { class: "editor-hint" });
  const buttons = Object.keys(modes).map((name) => {
    const b = h("button", {
      type: "button", class: "editor-mode", "aria-pressed": "false",
      "aria-label": meta[name].label, title: `${meta[name].label}: ${meta[name].hint}`,
    }, h("calcite-icon", { icon: meta[name].icon, scale: "l", "aria-hidden": "true" }));
    b.addEventListener("click", () => setMode(active === name ? null : name));
    b.dataset.mode = name;
    return b;
  });
  // Save: writes every edit from this session
  const count = h("span", { class: "editor-count", "aria-hidden": "true" });
  const saveBtn = h("button", { type: "button", class: "editor-mode editor-save" },
    h("calcite-icon", { icon: "save", scale: "l", "aria-hidden": "true" }), count);
  function updateSave() {
    const n = session.count();
    count.textContent = n || "";
    count.hidden = !n;
    saveBtn.disabled = !n;
    const label = n ? `Save ${n} edit${n > 1 ? "s" : ""} to the source files (Ctrl+S)` : "No edits to save";
    saveBtn.title = label;
    saveBtn.setAttribute("aria-label", label);
  }
  async function saveAll() {
    if (!session.count() || saveBtn.dataset.busy) return;
    if (ui.popup.isOpen()) ui.toast("The open edit isn't included until you apply it.");
    saveBtn.dataset.busy = "";
    const n = session.count();
    const { files, errors } = await session.saveAll();
    delete saveBtn.dataset.busy;
    if (errors.length) ui.toast(`${errors.length} edit${errors.length > 1 ? "s" : ""} not saved: ${errors[0]}`, "error");
    else ui.toast(`Saved ${n} edit${n > 1 ? "s" : ""} to ${files.join(", ")}`);
  }
  saveBtn.addEventListener("click", saveAll);
  updateSave();

  root.append(h("div", { class: "editor-palette", role: "toolbar", "aria-label": "Editor" },
    h("span", { class: "editor-badge", title: "Editor (local only)" }, h("calcite-icon", { icon: "pencil", scale: "m", "aria-hidden": "true" })),
    buttons, h("span", { class: "editor-divider" }), saveBtn), hint);

  // Open Calcite dialogs, sheets and the like trap focus and swallow clicks
  // outside them. While the editor is in use, their traps are off.
  const inEditor = (e) => e.composedPath().some((n) => n.nodeType === 1 && n.hasAttribute?.("data-editor-ui"));
  const untrapped = new Set();
  function releaseTraps() {
    for (const el of document.querySelectorAll("*")) {
      if (!el.tagName.startsWith("CALCITE-") || !("focusTrapDisabled" in el) || el.focusTrapDisabled || !el.open) continue;
      el.focusTrapDisabled = true;
      untrapped.add(el);
    }
  }
  function restoreTraps() {
    for (const el of untrapped) el.focusTrapDisabled = false;
    untrapped.clear();
  }
  for (const type of ["pointerdown", "focusin"]) {
    window.addEventListener(type, (e) => { if (inEditor(e)) releaseTraps(); }, true);
  }

  function setMode(name) {
    ui.popup.cancel();
    ui.highlight.hide();
    if (active) modes[active].stop?.();
    active = name;
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.mode === name));
    if (name) {
      document.body.dataset.editorMode = name;
      hint.textContent = `${meta[name].label}: ${meta[name].hint} Hold Alt to use the app. Esc to stop.`;
      hint.hidden = false;
      modes[name].start?.();
      releaseTraps();
    } else {
      delete document.body.dataset.editorMode;
      hint.hidden = true;
      restoreTraps();
    }
  }
  hint.hidden = true;

  // Text and UI modes take over clicks on the page (the map included); Map
  // symbology leaves the map pannable and picks with the view's own click.
  const takesClicks = () => active === "text" || active === "ui";

  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"]) {
    window.addEventListener(type, (e) => {
      if (!takesClicks() || e.altKey || inEditor(e)) return;
      e.stopPropagation();
      e.preventDefault();
      if (type === "click") modes[active].pick(e);
    }, true);
  }
  window.addEventListener("pointermove", (e) => {
    if (!active || e.altKey || inEditor(e) || ui.popup.isOpen()) return ui.highlight.hide();
    modes[active].hover?.(e);
  }, true);
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveAll();
      return;
    }
    if (e.key !== "Escape" || !active) return;
    // Esc closing a colour picker shouldn't also close the popup
    if (document.activeElement?.matches?.("#app-editor input[type=color]")) {
      document.activeElement.blur();
      return;
    }
    if (ui.popup.isOpen()) ui.popup.cancel();
    else setMode(null);
  });
}
