// Shared pieces of the editor: element helper, the edit popup, the hover
// highlight, toasts and the request to the dev-server plugin.

export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k in node && typeof v !== "string") node[k] = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

/** POST to the dev-server plugin; resolves with its JSON or throws its error message. */
export async function request(name, body) {
  const res = await fetch(`/__editor/${name}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: "The dev server didn't answer." }));
  if (!res.ok || data.error) throw new Error(data.error || "Couldn't save.");
  return data;
}

// One popup at a time: title, optional subtitle and header actions, a body,
// and Save / Cancel. Opened next to a point on screen; drag it by its header.
export function createPopup(root) {
  let current = null;

  function close() {
    current?.el.remove();
    current = null;
  }

  function open({ title, subtitle, actions = [], body, at, onSave, onCancel, saveLabel = "Apply" }) {
    cancel();
    const status = h("div", { class: "editor-status", role: "status" });
    const save = h("button", { type: "button", class: "editor-btn editor-btn-primary" }, saveLabel);
    const cancelBtn = h("button", { type: "button", class: "editor-btn" }, "Cancel");
    const closeBtn = h("button", { type: "button", class: "editor-icon-btn", "aria-label": "Cancel" },
      h("calcite-icon", { icon: "x", scale: "s", "aria-hidden": "true" }));
    const backBtn = h("button", { type: "button", class: "editor-icon-btn", "aria-label": "Back", hidden: true },
      h("calcite-icon", { icon: "chevron-left", scale: "s", "aria-hidden": "true" }));
    const titleEl = h("div", { class: "editor-popup-title" }, title);
    const subtitleEl = h("div", { class: "editor-popup-subtitle", hidden: !subtitle }, subtitle ?? "");
    const header = h("header", { class: "editor-popup-header" },
      backBtn, h("div", { class: "editor-popup-heading" }, titleEl, subtitleEl),
      actions, closeBtn);
    const bodyEl = h("div", { class: "editor-popup-body" }, body);
    const el = h("div", { class: "editor-popup", role: "dialog", "aria-label": title },
      header, bodyEl,
      h("footer", { class: "editor-popup-footer" }, status, cancelBtn, onSave ? save : null));
    root.append(el);
    let onBack = null;
    backBtn.addEventListener("click", () => onBack?.());
    // Show other contents in the same popup; `back` adds a back button
    function update({ title: t, subtitle: st, body: b, back = null }) {
      titleEl.textContent = t;
      el.setAttribute("aria-label", t);
      subtitleEl.textContent = st ?? "";
      subtitleEl.hidden = !st;
      bodyEl.replaceChildren(...[b].flat().filter(Boolean));
      bodyEl.scrollTop = 0;
      onBack = back;
      backBtn.hidden = !back;
      const r = el.getBoundingClientRect();
      place(r.left, r.top);   // keep it inside the window at its new size
    }
    const me = { el, onCancel, setStatus, update };
    current = me;

    function setStatus(message, kind = "") {
      status.textContent = message || "";
      status.dataset.kind = kind;
    }
    save.addEventListener("click", async () => {
      save.disabled = true;
      setStatus("Saving…");
      try {
        const msg = await onSave();
        if (current === me) close();
        if (msg) toast(root, msg, "ok");
      } catch (err) {
        setStatus(err.message, "error");
        save.disabled = false;
      }
    });
    for (const b of [cancelBtn, closeBtn]) b.addEventListener("click", cancel);

    // Place beside the point, inside the window
    const place = (x, y) => {
      const r = el.getBoundingClientRect();
      const left = Math.min(Math.max(8, x), innerWidth - r.width - 8);
      const top = Math.min(Math.max(8, y), innerHeight - r.height - 8);
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    };
    place((at?.x ?? innerWidth / 2) + 16, (at?.y ?? 80) - 20);
    header.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      const r = el.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = (ev) => place(ev.clientX - dx, ev.clientY - dy);
      const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
    });
    el.querySelector("textarea, input")?.focus();
    return me;
  }

  function cancel() {
    if (!current) return;
    const { onCancel } = current;
    close();
    onCancel?.();
  }

  return { open, cancel, close, isOpen: () => current != null };
}

// Outline drawn over whatever would be picked, with an optional label.
export function createHighlight(root) {
  const box = h("div", { class: "editor-highlight", hidden: true }, h("span", { class: "editor-highlight-label" }));
  root.append(box);
  return {
    show(rect, label = "", kind = "") {
      box.dataset.kind = kind;
      Object.assign(box.style, {
        left: `${rect.left - 2}px`, top: `${rect.top - 2}px`, width: `${rect.width + 4}px`, height: `${rect.height + 4}px`,
      });
      box.firstChild.textContent = label;
      box.firstChild.hidden = !label;
      box.hidden = false;
    },
    hide() { box.hidden = true; },
  };
}

export function toast(root, message, kind = "") {
  const t = h("div", { class: "editor-toast", "data-kind": kind, role: "status" }, message);
  root.append(t);
  setTimeout(() => t.remove(), 3500);
}
