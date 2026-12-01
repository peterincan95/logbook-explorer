// Map symbology mode: click a point or line to edit its layer's symbols. The
// popup opens on the settings for the whole layer, with the layer's classes
// listed below; open a class to edit it on its own (its colour, or its own
// value for a layer setting). The app supplies an adapter, since it knows
// where its symbols are set:
//
//   symbology = {
//     view,                 the MapView
//     layers(),             layers that can be picked right now
//     describe(hit),        for a hitTest result: a layer description, or null
//   }
//
// Layer description: { title, subtitle?, fields, classes }
//   classes: [{ id, label, color(), picked?, edited(), open() -> { title, subtitle?, fields } }]
//
// Field: { label, type: "color" | "opacity" | "number", value, note?, min?, max?, step?, unit?,
//          apply(value)  show the value live on the map,
//          save(value)   -> list of { file, anchor?, key, value } or { file, anchor?, key, remove: true },
//          inherited?()  for a class's own value of a layer setting: the layer's value.
//                        Its value is undefined while the class has none, and
//                        apply / save get undefined when it's reset. }
import { h } from "./ui.js";

function control(field, onChange) {
  const { type } = field;
  const shown = () => field.current ?? field.inherited?.();
  if (type === "color") {
    const input = h("input", { type: "color", class: "editor-color", value: shown() });
    const code = h("span", { class: "editor-value" }, shown());
    input.addEventListener("input", () => { code.textContent = input.value; onChange(input.value); });
    const set = (v) => { input.value = v; code.textContent = v; };
    return { el: h("div", { class: "editor-control" }, input, code), set };
  }
  const isOpacity = type === "opacity";
  const min = field.min ?? 0, max = field.max ?? (isOpacity ? 1 : 20), step = field.step ?? (isOpacity ? 0.05 : 0.1);
  const range = h("input", { type: "range", class: "editor-range", min, max, step, value: shown() });
  const num = h("input", { type: "number", class: "editor-number", min, max, step, value: shown() });
  range.addEventListener("input", () => { num.value = range.value; onChange(Number(range.value)); });
  num.addEventListener("input", () => { if (num.value !== "") { range.value = num.value; onChange(Number(num.value)); } });
  const set = (v) => { range.value = v; num.value = v; };
  return {
    el: h("div", { class: "editor-control" }, range, num, field.unit ? h("span", { class: "editor-unit" }, field.unit) : null),
    set,
  };
}

// Field state: `original` as saved, `current` as edited (undefined = the layer's value)
const prepare = (f) => ({ ...f, original: f.value, current: f.value });
const changed = (f) => f.current !== f.original;

function fieldRow(field, onEdit) {
  const tag = h("span", { class: "editor-tag", title: "This class has its own value" }, "own");
  const reset = h("button", { type: "button", class: "editor-link" }, "use layer");
  const sync = () => {
    const own = field.inherited && field.current !== undefined;
    tag.hidden = !own;
    reset.hidden = !own;
  };
  const ctl = control(field, (v) => {
    field.current = v;
    field.apply(v);
    sync();
    onEdit();
  });
  reset.addEventListener("click", () => {
    field.current = undefined;
    field.apply(undefined);
    ctl.set(field.inherited());
    sync();
    onEdit();
  });
  sync();
  return h("div", { class: "editor-field" },
    h("div", { class: "editor-field-head" },
      h("label", { class: "editor-field-label" }, field.label), field.inherited ? [tag, reset] : null),
    ctl.el,
    field.note ? h("p", { class: "editor-note" }, field.note) : null);
}

export function createSymbologyMode(ui, { view, layers, describe }) {
  let moveHandle = null, clickHandle = null;
  let lastMove = 0;

  async function hit(event) {
    const include = layers().filter((l) => l.visible);
    if (!include.length) return null;
    const { results } = await view.hitTest(event, { include });
    return results.find((r) => r.type === "graphic") ?? null;
  }

  function open(result, event) {
    const info = describe(result);
    if (!info) return ui.toast("This symbol can't be edited here.");
    const layerFields = info.fields.map(prepare);
    const classViews = new Map();   // class id -> { title, subtitle, fields }, kept while the popup is open
    const allFields = () => [...layerFields, ...[...classViews.values()].flatMap((v) => v.fields)];

    function layerView() {
      return [
        h("h3", { class: "editor-section-title" }, "All classes"),
        ...layerFields.map((f) => fieldRow(f, () => {})),
        h("h3", { class: "editor-section-title" }, `Classes (${info.classes.length})`),
        h("div", { class: "editor-classes" }, info.classes.map(classRow)),
      ];
    }

    // A class is marked when it has its own value for any layer setting
    function classRow(c) {
      const v = classViews.get(c.id);
      const edited = v ? v.fields.some((f) => f.inherited && f.current !== undefined) : c.edited();
      const row = h("button", { type: "button", class: "editor-class", "data-picked": c.picked || null, title: `Edit ${c.label} only` },
        h("span", { class: "editor-swatch", style: `background:${c.color()}` }),
        h("span", { class: "editor-class-label" }, c.label),
        edited ? h("span", { class: "editor-tag", title: "Has its own settings" }, "own") : null,
        h("calcite-icon", { icon: "chevron-right", scale: "s", "aria-hidden": "true" }));
      row.addEventListener("click", () => showClass(c));
      return row;
    }

    function showLayer() {
      popup.update({ title: info.title, subtitle: info.subtitle, body: layerView() });
    }

    function showClass(c) {
      if (!classViews.has(c.id)) {
        const v = c.open();
        classViews.set(c.id, { ...v, fields: v.fields.map(prepare) });
      }
      const v = classViews.get(c.id);
      popup.update({
        title: v.title, subtitle: v.subtitle,
        body: v.fields.map((f) => fieldRow(f, () => {})),
        back: showLayer,
      });
    }

    const rect = view.container.getBoundingClientRect();
    const popup = ui.popup.open({
      title: info.title, subtitle: info.subtitle, body: [],
      at: { x: rect.left + event.x, y: rect.top + event.y },
      onCancel: () => {
        // Undo live changes, classes first (their values sit over the layer's)
        for (const f of allFields().reverse()) if (changed(f)) f.apply(f.original);
      },
      // Keep the live changes and add them to the session (saved from the toolbar)
      onSave: async () => {
        for (const f of allFields().filter(changed)) {
          for (const edit of f.save(f.current)) ui.session.config(edit);
          f.original = f.current;
        }
        return null;
      },
    });
    showLayer();
  }

  return {
    start() {
      view.container.style.cursor = "crosshair";
      moveHandle = view.on("pointer-move", async (event) => {
        const n = ++lastMove;
        const r = await hit(event);
        if (n === lastMove) view.container.style.cursor = r ? "pointer" : "crosshair";
      });
      clickHandle = view.on("click", async (event) => {
        if (event.native?.altKey) return;
        const r = await hit(event);
        if (r) open(r, event);
        else ui.toast("No point or line here.");
      });
    },
    stop() {
      moveHandle?.remove();
      clickHandle?.remove();
      view.container.style.cursor = "";
    },
  };
}
