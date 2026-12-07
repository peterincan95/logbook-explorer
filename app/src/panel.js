// The Explore panel: one collapsible block per filter.
import { strings } from "./config/strings.js";
import { nationalities } from "./config/nationalities.js";
import { companies } from "./config/companies.js";
import { voyages } from "./config/voyages.js";
import { isActive, keywordActive } from "./filters.js";
import { el } from "./dom.js";


// The title goes in the content-start slot instead of Calcite's heading, so
// the filter icon can sit right after the name. `label` names the toggle.
function block(heading, ...content) {
  return el("calcite-block", { label: heading, expandable: true, class: "filter-block" },
    el("span", { slot: "content-start", class: "block-title" }, heading,
      el("calcite-icon", { icon: "filter", scale: "s", class: "block-filter-icon", "aria-hidden": "true" })),
    el("div", { class: "block-content" }, ...content));
}

// A toggle chip (aria-pressed). Selection only changes colour, so chips keep
// their size and never reflow.
function chip(label, { pressed, onToggle, className = "", style } = {}) {
  const btn = el("button", { type: "button", class: `chip ${className}`, style, "aria-pressed": String(!!pressed) },
    el("span", { class: "chip-label" }, label));
  btn.addEventListener("click", () => {
    const on = btn.getAttribute("aria-pressed") !== "true";
    btn.setAttribute("aria-pressed", String(on));
    onToggle(on);
  });
  return btn;
}

function locationCombobox(id, items, countKey, onSelect) {
  const box = el("calcite-combobox", {
    id, "selection-mode": "single", placeholder: strings.searchPlaceholder, "placeholder-icon": "search",
    "max-items": "8", scale: "m", label: id, class: "location-search",
  });
  for (const loc of [...items].filter((l) => l[countKey] > 0).sort((a, b) => b[countKey] - a[countKey])) {
    box.append(el("calcite-combobox-item", {
      value: String(loc.id), heading: loc.name, label: loc.name,
      description: loc.modern && loc.modern.toUpperCase() !== loc.name ? loc.modern : null,
      metadata: { names: loc.names.join(" ") },
    }));
  }
  box.addEventListener("calciteComboboxChange", () => {
    const v = box.value;
    onSelect(v ? Number(Array.isArray(v) ? v[0] : v) : null);
  });
  return box;
}

/**
 * Build the panel into `root`.
 * - state: filter state from filters.js (mutated here)
 * - onChange(): called after any filter changes
 * - locations: from locations.json
 * - keywords: [{label, words}]
 * - years: {min, max, histogram: [[year, count], ...]}
 * - onKeywordOpen(): called when the keyword block is first opened (to preload search text)
 * - onVoyageBack(): called when the back button (shown while one voyage is shown) is pressed
 */
