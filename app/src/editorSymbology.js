// This app's adapter for the editor's Map symbology mode (src/editor/
// symbology.js): which layers can be picked, their classes, and where each
// setting lives. Dev only, like the editor.
//
// Points and lines are classed by nationality. Settings for all points or all
// lines are in map.js; a nationality's colour and its own values for those
// settings are in nationalities.js (mapConfig.otherClass for the rest).
// While one voyage or an expedition is shown, line width, line opacity and
// point size edit that look's own settings instead.
const MAP = "src/config/map.js";
const NATS = "src/config/nationalities.js";
const TOP = "mapConfig =";   // anchor: the top level of mapConfig in map.js
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

// Keys a class can have its own value for (see nationalities.js)
const POINT_KEYS = ["pointOpacity", "pointOutlineColor", "pointOutlineOpacity", "pointOutlineWidth", "pointSizeScale"];
const LINE_KEYS = ["lineWidth", "lineOpacity", "voyageLineWidth", "voyageLineOpacity"];
const FOCUS_NOTE = "Single-voyage and expedition look.";

export function symbologyAdapter({ view, points, lines, mapConfig, nationalities, refresh, pointSizeAt, focused }) {
  // A setting for the whole layer, in map.js
  const setting = (key, label, type, extra = {}) => ({
    label, type, value: mapConfig[key],
    apply: (v) => { mapConfig[key] = v; refresh(); },
    save: (v) => [{ file: MAP, anchor: TOP, key, value: v }],
    ...extra,
  });

  // Point size for the whole layer: in pixels at this zoom; the sizes at every
  // zoom level change by the same proportion. In the single-voyage look, its factor.
  function layerSize() {
    if (focused()) {
      return setting("voyagePointScale", "Point size (× normal)", "number",
        { min: 0.5, max: 4, step: 0.1, unit: "×", note: FOCUS_NOTE });
    }
    const stops = mapConfig.pointSizeByZoom.map(([z, s]) => [z, s]);
    const base = mapConfig.pointSize;
    const atZoom = round(pointSizeAt(view.scale));
    const scaled = (v) => {
      const k = v / atZoom;
      return { stops: stops.map(([z, s]) => [z, round(s * k)]), base: round(base * k) };
    };
    return {
      label: "Point size", type: "number", value: atZoom, min: 0.5, max: 20, step: 0.1, unit: "px",
      note: "At this zoom; sizes at every zoom level change in proportion.",
      apply: (v) => { const s = scaled(v); mapConfig.pointSizeByZoom = s.stops; mapConfig.pointSize = s.base; refresh(); },
      save: (v) => {
        const s = scaled(v);
        return [{ file: MAP, anchor: TOP, key: "pointSizeByZoom", value: s.stops }, { file: MAP, anchor: TOP, key: "pointSize", value: s.base }];
      },
    };
  }

  // The classes: each nationality, then everything else
  const classList = () => [
    ...nationalities.map((n) => ({
      id: n.value, label: n.label, cls: n, file: NATS, anchor: `value: "${n.value}"`,
      color: () => n.color,
      colorField: (label) => ({
        label, type: "color", value: n.color,
        note: `Shared by ${n.label} points, lines and the filter chip (the chip updates on reload).`,
        apply: (v) => { n.color = v; refresh(); },
        save: (v) => [{ file: NATS, anchor: `value: "${n.value}"`, key: "color", value: v }],
      }),
    })),
    {
      id: "__other", label: "Other", cls: mapConfig.otherClass, file: MAP, anchor: "otherClass:",
      color: () => mapConfig.otherPointColor,
      colorField: (label) => setting("otherPointColor", label, "color",
        { note: "Nationalities not listed in nationalities.js." }),
    },
  ];

  // A class's own value for a layer setting (undefined: it uses the layer's)
  const own = (c, key, label, type, extra = {}) => ({
    label, type, ...extra,
    value: c.cls[key],
    inherited: () => (key === "pointSizeScale" ? 1 : mapConfig[key]),
    apply: (v) => { if (v === undefined) delete c.cls[key]; else c.cls[key] = v; refresh(); },
    save: (v) => [{ file: c.file, anchor: c.anchor, key, ...(v === undefined ? { remove: true } : { value: v }) }],
  });

  return {
    view,
    layers: () => [points, lines].filter(Boolean),
    describe(hit) {
      const f = focused();
      const look = f ? "Single-voyage look" : null;
      const picked = hit.graphic.attributes?.nat;
      const classes = (keys, fields) => classList().map((c) => ({
        id: c.id, label: c.label, color: c.color,
        picked: c.id === picked || (c.id === "__other" && !nationalities.some((n) => n.value === picked)),
        edited: () => keys.some((k) => c.cls[k] !== undefined),
        open: () => ({ title: c.label, subtitle: `${fields.title} · class`, fields: fields.build(c) }),
      }));

      if (hit.layer === points) {
        return {
          title: "Log entries", subtitle: look ?? "Points layer",
          fields: [
            setting("pointOpacity", "Fill opacity", "opacity"),
            setting("pointOutlineColor", "Outline colour", "color"),
            setting("pointOutlineOpacity", "Outline opacity", "opacity"),
            setting("pointOutlineWidth", "Outline width", "number", { min: 0, max: 4, step: 0.1, unit: "px" }),
            layerSize(),
          ],
          classes: classes(POINT_KEYS, {
            title: "Log entries",
            build: (c) => [
              c.colorField("Fill colour"),
              own(c, "pointOpacity", "Fill opacity", "opacity"),
              own(c, "pointOutlineColor", "Outline colour", "color"),
              own(c, "pointOutlineOpacity", "Outline opacity", "opacity"),
              own(c, "pointOutlineWidth", "Outline width", "number", { min: 0, max: 4, step: 0.1, unit: "px" }),
              own(c, "pointSizeScale", "Point size (× layer)", "number", { min: 0.2, max: 4, step: 0.1, unit: "×" }),
            ],
          }),
        };
      }
      if (hit.layer === lines) {
        const widthKey = f ? "voyageLineWidth" : "lineWidth";
        const opacityKey = f ? "voyageLineOpacity" : "lineOpacity";
        const note = f ? FOCUS_NOTE : null;
        return {
          title: "Voyage lines", subtitle: look ?? "Lines layer",
          fields: [
            setting(opacityKey, "Line opacity", "opacity", { note }),
            setting(widthKey, "Line width", "number", { min: 0.1, max: 8, step: 0.1, unit: "px", note }),
          ],
          classes: classes(LINE_KEYS, {
            title: "Voyage lines",
            build: (c) => [
              c.colorField("Line colour"),
              own(c, opacityKey, "Line opacity", "opacity", { note }),
              own(c, widthKey, "Line width", "number", { min: 0.1, max: 8, step: 0.1, unit: "px", note }),
            ],
          }),
        };
      }
      return null;
    },
  };
}
