// Notable voyages for the Expeditions filter (one at a time; shown like a
// single voyage from the popup: bolder line, points and popups at any zoom). Each voyage matches
// the log entries of its ships (Ship name and Nationality as in the data)
// within the years given. The info text for each id is in strings.js
// (voyageInfo).
export const voyages = [
  {
    id: "dolphin", label: "HMS Dolphin (1764–1765)",
    ships: [{ ship: "DOLPHIN", nat: "BRITISH", years: [1764, 1765] }],
  },
  {
    id: "endeavour", label: "HMS Endeavour (1768–1771)",
    ships: [{ ship: "ENDEAVOUR", nat: "BRITISH", years: [1768, 1771] }],
  },
  {
    id: "resolution", label: "HMS Resolution (1772–1774)",
    ships: [{ ship: "RESOLUTION", nat: "BRITISH", years: [1772, 1774] }],
  },
  {
    // Only La Boussole's logbook is in the data
    id: "laperouse", label: "Boussole & Astrolabe (1785–1788)",
    ships: [{ ship: "LA BOUSSOLE", nat: "FRENCH", years: [1785, 1788] }],
  },
  {
    // Only Queen Charlotte's logbook is in the data (the later Queen
    // Charlotte entries are a Hudson's Bay Company ship)
    id: "portlock-dixon", label: "Queen Charlotte & King George (1785–1788)",
    ships: [{ ship: "QUEEN CHARLOTTE", nat: "BRITISH", years: [1785, 1788] }],
  },
  {
    // Malaspina expedition: logbooks under each ship's name and both together
    id: "malaspina", label: "Descubierta & Atrevida (1789–1791)",
    ships: [
      { ship: "LA DESCUBIERTA Y ATREVIDA", nat: "SPANISH", years: [1789, 1791] },
      { ship: "ATREVIDA Y DESCUBIERTA", nat: "SPANISH", years: [1789, 1791] },
      { ship: "LA DESCUBIERTA", nat: "SPANISH", years: [1789, 1791] },
      { ship: "LA ATREVIDA", nat: "SPANISH", years: [1789, 1791] },
    ],
  },
  {
    // d'Entrecasteaux's search for La Pérouse: only L'Espérance's logbook is in the data
    id: "entrecasteaux", label: "Recherche & Espérance (1791–1793)",
    ships: [{ ship: "L'ESPERANCE", nat: "FRENCH", years: [1791, 1793] }],
  },
];
