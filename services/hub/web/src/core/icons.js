const P = {
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500z", cloud: "M7 19a4.500 4.500 0 0 1-.6-8.96A6 6 0 0 1 17.9 9.500 4.800 4.800 0 0 1 17.500 19z",
  partly: "M8 3v1.5M3 8h1.5M4.5 4.5l1 1M11.5 4.5l-1 1M5.600 9.500a3 3 0 0 1 5-2.4M10 20a3.500 3.500 0 0 1-.4-7A4.600 4.600 0 0 1 18.400 13.500 3.300 3.300 0 0 1 18 20z",
  rain: "M7 15a4.500 4.500 0 0 1-.6-8.96A6 6 0 0 1 17.9 5.500 4.800 4.800 0 0 1 17.500 15zM8 18l-1 3M12.500 18l-1 3M17 18l-1 3",
  storm: "M7 14a4.500 4.500 0 0 1-.6-8.96A6 6 0 0 1 17.9 4.500 4.800 4.800 0 0 1 17.500 14M13 12l-3 5h4l-2 5", fog: "M4 9h16M3 13h18M6 17h12", wind: "M3 9h11a2.500 2.500 0 1 0-2.500-2.500M3 14h15a2.500 2.500 0 1 1-2.500 2.500M3 19h7",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7z", toggle: "M4 8h10M18 8h2M4 16h4M12 16h8M16 6v4M10 14v4", cal: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  server: "M4 4h16v7H4zM4 13h16v7H4zM8 7.500h.01M8 16.500h.01", chev: "m9 5 7 7-7 7", back: "m15 5-7 7 7 7", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5",
  bell: "M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4", batt: "M3 8h15v9H3zM21 11v3M6 11v3M9 11v3", plug: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4",
  coin: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15 9h-4.500a1.500 1.500 0 0 0 0 3h3a1.500 1.500 0 0 1 0 3H9M12 7v2M12 15v2",
  flame: "M12 3c1 4 6 5 6 11a6 6 0 0 1-12 0c0-3 2-4 2-6 2 1 2 3 2 3s3-3 2-8z", home: "M4 11 12 4l8 7v9H4z", disk: "M5 4h14v16H5zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01",
  box: "M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9", check: "m5 12 5 5 9-11", warn: "M12 4 2 20h20zM12 10v4M12 17h.01",
  up: "M12 19V6M6 11l6-6 6 6", down: "M12 5v13M6 13l6 6 6-6", music: "M9 18V5l11-2v12M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM20 15a3 3 0 1 1-3-3 3 3 0 0 1 3 3z",
  play: "M7 5v14l11-7z", pause: "M8 5v14M16 5v14", next: "M6 5v14l10-7zM19 5v14", prev: "M18 5v14L8 12zM5 5v14", list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l4 2", info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7h.01", lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100",
  circle: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", plus: "M12 5v14M5 12h14", minus: "M5 12h14",
};
export const icon = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${P[n] || P.info}"/></svg>`;
export const chev = icon("chev", "chev");
export const wxIcon = (c) => icon(c === "sunny" ? "sun" : c === "clear-night" ? "moon" : c === "partlycloudy" ? "partly" : /lightning/.test(c) ? "storm" : /rain|pour|hail|snow/.test(c) ? "rain" : c === "fog" ? "fog" : /windy/.test(c) ? "wind" : "cloud");
// Home Assistant condition ids read as one run-together word.
const WX = { partlycloudy: "Partly cloudy", "clear-night": "Clear night", "lightning-rainy": "Thunderstorms", "snowy-rainy": "Sleet", pouring: "Heavy rain", "windy-variant": "Windy", exceptional: "Severe weather" };
export const wxName = (c) => WX[c] ?? String(c ?? "").replace(/^./, (x) => x.toUpperCase());
