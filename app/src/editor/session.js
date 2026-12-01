// Edits made in this session. Each mode shows its edits live and adds them
// here; nothing is written until saveAll() (the toolbar's Save button). Closing
// or reloading the page drops anything unsaved, which undoes it.
//
// Edits to the same thing are merged, so each is saved once, as last set:
//   text     a string literal, from its saved value to its new one
//   css      a rule's body, by file + selector + occurrence
//   config   a value, by file + anchor + key (or a key's removal)
import { request } from "./ui.js";

export function createSession(onChange = () => {}) {
  const text = [];          // [{ from, to }]
  const css = new Map();    // key -> { file, selector, occurrence, body }
  const config = new Map(); // key -> { file, anchor?, key, value } | { ..., remove: true }

  const cssKey = (e) => `${e.file}|${e.selector}|${e.occurrence}`;
  const configKey = (e) => `${e.file}|${e.anchor ?? ""}|${e.key}`;

  return {
    // A string changed from `from` (as shown now) to `to`
    text(from, to) {
      const i = text.findIndex((t) => t.to === from);
      if (i < 0) text.push({ from, to });
      else if (text[i].from === to) text.splice(i, 1);   // back to what's saved
      else text[i].to = to;
      onChange();
    },
    css(edit) {
      css.set(cssKey(edit), edit);
      onChange();
    },
    // The rule body as last edited this session, or undefined
    cssBody(file, selector, occurrence) {
      return css.get(cssKey({ file, selector, occurrence }))?.body;
    },
    config(edit) {
      config.set(configKey(edit), edit);
      onChange();
    },
    count: () => text.length + css.size + config.size,

    // Write everything. Edits that fail stay here, so Save can be tried again.
    async saveAll() {
      const files = new Set();
      const errors = [];
      const run = async (name, edit, done) => {
        try {
          const { file } = await request(name, edit);
          files.add(file);
          done();
        } catch (err) {
          errors.push(err.message);
        }
      };
      for (const t of [...text]) await run("text", t, () => text.splice(text.indexOf(t), 1));
      for (const [k, e] of [...css]) await run("css", e, () => css.delete(k));
      for (const [k, e] of [...config]) await run("config", e, () => config.delete(k));
      onChange();
      return { files: [...files], errors };
    },
  };
}
