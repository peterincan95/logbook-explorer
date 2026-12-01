// Text mode: click a piece of copy to edit it as a plain string. Apply shows
// the edit and adds it to the session; saving replaces the matching string
// literal in the source files (the plugin's textFiles).
//
// Text that isn't one of the strings in textSources is built from data or code
// (counts, dates, ship names...). While the mode is on it's greyed out, and
// it can't be edited.
import { h } from "./ui.js";

const HIGHLIGHT = "editor-data-text";   // styled with ::highlight() in editor.css

// The text node under the pointer, if the pointer is really over its text
function textAt(x, y) {
  const range = document.caretRangeFromPoint?.(x, y);
  const node = range?.startContainer;
  if (!node || node.nodeType !== Node.TEXT_NODE || !node.nodeValue.trim()) return null;
  if (node.parentElement?.closest("[data-editor-ui]")) return null;
  const r = document.createRange();
  r.selectNodeContents(node);
  const rect = r.getBoundingClientRect();
  const pad = 2;
  if (x < rect.left - pad || x > rect.right + pad || y < rect.top - pad || y > rect.bottom + pad) return null;
  return { node, rect };
}

// Every string in the app's config objects
function stringsIn(sources) {
  const out = new Set();
  const seen = new Set();
  const walk = (v) => {
    if (typeof v === "string") out.add(v.trim());
    else if (v && typeof v === "object" && !seen.has(v)) {
      seen.add(v);
      Object.values(v).forEach(walk);
    }
  };
  sources.forEach(walk);
  return out;
}

// Replace string values equal to `from` in the app's config objects
function patchSources(sources, from, to) {
  const seen = new Set();
  const walk = (obj) => {
    if (!obj || typeof obj !== "object" || seen.has(obj)) return;
    seen.add(obj);
    for (const k of Object.keys(obj)) {
      if (obj[k] === from) obj[k] = to;
      else walk(obj[k]);
    }
  };
  sources.forEach(walk);
}

// Update other text nodes on the page showing the same string
function patchPage(from, to, except) {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n !== except && n.nodeValue.trim() === from) n.nodeValue = n.nodeValue.replace(from, to);
  }
}

// Text nodes on the page that could show copy
function pageText() {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (!n.nodeValue.trim() || n.parentElement?.closest("script, style, noscript, [data-editor-ui]")
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n);
  return out;
}

export function createTextMode(ui, { textSources }) {
  const editable = (node) => stringsIn(textSources).has(node.nodeValue.trim());

  // Grey out the text that can't be edited, and keep it up to date as the page changes
  let observer = null, timer = 0;
  function markData() {
    if (!window.CSS?.highlights) return;
    const strings = stringsIn(textSources);
    const ranges = pageText().filter((n) => !strings.has(n.nodeValue.trim())).map((n) => {
      const r = new Range();
      r.selectNodeContents(n);
      return r;
    });
    CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
  }

  return {
    start() {
      markData();
      observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(markData, 150); });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    },
    stop() {
      observer?.disconnect();
      clearTimeout(timer);
      window.CSS?.highlights?.delete(HIGHLIGHT);
    },
    hover(e) {
      const hit = textAt(e.clientX, e.clientY);
      if (!hit) return ui.highlight.hide();
      if (editable(hit.node)) ui.highlight.show(hit.rect);
      else ui.highlight.show(hit.rect, "data · not editable", "muted");
    },
    pick(e) {
      const hit = textAt(e.clientX, e.clientY);
      if (!hit) return ui.toast("No text here to edit.");
      if (!editable(hit.node)) return ui.toast("This text comes from the data or the code, so it can't be edited here.");
      ui.highlight.hide();
      const { node } = hit;
      const full = node.nodeValue;
      const lead = full.match(/^\s*/)[0], trail = full.match(/\s*$/)[0];
      const original = full.trim();
      const box = h("textarea", { class: "editor-textarea", rows: Math.min(8, Math.ceil(original.length / 42) + 1), spellcheck: true });
      box.value = original;
      box.addEventListener("input", () => { node.nodeValue = lead + box.value + trail; });
      box.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) ev.target.closest(".editor-popup").querySelector(".editor-btn-primary").click();
      });
      ui.popup.open({
        title: "Edit text",
        subtitle: `<${node.parentElement.tagName.toLowerCase()}>`,
        body: [box, h("p", { class: "editor-note" }, "Plain text only. Ctrl+Enter applies.")],
        at: { x: e.clientX, y: e.clientY },
        onCancel: () => { node.nodeValue = full; },
        onSave: async () => {
          const to = box.value.replace(/\s+$/, "");
          node.nodeValue = lead + to + trail;
          if (to === original) return null;
          ui.session.text(original, to);
          patchSources(textSources, original, to);
          patchPage(original, to, node);
          return null;
        },
      });
    },
  };
}
