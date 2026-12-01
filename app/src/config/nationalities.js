// Nationality chips, in display order. `value` is the Nationality field in the
// data. `color` is the one colour to set per nationality: it is used for the
// map points and the chip, and the selected chip is a darker shade of it
// (how much darker is --chip-selected-shade in style.css).
//
// A nationality can also have its own symbol settings, overriding the ones
// for all points and lines in map.js: pointOpacity, pointOutlineColor,
// pointOutlineOpacity, pointOutlineWidth, pointSizeScale (x the size for all),
// lineWidth, lineOpacity, voyageLineWidth, voyageLineOpacity.
export const nationalities = [
  { value: "BRITISH", label: "England", color: "#af3837" },
  { value: "FRENCH", label: "France", color: "#649197" },
  { value: "DUTCH", label: "Netherlands", color: "#edab42" },
  { value: "SPANISH", label: "Spain", color: "#717e40" },
  { value: "SWEDISH", label: "Sweden", color: "#7e4c5e" },
  { value: "DANISH", label: "Denmark", color: "#878480" },
  { value: "HAMBURG", label: "Hamburg", color: "#878480" },
  { value: "AMERICAN", label: "United States", color: "#878480" },
];
