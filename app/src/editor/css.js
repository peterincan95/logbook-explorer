// UI mode: click an element to see the rules in the app's stylesheet that
// style it, as editable CSS. Edits show live; Apply adds each changed rule's
// body to the session, and saving writes it into the stylesheet (comments
// included).
//
// Click a custom property in a rule (the --gold in var(--gold)), or its link
// under the rule, to see where it's defined and edit its value there. Each
// colour value in a rule or variable has a swatch: click it to pick a colour.
import { h, request } from "./ui.js";
import { colorStrip } from "./colors.js";

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const norm = (s) => String(s)
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/'/g, '"')
  .replace(/\s*([,>+~])\s*/g, "$1")
  .replace(/\s+/g, " ")
  .trim();

function describe(el) {
  const cls = [...el.classList].filter((c) => !c.startsWith("esri-")).slice(0, 3).map((c) => `.${c}`).join("");
  return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls}`;
}

// Custom properties a declaration block uses through var()
const varsUsed = (text) => [...new Set([...stripComments(text).matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]))];

// The --name at a position in some text
function varAt(text, i) {
  const re = /--[\w-]+/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (i >= m.index && i <= m.index + m[0].length) return m[0];
  }
  return null;
}

// Set a custom property's value in a rule body (source text)
function setDeclaration(body, name, value) {
  const re = new RegExp(`(^|[;{\\s])(${escapeRe(name)}\\s*:\\s*)([^;]*?)(\\s*(;|$))`);
  return re.test(body) ? body.replace(re, (_, pre, decl, _v, end) => `${pre}${decl}${value}${end}`) : body;
}

export function createCssMode(ui, { cssFile }) {
  // The stylesheet as the page has it (Vite injects it with its file path)
  const sheet = () => [...document.styleSheets].find((s) => {
    const id = s.ownerNode?.dataset?.viteDevId || s.href || "";
    return id.replace(/\\/g, "/").endsWith(`/${cssFile}`);
  });

  // Style rules in source order, with the at-rule they sit in and which
  // occurrence of their selector they are
  function allRules() {
    const out = [];
    const seen = new Map();
    const walk = (list, context) => {
      for (const rule of list) {
        if (rule instanceof CSSStyleRule) {
          const key = norm(rule.selectorText);
          const occurrence = seen.get(key) ?? 0;
          seen.set(key, occurrence + 1);
          out.push({ rule, context, selector: rule.selectorText, occurrence });
        } else if (rule.cssRules) {
          walk(rule.cssRules, rule.conditionText ? `@media ${rule.conditionText}` : context);
        }
      }
    };
    const s = sheet();
    if (s) walk(s.cssRules, "");
    return out;
  }

  function matching(el) {
    return allRules().filter(({ rule }) => {
      try { return el.matches(rule.selectorText); } catch { return false; /* e.g. ::part */ }
    });
  }

  // Rule bodies as edited this session, else as in the file (null: not found in it)
  async function sources(rules) {
    const missing = rules.filter((r) => ui.session.cssBody(cssFile, r.selector, r.occurrence) === undefined);
    const fetched = missing.length
      ? (await request("css-source", { file: cssFile, rules: missing.map(({ selector, occurrence }) => ({ selector, occurrence })) })).rules
      : [];
    return rules.map((r) => ui.session.cssBody(cssFile, r.selector, r.occurrence) ?? fetched[missing.indexOf(r)]?.body ?? null);
  }

  async function open(el, at) {
    ui.highlight.hide();
    const rules = matching(el);
    const parent = el.parentElement || el.getRootNode()?.host;
    const up = parent && parent !== document.documentElement
      ? h("button", { type: "button", class: "editor-icon-btn", title: "Select the parent element", "aria-label": "Select the parent element" },
          h("calcite-icon", { icon: "chevron-up", scale: "s", "aria-hidden": "true" }))
      : null;
    up?.addEventListener("click", () => open(parent, at));

    if (!rules.length) {
      ui.popup.open({
        title: describe(el), subtitle: cssFile, actions: [up], at,
        body: h("p", { class: "editor-note" }, `No rules in ${cssFile} style this element. Try its parent.`),
      });
      return;
    }
    let bodies;
    try {
      bodies = await sources(rules);
    } catch (err) {
      return ui.toast(err.message, "error");
    }

    // Rule editors
    const edits = rules.map((r, i) => {
      const original = r.rule.style.cssText;
      const source = bodies[i];
      const area = h("textarea", { class: "editor-code", spellcheck: false, rows: Math.min(14, (source ?? original).split("\n").length + 1) });
      area.value = source ?? original.replace(/;\s*/g, ";\n").trim();
      const edit = { ...r, original, area, dirty: false, editable: source != null };
      // fromSwatch: the colour swatches made the change (they keep themselves up to date)
      edit.update = (fromSwatch = false) => {
        edit.dirty = true;
        r.rule.style.cssText = stripComments(area.value);
        refreshVars(edit);
        if (!fromSwatch) edit.colors?.refresh();
      };
      area.addEventListener("input", () => edit.update());
      if (source != null) {
        edit.colors = colorStrip({
          getText: () => area.value,
          replace: (start, end, text) => {
            area.value = area.value.slice(0, start) + text + area.value.slice(end);
            edit.update(true);
          },
        });
      }
      // Click a custom property to look it up
      area.addEventListener("click", () => {
        if (area.selectionStart !== area.selectionEnd) return;
        const name = varAt(area.value, area.selectionStart);
        if (name) showVar(name, edit);
      });
      if (!edit.editable) area.readOnly = true;
      edit.vars = h("div", { class: "editor-vars" });
      edit.section = h("section", { class: "editor-rule" },
        h("div", { class: "editor-rule-selector" }, r.selector, r.context ? h("span", { class: "editor-rule-context" }, ` ${r.context}`) : null),
        area, edit.colors?.el, edit.vars,
        edit.editable ? null : h("p", { class: "editor-note" }, "Couldn't find this rule in the file, so it can't be saved."));
      refreshVars(edit);
      return edit;
    });

    function refreshVars(edit) {
      const names = varsUsed(edit.area.value);
      edit.vars.replaceChildren(...(names.length ? [h("span", { class: "editor-vars-label" }, "var"), ...names.map((n) => varLink(n, edit))] : []));
    }
    function varLink(name, near) {
      const b = h("button", { type: "button", class: "editor-var", title: `Where ${name} is defined` }, name);
      b.addEventListener("click", () => showVar(name, near));
      return b;
    }

    // Custom property definitions edited here, by rule and name: { def, name, value, original }
    const varEdits = new Map();
    const touched = new Map();   // rule -> its cssText before any variable edit (to cancel)
    const varPanel = h("div", { class: "editor-var-panel" });

    async function showVar(name, near) {
      const defs = allRules().filter(({ rule }) => rule.style.getPropertyValue(name) !== "");
      const computed = getComputedStyle(el).getPropertyValue(name).trim();
      let defBodies = [];
      try {
        defBodies = await sources(defs);
      } catch (err) {
        return ui.toast(err.message, "error");
      }
      const close = h("button", { type: "button", class: "editor-icon-btn", "aria-label": "Close" },
        h("calcite-icon", { icon: "x", scale: "s", "aria-hidden": "true" }));
      close.addEventListener("click", () => varPanel.remove());
      const rows = defs.map((def, i) => {
        const key = `${def.selector}|${def.occurrence}|${name}`;
        const inPopup = edits.find((e) => e.rule === def.rule);
        const current = varEdits.get(key)?.value ?? def.rule.style.getPropertyValue(name).trim();
        const input = h("input", { type: "text", class: "editor-var-input", value: current, spellcheck: false });
        const editable = inPopup ? inPopup.editable : defBodies[i] != null;
        const colors = editable
          ? colorStrip({
            getText: () => input.value,
            replace: (start, end, text) => {
              input.value = input.value.slice(0, start) + text + input.value.slice(end);
              onValue(true);
            },
          })
          : null;
        const nested = h("div", { class: "editor-vars" });
        const showNested = (v) => {
          const names = varsUsed(`x:${v}`).filter((n) => n !== name);
          nested.replaceChildren(...(names.length ? [h("span", { class: "editor-vars-label" }, "var"), ...names.map((n) => varLink(n, near))] : []));
        };
        showNested(current);
        input.addEventListener("input", () => onValue(false));
        function onValue(fromSwatch) {
          const v = input.value;
          if (!fromSwatch) colors?.refresh();
          showNested(v);
          if (inPopup) {
            // The rule is open here too: edit it in its box
            inPopup.area.value = setDeclaration(inPopup.area.value, name, v);
            inPopup.update();
            return;
          }
          if (!touched.has(def.rule)) touched.set(def.rule, def.rule.style.cssText);
          const e = varEdits.get(key) ?? { def, name, original: def.rule.style.getPropertyValue(name).trim(), body: defBodies[i] };
          e.value = v;
          varEdits.set(key, e);
          def.rule.style.setProperty(name, v);
        }
        if (!editable) input.readOnly = true;
        return h("div", { class: "editor-var-def" },
          h("div", { class: "editor-rule-selector" }, def.selector, def.context ? h("span", { class: "editor-rule-context" }, ` ${def.context}`) : null),
          input, colors?.el, nested);
      });
      varPanel.replaceChildren(
        h("div", { class: "editor-var-head" },
          h("span", { class: "editor-var-name" }, name),
          h("span", { class: "editor-value" }, computed ? `= ${computed}` : "not set here"),
          close),
        ...(rows.length ? rows : [h("p", { class: "editor-note" }, `Not defined in ${cssFile}: it comes from Calcite, the map or the browser.`)]));
      near.section.after(varPanel);
      varPanel.scrollIntoView({ block: "nearest" });
    }

    ui.popup.open({
      title: describe(el), subtitle: cssFile, actions: [up], at,
      body: [
        h("p", { class: "editor-note" }, "Click a --variable to see where it's defined."),
        ...edits.map((e) => e.section),
      ],
      onCancel: () => {
        for (const e of edits) if (e.dirty) e.rule.style.cssText = e.original;
        for (const [rule, cssText] of touched) rule.style.cssText = cssText;
      },
      onSave: async () => {
        for (const e of edits) {
          if (e.dirty && e.editable) ui.session.css({ file: cssFile, selector: e.selector, occurrence: e.occurrence, body: e.area.value });
        }
        // Variable edits, grouped by the rule that defines them
        const byRule = new Map();
        for (const v of varEdits.values()) {
          if (v.body == null || v.value === v.original) continue;
          if (!byRule.has(v.def.rule)) byRule.set(v.def.rule, []);
          byRule.get(v.def.rule).push(v);
        }
        for (const list of byRule.values()) {
          const { def } = list[0];
          let body = ui.session.cssBody(cssFile, def.selector, def.occurrence) ?? list[0].body;
          for (const v of list) body = setDeclaration(body, v.name, v.value);
          ui.session.css({ file: cssFile, selector: def.selector, occurrence: def.occurrence, body });
        }
        return null;
      },
    });
  }

  return {
    hover(e) {
      const el = e.target;
      if (!(el instanceof Element) || el === document.body || el === document.documentElement) return ui.highlight.hide();
      ui.highlight.show(el.getBoundingClientRect(), describe(el));
    },
    pick(e) {
      if (e.target instanceof Element) open(e.target, { x: e.clientX, y: e.clientY });
    },
  };
}
