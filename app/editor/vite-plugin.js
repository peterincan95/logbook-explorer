// Dev-only Vite plugin for the in-app editor (src/editor/). It adds a few
// POST endpoints under /__editor/ that write edits back into the source files:
//
//   /__editor/text        { from, to }                       replace a string literal
//   /__editor/css-source  { file, rules: [{selector, occurrence}] }  read rule bodies
//   /__editor/css         { file, selector, occurrence, body } replace a rule's body
//   /__editor/config      { file, anchor, key, value }        set a property's value
//
// Only files listed in the options can be read or written. The plugin only
// runs with `vite` (dev server), never in `vite build`, and the files it writes
// don't trigger a page reload (the editor has already applied the change live).
import fs from "node:fs";
import path from "node:path";

/**
 * options:
 * - textFiles: files (or folders of .js files) searched for string literals
 * - cssFiles: stylesheets that UI mode may edit
 * - configFiles: files whose property values Map Symbology mode may set
 */
export default function editorPlugin({ textFiles = [], cssFiles = [], configFiles = [] } = {}) {
  let root = process.cwd();
  // absolute file -> versions we wrote in the last few seconds. Several saves in a
  // row can reach the file watcher out of step, so any of them counts as ours.
  const recent = new Map();

  const resolve = (f) => path.resolve(root, f);
  const expand = (list) => list.flatMap((f) => {
    const abs = resolve(f);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
      return fs.readdirSync(abs).filter((n) => n.endsWith(".js")).map((n) => path.join(abs, n));
    }
    return [abs];
  });
  const allowed = (list, file) => {
    const abs = resolve(file);
    return expand(list).some((f) => path.normalize(f) === path.normalize(abs)) ? abs : null;
  };
  const write = (abs, text) => {
    const key = path.normalize(abs);
    if (!recent.has(key)) recent.set(key, new Set());
    const versions = recent.get(key);
    versions.add(text);
    setTimeout(() => {
      versions.delete(text);
      if (!versions.size && recent.get(key) === versions) recent.delete(key);
    }, 5000);
    fs.writeFileSync(abs, text, "utf8");
  };
  const rel = (abs) => path.relative(root, abs).replace(/\\/g, "/");

  const handlers = {
    text({ from, to }) {
      if (typeof from !== "string" || typeof to !== "string" || !from.trim()) throw new Error("Nothing to replace.");
      const hits = [];
      for (const file of expand(textFiles)) {
        const src = fs.readFileSync(file, "utf8");
        for (const lit of literals(from)) {
          let i = src.indexOf(lit.text);
          while (i !== -1) {
            hits.push({ file, src, index: i, lit });
            i = src.indexOf(lit.text, i + 1);
          }
        }
      }
      if (!hits.length) {
        throw new Error("This text isn't a single string in the source files. It's probably built from data or a template.");
      }
      if (hits.length > 1) {
        const where = [...new Set(hits.map((h) => rel(h.file)))].join(", ");
        throw new Error(`This text appears ${hits.length} times in the source (${where}), so it can't be changed here.`);
      }
      const [{ file, src, index, lit }] = hits;
      write(file, src.slice(0, index) + lit.quote(to) + src.slice(index + lit.text.length));
      return { file: rel(file) };
    },

    "css-source"({ file, rules }) {
      const abs = allowed(cssFiles, file);
      if (!abs) throw new Error(`${file} isn't an editable stylesheet.`);
      const src = fs.readFileSync(abs, "utf8");
      const found = cssRules(src);
      return {
        file: rel(abs),
        rules: rules.map(({ selector, occurrence }) => {
          const rule = findRule(found, selector, occurrence);
          return rule ? { body: dedent(src.slice(rule.bodyStart, rule.bodyEnd)) } : { body: null };
        }),
      };
    },

    css({ file, selector, occurrence, body }) {
      const abs = allowed(cssFiles, file);
      if (!abs) throw new Error(`${file} isn't an editable stylesheet.`);
      const src = fs.readFileSync(abs, "utf8");
      const rule = findRule(cssRules(src), selector, occurrence);
      if (!rule) throw new Error(`Couldn't find "${selector}" in ${rel(abs)}.`);
      const indent = rule.indent + "  ";
      const lines = String(body).replace(/\s+$/, "").split(/\r?\n/).map((l) => (l.trim() ? indent + l : ""));
      const newBody = `\n${lines.join("\n")}\n${rule.indent}`;
      write(abs, src.slice(0, rule.bodyStart) + newBody + src.slice(rule.bodyEnd));
      return { file: rel(abs) };
    },

    // Set `key` to `value`. With an anchor, within the object literal holding
    // the anchor (or the object right after it, for an anchor like "name:"):
    // a key the object doesn't have yet is added, and `remove` deletes it.
    // Without an anchor the key must appear once in the file.
    config({ file, anchor, key, value, remove = false }) {
      const abs = allowed(configFiles, file);
      if (!abs) throw new Error(`${file} isn't an editable config file.`);
      const src = fs.readFileSync(abs, "utf8");
      const name = key.replace(/[^\w$]/g, "");
      let found;   // { start, end }: the value's span
      let obj = null;
      if (anchor) {
        const at = src.indexOf(anchor);
        if (at === -1) throw new Error(`Couldn't find ${anchor} in ${rel(abs)}.`);
        obj = objectAround(src, at + anchor.length, at);
        if (!obj) throw new Error(`${anchor} isn't in an object in ${rel(abs)}.`);
        found = objectKeys(src, obj).find((k) => k.key === name);
      } else {
        const re = new RegExp(`(^|[\\s{,])${name}\\s*:\\s*`, "g");
        const m = re.exec(src);
        if (!m) throw new Error(`Couldn't find ${key} in ${rel(abs)}.`);
        if (re.exec(src)) throw new Error(`${key} appears more than once in ${rel(abs)}.`);
        const vs = m.index + m[0].length;
        found = { start: vs, end: literalEnd(src, vs) };
      }

      if (remove) {
        if (!found) return { file: rel(abs) };
        // From the comma before the entry (or, for the first entry, to the comma after it)
        let a = found.keyStart, b = found.end;
        const before = src.slice(obj.start + 1, a).replace(/\s+$/, "");
        if (before.endsWith(",")) a = obj.start + 1 + before.length - 1;
        else { const after = src.slice(b).match(/^\s*,\s*/); if (after) b += after[0].length; }
        write(abs, src.slice(0, a) + src.slice(b));
        return { file: rel(abs) };
      }

      const text = serialize(value);
      if (!found) {
        // Add before the closing brace, on the same line for a one-line object
        const inner = src.slice(obj.start + 1, obj.end);
        const body = inner.replace(/\s+$/, "");
        const close = obj.start + 1 + body.length;
        if (!inner.includes("\n")) {
          const sep = body.trim() ? (body.endsWith(",") ? " " : ", ") : " ";
          write(abs, src.slice(0, close) + `${sep}${name}: ${text} ` + src.slice(obj.end));
        } else {
          const indent = (inner.match(/\n([ \t]*)\S/) || [, "  "])[1];
          const comma = body.trim() && !body.endsWith(",") ? "," : "";
          write(abs, src.slice(0, close) + `${comma}\n${indent}${name}: ${text},` + src.slice(close));
        }
        return { file: rel(abs) };
      }

      const { start, end } = found;
      let rest = src.slice(end);
      // Keep a trailing comment in its column: "key: 0.6,        // px"
      const gap = rest.match(/^(,?)( +)(?=\/\/)/);
      if (gap) {
        const pad = Math.max(1, gap[2].length + (end - start) - text.length);
        rest = gap[1] + " ".repeat(pad) + rest.slice(gap[0].length);
      }
      write(abs, src.slice(0, start) + text + rest);
      return { file: rel(abs) };
    },
  };

  return {
    name: "app-editor",
    apply: "serve",
    configResolved(config) { root = config.root; },
    configureServer(server) {
      server.middlewares.use("/__editor/", (req, res) => {
        const name = req.url.replace(/^\//, "").split("?")[0];
        const send = (status, data) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        };
        if (req.method !== "POST" || !handlers[name]) return send(404, { error: "Unknown editor request." });
        let raw = "";
        req.on("data", (c) => { raw += c; });
        req.on("end", () => {
          try {
            send(200, handlers[name](JSON.parse(raw || "{}")));
          } catch (err) {
            send(400, { error: err.message });
          }
        });
      });
    },
    // The editor has already applied its change in the page, so a file it just
    // wrote doesn't reload the page (which would lose the map view).
    handleHotUpdate(ctx) {
      const mine = recent.get(path.normalize(ctx.file));
      if (!mine) return undefined;
      return ctx.read().then((text) => (mine.has(text) ? [] : undefined));
    },
  };
}