export function buildPanel(root, { state, onChange, locations, keywords, years, onKeywordOpen, onVoyageBack }) {
  const count = el("span", { class: "panel-count", "aria-live": "polite" });
  const clear = el("button", { type: "button", class: "panel-clear", hidden: true }, strings.clearAll);
  const back = el("button", { type: "button", class: "panel-back", hidden: true },
    el("calcite-icon", { icon: "chevron-left", scale: "s", "aria-hidden": "true" }), strings.voyageBack);
  back.addEventListener("click", () => onVoyageBack?.());
  const credit = el("p", { class: "panel-credit" },
    strings.creditUrl ? el("a", { href: strings.creditUrl, target: "_blank", rel: "noopener" }, strings.credit) : strings.credit);
  const header = el("header", { class: "panel-header" },
    el("div", { class: "panel-title-row" }, el("h2", { class: "panel-title" }, strings.panelTitle)),
    el("div", { class: "panel-meta" }, count, clear),
    credit,
    el("p", { class: "panel-credit" }, strings.byline),
    back);

  // Sections with a filter applied get a filter icon and a highlighted header.
  let sectionActive = [];
  const changed = () => {
    clear.hidden = !isActive(state);
    for (const [blockEl, active] of sectionActive) {
      const on = active();
      blockEl.classList.toggle("has-filter", on);
    }
    onChange();
  };

  // Nationality
  const natChips = nationalities.map((n) =>
    chip(n.label, {
      className: "chip-nat", style: { "--nat-color": n.color },
      onToggle: (on) => { on ? state.nationalities.add(n.value) : state.nationalities.delete(n.value); changed(); },
    }));
  const natBlock = block(strings.sections.nationality, el("div", { class: "chip-row" }, natChips));

  // Voyage origin / destination
  const origin = locationCombobox("origin-search", locations, "origin", (id) => { state.origin = id; changed(); });
  const dest = locationCombobox("destination-search", locations, "dest", (id) => { state.destination = id; changed(); });
  const voyageBlock = block(strings.sections.voyage,
    el("label", { class: "field-label", for: "origin-search" }, strings.voyage.origin), origin,
    el("label", { class: "field-label", for: "destination-search" }, strings.voyage.destination), dest);

  // Company: chip with an info button that opens the company's Wikipedia page in a new tab
  const companyChips = companies.map((c) => {
    const info = c.wiki
      ? el("a", { class: "chip-info", href: c.wiki, target: "_blank", rel: "noopener noreferrer",
                  "aria-label": strings.companyLink(c.label), title: strings.companyLink(c.label) },
          el("calcite-icon", { icon: "information-f", scale: "s", "aria-hidden": "true" }))
      : null;
    const toggleChip = chip(c.label, {
      className: "chip-company",
      onToggle: (on) => { on ? state.companies.add(c.id) : state.companies.delete(c.id); changed(); },
    });
    return el("span", { class: "company-chip" }, info, toggleChip);
  });
  const companyBlock = block(strings.sections.company, el("div", { class: "chip-row" }, companyChips));

  // Keyword: free text plus the curated chips
  const search = el("calcite-input", {
    type: "search", placeholder: strings.searchPlaceholder, icon: "search", clearable: true,
    label: strings.sections.keyword, class: "keyword-search",
  });
  let timer;
  search.addEventListener("calciteInputInput", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.text = search.value || ""; changed(); }, 300);
  });
  const kwChips = keywords.map((k) =>
    chip(k.label, {
      className: "chip-keyword",
      onToggle: (on) => { on ? state.keywords.add(k.label) : state.keywords.delete(k.label); changed(); },
    }));
  const keywordBlock = block(strings.sections.keyword, search, el("div", { class: "chip-row" }, kwChips));
  keywordBlock.addEventListener("calciteBlockExpand", () => onKeywordOpen?.(), { once: true });

  // Date range (years), with a histogram of points per year
  const slider = el("calcite-slider", {
    min: years.min, max: years.max, "min-value": years.min, "max-value": years.max, step: 1,
    "label-handles": true, label: strings.sections.dates, class: "year-slider", "group-separator": false,
  });
  slider.histogram = years.histogram;
  let yearTimer;
  slider.addEventListener("calciteSliderInput", () => {
    clearTimeout(yearTimer);
    yearTimer = setTimeout(() => {
      const lo = slider.minValue, hi = slider.maxValue;
      state.years = lo <= years.min && hi >= years.max ? null : [lo, hi];
      changed();
    }, 120);
  });
  const dateBlock = block(strings.sections.dates, slider);

  // Notable voyages: like the company chips, but only one can be on at a time.
  // The info button opens a short text popover.
  const voyageChipEls = [];
  const voyageChips = voyages.map((v) => {
    const infoId = `voyage-info-${v.id}`;
    const info = el("button", { type: "button", class: "chip-info", id: infoId,
                                "aria-label": strings.voyageInfoButton(v.label), title: strings.voyageInfoButton(v.label) },
      el("calcite-icon", { icon: "information-f", scale: "s", "aria-hidden": "true" }));
    const toggleChip = chip(v.label, {
      className: "chip-company",
      onToggle: (on) => {
        if (on) for (const other of voyageChipEls) if (other !== toggleChip) other.setAttribute("aria-pressed", "false");
        state.voyage = on ? v.id : null;
        changed();
      },
    });
    voyageChipEls.push(toggleChip);
    const pop = el("calcite-popover", { "reference-element": infoId, label: v.label, "auto-close": true, closable: true,
                                        placement: "top", "overlay-positioning": "fixed", class: "info-popover" },
      el("p", { class: "popover-text" }, strings.voyageInfo[v.id] ?? ""));
    return el("span", { class: "company-chip" }, info, toggleChip, pop);
  });
  const voyagesBlock = block(strings.sections.voyages, el("div", { class: "chip-row" }, voyageChips));

  const blocks = [natBlock, voyageBlock, companyBlock, keywordBlock, dateBlock, voyagesBlock];
  sectionActive = [
    [natBlock, () => state.nationalities.size > 0],
    [voyageBlock, () => state.origin != null || state.destination != null],
    [companyBlock, () => state.companies.size > 0],
    [keywordBlock, () => keywordActive(state)],
    [dateBlock, () => state.years != null],
    [voyagesBlock, () => state.voyage != null],
  ];
  const body = el("div", { class: "panel-body" }, blocks);
  root.append(header, body);

  // Only one filter block open at a time.
  for (const b of blocks) {
    b.addEventListener("calciteBlockExpand", () => {
      for (const other of blocks) if (other !== b) other.expanded = false;
    });
  }

  clear.addEventListener("click", () => {
    state.nationalities.clear();
    state.companies.clear();
    state.keywords.clear();
    state.origin = state.destination = state.years = state.voyage = null;
    state.text = "";
    root.querySelectorAll(".chip[aria-pressed='true']").forEach((b) => b.setAttribute("aria-pressed", "false"));
    for (const box of [origin, dest]) {
      box.selectedItems.forEach((item) => { item.selected = false; });
      box.value = "";
    }
    search.value = "";
    slider.minValue = years.min;
    slider.maxValue = years.max;
    changed();
  });

  return {
    setCount(entries, voyages) { count.textContent = strings.count(entries, voyages); },
    setSearching(on) { search.loading = on; },
    // While one voyage is shown: back button on, clear-all link off
    setVoyageMode(on) {
      back.hidden = !on;
      clear.hidden = on || !isActive(state);
    },
  };
}