// ---------------------------------------------------------------- strings

// The ways `text` can be written as a JS string literal, each with a function
// that writes a replacement in the same style.
function literals(text) {
  const esc = (s, q) => s.replace(/\\/g, "\\\\").replace(new RegExp(q, "g"), `\\${q}`).replace(/\n/g, "\\n");
  const out = [
    { text: `"${esc(text, '"')}"`, quote: (t) => `"${esc(t, '"')}"` },
    { text: `'${esc(text, "'")}'`, quote: (t) => `'${esc(t, "'")}'` },
  ];
  if (!text.includes("${")) out.push({ text: `\`${esc(text, "`")}\``, quote: (t) => `\`${esc(t, "`").replace(/\$\{/g, "\\${")}\`` });
  return out;
}

// ---------------------------------------------------------------- CSS

// Style rules in a stylesheet: normalised selector, body range and indent.
// Nested at-rules (@media, @supports) are walked into; comments and strings skipped.
function cssRules(src) {
  const rules = [];
  const stack = [];
  let prelude = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "*") { i = src.indexOf("*/", i + 2); if (i < 0) break; i++; continue; }
    if (c === '"' || c === "'") { i = skipString(src, i); continue; }
    if (c === "{") {
      const head = src.slice(prelude, i);
      const isAt = head.trim().startsWith("@");
      const lineStart = src.lastIndexOf("\n", i) + 1;
      const firstChar = head.search(/\S/);
      const indentStart = firstChar >= 0 ? prelude + firstChar : i;
      const indent = src.slice(src.lastIndexOf("\n", indentStart) + 1, indentStart).match(/^\s*/)[0];
      stack.push({ head, isAt, start: i + 1, indent, lineStart });
      prelude = i + 1;
    } else if (c === "}") {
      const open = stack.pop();
      if (open && !open.isAt) {
        rules.push({ selector: normSelector(open.head), bodyStart: open.start, bodyEnd: i, indent: open.indent });
      }
      prelude = i + 1;
    } else if (c === ";" && (!stack.length || stack[stack.length - 1].isAt)) {
      prelude = i + 1;   // e.g. @import ...;
    }
  }
  return rules.sort((a, b) => a.bodyStart - b.bodyStart);
}

function skipString(src, i) {
  const q = src[i];
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] === "\\") { j++; continue; }
    if (src[j] === q) return j;
  }
  return src.length;
}

export function normSelector(s) {
  return String(s)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/'/g, '"')
    .replace(/\s*([,>+~])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function findRule(rules, selector, occurrence = 0) {
  const want = normSelector(selector);
  return rules.filter((r) => r.selector === want)[occurrence] ?? null;
}

function dedent(body) {
  const lines = body.replace(/^\s*\n/, "").replace(/\s+$/, "").split(/\r?\n/);
  const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
  return lines.map((l) => l.slice(Number.isFinite(pad) ? pad : 0)).join("\n");
}

// ---------------------------------------------------------------- config values

// End of the JS literal starting at `i`: a string, an array/object (bracket
// matched), or a bare value up to the next , } or newline.
function literalEnd(src, i) {
  const c = src[i];
  if (c === '"' || c === "'" || c === "`") return skipString(src, i) + 1;
  if (c === "[" || c === "{") {
    let depth = 0;
    for (let j = i; j < src.length; j++) {
      const d = src[j];
      if (d === '"' || d === "'" || d === "`") { j = skipString(src, j); continue; }
      if (d === "[" || d === "{") depth++;
      if (d === "]" || d === "}") { depth--; if (!depth) return j + 1; }
    }
    return src.length;
  }
  const m = /[,}\n]/.exec(src.slice(i));
  let end = m ? i + m.index : src.length;
  while (end > i && /\s/.test(src[end - 1])) end--;   // not the spaces after it
  return end;
}

// The object literal { ... } holding position `from`: the one starting right
// after it (an anchor like "name:"), else the nearest unclosed { before `at`.
function objectAround(src, from, at) {
  const next = src.slice(from).match(/^\s*\{/);
  let start = -1;
  if (next) start = from + next[0].length - 1;
  else {
    let depth = 0;
    for (let j = at - 1; j >= 0; j--) {
      const c = src[j];
      if (c === "}" || c === "]") depth++;
      else if (c === "{" || c === "[") {
        if (!depth) { if (c === "{") start = j; break; }
        depth--;
      }
    }
  }
  if (start < 0) return null;
  return { start, end: literalEnd(src, start) - 1 };
}

// Top-level keys of an object literal: [{ key, keyStart, start, end }] (value span)
function objectKeys(src, obj) {
  const keys = [];
  let expectKey = true;
  for (let j = obj.start + 1; j < obj.end; j++) {
    const c = src[j];
    if (c === "/" && src[j + 1] === "/") { j = src.indexOf("\n", j); if (j < 0) break; continue; }
    if (/\s/.test(c)) continue;
    if (c === ",") { expectKey = true; continue; }
    if (expectKey) {
      const m = src.slice(j).match(/^(["']?)([\w$]+)\1\s*:\s*/);
      if (!m) break;
      const start = j + m[0].length;
      const end = literalEnd(src, start);
      keys.push({ key: m[2], keyStart: j, start, end });
      j = end - 1;
      expectKey = false;
    }
  }
  return keys;
}

function serialize(v) {
  if (Array.isArray(v)) return `[${v.map(serialize).join(", ")}]`;
  if (typeof v === "number") return String(Math.round(v * 1000) / 1000);
  if (v === null || v === undefined) return "null";
  return JSON.stringify(v);
}
